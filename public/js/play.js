import { mountQuizDialControls } from "./aoaQuizDials.js?v=qd1";

// Device memory for question repeats (JS47): a random id kept on this phone/TV.
function aoaDeviceId() {
  try { let id = localStorage.getItem("npq.deviceId"); if (!id || !/^[a-zA-Z0-9_-]{6,64}$/.test(id)) { id = "d" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36); localStorage.setItem("npq.deviceId", id); } return id; } catch { return undefined; }
}
import { mountHud } from "./hudOverhaul.js?v=hud1";
import { mountLandlordAddons, ensureBreakPhone, paintBreakClock, buzzerIconSVG } from "./landlordAddons.js?v=ll1";
import { wirePubBots, makeBanterLayer } from "./pubBots.js";
// Neon Pub Quiz — phone player screen (join, solo, answer, buzzer tie-breaker, winner). Credit: JS47.
import * as A from "./audio.js?v=fg3";
import { applyQaFx, mountFxSetting, mountAnswerStyleSetting, createTumbler, getAnswerStyle } from "./qaFx.js?v=fg6";
import { celebrateChampion, stopWinLights, mountWinLightsToggle } from "./winLights.js?v=fg2";
import { createPubAtmosphere, mountPlayerSettings, mountOwnerDials, MANU_TOAST } from "./pubAtmosphere.js?v=hap1";
import { $, connect, avatarHTML, esc, wireChrome, toast, answersHTML, paintAnswers, remaining, lsGet, lsSet, walletProfile } from "./common.js";
import { artSVG, iconSVG, pinsSVG } from "./art.js";
import { initQuizBandit, onQuizRender, onQuizJoined, onOwnerUnlocked } from "./quiz-bandit.js";
import { mountSelfieControls, createWinnerRevealPainter, validSelfie } from "./finale.js?v=fin1";
import { phoneBuzzer, bindHelpers as bzBind, bindRemaining as bzRem, buzzerClock } from "./aoaBuzzerRound.js?v=bz1";
bzBind({ answersHTML, paintAnswers }); bzRem(remaining);
const winnerPainter = createWinnerRevealPainter({ root: "pf", canvas: "pfCanvas", caption: "pfCaption", kicker: "pfKicker", win: "pfWin", name: "pfName", score: "pfScore", confetti: "pfConfetti" });

