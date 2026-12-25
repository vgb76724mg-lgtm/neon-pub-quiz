// Neon Pub Quiz — thin Bonus Bandit wrapper: instant local Acid Wallet, end-of-quiz bonus claim,
// pop-up that drives the shared aoaBanditCore.js engine, and Owner PIN (4444) bandit dials. Credit: JS47.
// Fun play-money only · Acid Tokens have no cash value · no cash-out · pay door stays OFF.
import { $, esc, lsGet, lsSet, toast } from "./common.js";

const B = window.AOABandit;
const CLAIMS_KEY = "npq.bandit.claims.v1";
const OWNER_PHONE_KEY = "npq.owner.v1";
const HINT_KEY = "npq.hint.bandit";
const PRESET_LABEL = { sweet: "Pub Sweet Spot", original: "Original / Generous", tight: "Tight" };

let ctx = null;            // { getState, getYou, send, isJoined }
let walletReady = false;
let ownerUnlocked = false;
let lastPresetApplied = null;
let session = null;        // open pop-up session
let hintTimer = 0;

const fmt = n => Number(n || 0).toLocaleString("en-GB");
const spinsWord = n => n + (n === 1 ? " spin" : " spins");

// ---------- Instant local Acid Wallet (same key as the shared bandit core: aoa_wallet_mock_v1) ----------
export function ensureWallet(name) {
  if (!B) return null;
  const S = B.load(); // creates the shared wallet defaults on first visit
  const nm = String(name || "").trim().slice(0, 16);
  if (nm && S.quizPlayerName !== nm) { S.quizPlayerName = nm; B.save(S); }
  else if (!localStorage.getItem(B.WALLET_KEY)) B.save(S);
  walletReady = true;
  paintPills();
  return S;
}
function walletChips() { try { return B ? (B.load().chips || 0) : 0; } catch { return 0; } }
function paintPills() {
  const txt = "🪙 " + fmt(walletChips());
  document.querySelectorAll(".acidpill").forEach(p => {
    p.querySelector("b").textContent = txt;
    p.classList.toggle("hidden", !walletReady);
  });
}

// ---------- claim bookkeeping (once per phone, per game) ----------
function claims() { return lsGet(CLAIMS_KEY, {}) || {}; }
function claimKey(award, pid) { return (award && award.gameKey ? award.gameKey : "?") + "|" + pid; }
function getClaim(award, pid) { return claims()[claimKey(award, pid)] || { used: 0, won: 0, prizes: [] }; }
function saveClaim(award, pid, c) {
  const all = claims();
  all[claimKey(award, pid)] = c;
  const keys = Object.keys(all);
  if (keys.length > 30) keys.slice(0, keys.length - 30).forEach(k => delete all[k]);
  lsSet(CLAIMS_KEY, all);
}
function myBonus(st, you) {
  const a = st && st.phase === "finished" && st.winner && st.winner.bonusAward;
  if (!a || !a.enabled || !you) return { kind: null, spins: 0, award: a || null };
  if ((a.winnerIds || []).includes(you.pid)) return { kind: "winner", spins: a.winnerSpins, award: a };
  if (a.luckySeatId && a.luckySeatId === you.pid) return { kind: "lucky", spins: a.luckySeatSpins, award: a };
  return { kind: null, spins: 0, award: a };
}

