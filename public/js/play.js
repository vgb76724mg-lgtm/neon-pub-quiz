// Neon Pub Quiz — phone player screen (join, solo, answer, buzzer tie-breaker, winner). Credit: JS47.
import * as A from "./audio.js";
import { $, connect, avatarHTML, esc, wireChrome, toast, answersHTML, paintAnswers, remaining, lsGet, lsSet, walletProfile } from "./common.js";
import { artSVG, iconSVG, pinsSVG } from "./art.js";

const PIN_COLS = ["#ff3fd1", "#2df3ff", "#ffc23d", "#7dff6b", "#ff8a3d", "#b388ff", "#ff5a6e", "#ffffff"];
function photoPinsHTML(pins) {
  return (pins || []).map((p, i) => {
    const col = p.closest ? "#7dff6b" : PIN_COLS[i % PIN_COLS.length];
    return '<span class="photopin' + (p.closest ? " closest" : "") + '" style="left:' + p.x + '%;top:' + p.y + '%;--pin:' + col + '"></span>';
  }).join("");
}
function photoSceneHTML(q, reveal, pins) {
  const guess = q.guessImg || "";
  const rev = q.revealImg || guess;
  const ring = reveal && q.ball ? '<span class="ballring" style="left:' + q.ball.x + '%;top:' + q.ball.y + '%"></span>' : "";
  return '<img class="shot guess" src="' + guess + '" alt="">' +
    '<img class="shot revealshot' + (reveal ? " on" : "") + '" src="' + rev + '" alt="">' +
    (reveal ? photoPinsHTML(pins) : "") + ring;
}


wireChrome();
const params = new URLSearchParams(location.search);
let room = (params.get("room") || "").toUpperCase();
const soloWanted = params.get("solo") === "1";
let st = null, you = null, offset = 0, pid = null, lastPhase = "", lastTickSec = null, joined = false;
let avatar = lsGet("npq.avatar", null), selfie = null, soloCount = 20, hpin = "";
const USED_KEY = "npq.usedQuestionIds";

const sock = connect(onMsg, () => {
  // reconnect: rejoin with saved pid
  if (joined && room && pid) sock.send(Object.assign({ t: "join", room, pid, name: $("nameIn").value, avatar, selfie }, ownerBits()));
});

// ---------- join screen ----------
const wp = walletProfile();
const savedName = lsGet("npq.name", "");
$("nameIn").value = savedName || wp.name || "";
if (wp.name && !savedName) { $("walletNote").textContent = "Using your Acid Wallet name: " + wp.name; $("walletNote").classList.remove("hidden"); }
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
document.querySelectorAll("#soloCount button").forEach(b => b.onclick = () => { soloCount = Number(b.dataset.qc); document.querySelectorAll("#soloCount button").forEach(x => x.classList.toggle("on", x === b)); });

function myAvatar() { return avatar === "selfie" ? null : avatar; }
function mySelfie() { return avatar === "selfie" ? selfie : null; }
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
  sock.send(Object.assign({ t: "join", room, pid, name: myName(), avatar: myAvatar(), selfie: mySelfie() }, ownerBits()));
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
  sock.send(Object.assign({ t: "solo", name: myName(), avatar: myAvatar(), selfie: mySelfie(), questionCount: soloCount, bots, usedQuestionIds: lsGet(USED_KEY, []) }, ownerBits()));
}
$("soloBtn").onclick = () => startSolo(0);
$("soloPubBtn").onclick = () => startSolo(9);