// ---- Short haptic "spring knock" (Gavin, 26 Dec 2026): crisp physical knock on answer taps / big action buttons.
// iPhone: iOS 17.4+ Taptic Engine via the hidden <input type="checkbox" switch> label click (needs the tap gesture).
// Android: navigator.vibrate(45). Always guarded so unsupported browsers never throw.
const hapLog = [];
function hapNote(kind) { hapLog.push({ at: Math.round(performance.now()), kind }); if (hapLog.length > 40) hapLog.shift(); }
let hapLast = 0;
// Gavin (26 Dec 2026): the spring knock turns down / off with the sound — skip it when sound is muted
// or the Sound volume dial is below halfway (under 50%).
export function springAllowed() {
  try { // Silent at or below halfway (27 Dec 2026): strictly above 50%.
  return !A.sound.muted && Number(A.sound.master) > 0.5; } catch { return true; }
}
export function springKnock() {
  if (!springAllowed()) { hapNote("skipped-quiet"); return; }
  const n = performance.now();
  if (n - hapLast < 60) return; // one knock per tap
  hapLast = n;
  let vibrated = false;
  try { if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") vibrated = !!navigator.vibrate(45); } catch {}
  if (!vibrated) { try { const lbl = document.getElementById("hapLbl"); if (lbl) lbl.click(); } catch {} }
  hapNote(vibrated ? "knock+vibrate" : "knock");
}
// New question / "Lights Down" moment: short vibrate only (no gesture available for the iOS switch).
export function lightsDownKnock() {
  if (!springAllowed()) { hapNote("lightsdown-skipped-quiet"); return; }
  try { if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(45); } catch {}
  hapNote("lightsdown");
}
if (typeof window !== "undefined") window.__npqHaptics = { hapLog, springKnock, lightsDownKnock, springAllowed };
const HAPTIC_SEL = ".ans, .btn, .ocard, #buzzBtn, .iconbtn, .wlbtn, .seg button, .viewtabs button";
document.addEventListener("pointerdown", (e) => {
  const b = e.target && e.target.closest ? e.target.closest(HAPTIC_SEL) : null;
  if (b && !b.disabled) springKnock();
}, true);
// keyboard / assistive activation of an answer (no pointerdown)
document.addEventListener("click", (e) => {
  if (e.detail !== 0) return;
  const b = e.target && e.target.closest ? e.target.closest(HAPTIC_SEL) : null;
  if (b && !b.disabled) springKnock();
}, true);

const PIN_COLS = ["#ff3fd1", "#2df3ff", "#ffc23d", "#7dff6b", "#ff8a3d", "#b388ff", "#ff5a6e", "#ffffff"];
function photoPinsHTML(pins) {
  const me = you && you.pid;
  return (pins || []).map((p, i) => {
    const col = p.closest ? "#7dff6b" : PIN_COLS[i % PIN_COLS.length];
    const mine = !!(me && p.pid === me);
    return (mine ? '<span class="photopin mine" style="left:' + p.x + '%;top:' + p.y + '%"></span>' : "") +
      '<span class="photopin' + (p.closest ? " closest" : "") + (mine ? " you" : "") + '" style="left:' + p.x + '%;top:' + p.y + '%;--pin:' + col + '"></span>';
  }).join("");
}
function photoSceneHTML(q, reveal, pins) {
  const guess = q.guessImg || "";
  const rev = q.revealImg || guess;
  const ring = reveal && q.ball ? '<span class="ballring" style="left:' + q.ball.x + '%;top:' + q.ball.y + '%"><b class="balltag' + (q.ball.y < 22 ? " below" : "") + '">⚽ BALL</b></span>' : "";
  return '<img class="shot guess" src="' + guess + '" alt="">' +
    '<img class="shot revealshot' + (reveal ? " on" : "") + '" src="' + rev + '" alt="">' +
    (reveal ? photoPinsHTML(pins) : "") + ring;
}


wireChrome();
mountWinLightsToggle(document.getElementById("settings"));
const params = new URLSearchParams(location.search);
let room = (params.get("room") || "").toUpperCase();
const soloWanted = params.get("solo") === "1";
let st = null, you = null, offset = 0, pid = null, lastPhase = "", lastTickSec = null, joined = false;
let avatar = lsGet("npq.avatar", null), selfie = null, soloCount = 20, hpin = "";
let selfieCtl = null;
const USED_KEY = "npq.usedQuestionIds";

const sock = connect(onMsg, () => {
  // reconnect: rejoin with saved pid
  if (joined && room && pid) sock.send(Object.assign({ t: "join", room, pid, name: $("nameIn").value, avatar: myAvatar(), selfie: mySelfie() }, ownerBits(), { deviceId: aoaDeviceId() }));
});

// ---------- join screen ----------
const wp = walletProfile();
const savedName = lsGet("npq.name", "");
$("nameIn").value = savedName || wp.name || "";
// Saved player name is reused silently (no wallet wording on screen).
if (wp.selfie) selfie = wp.selfie;
if (room) { $("codeIn").value = room; $("roomRow").classList.add("hidden"); }
if (soloWanted) $("roomRow").classList.add("hidden");

const CAST = ["old_bo", "karen", "kim", "prichard", "tinfoil_terry", "itch", "doris", "big_trev", "nana_pat", "pier_pete", "seagull_sam"];
const FUN = ["🍺", "🎯", "🐸", "🦊", "🐙", "🎸"];
function drawAvatars() {
  const list = [];
  if (selfie) list.push({ id: "selfie", selfie });
  for (const c of CAST) list.push({ id: c, avatar: c });
  for (const f of FUN) list.push({ id: f, avatar: f });
  if (!avatar) avatar = selfie ? "selfie" : CAST[Math.floor(Math.random() * CAST.length)];
  $("avatarPick").innerHTML = list.map(a => '<button type="button" data-av="' + esc(a.id) + '" class="' + (a.id === avatar ? "on" : "") + '" aria-label="Avatar ' + esc(a.id) + '">' + avatarHTML(a.selfie ? { selfie: a.selfie } : { avatar: a.avatar }, 52) + "</button>").join("");
  $("avatarPick").querySelectorAll("button").forEach(b => b.onclick = () => { avatar = b.dataset.av; lsSet("npq.avatar", avatar); drawAvatars(); });
}
drawAvatars();
selfieCtl = mountSelfieControls({ sock, isJoined: () => joined, onChange: () => { if (avatar === "selfie" && !(selfieCtl && selfieCtl.get())) avatar = null; drawAvatars(); } });
if (!selfieCtl.get() && validSelfie(selfie)) selfieCtl.set(selfie);
document.querySelectorAll("#soloCount button").forEach(b => b.onclick = () => { soloCount = Number(b.dataset.qc); document.querySelectorAll("#soloCount button").forEach(x => x.classList.toggle("on", x === b)); });

function myAvatar() { return avatar === "selfie" ? null : avatar; }
// Optional quick selfie (join screen + Settings) — sent with the player profile, kept on this phone only.
function mySelfie() { const quick = selfieCtl && selfieCtl.get(); if (quick) return quick; return avatar === "selfie" ? selfie : null; }
function myName() { return $("nameIn").value.trim().slice(0, 16); }
const OWNER_KEY = "npq.owner.v1";
function isOwnerPhone() { return lsGet(OWNER_KEY, false) === true; }
function reservedPlain(name) { const t = String(name || "").trim().toLowerCase(); return t === "gav" || t === "gavin"; }
function ownerBits() { return isOwnerPhone() ? { owner: true, ownerPin: "4444" } : {}; }
function showReservedPrompt() {
  const msg = "Plain Gav / Gavin is reserved for the owner. Add something to it, like Gav B, Big Gav or Gavin 2.";
  $("joinErr").textContent = msg;
  $("nameHint").textContent = msg;
  $("nameHint").classList.remove("hidden");
  show("join");
}
$("ownerTap").onclick = () => { $("ownerPinRow").classList.toggle("hidden"); $("ownerPinIn").focus(); };
$("ownerPinGo").onclick = () => {
  if ($("ownerPinIn").value.trim() !== "4444") { $("joinErr").textContent = "Wrong owner PIN"; return; }
  lsSet(OWNER_KEY, true);
  if (!$("nameIn").value.trim() || reservedPlain($("nameIn").value)) $("nameIn").value = "Gav";
  $("ownerPinRow").classList.add("hidden");
  $("joinErr").textContent = "";
  $("nameHint").textContent = "This phone is set as Gav.";
  $("nameHint").classList.remove("hidden");
  $("ownerTap").textContent = "Gav's phone ✓";
};
if (isOwnerPhone()) $("ownerTap").textContent = "Gav's phone ✓";

const PROFILE_KEY = "npq.profile.v1";
let switching = false;
function savedProfile() {
  const prof = lsGet(PROFILE_KEY, null);
  if (prof && prof.name) return prof;
  const n = lsGet("npq.name", "");
  if (n) return { name: n, avatar: lsGet("npq.avatar", null) };
  if (wp.name) return { name: wp.name, avatar: null, wallet: true };
  return null;
}
function saveProfile() { lsSet(PROFILE_KEY, { name: myName(), avatar }); lsSet("npq.name", myName()); lsSet("npq.avatar", avatar); }
function doJoin() {
  const code = (room || $("codeIn").value).trim().toUpperCase();
  if (code.length !== 4) { $("joinErr").textContent = "Type the 4 letters shown on the TV"; show("join"); return; }
  room = code;
  pid = lsGet("npq.pid." + room, null);
  if (reservedPlain(myName()) && !isOwnerPhone()) { showReservedPrompt(); return; }
  sock.send(Object.assign({ t: "join", room, pid, name: myName(), avatar: myAvatar(), selfie: mySelfie() }, ownerBits(), { deviceId: aoaDeviceId() }));
}
$("joinBtn").onclick = () => {
  A.unlock();
  if (switching && joined) { // switching player mid-room: just rename
    saveProfile(); switching = false;
    if (reservedPlain(myName()) && !isOwnerPhone()) { showReservedPrompt(); return; }
    sock.send(Object.assign({ t: "rename", name: myName(), avatar: myAvatar() }, ownerBits()));
    $("joinBtn").textContent = "JOIN THE QUIZ";
    if (st) render();
    return;
  }
  saveProfile();
  doJoin();
};
$("switchBtn").onclick = () => { switching = true; $("joinBtn").textContent = "SAVE & BACK TO THE QUIZ"; show("join"); };
// Instant pickup: a phone that already has a saved quiz profile or Acid Wallet name goes straight into the room.
{
  const sp = savedProfile();
  if (sp && room && !soloWanted) {
    $("nameIn").value = sp.name;
    if (sp.avatar) { avatar = sp.avatar; drawAvatars(); }
    if (reservedPlain(sp.name) && !isOwnerPhone()) showReservedPrompt();
    else doJoin();
  } else if (sp && !$("nameIn").value) {
    $("nameIn").value = sp.name;
  }
}
$("codeIn").addEventListener("keydown", e => { if (e.key === "Enter") $("joinBtn").click(); });
function startSolo(bots) {
  A.unlock();
  lsSet("npq.name", myName());
  if (reservedPlain(myName()) && !isOwnerPhone()) { showReservedPrompt(); return; }
  sock.send(Object.assign({ t: "solo", name: myName(), avatar: myAvatar(), selfie: mySelfie(), questionCount: soloCount, bots, usedQuestionIds: lsGet(USED_KEY, []) }, ownerBits(), { deviceId: aoaDeviceId() }));
}
$("soloBtn").onclick = () => startSolo(0);
$("soloPubBtn").onclick = () => startSolo(9);

// ---------- messages ----------
function onMsg(m) {
  if (m.t === "joined") {
    joined = true; pid = m.pid; room = m.code;
    lsSet("npq.pid." + room, pid);
    onQuizJoined(myName() || (you && you.name) || "");
    history.replaceState(null, "", "/play?room=" + room + (m.solo ? "&solo=1" : ""));
    $("joinErr").textContent = "";
    return;
  }
  if (m.t === "error") {
    $("joinErr").textContent = m.msg;
    if (m.code === "reserved_name") { $("nameHint").textContent = m.msg; $("nameHint").classList.remove("hidden"); }
    if (!joined) show("join");
    return;
  }
  if (m.t === "pinNeeded" && m.for === "pubSettings") { playPub.pinBad(); return; }
  if (m.t === "pinNeeded") { toast("Enter the owner PIN for host dials"); return; }
  if (m.t === "pubSettingsSaved") { playPub.unlocked(); return; }
  if (m.t === "pinNeeded" && m.for === "pubSettings") { playPub.pinBad(); return; }
  if (m.t === "unlocked" || m.t === "settingsSaved") { onOwnerUnlocked(); $("hOwner").classList.remove("hidden"); return; }
  if (m.t === "askedReset") { lsSet(USED_KEY, []); toast("Asked questions reset"); return; }
  if (m.t === "freshStirDone") { toast(m.msg || "🔀 Fresh Stir — fresh mix ready"); return; }
  if (m.t === "you") { you = m;  if (st) render(); return; }
  if (m.t !== "state") return;
  offset = m.serverNow - Date.now();
  st = m;
  if (st.solo && Array.isArray(st.usedQuestionIds)) lsSet(USED_KEY, st.usedQuestionIds);
  render();
}

function show(id) { ["join", "wait", "pq", "pr", "pt", "pw", "pf", "breakPhone"].forEach(s => $(s).classList.toggle("hidden", s !== id)); if (id !== "pf") winnerPainter.stop(); }

function paintDeckBadge() {
  const el = $("waitDeck");
  const d = st && st.deck;
  const mode = d && d.mode === "weekly_set" ? "weekly_set" : "fresh_venue";
  if (el) {
    el.textContent = (mode === "weekly_set" ? "📅 This Week's Set" : "🔀 Fresh Venue Deck") + (d && d.week ? " · " + d.week : "");
    el.dataset.mode = mode;
    el.classList.toggle("hidden", !(joined && st));
  }
  document.querySelectorAll("[data-hdeck]").forEach(b => b.classList.toggle("on", b.dataset.hdeck === mode));
}

function paintVenuePill() {
  const pill = $("waitVenue"); if (!pill) return;
  const v = joined && st && typeof st.venueName === "string" ? st.venueName.trim() : "";
  pill.textContent = v ? "📍 " + v : "";
  pill.title = v;
  pill.classList.toggle("hidden", !v);
}

function render() {
  if (!joined || !st) return;
  paintVenuePill();
  paintDeckBadge();
  const ph = st.phase;
  if (ph === "lobby") {
    show("wait");
    $("waitAv").innerHTML = you ? avatarHTML(you, 110) : "";
    $("waitName").textContent = you ? you.name : "";
    $("waitInfo").textContent = "Room " + st.code + " · " + st.playerCount + " of " + st.maxPlayers + " players · " + st.settings.questionCount + " questions";
    $("soloStart").classList.toggle("hidden", !(you && you.isHost));
    $("waitHint").textContent = (you && you.isHost) ? "No TV needed — tap START GAME when you're ready!" : "You're in! The quiz starts soon";
  } else if (ph === "question") {
    show("pq"); renderQ();
  } else if (ph === "reveal") {
    show("pr"); renderReveal();
  } else if (ph.startsWith("tiebreak") || ph === "bonus" || ph === "bonusReveal") {
    show("pt"); renderTie();
  } else if (ph === "winner_reveal") {
    show("pf"); winnerPainter.paint(st, offset);
  } else if (ph === "finished" && st.brk) {
    show("breakPhone");
    paintBreakClock(document, st, offset);
    const be = document.querySelector("#breakPhone [data-break-end]"); if (be) be.classList.toggle("hidden", !(you && you.isHost));
  } else if (ph === "finished") {
    show("pw"); renderWinner();
  }
  if (ph !== lastPhase) { lastTickSec = null; onPhase(lastPhase, ph); }
  if (ph !== lastPhase && ph === "question" && joined) lightsDownKnock();
  lastPhase = ph;
  aoaBedFor(st);
  revealResultSound();
  $("hostTools").classList.toggle("hidden", !(you && you.isHost));
  if (st) { $("hAskedN").textContent = st.askedCount ?? 0; $("hBankN").textContent = st.bankSize ?? 30; $("hPause").textContent = st.paused ? "▶ Resume" : "⏸ Pause"; document.querySelectorAll("[data-hqc]").forEach(b => b.classList.toggle("on", Number(b.dataset.hqc) === st.settings.questionCount)); }
  if (st && st.settings.revealSeconds && $("hRev") && document.activeElement !== $("hRev")) { $("hRev").value = st.settings.revealSeconds; $("hRevV").textContent = st.settings.revealSeconds; }
  if (st && $("hPixWin")) $("hPixWin").checked = st.settings.pixelatedWinnerReveal !== false;
  if (st && $("hBuzzTie")) $("hBuzzTie").checked = st.settings.buzzerTieBreaker !== false;
  if (st && $("hBzAns")) { const v = st.settings.buzzerAnswerSeconds || 6; $("hBzAns").value = v; $("hBzAnsV").textContent = v; }
  if (st && $("hBzPen")) { const v = st.settings.buzzerWrongPenalty || 0; $("hBzPen").value = v; $("hBzPenV").textContent = v; }
  if (st) syncQuizDialsPhone(st.settings);
  syncPubPlay();
}

let qKey = "";
let draft = { key: "", pin: null, guess: null, guessTouched: false, order: [] };
const CHOICE = ["mcq", "tv_picture", "odd_one_out"];
function qtype() { return (st && st.q && st.q.type) || "mcq"; }

function choiceCardsHTML(q) {
  if (q.type !== "odd_one_out") return answersHTML(q);
  return q.options.map((o, i) => '<button class="ans ' + ["a", "b", "c", "d"][i] + '" data-i="' + i + '">' + (q.icons ? iconSVG(q.icons[i]) : "") + '<span class="txt">' + esc(o) + "</span></button>").join("");
}

function renderQ() {
  const q = st.q; if (!q) return;
  applyCategory($("pq"), q);
  const type = qtype();
  const key = q.index + ":" + q.text;
  if (key !== draft.key) draft = { key, pin: null, guess: q.start ?? 0, guessTouched: false, order: [] };
  $("pRound").textContent = (q.typeLabel && type !== "mcq" ? q.typeLabel : q.roundName).toUpperCase();
  $("pNum").textContent = "Q" + q.number + "/" + q.total;
  $("pScore").textContent = you ? you.score + " pts" : "";
  $("pText").textContent = q.text;
  const locked = !!(you && you.locked);
  const responded = !!(you && you.responded);
  const pic = $("picStage");
  const showPic = type === "tv_picture" && !!q.art;
  pic.classList.toggle("hidden", !showPic);
  $("pq").classList.toggle("haspic", showPic);
  if (showPic) {
    const pk = "p" + key + "|" + q.art;
    if (pic.dataset.key !== pk) { pic.innerHTML = artSVG(q.art); pic.dataset.key = pk; }
  }
  $("ballStage").classList.toggle("hidden", type !== "wheres_ball");
  $("guessBox").classList.toggle("hidden", type !== "closest_guess");
  $("orderBox").classList.toggle("hidden", type !== "put_in_order");
  const isChoice = CHOICE.includes(type);
  if (!isChoice && pTumbler) pTumbler.update({ active: false, answersEl: $("pAnswers") });
  $("pAnswers").classList.toggle("hidden", !isChoice);
  $("pAnswers").classList.toggle("oocards", type === "odd_one_out");
  $("lockBtn").classList.toggle("hidden", isChoice);

  if (isChoice) {
    if (key !== qKey) { $("pAnswers").innerHTML = choiceCardsHTML(q); qKey = key; bindAnswers($("pAnswers"), "answer"); }
    paintAnswers($("pAnswers"), q, { picked: locked ? you.choice : null });
    $("pAnswers").querySelectorAll(".ans").forEach(b => b.disabled = locked);
    syncTumblerQ(q, key, locked);
    applyQaFx({ screen: $("pq"), answers: $("pAnswers"), key: "q" + key, live: true, reveal: false, st, scope: "play", phone: true });
    $("pLock").textContent = locked ? "Locked in! Waiting for the others…" : (getAnswerStyle() === "tumbler" && q.type !== "odd_one_out" && Array.isArray(q.options) && q.options.length === 4) ? "Scroll ▲▼ or swipe — tap highlighted answer to ✓ tick" : (type === "tv_picture" ? (q.art ? "Look at the picture, then tap your answer" : "Look at the picture, then tap your answer") : type === "odd_one_out" ? "Tap the odd one out" : "Tap your answer — quicker correct answers score more");
    return;
  }
  if (you && you.response != null) {
    if (type === "wheres_ball" && (locked || !draft.pin) && typeof you.response === "object") draft.pin = you.response;
    if (type === "closest_guess" && (locked || !draft.guessTouched) && Number.isFinite(you.response)) { draft.guess = you.response; draft.guessTouched = true; }
    if (type === "put_in_order" && (locked || !draft.order.length) && Array.isArray(you.response)) draft.order = you.response.slice();
  }
  if (type === "wheres_ball") renderBall(q, key, locked);
  if (type === "closest_guess") renderGuess(q, key, locked);
  if (type === "put_in_order") renderOrder(q, key, locked);
  const lb = $("lockBtn");
  lb.disabled = locked || (type === "wheres_ball" && !draft.pin) || (type === "put_in_order" && draft.order.length < 4) || (type === "closest_guess" && !draft.guessTouched && !responded);
  lb.textContent = locked ? "✓ LOCKED IN" : "🔒 LOCK IN";
  $("pLock").textContent = locked ? "Locked in! Waiting for the others…"
    : type === "wheres_ball" ? (draft.pin ? "Tap or drag to move your pin, then LOCK IN" : "Tap or drag on the picture to where you think the ball is")
    : type === "closest_guess" ? "Slide or nudge to your guess, then LOCK IN"
    : "Tap the items in order 1 → 4 (" + draft.order.length + "/4)";
}


const CAT_BY_ROUND = { sport: "sport", music: "music", film: "film", science: "science", pub: "pub", gk: "gk", history: "history", dalton: "local", town: "local", wentworth: "local", legends: "local", rotherham_local_legends_30_sport: "local" };
function applyCategory(el, q) {
  const cat = q && CAT_BY_ROUND[q.round] ? CAT_BY_ROUND[q.round] : "gk";
  if (el) el.dataset.category = cat;
  document.body.dataset.category = cat;
}
function renderBall(q, key, locked) {
  const box = $("ballStage");
  if (box.dataset.key !== key) {
    box.classList.toggle("photo", !!q.guessImg);
    box.innerHTML = (q.guessImg ? photoSceneHTML(q, false, []) : artSVG(q.art)) + '<div class="mypin hidden"></div>';
    box.dataset.key = key;
  }
  const pin = box.querySelector(".mypin");
  if (ballDrag && ballDrag.box === box) { pin.classList.toggle("locked", locked); return; }
  pin.classList.toggle("hidden", !draft.pin);
  pin.classList.toggle("locked", locked);
  if (draft.pin) { pin.style.left = draft.pin.x + "%"; pin.style.top = draft.pin.y + "%"; }
  bindBallDrag(box);
  box.dataset.locked = locked || (you && you.locked) ? "1" : "";
}

// Smooth 60fps pin drag: pointer capture + rAF direct positioning, no DOM rebuilds, throttled draft sends.
let ballDrag = null; // { id, box, rect }
let ballRAF = 0, ballPending = null;
let ballLastSent = 0, ballSendTimer = 0;
const BALL_SEND_MS = 120;
function ballLocked(box) { return box.dataset.locked === "1" || !!(you && you.locked); }
function ballPoint(rect, e) {
  const x = Math.max(0, Math.min(100, (e.clientX - rect.left) / rect.width * 100));
  const y = Math.max(0, Math.min(100, (e.clientY - rect.top) / rect.height * 100));
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}
function paintBallPin() {
  ballRAF = 0;
  if (!ballPending) return;
  const { box, pt } = ballPending; ballPending = null;
  const pin = box.querySelector(".mypin"); if (!pin) return;
  pin.classList.remove("hidden");
  pin.style.left = pt.x + "%";
  pin.style.top = pt.y + "%";
}
function queueBallPin(box, pt) {
  draft.pin = pt;
  ballPending = { box, pt };
  if (!ballRAF) ballRAF = requestAnimationFrame(paintBallPin);
}
function sendBallDraft(final) {
  clearTimeout(ballSendTimer); ballSendTimer = 0;
  if (!draft.pin) return;
  ballLastSent = performance.now();
  sock.send({ t: "answer", x: draft.pin.x, y: draft.pin.y, lock: false });
  if (final) {
    const lb = $("lockBtn");
    if (lb && !(you && you.locked)) { lb.disabled = false; }
    $("pLock").textContent = "Tap or drag to move your pin, then LOCK IN";
  }
}
function scheduleBallDraft() {
  const wait = BALL_SEND_MS - (performance.now() - ballLastSent);
  if (wait <= 0) sendBallDraft(false);
  else if (!ballSendTimer) ballSendTimer = setTimeout(() => { ballSendTimer = 0; sendBallDraft(false); }, wait);
}
function endBallDrag(e, cancelled) {
  if (!ballDrag || (e && e.pointerId !== ballDrag.id)) return;
  const { box } = ballDrag;
  ballDrag = null;
  box.classList.remove("dragging");
  try { if (e && box.hasPointerCapture && box.hasPointerCapture(e.pointerId)) box.releasePointerCapture(e.pointerId); } catch {}
  if (ballRAF) { cancelAnimationFrame(ballRAF); paintBallPin(); }
  if (!cancelled) sendBallDraft(true); else { clearTimeout(ballSendTimer); ballSendTimer = 0; }
}
function bindBallDrag(box) {
  if (box.dataset.dragBound) return;
  box.dataset.dragBound = "1";
  box.addEventListener("pointerdown", (e) => {
    if (ballLocked(box) || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    try { box.setPointerCapture(e.pointerId); } catch {}
    ballDrag = { id: e.pointerId, box, rect: box.getBoundingClientRect() };
    box.classList.add("dragging");
    A.unlock();
    queueBallPin(box, ballPoint(ballDrag.rect, e));
    scheduleBallDraft();
  });
  box.addEventListener("pointermove", (e) => {
    if (!ballDrag || e.pointerId !== ballDrag.id) return;
    if (ballLocked(box)) { endBallDrag(e, true); return; }
    e.preventDefault();
    // coalesced events: use the latest sample only, paint once per frame
    const list = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
    const last = list && list.length ? list[list.length - 1] : e;
    queueBallPin(box, ballPoint(ballDrag.rect, last));
    scheduleBallDraft();
  });
  box.addEventListener("pointerup", (e) => endBallDrag(e, false));
  box.addEventListener("pointercancel", (e) => endBallDrag(e, true));
  box.addEventListener("lostpointercapture", (e) => endBallDrag(e, false));
  box.addEventListener("dragstart", (e) => e.preventDefault());
  box.addEventListener("contextmenu", (e) => e.preventDefault());
}

let guessDragging = false;
let guessLastSent = 0, guessSendTimer = 0;
const GUESS_SEND_MS = 120;
function guessStep() { return (st && st.q && st.q.step) || 1; }
function paintGuess(q) {
  const sl = $("guessSlider");
  const v = draft.guess ?? Number(sl.value);
  if (!guessDragging && Number(sl.value) !== v) sl.value = v;
  $("guessVal").innerHTML = esc(v) + (q && q.unit ? "<small>" + esc(q.unit) + "</small>" : "");
  $("guessVal").style.opacity = draft.guessTouched || (you && you.locked) ? "1" : ".55";
  sl.style.setProperty("--fill", ((v - Number(sl.min)) / Math.max(1, Number(sl.max) - Number(sl.min)) * 100) + "%");
}
function sendGuessDraft(lock = false) {
  clearTimeout(guessSendTimer); guessSendTimer = 0;
  guessLastSent = performance.now();
  sock.send({ t: "answer", value: draft.guess, lock });
}
function scheduleGuessDraft() {
  const wait = GUESS_SEND_MS - (performance.now() - guessLastSent);
  if (wait <= 0) sendGuessDraft(false);
  else if (!guessSendTimer) guessSendTimer = setTimeout(() => { guessSendTimer = 0; sendGuessDraft(false); }, wait);
}
function renderGuess(q, key, locked) {
  const sl = $("guessSlider");
  if (sl.dataset.key !== key) {
    sl.min = q.min; sl.max = q.max; sl.step = q.step || 1; sl.dataset.key = key;
    $("guessMin").textContent = q.min + (q.unit ? " " + q.unit : "");
    $("guessMax").textContent = q.max + (q.unit ? " " + q.unit : "");
  }
  // Never fight the finger: while sliding, incoming state ticks leave the thumb alone.
  if (!(guessDragging && !locked)) {
    sl.disabled = locked;
    $("guessMinus").disabled = locked; $("guessPlus").disabled = locked;
    paintGuess(q);
  }
  if (locked) sl.disabled = true;
}
function setGuess(v, { send = true, final = false } = {}) {
  const q = st && st.q; if (!q || (you && you.locked)) return;
  const step = q.step || 1;
  let n = Math.round(Number(v));
  if (step !== 1) n = q.min + Math.round((n - q.min) / step) * step;
  draft.guess = Math.max(q.min, Math.min(q.max, n));
  draft.guessTouched = true;
  paintGuess(q);
  const lb = $("lockBtn"); if (lb) lb.disabled = false;
  if (final) sendGuessDraft(false); else if (send) scheduleGuessDraft();
}
{
  const sl = $("guessSlider");
  sl.addEventListener("pointerdown", () => { guessDragging = true; A.unlock(); });
  const release = () => { if (!guessDragging) return; guessDragging = false; if (draft.guessTouched && !(you && you.locked)) sendGuessDraft(false); };
  sl.addEventListener("pointerup", release);
  sl.addEventListener("pointercancel", release);
  sl.addEventListener("change", () => { guessDragging = false; if (draft.guessTouched && !(you && you.locked)) sendGuessDraft(false); });
  sl.addEventListener("input", () => setGuess(Number(sl.value)));
  sl.addEventListener("keydown", () => { A.unlock(); });
}
// Fine-nudge buttons: tap = 1 step, hold = repeat (accelerates gently).
function bindNudge(btn, dir) {
  let holdT = 0, repT = 0, held = false, count = 0;
  const stop = () => {
    clearTimeout(holdT); clearInterval(repT); holdT = repT = 0;
    if (held && draft.guessTouched && !(you && you.locked)) sendGuessDraft(false);
    held = false;
  };
  btn.addEventListener("pointerdown", (e) => {
    if (btn.disabled || (you && you.locked)) return;
    e.preventDefault();
    try { btn.setPointerCapture(e.pointerId); } catch {}
    A.unlock();
    held = true; count = 0;
    setGuess((draft.guess ?? 0) + dir * guessStep(), { send: false });
    holdT = setTimeout(() => {
      repT = setInterval(() => {
        count++;
        const mult = count > 30 ? 10 : count > 14 ? 5 : 1;
        setGuess((draft.guess ?? 0) + dir * guessStep() * mult, { send: true });
      }, 90);
    }, 380);
  });
  btn.addEventListener("pointerup", stop);
  btn.addEventListener("pointercancel", stop);
  btn.addEventListener("lostpointercapture", stop);
  btn.addEventListener("contextmenu", e => e.preventDefault());
  // keyboard / assistive activation
  btn.addEventListener("click", (e) => { if (e.detail === 0) { A.unlock(); setGuess((draft.guess ?? 0) + dir * guessStep(), { final: true }); } });
}
bindNudge($("guessMinus"), -1);
bindNudge($("guessPlus"), 1);

let orderSig = "";
function renderOrder(q, key, locked) {
  $("orderLabel").textContent = q.orderLabel || "";
  const box = $("orderCards");
  const sig = key + "|" + draft.order.join(",") + "|" + (locked ? 1 : 0);
  if (sig !== orderSig) {
    orderSig = sig;
    box.innerHTML = q.items.map((it, i) => {
      const pos = draft.order.indexOf(i);
      return '<button type="button" class="ocard' + (pos >= 0 ? " picked" : "") + '" data-i="' + i + '"' + (locked ? " disabled" : "") + '><span class="num">' + (pos >= 0 ? pos + 1 : "") + '</span><span>' + esc(it) + "</span></button>";
    }).join("");
    box.querySelectorAll(".ocard").forEach(b => b.onclick = () => {
      if (locked || (you && you.locked)) return;
      const i = Number(b.dataset.i);
      const at = draft.order.indexOf(i);
      if (at >= 0) draft.order.splice(at, 1); else if (draft.order.length < 4) draft.order.push(i);
      A.unlock();
      sock.send({ t: "answer", order: draft.order, lock: false });
      renderQ();
    });
  }
  $("orderClear").disabled = locked || !draft.order.length;
}
$("orderClear").onclick = () => { if (you && you.locked) return; draft.order = []; sock.send({ t: "answer", order: [], lock: false }); renderQ(); };
$("lockBtn").onclick = () => {
  const type = qtype();
  A.unlock(); A.lockIn();
  if (type === "wheres_ball" && draft.pin) { clearTimeout(ballSendTimer); ballSendTimer = 0; sock.send({ t: "answer", x: draft.pin.x, y: draft.pin.y, lock: true }); }
  if (type === "closest_guess") { clearTimeout(guessSendTimer); guessSendTimer = 0; draft.guessTouched = true; sock.send({ t: "answer", value: draft.guess, lock: true }); }
  if (type === "put_in_order" && draft.order.length === 4) sock.send({ t: "answer", order: draft.order, lock: true });
};
function bindAnswers(box, type) {
  box.querySelectorAll(".ans").forEach(b => b.onclick = () => submitAnswer(type, Number(b.dataset.i)));
}
// One answer submission path for the 4 buttons and the Safe Tumbler centre-slot ✓ tick.
function submitAnswer(type, choice) { A.unlock(); A.lockIn(); sock.send({ t: type, choice }); }

let pTumbler = null, tTumbler = null;
function ensureTumblers() {
  if (!pTumbler) pTumbler = createTumbler({ after: $("pAnswers"), id: "pTumbler", knock: springKnock, onSubmit: submitAnswer });
  if (!tTumbler) tTumbler = createTumbler({ after: $("tAnswers"), id: "tTumbler", knock: springKnock, onSubmit: submitAnswer });
}
function syncTumblerQ(q, key, locked) {
  ensureTumblers();
  const usable = q.type !== "odd_one_out" && Array.isArray(q.options) && q.options.length === 4;
  pTumbler.update({ active: usable, answersEl: $("pAnswers"), q, key: "q" + key, locked, picked: locked && you ? you.choice : null, type: "answer" });
}
mountFxSetting(document.getElementById("settings"));
mountAnswerStyleSetting(document.getElementById("settings"), () => { qKey = ""; tKey = ""; if (st && joined) render(); });

function lbHTML(board, mePid, limit = 10) {
  const top = board.slice(0, limit);
  let rows = top.map(p => row(p, mePid));
  const me = board.find(p => p.pid === mePid);
  if (me && !top.includes(me)) rows.push('<li class="gap" style="justify-content:center;opacity:.6">⋯</li>' + row(me, mePid));
  return rows.join("");
}
function row(p, mePid) { return '<li class="' + (p.pid === mePid ? "me " : "") + "r" + p.rank + '"><span class="rk">' + p.rank + "</span>" + avatarHTML(p, 30) + '<span class="nm">' + esc(p.name) + (p.pid === mePid ? " (you)" : "") + '</span><span class="sc">' + p.score + "</span></li>"; }

function answerLine(q) {
  const type = q.type || "mcq";
  if (type === "wheres_ball") return "The real ball is back in — closest pin wins!";
  if (type === "closest_guess") return "Answer: " + q.answer + (q.unit ? " " + q.unit : "");
  if (type === "put_in_order") return "Correct order (" + q.orderLabel + "): " + (q.correctItems || []).map((x, i) => (i + 1) + ". " + x).join("  ");
  return "Answer: " + ["A", "B", "C", "D"][q.answer] + " · " + q.options[q.answer] + (q.why ? " — " + q.why : "");
}
// Reveal pins: every pin from the server, plus this phone's own pin if the server list missed it.
function revealPins(q) {
  const pins = (q.pins || []).slice();
  const me = you && you.pid;
  if (me && !pins.some(p => p.pid === me)) {
    const v = you && you.last && you.last.value && typeof you.last.value === "object" ? you.last.value
      : you && you.response && typeof you.response === "object" ? you.response : draft.pin;
    if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) pins.push({ pid: me, name: you.name, x: v.x, y: v.y, dist: you.last && you.last.dist, points: you.last && you.last.points, closest: !!(you.last && you.last.closest) });
  }
  return pins;
}
function ballReadoutHTML(q, pins, last) {
  const me = you && you.pid;
  const mine = pins.find(p => p.pid === me);
  let you_ = "";
  if (mine) {
    const d = last && last.dist != null ? last.dist : mine.dist;
    const pts = last ? last.points || 0 : mine.points || 0;
    you_ = '<span class="br-you"><i class="sw you"></i>Your pin' + (d != null ? " was " + esc(d) + " away" : "") + " · +" + esc(pts) + "</span>";
  } else you_ = '<span class="br-you"><i class="sw you"></i>You did not drop a pin</span>';
  return '<div class="ballreadout"><span class="br-ball"><i class="sw ball"></i>The ball was here!</span>' + you_ + "</div>";
}
function renderReveal() {
  const q = st.q; if (!q) return;
  applyCategory($("pr"), q);
  const type = q.type || "mcq";
  const last = you && you.last;
  const v = $("rVerdict");
  const pts = last ? last.points || 0 : 0;
  const special = !CHOICE.includes(type);
  const answeredIt = !!(last && (last.choice != null || last.value != null));
  const streakN = last && last.correct ? (you && you.streak) || 0 : 0;
  const streakBadge = streakN >= 2 ? '<span class="vstreak">🔥 ' + streakN + ' IN A ROW</span>' : "";
  if (last && (last.correct || pts > 0)) {
    const word = last.correct ? (special && last.closest && !last.exact && type !== "put_in_order" ? "CLOSEST!" : "RIGHT!") : "POINTS!";
    v.innerHTML = '<span class="vmain"><span class="vicon">✓</span> ' + word + ' <span class="vpts">+' + pts + "</span></span>" + streakBadge;
    v.className = "verdict ok";
  } else if (answeredIt) {
    v.innerHTML = '<span class="vmain"><span class="vicon">✗</span> WRONG!</span>';
    v.className = "verdict no";
  } else {
    v.innerHTML = '<span class="vmain"><span class="vicon">⏱</span> TIME\'S UP!</span>';
    v.className = "verdict no timeout";
  }
  let extra = "";

  if (last && type === "closest_guess" && last.value != null) extra = "  (your guess: " + last.value + ")";
  if (last && type === "put_in_order" && last.hits != null) extra = "  (" + last.hits + " of 4 in the right place)";
  const bonus = last && last.correct && last.speed ? "<span class=\"rbonus\">Speed bonus +" + last.speed + (last.streakBonus ? " · streak +" + last.streakBonus : "") + "</span>" : "";
  const rc = $("rChoices");
  if (CHOICE.includes(type) && Array.isArray(q.options) && Number.isInteger(q.answer)) {
    const L = ["A", "B", "C", "D"];
    const pick = last && Number.isInteger(last.choice) ? last.choice : null;
    $("rAnswer").innerHTML = '<span class="rcall-lbl">Correct Answer:</span> <span class="rcall-ans"><b>' + L[q.answer] + "</b> — " + esc(q.options[q.answer]) + "</span>"
      + (pick != null && pick !== q.answer ? '<span class="rcall-pick">Your pick: <b>' + L[pick] + "</b> — " + esc(q.options[pick]) + "</span>" : "")
      + (q.why ? '<span class="rcall-why">' + esc(q.why) + "</span>" : "") + bonus;
    $("rAnswer").className = "note center rcallout";
    if (type === "odd_one_out" && q.icons) {
      rc.classList.add("hidden");
    } else {
      rc.classList.remove("hidden");
      const k = "rc" + q.index + "|" + pick + "|" + q.answer;
      if (rc.dataset.key !== k) {
        rc.innerHTML = q.options.map((o, i) => {
          const isRight = i === q.answer, isWrongPick = pick === i && !isRight;
          const cls = isRight ? "right" : isWrongPick ? "wrongpick" : "dim";
          const badge = isRight ? '<span class="rbadge ok">✓ CORRECT</span>' : isWrongPick ? '<span class="rbadge no">✗ YOUR PICK</span>' : "";
          return '<div class="ans ' + ["a", "b", "c", "d"][i] + " " + cls + '"><span class="ltr">' + L[i] + '</span><span class="txt">' + esc(o) + "</span>" + badge + "</div>";
        }).join("");
        rc.dataset.key = k;
      }
    }
  } else {
    rc.classList.add("hidden");
    const line = answerLine(q) + extra;
    $("rAnswer").innerHTML = '<span class="rcall-lbl">' + (type === "wheres_ball" ? "" : "Correct Answer:") + "</span> <span class=\"rcall-ans\">" + esc(type === "wheres_ball" ? line : line.replace(/^Answer:\s*/, "").replace(/^Correct order/, "Order")) + "</span>" + bonus;
    $("rAnswer").className = "note center rcallout";
  }
  const nug = $("rNugget");
  const nuggetText = (q && (q.nugget || q.fact)) ? String(q.nugget || q.fact).trim() : "";
  if (nug) {
    nug.classList.toggle("hidden", !nuggetText);
    nug.textContent = nuggetText ? "Did you know? " + nuggetText : "";
  }
  const rx = $("rExtra");
  if (type === "wheres_ball") {
    rx.classList.remove("hidden");
    const k = "r" + q.index;
    if (rx.dataset.key !== k) {
      rx.classList.toggle("photo", !!q.guessImg);
      const pins = revealPins(q);
      rx.innerHTML = (q.guessImg
        ? '<div class="scenebox photo revealed">' + photoSceneHTML(q, true, pins) + "</div>"
        : artSVG(q.art, { ball: q.ball, ballKind: q.ballKind, pins: pinsSVG(pins) })) + ballReadoutHTML(q, pins, last);
      rx.dataset.key = k;
    }
  } else if (type === "tv_picture" && q.art && $("rChoices").classList.contains("hidden")) {
    rx.classList.remove("hidden");
    rx.classList.remove("photo");
    const k = "pic" + q.index;
    if (rx.dataset.key !== k) { rx.innerHTML = '<div class="picstage revealpic">' + artSVG(q.art) + "</div>"; rx.dataset.key = k; }
  } else if (type === "odd_one_out" && q.icons) {
    rx.classList.remove("hidden");
    rx.classList.remove("photo");
    const ooPick = last && Number.isInteger(last.choice) ? last.choice : null;
    const k = "oo" + q.index + "|" + ooPick;
    if (rx.dataset.key !== k) {
      rx.innerHTML = '<div class="oocards ooreveal">' + q.options.map((o, i) => '<div class="ans ' + ["a", "b", "c", "d"][i] + (i === q.answer ? " right odd" : ooPick === i ? " wrongpick" : " dim") + '">' + iconSVG(q.icons[i]) + '<span class="txt">' + esc(o) + "</span>" + (ooPick === i && i !== q.answer ? '<span class="rbadge no">✗ YOUR PICK</span>' : "") + "</div>").join("") + "</div>";
      rx.dataset.key = k;
    }
  } else rx.classList.add("hidden");
  $("rRank").innerHTML = you ? "You are <span class=\"neon-amber\">" + ordinal(you.rank) + "</span> of " + you.of + " · " + you.score + " pts" : "";
  $("rBoard").innerHTML = st.board ? lbHTML(st.board, you && you.pid, 3) : "";
}
function ordinal(n) { if (!n) return "–"; const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

let tKey = "";
function renderTie() {
  const tie = st.tie, q = st.q; if (!tie) return;
  const eligible = you && you.tieEligible;
  const buzzed = tie.buzzedPid;
  const iBuzzed = you && you.tieBuzzed;
  const buzzerMode = tie.mode === "buzzer";
  $("pt").classList.toggle("buzzerMode", buzzerMode);
  const bonus = !!tie.bonus;
  const bTag = bonus ? " · Q" + tie.bonusIndex + "/" + tie.bonusTotal : "";
  $("tHead").textContent = bonus ? "⚡ BUZZER BONUS" + bTag : buzzerMode ? "⚡ FINGERS ON BUZZERS — TIE-BREAKER!!" : "QUICK-FIRE TIE-BREAKER";
  const armed = buzzerMode && tie.stage === "armed";
  const falseStart = !!(you && you.tieFalseStart);
  const buzzBtn = $("buzzBtn");
  buzzBtn.classList.toggle("armed", armed);
  buzzBtn.classList.toggle("locked", falseStart);
  buzzBtn.classList.toggle("live", buzzerMode && !armed && !falseStart);
  const buzzLabel = !buzzerMode ? "BUZZ<br>IN!" : armed ? "FINGERS<br>ON<br>BUZZERS…" : falseStart ? "FALSE<br>START!" : "BUZZ<br>NOW!!";
  buzzBtn.innerHTML = buzzerIconSVG("buzz-art") + '<span class="buzz-label">' + buzzLabel + "</span>";
  buzzBtn.classList.add("hidden"); $("tText").classList.add("hidden"); $("tAnswers").classList.add("hidden");
  if (tTumbler) tTumbler.update({ active: false, answersEl: $("tAnswers") });
  if ((st.phase === "tiebreak" || st.phase === "bonus") && !buzzed) {
    if (eligible) {
      buzzBtn.classList.remove("hidden");
      if (!buzzerMode) { $("tSub").textContent = bonus ? "Buzzer Bonus! First to buzz answers for +" + tie.bonusPoints + "." : "You're level at the top! First to buzz answers."; $("tNote").textContent = ""; }
      else {
        if (q) { $("tText").classList.remove("hidden"); $("tText").textContent = q.text; }
        $("tSub").textContent = armed ? "FINGERS ON BUZZERS..." : "⚡ BUZZ NOW!!";
        $("tNote").innerHTML = falseStart ? '<div class="falsestart">🚨 FALSE START! Too early — locked out for a moment!</div>' : (armed ? "Hold your finger… don't jump the gun!" : "First to buzz gets to answer!");
      }
    }
    else if (!buzzerMode) { $("tSub").textContent = "Level at the top! " + tie.contenders.map(p => p.name).join(" vs ") + " are racing to buzz."; $("tNote").textContent = "Watch live — first to buzz answers."; }
    else {
      if (q) { $("tText").classList.remove("hidden"); $("tText").textContent = q.text; }
      const alive = tie.contenders.filter(p => !(tie.out || []).includes(p.name));
      $("tSub").textContent = armed ? "FINGERS ON BUZZERS..." : "⚡ BUZZ NOW!!";
      $("tNote").textContent = "🍿 Sit back and watch — " + alive.map(p => p.name).join(" vs ") + " in the showdown!" + ((tie.falseStartNames || []).length ? " 🚨 False start: " + tie.falseStartNames.join(", ") : "");
    }
  } else if ((st.phase === "tiebreak" || st.phase === "bonus") && buzzed) {
    if (buzzerMode && !iBuzzed) $("tHead").textContent = "⚡ " + tie.buzzedName + " BUZZED IN FIRST!";
    if (iBuzzed) {
      $("tSub").textContent = "You buzzed first! Pick your answer:";
      $("tText").classList.remove("hidden"); $("tAnswers").classList.remove("hidden");
      $("tText").textContent = q.text;
      const key = "t" + tie.round + q.text;
      if (key !== tKey) { $("tAnswers").innerHTML = answersHTML(q); tKey = key; bindAnswers($("tAnswers"), "tieAnswer"); }
      paintAnswers($("tAnswers"), q, { picked: you.tieChoice });
      ensureTumblers();
      tTumbler.update({ active: true, answersEl: $("tAnswers"), q, key, locked: you.tieChoice != null, picked: you.tieChoice, type: "tieAnswer" });
      applyQaFx({ screen: $("pt"), answers: $("tAnswers"), key, live: true, reveal: false, st, tie: true, scope: "play", phone: true });
      $("tNote").textContent = "";
    } else {
      $("tSub").textContent = tie.buzzedName + " buzzed first!";
      $("tText").classList.remove("hidden"); $("tText").textContent = q.text;
      $("tNote").textContent = "Waiting for " + tie.buzzedName + "'s answer…";
    }
  } else if ((st.phase === "tiebreakReveal" || st.phase === "bonusReveal")) {
    const last = tie.history[tie.history.length - 1];
    if (bonus && last && last.correct) { $("tHead").textContent = "⚡ +" + tie.bonusPoints + " BONUS POINTS!!"; $("tSub").textContent = last.name + " got it right!"; }
    else if (bonus && last && last.nobody) { $("tSub").textContent = "No buzzes this time — here's the answer!"; }
    else if (buzzerMode && last && last.correct) { $("tHead").textContent = "🥇 TIE-BREAKER WINNER!!"; $("tSub").textContent = last.name + " got it right!"; }
    else if (buzzerMode && last) $("tSub").textContent = (last.choice < 0 ? "TIME'S UP" : "WRONG") + " — PASSING TO RIVALS!";
    else $("tSub").textContent = last ? (last.correct ? last.name + " got it right!" : last.name + (last.choice < 0 ? " ran out of time" : " got it wrong") + " — back to the buzzers!") : "";
    if (q) {
      $("tText").classList.remove("hidden"); $("tAnswers").classList.remove("hidden"); $("tText").textContent = q.text;
      if ($("tAnswers").dataset.rv !== q.text + tie.round) { $("tAnswers").innerHTML = answersHTML(q, { disabled: true }); $("tAnswers").dataset.rv = q.text + tie.round; }
      paintAnswers($("tAnswers"), q, { reveal: !(tie.hideAnswer), wrongPick: last && !last.correct ? last.choice : null });
      ensureTumblers();
      tTumbler.update({ active: true, answersEl: $("tAnswers"), q, key: "t" + tie.round + q.text, locked: true, reveal: true, picked: you && you.tieChoice != null ? you.tieChoice : (last ? last.choice : null), wrongPick: last && !last.correct ? last.choice : null, type: "tieAnswer" });
    }
    $("tNote").textContent = q && !tie.hideAnswer ? "Answer: " + ["A", "B", "C", "D"][q.answer] + " · " + q.options[q.answer] : "";
  }
  try { phoneBuzzer(st, you); } catch (e) { console.warn("buzzer layer", e); }
}
$("buzzBtn").onclick = () => { A.unlock(); sock.send({ t: "buzz" }); }; // desk-buzzer sound plays when the server confirms the first buzz

function renderWinner() {
  const w = st.winner; if (!w) return;
  $("wChamp").innerHTML = avatarHTML(w, 84) + '<div style="text-align:left"><div class="cn neon-mag">' + esc(w.name) + '</div><div class="cs">' + w.score + " points" + (w.byTiebreak ? " · won the buzzer tie-breaker" : "") + "</div></div>";
  $("wPodium").innerHTML = [1, 0, 2].map(i => { const p = w.podium[i]; if (!p) return ""; return '<div class="pod p' + (i + 1) + '">' + avatarHTML(p, i === 0 ? 60 : 48) + '<div class="pnm">' + esc(p.name) + '</div><div class="psc">' + p.score + '</div><div class="blk">' + (i + 1) + "</div></div>"; }).join("");
  if (you) {
    const mine = w.board.find(p => p.pid === you.pid);
    $("wMine").innerHTML = mine ? (mine.pid === w.pid ? "🎉 You won! " : "You finished ") + "<span class=\"neon-cyan\">" + ordinal(mine.rank) + "</span> of " + w.board.length + " · " + mine.score + " pts" : "Thanks for watching!";
  }
  $("againBtn").classList.toggle("hidden", !(you && you.isHost));
}
$("againBtn").onclick = () => sock.send({ t: "lobby" });
$("soloStart").onclick = () => { A.unlock(); sock.send({ t: "start" }); };

// Fairground laps (26 Dec 2026): wrong answer = buzzer / clown horn alternating; right answer = pub clap + grumble.
// Fires once per revealed question, as soon as this phone's own result (you.last) has arrived.
let revealSoundKey = "";
function revealResultSound() {
  if (!st || st.phase !== "reveal" || !you || !you.last) return;
  const key = st.code + "|" + (st.q ? st.q.index : "") + "|" + (st.startedAt || "");
  if (key === revealSoundKey) return;
  revealSoundKey = key;
  (you.last.correct ? A.clapGrumble : A.wrongAnswerLap)();
}


// ---- Shared bells / horns / crowd snippets + favourite original Perp Boy tune loop (26 Dec 2026, JS47) ----
// Existing fairground laps untouched. Snippets sit low (0.22-0.34) and follow the Sound volume + mute; the tune loop
// only runs in the lobby and Refreshment Break, ducked to ~0.18, and follows the same mute.
const aoaSfxApi = () => (typeof window !== "undefined" ? window.AoaSfx || null : null);
const aoaLevel = () => { try { return A.sound.muted ? 0 : Number(A.sound.master) || 0; } catch { return 0; } };
let aoaBedWanted = false;
const AOA_QUIZ_MUSIC_ON = false; // central switch: quiz background music off (Gavin, 27 Dec 2026)
const AOA_MUSIC_INTERVALS = new Set(["lobby", "reveal", "leaderboard", "tiebreakReveal", "bonusReveal", "winner_reveal", "finished"]);
function aoaStinger(fn) { const a = aoaSfxApi(); if (!a) return; try { a.configure({ level: aoaLevel }); fn(a); } catch {} }
function aoaBedFor(state) {
  const a = aoaSfxApi(); if (!a || !state) return;
  // Interval-only music (Gavin, 27 Dec 2026): tunes only in the lobby, answer reveals / scoreboard between questions,
  // tiebreak & bonus reveals, and the finished / Refreshment Break screens. Silent during questions, tiebreaks and bonus questions.
  // Quiz music OFF completely (Gavin, 27 Dec 2026): no background tune bed in any phase. Set true to restore interval music.
  const want = AOA_QUIZ_MUSIC_ON && AOA_MUSIC_INTERVALS.has(state.phase);
  try {
    a.configure({ level: aoaLevel });
    if (want && !aoaBedWanted) { aoaBedWanted = true; a.bedStart({ gain: 0.18 }); }
    else if (!want) { aoaBedWanted = false; a.bedStop(); }
  } catch {}
}
let aoaBonusArmed = true, aoaPodiumFlip = 0;
function aoaPhaseCue(prev, phase, state) {
  const tie = state && state.tie;
  if (phase === "bonus") {
    if (aoaBonusArmed || (tie && Number(tie.bonusIndex) === 1 && prev !== "bonusReveal")) {
      aoaBonusArmed = false;
      aoaStinger((a) => a.play("refWhistle", { gain: 0.30 }));
    }
  } else if (phase !== "bonusReveal") aoaBonusArmed = true;
  if (phase === "finished" && !(state && state.brk)) {
    aoaPodiumFlip++;
    const pick = aoaPodiumFlip % 2 ? "airhorn" : "football";
    setTimeout(() => { if (state && state.phase === "finished" && !state.brk) aoaStinger((a) => a.play(pick, { gain: 0.28 })); }, 3600);
  }
  aoaBedFor(state);
}

function onPhase(prev, ph) {
  aoaPhaseCue(prev, ph, st);
  if (st && st.solo) syncStudioBeds(prev, ph);
  else A.stopStudioBeds({ hit: true });
  if (ph === "tiebreak") A.buzzOpen();
  // Fairground laps (26 Dec 2026): wrong answer = buzzer / clown horn alternating; right answer = pub clap + grumble.
  // (reveal result sound is handled by revealResultSound() — the server sends "state" before "you", so you.last isn't here yet)
  // Between rounds / new game bell on the phone only in solo play (with a TV in the room, the TV rings it once).
  if (ph === "question" && st && st.solo && (prev === "lobby" || prev === "reveal") && !A.isLightsDownMoment(st)) A.betweenRoundsBell();
  if (st && st.solo && ph === "reveal" && prev === "question" && A.isLightsDownMoment({ phase: "question", q: st.q })) A.bigRevealHit(0.78);
  if (st && st.solo && ph === "tiebreakReveal") A.bigRevealHit(0.78);
  if (ph === "finished") {
    if (st && st.solo) {
      A.bigRevealHit(0.58);
      setTimeout(() => { if (st && st.phase === "finished") A.championWin(); }, 480);
    } else A.championWin();
    celebrateChampion("#wChamp");
  }
  if (ph !== "finished") stopWinLights();
}


// Lights Down studio tension on solo /play only (a room with a TV hears these from the TV).
let studioHold = "";
function studioKey() {
  if (!st) return "";
  if (String(st.phase).startsWith("tiebreak")) return "tie|" + (st.startedAt || "") + "|" + ((st.tie && st.tie.round) || 0);
  return "q|" + (st.startedAt || "") + "|" + (st.q ? st.q.index : "");
}
function syncStudioBeds(prev, phase) {
  const live = phase === "question" || phase === "tiebreak";
  if (!live) {
    A.stopStudioBeds({ hit: phase === "lobby" });
    studioHold = "";
    return;
  }
  if (st && st.paused) return;
  if ((phase === "question" && A.isLightsDownMoment(st)) || phase === "tiebreak") {
    const key = studioKey();
    if (studioHold !== key) { studioHold = key; A.lightsDownDrop(); }
    if (AOA_QUIZ_MUSIC_ON) A.startTensionPulse(); else A.stopTensionPulse(); // tension loop is background music: off
  } else {
    A.stopTensionPulse();
    studioHold = "";
  }
}
function studioCountdown(rem) {
  if (!st || !st.solo) return;
  if (st.paused) { A.stopCountdownSlice(); return; }
  if (st.phase !== "question" && st.phase !== "tiebreak") return;
  const len = A.countdownLengthFor(st);
  if (rem <= len && rem > 0.04) A.countdownSlice(len, studioKey());
}

function loop() {
  requestAnimationFrame(loop);
  if (!st) return;
  const scale = st.timeScale || 1;
  if (st.phase === "question" && st.q) {
    const rem = remaining(st, offset) / 1000 / scale;
    $("pSecs").textContent = Math.ceil(rem);
    $("pBar").style.width = Math.max(0, Math.min(100, rem / st.q.seconds * 100)) + "%";
    $("pTimer").classList.toggle("urgent", rem <= 6 && rem > 0 && !st.paused);
    $("pPaused").classList.toggle("hidden", !st.paused);
    tickCheck(rem);
  } else if ((st.phase === "tiebreak" || st.phase === "bonus") && st.tie && st.tie.mode === "buzzer" && buzzerClock(st, offset, { secs: "tSecs", bar: "tBar", wrap: "tTimer" })) {
    // TV-show buzzer clock drawn by the buzzer layer
  } else if (st.phase === "tiebreak") {
    const rem = remaining(st, offset) / 1000 / scale;
    const total = st.tie && st.tie.buzzedPid ? (st.tie.mode === "buzzer" ? 8 : 12) : (st.tie && st.tie.mode === "buzzer" ? 17.5 : 15);
    $("tSecs").textContent = Math.ceil(rem);
    $("tBar").style.width = Math.max(0, Math.min(100, rem / total * 100)) + "%";
    $("tTimer").classList.toggle("urgent", rem <= 6 && rem > 0);
    if (st.tie && st.tie.buzzedPid && you && you.tieBuzzed) tickCheck(rem);
    else if (st.solo) studioCountdown(rem);
  }
  if (st.solo && st.paused && (st.phase === "question" || st.phase === "tiebreak")) A.stopStudioBeds();
  else if (st.solo && !st.paused && (st.phase === "question" || st.phase === "tiebreak") && A.isLightsDownMoment(st)) if (AOA_QUIZ_MUSIC_ON) A.startTensionPulse(); else A.stopTensionPulse(); // tension loop is background music: off
}
function tickCheck(rem) {
  if (st.paused) { if (st.solo) A.stopCountdownSlice(); return; }
  studioCountdown(rem);
  const s = Math.ceil(rem);
  if (st.solo && s <= A.countdownLengthFor(st)) return;
  if (s <= 6 && s >= 1 && s !== lastTickSec) { lastTickSec = s; A.tick(s); }
}
requestAnimationFrame(loop);

// solo host controls
$("hPause").onclick = () => sock.send({ t: st && st.paused ? "resume" : "pause" });
$("hSkip").onclick = () => sock.send({ t: "skip" });
$("hUnlock").onclick = () => { hpin = $("hPin").value.trim(); sock.send({ t: "unlock", pin: hpin }); };
document.querySelectorAll("[data-hqc]").forEach(b => b.onclick = () => sock.send({ t: "settings", questionCount: Number(b.dataset.hqc), pin: hpin }));
$("hSecs").onchange = () => sock.send({ t: "settings", seconds: Number($("hSecs").value), pin: hpin });
$("hSecs").oninput = () => { $("hSecsV").textContent = $("hSecs").value; };
$("hRev").onchange = () => sock.send({ t: "settings", revealSeconds: Number($("hRev").value), pin: hpin });
if ($("hPixWin")) $("hPixWin").onchange = () => sock.send({ t: "settings", pixelatedWinnerReveal: $("hPixWin").checked, pin: hpin });
if ($("hBuzzTie")) $("hBuzzTie").onchange = () => sock.send({ t: "settings", buzzerTieBreaker: $("hBuzzTie").checked, pin: hpin });
if ($("hBzAns")) $("hBzAns").onchange = () => sock.send({ t: "settings", buzzerAnswerSeconds: Number($("hBzAns").value), pin: hpin });
if ($("hBzPen")) $("hBzPen").onchange = () => sock.send({ t: "settings", buzzerWrongPenalty: Number($("hBzPen").value), pin: hpin });
$("hRev").oninput = () => { $("hRevV").textContent = $("hRev").value; };
$("hAdd").onclick = () => sock.send({ t: "bots", add: 10, pin: hpin });
$("hFill").onclick = () => sock.send({ t: "bots", fill: true, pin: hpin });
$("hTie").onclick = () => sock.send({ t: "testTie", pin: hpin });
$("hResetAsked").onclick = () => sock.send({ t: "resetAsked", pin: hpin });
document.querySelectorAll("[data-hdeck]").forEach(b => b.onclick = () => sock.send({ t: "settings", questionDeckMode: b.dataset.hdeck, pin: hpin }));
if ($("hFreshStir")) $("hFreshStir").onclick = () => sock.send({ t: "freshStir", pin: hpin });


// ---------- Play / Stats tabs + ghosted stats slide-over (all players; host actions if you.isHost). Credit: JS47 ----------
let statsOpen = false;
function setStats(open) {
  statsOpen = !!open && joined;
  $("statsPanel").classList.toggle("hidden", !statsOpen);
  document.querySelectorAll("#viewTabs [data-view]").forEach(b => b.classList.toggle("on", (b.dataset.view === "stats") === statsOpen));
  if (statsOpen) renderStats();
}
document.querySelectorAll("#viewTabs [data-view]").forEach(b => b.onclick = () => { A.unlock(); setStats(b.dataset.view === "stats"); });
$("statsClose").onclick = () => setStats(false);
function inviteLink() { return location.origin + "/play?room=" + (room || (st && st.code) || ""); }
$("statsCopy").onclick = async () => {
  const link = inviteLink();
  let ok = false;
  try { await navigator.clipboard.writeText(link); ok = true; } catch {}
  if (!ok) {
    try { const ta = document.createElement("textarea"); ta.value = link; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); ok = document.execCommand("copy"); ta.remove(); } catch {}
  }
  $("statsCopy").textContent = ok ? "✓ Link copied" : link;
  setTimeout(() => { $("statsCopy").textContent = "🔗 Copy invite link"; }, 1800);
};
$("statsStart").onclick = () => { A.unlock(); sock.send({ t: "start" }); setStats(false); };
$("statsSkip").onclick = () => { A.unlock(); sock.send({ t: "skip" }); };
$("statsLobby").onclick = () => { A.unlock(); sock.send({ t: "lobby" }); };
function renderStats() {
  if (!st) return;
  const base = st.board && st.board.length ? st.board : (st.players || []).slice().sort((a, b) => b.score - a.score);
  const lockedBy = Object.fromEntries((st.players || []).map(p => [p.pid, !!p.locked]));
  const list = base.map((p, i, arr) => ({ ...p, rank: p.rank || arr.findIndex(x => x.score === p.score) + 1 }));
  const q = st.q;
  const inQ = st.phase === "question";
  const phaseName = st.phase === "lobby" ? "Lobby" : inQ ? "Question" : st.phase === "reveal" ? "Answer reveal" : st.phase.startsWith("tiebreak") ? "Tie-breaker" : st.phase === "finished" ? "Finished" : st.phase;
  const prog = q && q.number ? "Question " + q.number + " of " + q.total : phaseName;
  $("statsSummary").innerHTML = "<div><b>" + esc(prog) + "</b> · " + esc(phaseName) + "</div>"
    + "<div>" + st.playerCount + " player" + (st.playerCount === 1 ? "" : "s") + (st.houseCount ? " (" + st.houseCount + " house)" : "") + (inQ && q ? " · " + (q.answered ?? 0) + " locked in" : "") + "</div>"
    + (q && q.roundName && q.number ? '<div class="note">' + esc(q.roundName) + (q.typeLabel && q.type !== "mcq" ? " · " + esc(q.typeLabel) : "") + "</div>" : "");
  $("statsRoom").textContent = st.solo ? "Phone-only game" : "Room " + st.code;
  $("statsCopy").classList.toggle("hidden", !!st.solo);
  const host = !!(you && you.isHost);
  $("statsHost").classList.toggle("hidden", !host);
  if (host) {
    $("statsStart").classList.toggle("hidden", !(st.phase === "lobby" || st.phase === "finished"));
    $("statsSkip").classList.toggle("hidden", st.phase === "lobby" || st.phase === "finished");
    $("statsLobby").classList.toggle("hidden", st.phase === "lobby");
  }
  $("statsBoard").innerHTML = list.map(p => '<li class="' + (you && p.pid === you.pid ? "me " : "") + "r" + p.rank + (p.isHouse ? " house" : "") + '"><span class="rk">' + p.rank + "</span>" + avatarHTML(p, 30) + '<span class="nm">' + esc(p.name) + (you && p.pid === you.pid ? " (you)" : "") + (p.isHouse ? ' <span class="housebadge">HOUSE</span>' : "") + (inQ && lockedBy[p.pid] ? ' <span class="locktick" title="Locked in">✓</span>' : "") + '</span><span class="sc">' + p.score + "</span></li>").join("") || '<li class="note">No players yet</li>';
}
{
  const baseRender = render;
  render = function () {
    baseRender();
    $("viewTabs").classList.toggle("hidden", !joined);
    if (!joined && statsOpen) setStats(false);
    if (statsOpen) renderStats();
  };
}
// Horizontal swipe: left = Stats, right = Play. Never starts on the ball photo, slider, nudges, order cards or inputs.
{
  let sx = 0, sy = 0, sw = false;
  const BLOCK = "#ballStage, #guessBox, #orderBox, input, textarea, .nudge, #settings";
  document.addEventListener("touchstart", (e) => {
    sw = false;
    if (!joined || e.touches.length !== 1) return;
    const t = e.target;
    if (t.closest && t.closest(BLOCK)) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; sw = true;
  }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (!sw) return; sw = false;
    const t = e.changedTouches[0];
    const dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0 && !statsOpen) setStats(true);
    else if (dx > 0 && statsOpen) setStats(false);
  }, { passive: true });
}