// ---------- podium panel on /play ----------
function renderPodiumBonus() {
  const box = $("bonusBox"); if (!box || !ctx) return;
  const st = ctx.getState(), you = ctx.getYou();
  const a = st && st.phase === "finished" && st.winner && st.winner.bonusAward;
  if (!a || !a.enabled) { box.classList.add("hidden"); box.innerHTML = ""; return; }
  box.classList.remove("hidden");
  const mine = myBonus(st, you);
  const c = you ? getClaim(a, you.pid) : { used: 0, won: 0 };
  const left = Math.max(0, mine.spins - c.used);
  let h = '<div class="bonuspill" id="walletPillPodium" title="Your Acid Wallet · fun tokens only">Acid Wallet <b>🪙 ' + fmt(walletChips()) + "</b></div>";
  if (mine.kind) {
    const label = mine.kind === "winner" ? "🎰 CLAIM WINNER BONUS" : "🎰 LUCKY SEAT BONUS";
    if (left > 0) {
      h += '<button type="button" class="btn bonusclaim" id="bonusClaimBtn">' + label + " (" + spinsWord(left).toUpperCase() + ")</button>";
      if (c.used > 0) h += '<div class="bonuswon">So far: <b>+' + fmt(c.won) + " Acid Tokens</b> · " + spinsWord(left) + " left</div>";
    } else {
      h += '<div class="bonuswon done" id="bonusSummary">🎰 Bonus spun! You won <b>+' + fmt(c.won) + " Acid Tokens</b>" + (c.prizes && c.prizes.length ? " · " + esc(c.prizes.join(" · ")) : "") + "</div>";
    }
    if (mine.kind === "winner") h += '<div class="bonusnote">Winner Bonus · free Bonus Bandit spins</div>';
    else h += '<div class="bonusnote">You got the random Lucky Seat Bonus!</div>';
  } else {
    h += '<div class="bonusnote">🎰 Winner Bonus: <b>' + esc((a.winnerNames || []).join(" & ")) + "</b> · " + spinsWord(a.winnerSpins) + "</div>";
  }
  if (a.luckySeatName) {
    const meLucky = you && a.luckySeatId === you.pid;
    if (!meLucky) h += '<div class="luckyseat">🎰 LUCKY SEAT BONUS: <b>' + esc(a.luckySeatName) + "</b> · " + spinsWord(a.luckySeatSpins) + "</div>";
  }
  h += '<div class="bonusfine">Fun Acid Tokens only · no cash value · no cash-out</div>';
  box.innerHTML = h;
  const btn = $("bonusClaimBtn");
  if (btn) btn.onclick = () => openBandit({ spins: left, mode: mine.kind, award: a, pid: you.pid, title: mine.kind === "winner" ? "WINNER BONUS" : "LUCKY SEAT BONUS" });
  if (mine.kind && left > 0) nudgeBandit();
}

// First-time ghosted micro-nudge (~2.5s, once per phone).
function nudgeBandit() {
  if (lsGet(HINT_KEY, false) === true) return;
  lsSet(HINT_KEY, true);
  let pill = $("banditHint");
  if (!pill) { pill = document.createElement("div"); pill.id = "banditHint"; pill.className = "hintpill bandithint"; pill.setAttribute("role", "status"); document.body.appendChild(pill); }
  pill.textContent = "🎰 Bonus unlocked! Tap to spin the Bonus Bandit — wins go to your Acid Wallet";
  pill.classList.add("on");
  const btn = $("bonusClaimBtn");
  if (btn) btn.classList.add("nudge-glow");
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => { pill.classList.remove("on"); if (btn) btn.classList.remove("nudge-glow"); }, 2500);
}

// ---------- Bonus Bandit pop-up ----------
function symHTML(s) {
  if (s === "bar") return '<span class="bar">BAR</span>';
  if (s === "oxo") return '<span class="oxo"><b>O</b><i>X</i><b>O</b></span>';
  if (s === "frog") return '<span class="emo">🐸</span>';
  if (s === "gift") return '<span class="emo">🎁</span>';
  if (s === "dud") return '<span class="dud">✖</span>';
  return '<span class="emo">🎯</span>';
}
function bonusHTML(s) { return s === "star" ? '<span class="star">★</span>' : '<span class="blank">–</span>'; }

function buildPopup() {
  if ($("banditPop")) return;
  const el = document.createElement("div");
  el.id = "banditPop";
  el.className = "banditpop hidden";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Bonus Bandit");
  el.innerHTML = '<div class="banditcard">'
    + '<div class="bandithead"><b class="neon-amber" id="banditTitle">🎰 BONUS BANDIT</b><span class="bonuspill" id="banditWallet">Acid Wallet <b>🪙 0</b></span><button type="button" class="iconbtn" id="banditClose" aria-label="Close Bonus Bandit">✕</button></div>'
    + '<div class="banditsub" id="banditSub"></div>'
    + '<div class="reels four" id="banditReels">'
    + '<div class="reel"><div class="sym"></div></div><div class="reel"><div class="sym"></div></div><div class="reel"><div class="sym"></div></div>'
    + '<div class="reel bonus" aria-label="Bonus reel"><div class="sym"></div></div></div>'
    + '<div class="banditresult" id="banditResult" aria-live="polite">Tap SPIN to pull the lever!</div>'
    + '<div class="banditwon" id="banditWon"></div>'
    + '<button type="button" class="btn primary wide banditspin" id="banditSpin">🎰 SPIN</button>'
    + '<button type="button" class="btn wide" id="banditDone">↩ BACK TO THE QUIZ</button>'
    + '<div class="bonusfine" id="banditFine"></div>'
    + "</div>";
  document.body.appendChild(el);
  $("banditClose").onclick = closeBandit;
  $("banditDone").onclick = closeBandit;
  $("banditSpin").onclick = doSpin;
  el.addEventListener("click", e => { if (e.target === el) closeBandit(); });
}