// ---------- messages ----------
function onMsg(m) {
  if (m.t === "joined") {
    joined = true; pid = m.pid; room = m.code;
    lsSet("npq.pid." + room, pid);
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
  if (m.t === "pinNeeded") { toast("Enter the owner PIN for host dials"); return; }
  if (m.t === "unlocked" || m.t === "settingsSaved") { $("hOwner").classList.remove("hidden"); return; }
  if (m.t === "askedReset") { lsSet(USED_KEY, []); toast("Asked questions reset"); return; }
  if (m.t === "you") { you = m;  if (st) render(); return; }
  if (m.t !== "state") return;
  offset = m.serverNow - Date.now();
  st = m;
  if (st.solo && Array.isArray(st.usedQuestionIds)) lsSet(USED_KEY, st.usedQuestionIds);
  render();
}

function show(id) { ["join", "wait", "pq", "pr", "pt", "pw"].forEach(s => $(s).classList.toggle("hidden", s !== id)); }

function render() {
  if (!joined || !st) return;
  const ph = st.phase;
  if (ph === "lobby") {
    show("wait");
    $("waitAv").innerHTML = you ? avatarHTML(you, 110) : "";
    $("waitName").textContent = you ? you.name : "";
    $("waitInfo").textContent = "Room " + st.code + " · " + st.playerCount + " of " + st.maxPlayers + " players · " + st.settings.questionCount + " questions";
    $("soloStart").classList.toggle("hidden", !(you && you.isHost));
  } else if (ph === "question") {
    show("pq"); renderQ();
  } else if (ph === "reveal") {
    show("pr"); renderReveal();
  } else if (ph.startsWith("tiebreak")) {
    show("pt"); renderTie();
  } else if (ph === "finished") {
    show("pw"); renderWinner();
  }
  if (ph !== lastPhase) { lastTickSec = null; onPhase(lastPhase, ph); }
  lastPhase = ph;
  $("hostTools").classList.toggle("hidden", !(you && you.isHost));
  if (st) { $("hAskedN").textContent = st.askedCount ?? 0; $("hBankN").textContent = st.bankSize ?? 30; $("hPause").textContent = st.paused ? "▶ Resume" : "⏸ Pause"; document.querySelectorAll("[data-hqc]").forEach(b => b.classList.toggle("on", Number(b.dataset.hqc) === st.settings.questionCount)); }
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
  $("eyesTv").classList.toggle("hidden", type !== "tv_picture");
  $("ballStage").classList.toggle("hidden", type !== "wheres_ball");
  $("guessBox").classList.toggle("hidden", type !== "closest_guess");
  $("orderBox").classList.toggle("hidden", type !== "put_in_order");
  const isChoice = CHOICE.includes(type);
  $("pAnswers").classList.toggle("hidden", !isChoice);
  $("pAnswers").classList.toggle("oocards", type === "odd_one_out");
  $("lockBtn").classList.toggle("hidden", isChoice);

  if (isChoice) {
    if (key !== qKey) { $("pAnswers").innerHTML = choiceCardsHTML(q); qKey = key; bindAnswers($("pAnswers"), "answer"); }
    paintAnswers($("pAnswers"), q, { picked: locked ? you.choice : null });
    $("pAnswers").querySelectorAll(".ans").forEach(b => b.disabled = locked);
    $("pLock").textContent = locked ? "Locked in! Waiting for the others…" : (type === "tv_picture" ? "Look up at the TV, then tap your answer" : type === "odd_one_out" ? "Tap the odd one out" : "Tap your answer — quicker correct answers score more");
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
    : type === "wheres_ball" ? (draft.pin ? "Tap again to move your pin, then LOCK IN" : "Tap the picture where you think the ball is")
    : type === "closest_guess" ? "Slide or nudge to your guess, then LOCK IN"
    : "Tap the items in order 1 → 4 (" + draft.order.length + "/4)";
}


const CAT_BY_ROUND = { sport: "sport", music: "music", film: "film", science: "science", pub: "pub", gk: "gk" };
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
  pin.classList.toggle("hidden", !draft.pin);
  pin.classList.toggle("locked", locked);
  if (draft.pin) { pin.style.left = draft.pin.x + "%"; pin.style.top = draft.pin.y + "%"; }
  box.onpointerdown = (e) => {
    if (locked || (you && you.locked)) return;
    const r = box.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100));
    const y = Math.max(0, Math.min(100, (e.clientY - r.top) / r.height * 100));
    draft.pin = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    A.unlock();
    sock.send({ t: "answer", x: draft.pin.x, y: draft.pin.y, lock: false });
    renderQ();
  };
}