// ---------- First-time micro-nudges (once per phone, ~2.5s, never blocks buttons). Credit: JS47 ----------
const HINT_MS = 2500;
const HINTS = {
  stats: "Tip: swipe or tap Stats anytime for live scores",
  wheres_ball: "Drag the crosshair to where the ball was, then tap Lock In",
  closest_guess: "Slide or tap − / + to dial your guess, then Lock In",
  put_in_order: "Tap items in order, then Lock In",
  tiebreak: "Fastest finger on the buzzer gets to answer!",
};
let hintTimer = 0;
const hintQueue = [];
function hintSeen(id) { return lsGet("npq.hint." + id, false) === true; }
function showNextHint() {
  if (hintTimer || !hintQueue.length) return;
  const item = hintQueue.shift();
  const text = item.text;
  glowFor(item.id);
  let pill = document.getElementById("hintPill");
  if (!pill) {
    pill = document.createElement("div");
    pill.id = "hintPill";
    pill.className = "hintpill";
    pill.setAttribute("role", "status");
    document.body.appendChild(pill);
  }
  pill.textContent = text;
  pill.classList.add("on");
  hintTimer = setTimeout(() => {
    pill.classList.remove("on");
    hintTimer = 0;
    setTimeout(showNextHint, 250);
  }, HINT_MS);
}
// Brief pulsing neon highlight on the control the hint is introducing (~2.5s).
const GLOW_TARGETS = {
  stats: ['#viewTabs [data-view="stats"]'],
  wheres_ball: ["#ballStage", "#lockBtn"],
  closest_guess: ["#guessSlider", "#guessMinus", "#guessPlus", "#lockBtn"],
  put_in_order: ["#orderCards", "#lockBtn"],
  tiebreak: ["#buzzBtn"],
};
function glowFor(id) {
  const els = (GLOW_TARGETS[id] || []).flatMap(sel => [...document.querySelectorAll(sel)]);
  els.forEach(el => { el.classList.remove("nudge-glow"); void el.offsetWidth; el.classList.add("nudge-glow"); });
  setTimeout(() => els.forEach(el => el.classList.remove("nudge-glow")), HINT_MS);
}
function nudgeOnce(id) {
  if (!HINTS[id] || hintSeen(id)) return;
  lsSet("npq.hint." + id, true);
  hintQueue.push({ id, text: HINTS[id] });
  showNextHint();
}
function nudgeForPhase() {
  if (!joined || !st) return;
  if (st.phase !== "lobby") nudgeOnce("stats");
  if (st.phase === "question" && st.q) nudgeOnce(st.q.type);
  // Between questions: if the reveal is showing and... nothing known about next question type is sent,
  // so the mechanic hint flashes right as that question opens (still once per phone).
  if (String(st.phase).startsWith("tiebreak")) nudgeOnce("tiebreak");
}
{
  const prevRender = render;
  render = function () { prevRender(); nudgeForPhase(); };
}