function paintReels(reels, bonus) {
  const rs = document.querySelectorAll("#banditReels .reel");
  rs.forEach((r, i) => { r.querySelector(".sym").innerHTML = i < 3 ? symHTML((reels || [])[i] || "bar") : bonusHTML(bonus || "blank"); });
}

function openBandit(opts) {
  if (!B) { toast("Bonus Bandit not loaded"); return; }
  buildPopup();
  ensureWallet();
  session = Object.assign({ spins: 1, mode: "test", used: 0, won: 0, prizes: [], spinning: false }, opts);
  if (session.mode !== "test" && session.award && session.pid) {
    const c = getClaim(session.award, session.pid);
    session.won = c.won || 0; session.prizes = (c.prizes || []).slice();
  }
  const S = B.load();
  paintReels(S.reels, S.bonusReel);
  $("banditTitle").innerHTML = "🎰 " + (session.title || "BONUS BANDIT") + (session.mode === "test" ? "<br><small>OWNER TEST</small>" : "");
  $("banditResult").textContent = "Tap SPIN to pull the lever!";
  $("banditPop").classList.remove("hidden");
  document.body.classList.add("bandit-open");
  paintPopup();
}

function paintPopup() {
  if (!session) return;
  const left = Math.max(0, session.spins - session.used);
  $("banditSub").textContent = (session.mode === "test" ? "Owner test · " : "") + spinsWord(left) + " left";
  $("banditWallet").querySelector("b").textContent = "🪙 " + fmt(walletChips());
  $("banditWon").innerHTML = session.used ? "You won <b>+" + fmt(session.won) + " Acid Tokens</b> this bonus" + (session.prizes.length ? "<br>" + esc(session.prizes.join(" · ")) : "") : "";
  const spin = $("banditSpin");
  spin.disabled = session.spinning || left <= 0;
  spin.textContent = left > 0 ? "🎰 SPIN (" + left + " left)" : "✓ ALL SPINS USED";
  spin.classList.toggle("hidden", left <= 0);
  $("banditDone").classList.toggle("primary", left <= 0);
  const O = B.loadOwner();
  $("banditFine").textContent = "Preset: " + (PRESET_LABEL[B.currentPreset(O)] || "Custom") + " · fun Acid Tokens only · no cash value · no cash-out";
  paintPills();
}

function resultText(res) {
  const k = res.kind;
  if (res.pass && res.pass.capped) return "🎉 Pass limit reached — +" + fmt(res.pass.chips) + " Acid Tokens instead";
  if (res.meterPaid && res.meterResult && !res.meterResult.capped) return "📈 Prize Meter full! +1 Free Pass Day";
  if (k === "twokind") return "🎉 Two of a kind! +" + fmt(res.chips) + " Acid Tokens";
  if (k === "threekind") return "🏆 Three of a kind! +" + fmt(res.chips) + " Acid Tokens";
  if (k === "twogifts") return "🎁 Two gifts! +1 bonus pull for your wallet";
  if (k === "passday") return "🐸🐸🐸 +1 FREE PASS DAY";
  if (k === "weekend") return "🎁🎁🎁 FREE WEEKEND PASS";
  if (k === "super") return "🌟 SUPER RARE! Free " + (res.pass && res.pass.weeks || 2) + "-Week Pass";
  return "No win this time — next spin!";
}
function prizeLabel(res) {
  if (res.pass && !res.pass.capped) return res.pass.kind === "passday" ? "+1 Free Pass Day" : res.pass.kind === "weekend" ? "Free Weekend Pass" : "Super Rare Pass";
  if (res.meterPaid && res.meterResult && !res.meterResult.capped) return "+1 Free Pass Day";
  if (res.kind === "twogifts") return "+1 bonus pull";
  return "";
}