function renderGuess(q, key, locked) {
  const sl = $("guessSlider");
  if (sl.dataset.key !== key) {
    sl.min = q.min; sl.max = q.max; sl.step = q.step || 1; sl.dataset.key = key;
    $("guessMin").textContent = q.min + (q.unit ? " " + q.unit : "");
    $("guessMax").textContent = q.max + (q.unit ? " " + q.unit : "");
  }
  sl.value = draft.guess; sl.disabled = locked;
  $("guessMinus").disabled = locked; $("guessPlus").disabled = locked;
  $("guessVal").innerHTML = esc(draft.guess) + (q.unit ? "<small>" + esc(q.unit) + "</small>" : "");
  $("guessVal").style.opacity = draft.guessTouched || locked ? "1" : ".55";
}
function setGuess(v) {
  const q = st.q; if (!q || (you && you.locked)) return;
  draft.guess = Math.max(q.min, Math.min(q.max, Math.round(v)));
  draft.guessTouched = true;
  sock.send({ t: "answer", value: draft.guess, lock: false });
  renderQ();
}
$("guessSlider").oninput = () => setGuess(Number($("guessSlider").value));
$("guessMinus").onclick = () => { A.unlock(); setGuess((draft.guess ?? 0) - ((st.q && st.q.step) || 1)); };
$("guessPlus").onclick = () => { A.unlock(); setGuess((draft.guess ?? 0) + ((st.q && st.q.step) || 1)); };