window.__npq = { get state() { return st; }, get you() { return you; } };

// ---------- Bonus Bandit + instant Acid Wallet (thin wrapper over the shared aoaBanditCore.js). Credit: JS47 ----------
initQuizBandit({ getState: () => st, getYou: () => you, send: (m) => sock.send(m), isJoined: () => joined });
{
  const prevRender = render;
  render = function () { prevRender(); onQuizRender(); };
}
if (isOwnerPhone()) onOwnerUnlocked();


// ---------- 1-tap Pub Room House Bots (solo / phone host only, lobby only) (JS47) ----------
const playPub = wirePubBots({ bar: $("playPubBar"), owner: $("playPubOwner"), send: (m) => sock.send(m) });
const playBanter = makeBanterLayer($("pr"), "phone-banter");
function syncPubPlay() {
  if (!st) return;
  const hostLobby = !!(you && you.isHost) && st.phase === "lobby";
  playPub.sync(st, { visible: hostLobby });
  $("playPubOwner").classList.toggle("hidden", !(you && you.isHost));
  const list = $("playPubList");
  if (list) {
    const pubs = hostLobby ? st.players.filter(p => p.isPub) : [];
    list.innerHTML = pubs.map(p => '<span class="pubchip">' + avatarHTML(p, 30) + esc(p.name) + "</span>").join("");
  }
  playBanter.update(st, st.phase === "reveal" || (st.phase === "tiebreakReveal" || st.phase === "bonusReveal") || st.phase === "finished");
}