function doSpin() {
  if (!session || session.spinning || session.used >= session.spins) return;
  session.spinning = true;
  paintPopup();
  const reels = document.querySelectorAll("#banditReels .reel");
  const reduce = document.body.classList.contains("reduce");
  reels.forEach(r => r.classList.add("spin"));
  // Bonus spins are free: add the pull to the shared wallet, then let the core engine spend it.
  const S = B.load(); S.pulls = (S.pulls || 0) + 1; B.save(S);
  const res = B.pull();
  const settle = () => {
    reels.forEach(r => r.classList.remove("spin"));
    if (!res.ok) { $("banditResult").textContent = "Spin unavailable — try again"; session.spinning = false; paintPopup(); return; }
    paintReels(res.reels, res.bonus);
    session.used++;
    session.won += res.chips || 0;
    const pl = prizeLabel(res); if (pl) session.prizes.push(pl);
    $("banditResult").textContent = resultText(res);
    $("banditResult").classList.toggle("win", (res.chips || 0) > 0 || !!pl);
    if (session.mode !== "test" && session.award && session.pid) {
      const c = getClaim(session.award, session.pid);
      c.used = (c.used || 0) + 1; c.won = (c.won || 0) + (res.chips || 0);
      c.prizes = (c.prizes || []).concat(pl ? [pl] : []);
      saveClaim(session.award, session.pid, c);
    }
    session.spinning = false;
    paintPopup();
    renderPodiumBonus();
    try { window.dispatchEvent(new CustomEvent("aoa-bandit-change")); } catch {}
  };
  setTimeout(settle, reduce ? 50 : 1100);
}

function closeBandit() {
  if (session && session.spinning) return; // let the reels stop first
  const pop = $("banditPop"); if (pop) pop.classList.add("hidden");
  document.body.classList.remove("bandit-open");
  session = null;
  paintPills();
  renderPodiumBonus();
}

// ---------- Owner PIN (4444) bandit dials ----------
function isOwnerPhone() { return lsGet(OWNER_PHONE_KEY, false) === true; }
function buildOwnerDials() {
  const card = document.querySelector("#settings .card");
  if (!card || $("banditOwner")) return;
  const wrap = document.createElement("div");
  wrap.id = "banditOwner";
  wrap.className = "banditowner";
  wrap.innerHTML = '<hr style="border-color:rgba(255,255,255,.15)">'
    + '<div id="boPinRow" class="row"><label for="boPin">🔒 Owner PIN</label><input id="boPin" class="pin" type="password" inputmode="numeric" maxlength="4" style="width:90px" placeholder="PIN"><button type="button" class="btn small" id="boUnlock">Unlock</button></div>'
    + '<div id="boPanel" class="hidden">'
    + '<h3 class="neon-amber">🎰 Bonus Bandit dials</h3>'
    + '<div class="row"><label>Bonus Bandit</label><span class="seg" id="boEnabled"><button type="button" data-v="1">ON</button><button type="button" data-v="0">OFF</button></span></div>'
    + '<div class="row"><label>Winner Bonus spins</label><span class="seg" id="boWinnerSpins">' + [1, 2, 3, 4, 5].map(n => '<button type="button" data-v="' + n + '">' + n + "</button>").join("") + "</span></div>"
    + '<div class="row"><label>Lucky Seat Bonus</label><span class="seg" id="boLucky"><button type="button" data-v="1">ON</button><button type="button" data-v="0">OFF</button></span></div>'
    + '<div class="row"><label>Lucky Seat spins</label><span class="seg" id="boLuckySpins">' + [1, 2, 3].map(n => '<button type="button" data-v="' + n + '">' + n + "</button>").join("") + "</span></div>"
    + '<div class="row"><label>Bandit payout preset</label><span class="seg presets" id="boPreset"><button type="button" data-v="sweet">Pub Sweet Spot</button><button type="button" data-v="original">Original / Generous</button><button type="button" data-v="tight">Tight</button></span></div>'
    + '<div class="row"><button type="button" class="btn amber wide" id="boTest">🎰 Test Bonus Bandit</button></div>'
    + '<p class="note">Fun Acid Tokens only · no cash value · no cash-out · pay door OFF.</p>'
    + "</div>";
  const done = card.querySelector("[data-close]");
  card.insertBefore(wrap, done ? done.parentElement : null);
  const unlock = () => {
    const pin = $("boPin").value.trim();
    if (pin !== "4444") { toast("Wrong owner PIN"); return; }
    ownerUnlocked = true; ctx && ctx.send({ t: "unlock", pin });
    paintOwner();
  };
  $("boUnlock").onclick = unlock;
  $("boPin").addEventListener("keydown", e => { if (e.key === "Enter") unlock(); });
  const set = (msg) => ctx && ctx.send(Object.assign({ t: "bonusSettings", pin: "4444" }, msg));
  $("boEnabled").querySelectorAll("button").forEach(b => b.onclick = () => set({ banditEnabled: b.dataset.v === "1" }));
  $("boLucky").querySelectorAll("button").forEach(b => b.onclick = () => set({ luckySeatEnabled: b.dataset.v === "1" }));
  $("boWinnerSpins").querySelectorAll("button").forEach(b => b.onclick = () => set({ bonusSpins: Number(b.dataset.v) }));
  $("boLuckySpins").querySelectorAll("button").forEach(b => b.onclick = () => set({ luckySpins: Number(b.dataset.v) }));
  $("boPreset").querySelectorAll("button").forEach(b => b.onclick = () => {
    if (B) B.applyPreset(b.dataset.v);          // this phone's shared bandit dials
    set({ banditPreset: b.dataset.v });          // room-wide, so every phone uses the same preset
    paintOwner();
  });
  $("boTest").onclick = () => {
    $("settings").classList.add("hidden");
    const st = ctx && ctx.getState();
    const n = (st && st.settings && st.settings.bonusSpins) || 3;
    openBandit({ spins: n, mode: "test", title: "BONUS BANDIT" });
  };
  $("gear") && $("gear").addEventListener("click", paintOwner);
}
function paintOwner() {
  if (!$("banditOwner")) return;
  const unlocked = ownerUnlocked || isOwnerPhone();
  $("boPanel").classList.toggle("hidden", !unlocked);
  $("boPinRow").classList.toggle("hidden", unlocked);
  const st = ctx && ctx.getState();
  const s = Object.assign({ banditEnabled: true, bonusSpins: 3, luckySeatEnabled: true, luckySpins: 1, banditPreset: "sweet" }, (st && st.settings) || {});
  const mark = (id, v) => $(id).querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === String(v)));
  mark("boEnabled", s.banditEnabled ? 1 : 0);
  mark("boLucky", s.luckySeatEnabled ? 1 : 0);
  mark("boWinnerSpins", s.bonusSpins);
  mark("boLuckySpins", s.luckySpins);
  mark("boPreset", B ? B.currentPreset() : s.banditPreset);
}

