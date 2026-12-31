// Neon Pub Quiz — thin Bonus Bandit wrapper: instant local Acid Wallet, tiered podium bonus spins
// banked into the wallet, pop-up that drives the shared aoaBanditCore.js engine, exit prompt, and
// Owner PIN (4444) bandit dials. Credit: JS47.
// Fun play-money only · Acid Tokens have no cash value · no cash-out · pay door stays OFF.
import { $, esc, lsGet, lsSet, toast } from "./common.js";

const B = window.AOABandit;
const BANKED_KEY = "npq.bandit.banked.v1";   // gameKey|pid already banked on this phone (idempotent)
const SESSION_WON_KEY = "npq.bandit.sessionWon.v1";
const OWNER_PHONE_KEY = "npq.owner.v1";
const HINT_KEY = "npq.hint.bandit";
const PRESET_LABEL = { sweet: "Pub Sweet Spot", original: "Original / Generous", tight: "Tight" };
const PLACE_LABEL = { winner: "1st place", second: "2nd place", third: "3rd place", lucky: "Lucky Seat" };

let ctx = null;            // { getState, getYou, send, isJoined }
let walletReady = false;
let ownerUnlocked = false;
let lastPresetApplied = null;
let session = null;        // open pop-up session
let hintTimer = 0;
let exitPromptFor = null;  // gameKey whose exit prompt was dismissed with "Keep for later"
let lastBankNote = null;   // { gameKey, spins, kind }

const fmt = n => Number(n || 0).toLocaleString("en-GB");
const spinsWord = n => n + (n === 1 ? " spin" : " spins");

// ---------- Instant local Acid Wallet (same key as the shared bandit core: aoa_wallet_mock_v1) ----------
export function ensureWallet(name) {
  if (!B) return null;
  const S = B.load(); // creates the shared wallet defaults on first visit
  const nm = String(name || "").trim().slice(0, 16);
  let dirty = false;
  if (nm && S.quizPlayerName !== nm) { S.quizPlayerName = nm; dirty = true; }
  if (!Number.isFinite(S.banditBankedSpins)) { S.banditBankedSpins = 0; dirty = true; }
  if (dirty || !localStorage.getItem(B.WALLET_KEY)) B.save(S);
  walletReady = true;
  paintPills();
  return S;
}
function walletChips() { try { return B ? (B.load().chips || 0) : 0; } catch { return 0; } }
function bankedSpins() { try { return B ? Math.max(0, Math.floor(B.load().banditBankedSpins || 0)) : 0; } catch { return 0; } }
function setBanked(n) { const S = B.load(); S.banditBankedSpins = Math.max(0, Math.floor(n)); B.save(S); }

function pillText() {
  const b = bankedSpins();
  return "🪙 " + fmt(walletChips()) + (b > 0 ? " · 🎰 " + b : "");
}
function paintPills() {
  const txt = pillText();
  const b = bankedSpins();
  document.querySelectorAll(".acidpill").forEach(p => {
    p.querySelector("b").textContent = txt;
    p.classList.toggle("hidden", !walletReady);
    p.classList.toggle("clickable", b > 0);
    if (p.tagName !== "BUTTON") { p.setAttribute("role", b > 0 ? "button" : "status"); p.tabIndex = b > 0 ? 0 : -1; }
    p.title = b > 0 ? "Fun chips · tap to spin your " + spinsWord(b) + " banked" : "Fun chips only";
  });
  // Lobby + Stats "open bandit" buttons
  for (const id of ["bankedLobbyBtn", "bankedStatsBtn"]) {
    const btn = $(id); if (!btn) continue;
    btn.classList.toggle("hidden", !(walletReady && b > 0));
    btn.textContent = "🎰 OPEN BONUS BANDIT (" + b + " BANKED)";
  }
}

// ---------- tiered award for this player ----------
function myBonus(st, you) {
  const a = st && st.phase === "finished" && st.winner && st.winner.bonusAward;
  if (!a || !a.enabled || !you) return { kind: null, spins: 0, award: a || null };
  const pa = (a.podiumAwards || []).find(x => x.pid === you.pid);
  if (pa) return { kind: pa.place === 1 ? "winner" : pa.place === 2 ? "second" : "third", spins: pa.spins || 0, award: a };
  if ((a.winnerIds || []).includes(you.pid)) return { kind: "winner", spins: a.winnerSpins, award: a };
  if (a.luckySeatId && a.luckySeatId === you.pid) return { kind: "lucky", spins: a.luckySeatSpins, award: a };
  return { kind: null, spins: 0, award: a };
}