// ---------- Pub Atmosphere Pack (26 Dec 2026, JS47): door clunk, pub murmur + glass clinks, thinking laps, Manu cameos ----------
{
  const paToast = (id) => { try { toast(MANU_TOAST + (id === "mackerel_oh_merde" ? "" : ""), 3200); } catch {} };
  const pubAtmos = createPubAtmosphere({ scope: "play", onManu: paToast });
  mountPlayerSettings(document.getElementById("settings"));
  mountOwnerDials(document.getElementById("settings"));
  const prevRenderPA = render;
  render = function () {
    prevRenderPA();
    paSync();
  };
  const paSync = () => { try { if (pubAtmos && st) pubAtmos.setPhase(st, (st.phase === "question" || st.phase === "tiebreak") ? remaining(st, offset) / 1000 / (st.timeScale || 1) : null); } catch {} };
  setInterval(paSync, 500); // keeps the final-5-seconds thinking-lap lift in time
}

// ---------- Futuristic holographic HUD overhaul (JS47) ----------
{
  const hud = mountHud({ scope: "play", getSend: () => (m) => sock.send(m), getPin: () => ($("hudOwnerPin") && $("hudOwnerPin").value.trim()) || hpin || ($("hPin") && $("hPin").value.trim()) || "" });
  const prevRenderHud = render;
  render = function () { prevRenderHud(); window.__hudOffset = offset; try { hud.update(st, you); } catch (e) { console.warn("hud", e); } };
  window.__hud = hud;
}