// Apply the room's owner preset on every phone (shared core dials), only when it changes.
function syncPreset(st) {
  const p = st && st.settings && st.settings.banditPreset;
  if (!B || !p || p === lastPresetApplied) return;
  lastPresetApplied = p;
  if (B.currentPreset() !== p) B.applyPreset(p);
}

// ---------- wiring ----------
export function initQuizBandit(c) {
  ctx = c;
  // Header + Stats wallet pills.
  // No header pill: on 375-390px phones the top bar is already full (brand, PLAY/STATS, sound, settings).
  const wait = $("wait");
  if (wait && !$("walletPillLobby")) {
    const pill = document.createElement("div");
    pill.id = "walletPillLobby"; pill.className = "acidpill lobbypill hidden";
    pill.innerHTML = "Acid Wallet <b>🪙 0</b>";
    wait.appendChild(pill);
  }
  const sum = $("statsSummary");
  if (sum && !$("walletPillStats")) {
    const pill = document.createElement("div");
    pill.id = "walletPillStats"; pill.className = "acidpill statspill hidden";
    pill.innerHTML = "Acid Wallet <b>🪙 0</b> <small>· fun tokens</small>";
    sum.parentElement.insertBefore(pill, sum);
  }
  const pw = $("pw");
  if (pw && !$("bonusBox")) {
    const box = document.createElement("div");
    box.id = "bonusBox"; box.className = "bonusbox hidden";
    const again = $("againBtn");
    pw.insertBefore(box, again || null);
  }
  buildOwnerDials();
  window.addEventListener("storage", paintPills);
  window.addEventListener("aoa-bandit-change", paintPills);
}

/** Called by play.js after each state render. */
export function onQuizRender() {
  if (!ctx) return;
  const st = ctx.getState();
  if (ctx.isJoined() && !walletReady) ensureWallet();
  if (st) syncPreset(st);
  paintPills();
  renderPodiumBonus();
  if ($("banditOwner")) paintOwner();
}
export function onQuizJoined(name) { ensureWallet(name); }
export function onOwnerUnlocked() { ownerUnlocked = true; paintOwner(); }