// ---------- banking (once per game per phone, idempotent via gameKey) ----------
function bankKey(a, pid) { return (a && a.gameKey ? a.gameKey : "?") + "|" + pid; }
function bankIfDue() {
  if (!B || !ctx) return;
  const st = ctx.getState(), you = ctx.getYou();
  if (!st || st.phase !== "finished" || !you) return;
  const mine = myBonus(st, you);
  if (!mine.award || !mine.award.enabled) return;
  const key = bankKey(mine.award, you.pid);
  const done = lsGet(BANKED_KEY, []) || [];
  if (done.includes(key)) return;
  done.push(key);
  lsSet(BANKED_KEY, done.slice(-60));
  if (mine.spins > 0) {
    ensureWallet();
    setBanked(bankedSpins() + mine.spins);
    const S = B.load();
    if (B.addHist) { B.addHist(S, "🎰", "Neon Pub Quiz · " + PLACE_LABEL[mine.kind] + " bonus", "+" + spinsWord(mine.spins) + " banked", "b"); B.save(S); }
    lastBankNote = { gameKey: mine.award.gameKey, spins: mine.spins, kind: mine.kind };
    exitPromptFor = null;
  }
  paintPills();
}

// ---------- podium panel on /play ----------
function tierLine(a) {
  const parts = ["1st +" + a.winnerSpins];
  if ((a.secondIds || []).length || a.secondSpins > 0) parts.push("2nd +" + a.secondSpins);
  if ((a.thirdIds || []).length || a.thirdSpins > 0) parts.push("3rd +" + a.thirdSpins);
  return "🎰 BONUS SPINS: " + parts.join(" · ");
}
function renderPodiumBonus() {
  const box = $("bonusBox"); if (!box || !ctx) return;
  const st = ctx.getState(), you = ctx.getYou();
  if (!st || st.phase !== "finished") { box.classList.add("hidden"); box.innerHTML = ""; hideExitPrompt(); return; }
  const a = st.winner && st.winner.bonusAward;
  const banked = bankedSpins();
  if ((!a || !a.enabled) && banked <= 0) { box.classList.add("hidden"); box.innerHTML = ""; return; }
  box.classList.remove("hidden");
  const mine = myBonus(st, you);
  const won = lsGet(SESSION_WON_KEY, null);
  let h = '<button type="button" class="bonuspill acidpill podiumpill' + (banked > 0 ? " clickable" : "") + '" id="walletPillPodium" title="Fun chips"><span class="pl">Fun Chips</span> <b>' + pillText() + "</b></button>";
  if (a && a.enabled && mine.kind && mine.spins > 0) {
    h += '<div class="bonuswon done" id="bonusBankedNote">🎰 ' + (mine.kind === "lucky" ? "Lucky Seat Bonus" : PLACE_LABEL[mine.kind] + " bonus") + ": <b>+" + spinsWord(mine.spins) + "</b> banked for you!</div>";
  } else if (a && a.enabled && mine.kind && mine.spins === 0) {
    h += '<div class="bonusnote">' + PLACE_LABEL[mine.kind] + " bonus spins are switched off for this quiz.</div>";
  }
  if (banked > 0) h += '<button type="button" class="btn bonusclaim" id="bonusClaimBtn">🎰 SPIN NOW (' + banked + " BANKED)</button>";
  if (won && won.spins > 0 && banked === 0) h += '<div class="bonuswon">🎰 You spun ' + spinsWord(won.spins) + " and won <b>+" + fmt(won.tokens) + " Acid Tokens</b></div>";
  if (a && a.enabled) {
    h += '<div class="bonusnote tierline">' + esc(tierLine(a)) + "</div>";
    if (a.luckySeatName) h += '<div class="luckyseat">🍀 LUCKY SEAT: <b>' + esc(a.luckySeatName) + "</b> +" + a.luckySeatSpins + "</div>";
  }
  h += '<div class="bonusfine">Banked spins keep across quizzes · fun Acid Tokens only · no cash value · no cash-out</div>';
  if (banked > 0 && exitPromptFor !== (a && a.gameKey)) h += exitPromptHTML(banked, "podium");
  box.innerHTML = h;
  wireExitPrompt(box);
  const btn = $("bonusClaimBtn");
  if (btn) btn.onclick = () => openBandit({ mode: "banked", title: "BONUS BANDIT" });
  const pill = $("walletPillPodium");
  if (pill) pill.onclick = () => { if (bankedSpins() > 0) openBandit({ mode: "banked", title: "BONUS BANDIT" }); };
  if (mine.kind && mine.spins > 0) nudgeBandit();
}