// ---------- Landlord post-quiz add-ons (phone) ----------
{
  ensureBreakPhone($("app"));
  const bp = document.querySelector("#breakPhone [data-break-end]");
  if (bp) bp.onclick = () => sock.send({ t: "breakEnd" });
  const slot = document.createElement("div"); slot.id = "phoneLandlordSlot";
  $("pw").appendChild(slot);
  const ctl = mountLandlordAddons(slot, { scope: "phone", send: (m) => sock.send(m), getState: () => st, getOffset: () => offset });
  window.__llPhone = ctl;
  const spot = document.createElement("div"); spot.id = "phoneSpotlight"; spot.className = "phonespot hidden";
  $("pw").insertBefore(spot, $("pw").firstChild.nextSibling);
  const prevRenderLL = render;
  render = function () {
    prevRenderLL();
    if (!st) return;
    const host = !!(you && you.isHost);
    slot.classList.toggle("hidden", !(host && st.phase === "finished" && !st.brk));
    ctl.update(st);
    if (st.spotlight && st.phase === "finished") {
      if (spot.dataset.seq !== String(st.spotlight.seq)) { spot.innerHTML = '<div class="ps-kicker">📸 WINNER SPOTLIGHT</div><img alt="Winner spotlight picture" src="' + st.spotlight.image + '">'; spot.dataset.seq = String(st.spotlight.seq); }
      spot.classList.remove("hidden");
    } else spot.classList.add("hidden");
  };
  setInterval(() => { if (st && st.brk) paintBreakClock(document, st, offset); }, 250);
}

// ---------- Screen Wake Lock keep-awake: phones + pub TV never dim mid-quiz. Credit: JS47 ----------
{
  let wakeLock = null, wantWake = false;
  const requestWake = async () => {
    try {
      if (!wantWake || !("wakeLock" in navigator) || document.visibilityState !== "visible") return;
      if (wakeLock && !wakeLock.released) return;
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener?.("release", () => { wakeLock = null; });
    } catch { /* unsupported / denied: ignore silently */ }
  };
  const onFirstTap = () => { wantWake = true; requestWake(); };
  document.addEventListener("pointerdown", onFirstTap, { passive: true });
  document.addEventListener("touchend", onFirstTap, { passive: true });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") requestWake(); });
}

const syncQuizDialsPhone = mountQuizDialControls((m) => sock.send(Object.assign({ pin: hpin }, m)));