function renderOrder(q, key, locked) {
  $("orderLabel").textContent = q.orderLabel || "";
  const box = $("orderCards");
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
  $("orderClear").disabled = locked || !draft.order.length;
}
$("orderClear").onclick = () => { if (you && you.locked) return; draft.order = []; sock.send({ t: "answer", order: [], lock: false }); renderQ(); };
$("lockBtn").onclick = () => {
  const type = qtype();
  A.unlock(); A.lockIn();
  if (type === "wheres_ball" && draft.pin) sock.send({ t: "answer", x: draft.pin.x, y: draft.pin.y, lock: true });
  if (type === "closest_guess") sock.send({ t: "answer", value: draft.guess, lock: true });
  if (type === "put_in_order" && draft.order.length === 4) sock.send({ t: "answer", order: draft.order, lock: true });
};
function bindAnswers(box, type) {
  box.querySelectorAll(".ans").forEach(b => b.onclick = () => { A.unlock(); A.lockIn(); sock.send({ t: type, choice: Number(b.dataset.i) }); });
}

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
function renderReveal() {
  const q = st.q; if (!q) return;
  applyCategory($("pr"), q);
  const type = q.type || "mcq";
  const last = you && you.last;
  const v = $("rVerdict");
  const pts = last ? last.points || 0 : 0;
  const special = !CHOICE.includes(type);
  if (last && (last.correct || pts > 0)) {
    const label = last.correct ? (special && last.closest && !last.exact && type !== "put_in_order" ? "CLOSEST! +" : "CORRECT! +") : "+";
    v.textContent = label + pts; v.className = "verdict ok";
  }
  else if (last && (last.choice != null || last.value != null)) { v.textContent = "Not this time"; v.className = "verdict no"; }
  else { v.textContent = "Time's up!"; v.className = "verdict no"; }
  let extra = "";
  if (last && type === "wheres_ball" && last.dist != null) extra = "  (your pin was " + last.dist + " away)";
  if (last && type === "closest_guess" && last.value != null) extra = "  (your guess: " + last.value + ")";
  if (last && type === "put_in_order" && last.hits != null) extra = "  (" + last.hits + " of 4 in the right place)";
  $("rAnswer").textContent = answerLine(q) + extra + (last && last.correct && last.speed ? "  (speed bonus +" + last.speed + (last.streakBonus ? ", streak +" + last.streakBonus : "") + ")" : "");
  const rx = $("rExtra");
  if (type === "wheres_ball") {
    rx.classList.remove("hidden");
    const k = "r" + q.index;
    if (rx.dataset.key !== k) {
      rx.classList.toggle("photo", !!q.guessImg);
      rx.innerHTML = q.guessImg
        ? '<div class="scenebox photo revealed">' + photoSceneHTML(q, true, q.pins) + "</div>"
        : artSVG(q.art, { ball: q.ball, ballKind: q.ballKind, pins: pinsSVG(q.pins) });
      rx.dataset.key = k;
    }
  } else rx.classList.add("hidden");
  $("rRank").innerHTML = you ? "You are <span class=\"neon-amber\">" + ordinal(you.rank) + "</span> of " + you.of + " · " + you.score + " pts" : "";
  $("rBoard").innerHTML = st.board ? lbHTML(st.board, you && you.pid, 5) : "";
}
function ordinal(n) { if (!n) return "–"; const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

let tKey = "";
function renderTie() {
  const tie = st.tie, q = st.q; if (!tie) return;
  const eligible = you && you.tieEligible;
  const buzzed = tie.buzzedPid;
  const iBuzzed = you && you.tieBuzzed;
  $("tHead").textContent = "QUICK-FIRE TIE-BREAKER";
  const buzzBtn = $("buzzBtn");
  buzzBtn.classList.add("hidden"); $("tText").classList.add("hidden"); $("tAnswers").classList.add("hidden");
  if (st.phase === "tiebreak" && !buzzed) {
    if (eligible) { $("tSub").textContent = "You're level at the top! First to buzz answers."; buzzBtn.classList.remove("hidden"); $("tNote").textContent = ""; }
    else { $("tSub").textContent = "Level at the top! " + tie.contenders.map(p => p.name).join(" vs ") + " are racing to buzz."; $("tNote").textContent = "Watch live — first to buzz answers."; }
  } else if (st.phase === "tiebreak" && buzzed) {
    if (iBuzzed) {
      $("tSub").textContent = "You buzzed first! Pick your answer:";
      $("tText").classList.remove("hidden"); $("tAnswers").classList.remove("hidden");
      $("tText").textContent = q.text;
      const key = "t" + tie.round + q.text;
      if (key !== tKey) { $("tAnswers").innerHTML = answersHTML(q); tKey = key; bindAnswers($("tAnswers"), "tieAnswer"); }
      paintAnswers($("tAnswers"), q, { picked: you.tieChoice });
      $("tNote").textContent = "";
    } else {
      $("tSub").textContent = tie.buzzedName + " buzzed first!";
      $("tText").classList.remove("hidden"); $("tText").textContent = q.text;
      $("tNote").textContent = "Waiting for " + tie.buzzedName + "'s answer…";
    }
  } else if (st.phase === "tiebreakReveal") {
    const last = tie.history[tie.history.length - 1];
    $("tSub").textContent = last ? (last.correct ? last.name + " got it right!" : last.name + (last.choice < 0 ? " ran out of time" : " got it wrong") + " — back to the buzzers!") : "";
    if (q) {
      $("tText").classList.remove("hidden"); $("tAnswers").classList.remove("hidden"); $("tText").textContent = q.text;
      if ($("tAnswers").dataset.rv !== q.text + tie.round) { $("tAnswers").innerHTML = answersHTML(q, { disabled: true }); $("tAnswers").dataset.rv = q.text + tie.round; }
      paintAnswers($("tAnswers"), q, { reveal: true, wrongPick: last && !last.correct ? last.choice : null });
    }
    $("tNote").textContent = q ? "Answer: " + ["A", "B", "C", "D"][q.answer] + " · " + q.options[q.answer] : "";
  }
}
$("buzzBtn").onclick = () => { A.unlock(); A.buzzer(); sock.send({ t: "buzz" }); };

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

function onPhase(prev, ph) {
  if (ph === "tiebreak") A.buzzOpen();
  if (ph === "reveal" && you && you.last) (you.last.correct ? A.correct : A.wrong)();
  if (ph === "finished") A.fanfare();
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
  } else if (st.phase === "tiebreak") {
    const rem = remaining(st, offset) / 1000 / scale;
    const total = st.tie && st.tie.buzzedPid ? 12 : 15;
    $("tSecs").textContent = Math.ceil(rem);
    $("tBar").style.width = Math.max(0, Math.min(100, rem / total * 100)) + "%";
    $("tTimer").classList.toggle("urgent", rem <= 6 && rem > 0);
    if (st.tie && st.tie.buzzedPid && you && you.tieBuzzed) tickCheck(rem);
  }
}
function tickCheck(rem) {
  if (st.paused) return;
  const s = Math.ceil(rem);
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
$("hAdd").onclick = () => sock.send({ t: "bots", add: 10, pin: hpin });
$("hFill").onclick = () => sock.send({ t: "bots", fill: true, pin: hpin });
$("hTie").onclick = () => sock.send({ t: "testTie", pin: hpin });
$("hResetAsked").onclick = () => sock.send({ t: "resetAsked", pin: hpin });

window.__npq = { get state() { return st; }, get you() { return you; } };