function exitPromptHTML(banked, where) {
  return '<div class="exitprompt" data-where="' + where + '" role="status"><div class="exittext">You have <b>' + banked + ' Bonus Bandit ' + (banked === 1 ? 'spin' : 'spins') + '</b> banked — spin them now or keep them for later?</div>'
    + '<div class="exitbtns"><button type="button" class="btn small amber exitspin">🎰 Spin now</button><button type="button" class="btn small exitkeep">Keep for later</button></div></div>';
}
function wireExitPrompt(root) {
  root.querySelectorAll(".exitprompt").forEach(p => {
    p.querySelector(".exitspin").onclick = () => { p.remove(); openBandit({ mode: "banked", title: "BONUS BANDIT" }); };
    p.querySelector(".exitkeep").onclick = () => {
      const st = ctx && ctx.getState();
      // "Keep for later" on the exit prompt lets the pending Lobby / Exit go ahead; on the podium prompt it just hides it.
      if (pendingLeave) exitPromptFor = (st && st.winner && st.winner.bonusAward && st.winner.bonusAward.gameKey) || "x";
      p.remove();
      const pending = pendingLeave; pendingLeave = null;
      if (pending) pending();
    };
  });
}
function hideExitPrompt() { document.querySelectorAll(".exitprompt.floating").forEach(p => p.remove()); }

// Lobby / Exit interception: host "Back to lobby" (podium or Stats) asks first when spins are banked.
let pendingLeave = null;
function interceptLeave(original) {
  return (e) => {
    const st = ctx && ctx.getState();
    if (st && st.phase === "finished" && bankedSpins() > 0 && exitPromptFor !== ((st.winner && st.winner.bonusAward && st.winner.bonusAward.gameKey) || "x")) {
      pendingLeave = () => original(e);
      const box = $("bonusBox");
      if (box && !box.classList.contains("hidden")) {
        if (!box.querySelector(".exitprompt")) box.insertAdjacentHTML("beforeend", exitPromptHTML(bankedSpins(), "exit"));
        wireExitPrompt(box);
        box.querySelector(".exitprompt").scrollIntoView({ block: "center", behavior: "smooth" });
      }
      return;
    }
    original(e);
  };
}

// First-time ghosted micro-nudge (~2.5s, once per phone).
// Buzzer round (JS47): the banked-spins hint covered the top of the buzzer screen, so keep it hidden while a buzzer round is on.
const BUZZER_PHASES = new Set(["tiebreak", "bonus", "tiebreakReveal", "bonusReveal"]);
function buzzerOn() { try { const st = ctx && ctx.getState(); return !!(st && BUZZER_PHASES.has(st.phase)); } catch { return false; } }
function hideBanditHintInBuzzer() {
  const on = buzzerOn();
  document.body.classList.toggle("aoaBuzzerOn", on);
  if (on) { const pill = $("banditHint"); if (pill) pill.classList.remove("on"); }
}
function nudgeBandit() {
  if (buzzerOn()) return;
  if (lsGet(HINT_KEY, false) === true) return;
  lsSet(HINT_KEY, true);
  let pill = $("banditHint");
  if (!pill) { pill = document.createElement("div"); pill.id = "banditHint"; pill.className = "hintpill bandithint"; pill.setAttribute("role", "status"); document.body.appendChild(pill); }
  pill.textContent = "🎰 Bonus spins banked! Spin now, save them up, or spin on the way out";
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
    + '<div class="bandithead"><b class="neon-amber" id="banditTitle">🎰 BONUS BANDIT</b><span class="bonuspill" id="banditWallet"><b>🪙 0</b></span><button type="button" class="iconbtn" id="banditClose" aria-label="Close Bonus Bandit">✕</button></div>'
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
  session = Object.assign({ mode: "banked", used: 0, won: 0, prizes: [], spinning: false, testSpins: 3 }, opts);
  const S = B.load();
  paintReels(S.reels, S.bonusReel);
  $("banditTitle").textContent = "🎰 " + (session.title || "BONUS BANDIT");
  $("banditResult").textContent = "Tap SPIN to pull the lever!";
  $("banditResult").classList.remove("win");
  $("banditPop").classList.remove("hidden");
  document.body.classList.add("bandit-open");
  paintPopup();
}

function spinsLeft() {
  if (!session) return 0;
  return session.mode === "test" ? Math.max(0, session.testSpins - session.used) : bankedSpins();
}

function paintPopup() {
  if (!session) return;
  const left = spinsLeft();
  $("banditSub").textContent = session.mode === "test" ? "Owner test · " + spinsWord(left) + " left (not taken from your bank)" : "🎰 " + spinsWord(left) + " banked for you";
  $("banditWallet").querySelector("b").textContent = pillText();
  $("banditWon").innerHTML = session.used ? "You won <b>+" + fmt(session.won) + " Acid Tokens</b> this visit" + (session.prizes.length ? "<br>" + esc(session.prizes.join(" · ")) : "") : "";
  const spin = $("banditSpin");
  spin.disabled = session.spinning || left <= 0;
  spin.textContent = left > 0 ? "🎰 SPIN (" + left + " left)" : "✓ NO BANKED SPINS LEFT";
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
  if (k === "twogifts") return "🎁 Two gifts! +1 bonus pull banked";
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
  if (!session || session.spinning || spinsLeft() <= 0) return;
  session.spinning = true;
  paintPopup();
  const reels = document.querySelectorAll("#banditReels .reel");
  const reduce = document.body.classList.contains("reduce");
  reels.forEach(r => r.classList.add("spin"));
  // Banked spin: take 1 from the bank, add the pull to the shared wallet, then let the core engine spend it.
  if (session.mode !== "test") setBanked(bankedSpins() - 1);
  const S = B.load(); S.pulls = (S.pulls || 0) + 1; B.save(S);
  const res = B.pull();
  const settle = () => {
    reels.forEach(r => r.classList.remove("spin"));
    if (!res.ok) {
      if (session.mode !== "test") setBanked(bankedSpins() + 1);
      $("banditResult").textContent = "Spin unavailable — try again"; session.spinning = false; paintPopup(); return;
    }
    paintReels(res.reels, res.bonus);
    session.used++;
    session.won += res.chips || 0;
    const pl = prizeLabel(res); if (pl) session.prizes.push(pl);
    $("banditResult").textContent = resultText(res);
    $("banditResult").classList.toggle("win", (res.chips || 0) > 0 || !!pl);
    if (session.mode !== "test") {
      const prev = lsGet(SESSION_WON_KEY, null) || { spins: 0, tokens: 0 };
      lsSet(SESSION_WON_KEY, { spins: prev.spins + 1, tokens: prev.tokens + (res.chips || 0) });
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
  pendingLeave = null;
  paintPills();
  renderPodiumBonus();
}

// ---------- Owner PIN (4444) bandit dials ----------
function isOwnerPhone() { return lsGet(OWNER_PHONE_KEY, false) === true; }
const seg = (id, vals, label = v => v) => '<span class="seg" id="' + id + '">' + vals.map(n => '<button type="button" data-v="' + n + '">' + label(n) + "</button>").join("") + "</span>";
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
    + '<div class="row"><label>Bonus Bandit</label>' + seg("boEnabled", [1, 0], v => v ? "ON" : "OFF") + "</div>"
    + '<div class="row stack"><label>🥇 1st place spins</label>' + seg("boWinnerSpins", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) + "</div>"
    + '<div class="row"><label>🥈 2nd place spins</label>' + seg("boSecondSpins", [0, 1, 2, 3, 4, 5]) + "</div>"
    + '<div class="row"><label>🥉 3rd place spins</label>' + seg("boThirdSpins", [0, 1, 2, 3, 4, 5]) + "</div>"
    + '<div class="row"><label>🍀 Lucky Seat (outside top 3)</label>' + seg("boLucky", [1, 0], v => v ? "ON" : "OFF") + "</div>"
    + '<div class="row"><label>Lucky Seat spins</label>' + seg("boLuckySpins", [1, 2, 3]) + "</div>"
    + '<div class="row"><label>Bandit payout preset</label><span class="seg presets" id="boPreset"><button type="button" data-v="sweet">Pub Sweet Spot</button><button type="button" data-v="original">Original / Generous</button><button type="button" data-v="tight">Tight</button></span></div>'
    + '<div class="row"><button type="button" class="btn amber wide" id="boTest">🎰 Test Bonus Bandit</button></div>'
    + '<p class="note">Podium spins are banked for each player. Fun Acid Tokens only · no cash value · no cash-out · pay door OFF.</p>'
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
  const bind = (id, key, num = true) => $(id).querySelectorAll("button").forEach(b => b.onclick = () => set({ [key]: num ? Number(b.dataset.v) : b.dataset.v === "1" }));
  bind("boEnabled", "banditEnabled", false);
  bind("boLucky", "luckySeatEnabled", false);
  bind("boWinnerSpins", "bonusSpins");
  bind("boSecondSpins", "secondSpins");
  bind("boThirdSpins", "thirdSpins");
  bind("boLuckySpins", "luckySpins");
  $("boPreset").querySelectorAll("button").forEach(b => b.onclick = () => {
    if (B) B.applyPreset(b.dataset.v);          // this phone's shared bandit dials
    set({ banditPreset: b.dataset.v });          // room-wide, so every phone uses the same preset
    paintOwner();
  });
  $("boTest").onclick = () => {
    $("settings").classList.add("hidden");
    openBandit({ mode: "test", testSpins: 3, title: "BONUS BANDIT TEST" });
  };
  $("gear") && $("gear").addEventListener("click", paintOwner);
}
function paintOwner() {
  if (!$("banditOwner")) return;
  const unlocked = ownerUnlocked || isOwnerPhone();
  $("boPanel").classList.toggle("hidden", !unlocked);
  $("boPinRow").classList.toggle("hidden", unlocked);
  const st = ctx && ctx.getState();
  const s = Object.assign({ banditEnabled: true, bonusSpins: 5, secondSpins: 3, thirdSpins: 2, luckySeatEnabled: true, luckySpins: 1, banditPreset: "sweet" }, (st && st.settings) || {});
  const mark = (id, v) => $(id).querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === String(v)));
  mark("boEnabled", s.banditEnabled ? 1 : 0);
  mark("boLucky", s.luckySeatEnabled ? 1 : 0);
  mark("boWinnerSpins", s.bonusSpins);
  mark("boSecondSpins", s.secondSpins);
  mark("boThirdSpins", s.thirdSpins);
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
function makePill(id, cls, parent, before) {
  const pill = document.createElement("button");
  pill.type = "button";
  pill.id = id; pill.className = "acidpill " + cls + " hidden";
  pill.innerHTML = "Fun Chips <b>🪙 0</b>";
  pill.onclick = () => { if (bankedSpins() > 0) openBandit({ mode: "banked", title: "BONUS BANDIT" }); };
  if (before) parent.insertBefore(pill, before); else parent.appendChild(pill);
  return pill;
}
function makeBankedBtn(id, parent, before) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = id; btn.className = "btn amber wide bankedopen hidden";
  btn.onclick = () => openBandit({ mode: "banked", title: "BONUS BANDIT" });
  if (before) parent.insertBefore(btn, before); else parent.appendChild(btn);
  return btn;
}
export function initQuizBandit(c) {
  ctx = c;
  // No header pill: on 375-390px phones the top bar is already full (brand, PLAY/STATS, sound, settings).
  const wait = $("wait");
  if (wait && !$("walletPillLobby")) {
    makePill("walletPillLobby", "lobbypill", wait);
    makeBankedBtn("bankedLobbyBtn", wait);
  }
  const sum = $("statsSummary");
  if (sum && !$("walletPillStats")) {
    makePill("walletPillStats", "statspill", sum.parentElement, sum);
    makeBankedBtn("bankedStatsBtn", sum.parentElement, sum);
  }
  const pw = $("pw");
  if (pw && !$("bonusBox")) {
    const box = document.createElement("div");
    box.id = "bonusBox"; box.className = "bonusbox hidden";
    const again = $("againBtn");
    pw.insertBefore(box, again || null);
  }
  for (const id of ["againBtn", "statsLobby"]) {
    const el = $(id);
    if (el && el.onclick) el.onclick = interceptLeave(el.onclick);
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
  hideBanditHintInBuzzer();
  bankIfDue();
  paintPills();
  renderPodiumBonus();
  if ($("banditOwner")) paintOwner();
}
export function onQuizJoined(name) { ensureWallet(name); }
export function onOwnerUnlocked() { ownerUnlocked = true; paintOwner(); }
