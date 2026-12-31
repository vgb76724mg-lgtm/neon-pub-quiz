
// Device memory for question repeats (JS47): a random id kept on this phone/TV.
function aoaDeviceId() {
  try { let id = localStorage.getItem("npq.deviceId"); if (!id || !/^[a-zA-Z0-9_-]{6,64}$/.test(id)) { id = "d" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36); localStorage.setItem("npq.deviceId", id); } return id; } catch { return undefined; }
}
import { wirePubBots, makeBanterLayer } from "./pubBots.js";
// Neon Pub Quiz — TV / host screen. Credit: JS47.
import { mountHud } from "./hudOverhaul.js?v=hud1";
import * as A from "./audio.js?v=fg3";
import { applyQaFx, mountFxSetting } from "./qaFx.js?v=fg4";
import { celebrateChampion, stopWinLights, mountWinLightsToggle } from "./winLights.js?v=fg2";
import { createPubAtmosphere, mountPlayerSettings, mountOwnerDials, MANU_TOAST } from "./pubAtmosphere.js?v=hap1";
import { $, connect, avatarHTML, esc, wireChrome, toast, answersHTML, paintAnswers, remaining, lsGet, lsSet } from "./common.js";
import { artSVG, iconSVG, pinsSVG } from "./art.js";
import { createWinnerRevealPainter } from "./finale.js?v=fin1";
import { mountQuizDialControls } from "./aoaQuizDials.js?v=qd1";
import { tvBuzzer, bindHelpers as bzBind, bindRemaining as bzRem, buzzerClock } from "./aoaBuzzerRound.js?v=bz1";
bzBind({ answersHTML, paintAnswers }); bzRem(remaining);
import { mountLandlordAddons, ensureBreakTV, paintBreakClock, startShowcaseRotation, stopShowcaseRotation, paintSpotlightTV, clearSpotlightClass, buzzerIconSVG } from "./landlordAddons.js?v=ll1";
const winnerPainter = createWinnerRevealPainter({ root: "finale", canvas: "finCanvas", caption: "finCaption", kicker: "finKicker", win: "finWin", name: "finName", score: "finScore", confetti: "finConfetti" });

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
mountWinLightsToggle(document.getElementById("settings"));
mountFxSetting(document.getElementById("settings"));
const USED_KEY = "npq.usedQuestionIds";
let st = null, offset = 0, code = null, joinUrl = "", lastPhase = "", lastTickSec = null, lastQKey = "", ownerOk = false, pin = "";

// ---------- Pub / Venue Name (no PIN needed) ----------
const VENUE_KEY = "aoa_quiz_venue_name_v1";
const VENUE_MAX = 36;
function cleanVenue(v) {
  let t = String(v ?? "").replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028\u2029\u2060\uFEFF]/g, " ").replace(/\s+/g, " ").trim();
  const ch = Array.from(t); if (ch.length > VENUE_MAX) t = ch.slice(0, VENUE_MAX).join("").trim();
  return t;
}
const tvParams = new URLSearchParams(location.search);
// ?pub=The+Red+Lion bookmark wins over the remembered name and is remembered from then on.
let savedVenue = tvParams.has("pub") ? cleanVenue(tvParams.get("pub")) : cleanVenue(lsGet(VENUE_KEY, ""));
if (tvParams.has("pub")) lsSet(VENUE_KEY, savedVenue);
let venueTouched = false; // host pressed Set/Clear on this page: don't re-apply the saved name

const sock = connect(onMsg, () => {
  const want = new URLSearchParams(location.search).get("room") || lsGet("npq.tv.room", null);
  sock.send({ t: "host", room: want || undefined, usedQuestionIds: lsGet(USED_KEY, []), deviceId: aoaDeviceId() });
  // Apply the remembered / bookmarked pub name to this room (also after a reconnect).
  if (!venueTouched && (savedVenue || tvParams.has("pub"))) sock.send({ t: "setVenueName", venueName: savedVenue });
});

function paintVenue(name) {
  const v = cleanVenue(name);
  const badge = $("lobbyVenue"), sub = $("brandSub");
  badge.textContent = v ? "📍 " + v.toLocaleUpperCase("en-GB") : "";
  badge.classList.toggle("hidden", !v);
  badge.title = v;
  $("lobbyTitle").textContent = "TONIGHT'S QUIZ";
  sub.textContent = v ? "📍 " + v.toLocaleUpperCase("en-GB") : "ARCADES ON ACID · FREE PLAY";
  sub.classList.toggle("venue-on", !!v);
  sub.title = v;
  $("venueNow").textContent = v ? "Now: " + v : "Not set";
  if (document.activeElement !== $("venueIn")) $("venueIn").value = v;
}
function setVenue(name) {
  const v = cleanVenue(name);
  venueTouched = true; savedVenue = v; lsSet(VENUE_KEY, v);
  sock.send({ t: "setVenueName", code: code || undefined, venueName: v });
  $("venueIn").value = v;
  toast(v ? "Pub name set: " + v : "Pub name cleared");
}
$("venueSet").onclick = () => setVenue($("venueIn").value);
$("venueClear").onclick = () => setVenue("");
$("venueIn").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); setVenue($("venueIn").value); $("venueIn").blur(); } });
paintVenue(savedVenue);

function onMsg(m) {
  if (m.t === "hosted") {
    code = m.code; lsSet("npq.tv.room", code);
    history.replaceState(null, "", "/tv?room=" + code);
    const lan = (m.lan && m.lan[0]) || location.hostname;
    const host = /^(localhost|127\.|0\.0\.0\.0)/.test(location.hostname) && m.lan && m.lan[0] ? lan + (location.port ? ":" + location.port : "") : location.host;
    joinUrl = location.protocol + "//" + host + "/play?room=" + code;
    $("qr").src = "/qr.svg?text=" + encodeURIComponent(joinUrl);
    $("joinHost").textContent = host;
    $("roomBig").textContent = code; $("roomPill").textContent = "ROOM " + code;
    return;
  }
  if (m.t === "pinNeeded" && m.for === "pubSettings") { tvPub.pinBad(); return; }
  if (m.t === "pinNeeded") { $("pinBox").classList.remove("hidden"); toast("Enter the owner PIN to use host dials"); return; }
  if (m.t === "pinBad") { toast("Wrong PIN"); return; }
  if (m.t === "pubSettingsSaved") { tvPub.unlocked(); return; }
  if (m.t === "unlocked") { ownerOk = true; $("ownerBox").classList.remove("hidden"); $("pinBox").classList.add("hidden"); return; }
  if (m.t === "settingsSaved") { ownerOk = true; $("ownerBox").classList.remove("hidden"); $("pinBox").classList.add("hidden"); return; }
  if (m.t === "venueSaved") { paintVenue(m.venueName); return; }
  if (m.t === "breakSpecialsSaved") { if (window.__llTV) window.__llTV.specialsMsg("Saved ✓"); return; }
  if (m.t === "pinNeeded" && m.for === "breakSpecials") { if (window.__llTV) window.__llTV.specialsMsg("Enter the owner PIN 4444 to change specials"); return; }
  if (m.t === "spotlightSaved") { toast(m.ok ? "Winner pic is on the TV" : (m.msg || "Couldn't show that pic")); return; }
  if (m.t === "askedReset") { lsSet(USED_KEY, []); toast("Asked questions reset — the full bank is back"); return; }
  if (m.t === "freshStirDone") { toast(m.msg || "🔀 Fresh Stir — fresh mix ready"); return; }
  if (m.t !== "state") return;
  offset = m.serverNow - Date.now();
  st = m;
  if (Array.isArray(st.usedQuestionIds)) lsSet(USED_KEY, st.usedQuestionIds);
  render();
}

function show(id) { ["lobby", "question", "boardSec", "tie", "winner", "finale", "breakTV"].forEach(s => $(s).classList.toggle("hidden", s !== id)); if (id !== "finale") winnerPainter.stop(); if (id !== "breakTV") stopShowcaseRotation(); }

function roundsHTML(rounds) { return rounds.map(r => "<span>" + esc(r.name) + " · " + esc(r.topic) + "</span>").join(""); }

function render() {
  paintVenue(st.venueName);
  $("countPill").textContent = st.playerCount + " / " + st.maxPlayers + " PLAYERS";
  const phase = st.phase;
  if (phase === "lobby") {
    show("lobby");
    $("lobbyQs").textContent = st.settings.questionCount + " QUESTIONS";
    $("lobbySecs").textContent = st.settings.seconds + " SECONDS EACH";
    $("lobbyRounds").innerHTML = roundsHTML(st.rounds);
    $("lobbyPlayers").innerHTML = st.players.map(p => '<div class="pcard' + (p.isHouse ? " house" : "") + (p.isPub ? " pub" : "") + '">' + avatarHTML(p, 54) + '<div class="pn">' + esc(p.name) + "</div>" + (p.isHouse ? "" : "") + "</div>").join("") || '<div class="note" style="grid-column:1/-1;font-size:22px;padding:20px">Players appear here as they scan the QR code.</div>';
    $("startBtn").disabled = st.playerCount < 1;
    $("lobbyHint").textContent = st.playerCount ? st.playerCount + " in the room — press START when everyone is in" : "Waiting for players… host can fill house players from 🎛️";
  } else if (phase === "question" || phase === "reveal") {
    show("question");
    renderQuestion();
  } else if (phase.startsWith("tiebreak") || phase === "bonus" || phase === "bonusReveal") {
    show("tie");
    renderTie();
  } else if (phase === "winner_reveal") {
    show("finale");
    winnerPainter.paint(st, offset);
  } else if (phase === "finished" && st.brk) {
    show("breakTV");
    paintBreakClock(document, st, offset); startShowcaseRotation(document);
  } else if (phase === "finished") {
    show("winner");
    renderWinner();
  }
  if (phase !== lastPhase) onPhaseChange(lastPhase, phase);
  lastPhase = phase;
  aoaBedFor(st);
  syncPubTv();
  syncHost();
}

function dots(q) {
  const roundsSeen = [];
  // show one dot per question, grouped visually — cap at 30
  let s = "";
  for (let i = 0; i < q.total; i++) s += '<i class="' + (i < q.index ? "done" : i === q.index ? "now" : "") + '"></i>';
  return s;
}

function oddCardsHTML(q) {
  return '<div class="oocards">' + q.options.map((o, i) => '<button class="ans ' + ["a", "b", "c", "d"][i] + '" data-i="' + i + '" disabled>' + (q.icons ? iconSVG(q.icons[i]) : "") + '<span class="txt">' + esc(o) + "</span></button>").join("") + "</div>";
}


const CAT_BY_ROUND = { sport: "sport", music: "music", film: "film", science: "science", pub: "pub", gk: "gk", history: "history", dalton: "local", town: "local", wentworth: "local", legends: "local", rotherham_local_legends_30_sport: "local" };
function applyCategory(el, q) {
  const cat = q && CAT_BY_ROUND[q.round] ? CAT_BY_ROUND[q.round] : "gk";
  if (el) el.dataset.category = cat;
  document.body.dataset.category = cat;
}
function renderQuestion() {
  const q = st.q; if (!q) return;
  applyCategory($("question"), q);
  const reveal = st.phase === "reveal";
  const type = q.type || "mcq";
  $("qRound").textContent = q.roundName.toUpperCase() + " · " + q.topic.toUpperCase() + (type !== "mcq" ? "  ·  " + q.typeLabel.toUpperCase() : "");
  $("qDots").innerHTML = dots(q);
  $("qNum").textContent = "Question " + q.number + " of " + q.total;
  $("qAnswered").textContent = reveal ? "" : (q.answered + " / " + st.playerCount + " locked in");
  $("qText").textContent = q.text;
  const stage = $("tvStage"), ans = $("qAnswers");
  const key = q.index + "|" + reveal + "|" + type;
  const choice = type === "mcq" || type === "tv_picture";
  ans.classList.toggle("hidden", !choice);
  stage.classList.toggle("hidden", choice);
  stage.className = "tvstage" + (choice ? " hidden" : "");
  if (choice) {
    if (key !== lastQKey || ans.children.length !== 4) { ans.innerHTML = answersHTML(q, { disabled: true }); lastQKey = key; }
    paintAnswers(ans, q, { reveal });
    applyQaFx({ screen: $("question"), answers: ans, key: "q" + q.index + "|" + q.text, live: !reveal, reveal, st, scope: "tv" });
  } else if (key !== lastQKey) {
    lastQKey = key;
    if (type === "tv_picture") { /* handled above */ }
    if (type === "odd_one_out") {
      stage.classList.add("col");
      stage.innerHTML = oddCardsHTML(q) + '<div class="fact whyline hidden" id="whyLine"></div>';
      if (reveal) {
        stage.querySelectorAll(".ans").forEach((b, i) => { if (i === q.answer) b.classList.add("right", "odd"); else b.classList.add("dim"); });
        const w = stage.querySelector("#whyLine"); w.classList.remove("hidden"); w.textContent = "Odd one out: " + q.options[q.answer] + " — " + (q.why || "");
      }
    } else if (type === "wheres_ball") {
      const pins = reveal ? (q.pins || []) : [];
      const scene = q.guessImg
        ? '<div class="scenebox photo' + (reveal ? " revealed" : "") + '">' + photoSceneHTML(q, reveal, pins) + "</div>"
        : '<div class="scenebox">' + artSVG(q.art, { ball: reveal ? q.ball : null, ballKind: q.ballKind, pins: pinsSVG(pins) }) + "</div>";
      stage.innerHTML = scene +
        '<div class="side">' + (reveal ? '<h3 class="neon-lime" style="color:#7dff6b">CLOSEST PINS</h3>' + pins.slice().sort((a, b) => a.dist - b.dist).slice(0, 6).map(p => '<div class="pinrow' + (p.closest ? " closest" : "") + '">' + avatarHTML(p, 30) + "<span>" + esc(p.name) + '</span><span class="pts">+' + p.points + "</span></div>").join("") + '<div class="note">' + pins.length + " pins on the pitch</div>"
          : '<h3 class="neon-amber">📍 WHERE\'S THE BALL?</h3><div class="lbl">Tap your phone where you think the ball is!</div><div class="eyesnote">' + (q.responded || 0) + " pins dropped so far</div>") + "</div>";
    } else if (type === "closest_guess") {
      stage.classList.add("col");
      if (!reveal) stage.innerHTML = '<div class="lbl neon-cyan">CLOSEST GUESS</div><div class="guessbig neon-amber">?</div><div class="lbl">Slide to your guess on your phone · ' + q.min + " to " + q.max + (q.unit ? " " + q.unit : "") + "</div>";
      else {
        const gs = q.guesses || [];
        stage.innerHTML = '<div class="lbl neon-cyan">THE ANSWER</div><div class="guessbig neon-amber">' + esc(q.answer) + (q.unit ? '<small style="font-size:48px"> ' + esc(q.unit) + "</small>" : "") + "</div>" +
          '<div class="guesslist">' + gs.slice(0, 14).map(g => '<span class="guesschip' + (g.closest || g.exact ? " closest" : "") + '">' + esc(g.name) + ": " + esc(g.value) + " (+" + g.points + ")</span>").join("") + "</div>";
      }
    } else if (type === "put_in_order") {
      stage.classList.add("col");
      const list = reveal ? (q.correctItems || []) : q.items;
      stage.innerHTML = '<div class="lbl neon-amber">' + esc(q.orderLabel) + (reveal ? " — CORRECT ORDER" : " — put these in order on your phone") + "</div>" +
        '<div class="orderlist' + (reveal ? " reveal" : "") + '">' + list.map((it, i) => '<div class="oi">' + (reveal ? '<span class="n">' + (i + 1) + "</span>" : '<span class="n" style="background:transparent;color:#9ff9ff;border:3px dashed #9ff9ff">?</span>') + "<span>" + esc(it) + "</span></div>").join("") + "</div>";
    }
  }
  if (type === "tv_picture") {
    stage.classList.remove("hidden");
    stage.classList.add("col");
    const k2 = "pic" + key;
    if (stage.dataset.key !== k2) { stage.innerHTML = '<div class="artwrap">' + artSVG(q.art) + "</div>"; stage.dataset.key = k2; }
    $("question").classList.toggle("punq", String(q.art || "").startsWith("pun_bonnie_"));
  } else { stage.dataset.key = ""; $("question").classList.remove("punq"); }
  let fact = "";
  if (reveal) {
    if (type === "mcq" || type === "tv_picture") fact = "Answer: " + ["A", "B", "C", "D"][q.answer] + " · " + q.options[q.answer] + ((q.nugget || q.fact) ? "\nDid you know? " + (q.nugget || q.fact) : "");
    else if (type === "odd_one_out") fact = "";
    else fact = q.fact || "";
  }
  $("qFact").classList.toggle("hidden", !fact);
  $("qFact").textContent = fact;
  $("qTimer").style.visibility = reveal ? "hidden" : "visible";
  if (reveal && st.board) {
    const top = st.board.slice(0, 5).map(p => '<span class="topchip">' + p.rank + ". " + avatarHTML(p, 26) + "<span>" + esc(p.name) + "</span> <b>" + p.score + "</b></span>").join("");
    $("qAnswered").innerHTML = '<span class="topline"><span style="color:#ffc23d">TOP:</span> ' + top + "</span>";
  }
}

function renderTie() {
  const tie = st.tie, q = st.q;
  const buzzed = tie && tie.buzzedPid;
  const buzzerMode = !!tie && tie.mode === "buzzer";
  const armed = buzzerMode && tie.stage === "armed";
  $("tie").classList.toggle("buzzerMode", buzzerMode);
  const call = $("tieBuzzCall");
  call.classList.add("hidden");
  const bonus = !!tie && !!tie.bonus;
  const bTag = bonus ? " · Q" + tie.bonusIndex + "/" + tie.bonusTotal : "";
  $("tieTitle").textContent = bonus ? "⚡ BUZZER BONUS — FINGERS ON BUZZERS!!" + bTag : buzzerMode ? "⚡ FINGERS ON BUZZERS — TIE-BREAKER!!" : "QUICK-FIRE BUZZER TIE-BREAKER";
  if ((st.phase === "tiebreak" || st.phase === "bonus") && !buzzed && !buzzerMode) $("tieSub").textContent = "Level at the top! Tied players: BUZZ IN on your phone — first to buzz answers.";
  else if ((st.phase === "tiebreak" || st.phase === "bonus") && !buzzed) {
    $("tieSub").textContent = (tie.falseStartNames || []).length ? "🚨 False start: " + tie.falseStartNames.join(", ") + " — locked out for a moment!" : (bonus ? "Buzzer Bonus! Everyone: fingers on buzzers on your phones — first correct answer wins +" + tie.bonusPoints + "!" : "Level at the top! Tied players: fingers on buzzers on your phones…");
    call.classList.remove("hidden");
    call.classList.toggle("armed", armed); call.classList.toggle("live", !armed);
    call.innerHTML = buzzerIconSVG("tv-buzzer-ico") + "<span>" + (armed ? "FINGERS ON BUZZERS..." : "BUZZ NOW!!") + "</span>";
  }
  else if ((st.phase === "tiebreak" || st.phase === "bonus") && buzzed) $("tieSub").textContent = buzzerMode ? "⚡ " + tie.buzzedName + " BUZZED IN FIRST! Answering now…" : tie.buzzedName + " buzzed first! Answering now…";
  else $("tieSub").textContent = "";
  const outNames = new Set((tie && tie.out) || []);
  $("tieContenders").classList.toggle("many", !!tie && tie.contenders.length > 8);
  $("tieContenders").innerHTML = (tie ? tie.contenders : []).map(p => '<div class="cont' + (buzzed === p.pid ? " buzzed" : "") + (outNames.has(p.name) ? " out" : "") + '">' + avatarHTML(p, tie.contenders.length > 8 ? 40 : 70) + "<div>" + esc(p.name) + "</div><div style=\"font-size:16px;color:#9ff9ff\">" + p.score + " pts</div></div>").join("");
  const showQ = !!buzzed || st.phase === "tiebreakReveal" || (buzzerMode && st.phase === "tiebreak");
  $("tieQ").classList.toggle("hidden", !showQ);
  $("tieAnswers").classList.toggle("hidden", !showQ);
  if (q && showQ) {
    $("tieQ").textContent = q.text;
    if ($("tieAnswers").dataset.key !== q.text + st.phase) { $("tieAnswers").innerHTML = answersHTML(q, { disabled: true }); $("tieAnswers").dataset.key = q.text + st.phase; }
    const last = tie.history[tie.history.length - 1];
    paintAnswers($("tieAnswers"), q, { reveal: st.phase === "tiebreakReveal", wrongPick: last && !last.correct ? last.choice : null });
    applyQaFx({ screen: $("tie"), answers: $("tieAnswers"), key: "tie" + q.text + "|" + tie.round, live: st.phase === "tiebreak", reveal: st.phase === "tiebreakReveal", st, tie: true, scope: "tv" });
  }
  const res = $("tieResult");
  if (st.phase === "tiebreakReveal") {
    const last = tie.history[tie.history.length - 1];
    res.classList.remove("hidden");
    if (bonus && last && last.correct) res.innerHTML = '<span class="neon-amber">⚡ +' + tie.bonusPoints + " BONUS POINTS!! " + esc(last.name) + '</span>';
    else if (bonus && last && last.nobody) res.innerHTML = '<span style="color:#ff5a6e">No buzzes — here\'s the answer!</span>';
    else if (buzzerMode && last && last.correct) res.innerHTML = '<span class="neon-amber">🥇 TIE-BREAKER WINNER!! ' + esc(last.name) + '</span>';
    else if (buzzerMode && last) res.innerHTML = '<span style="color:#ff5a6e">' + esc(last.name) + " — " + (last.choice < 0 ? "TIME'S UP" : "WRONG") + " — PASSING TO RIVALS!</span>";
    else res.innerHTML = last ? (last.correct ? '<span class="neon-cyan">' + esc(last.name) + " got it right!</span>" : '<span style="color:#ff5a6e">' + esc(last.name) + (last.choice < 0 ? " ran out of time" : " got it wrong") + " — back to the buzzers!</span>") : "";
  } else res.classList.add("hidden");
  try { tvBuzzer(st); } catch (e) { console.warn("buzzer layer", e); }
}

function renderWinner() {
  const w = st.winner; if (!w) return;
  $("champ").innerHTML = avatarHTML(w, 120) + '<div><div class="cn neon-mag">' + esc(w.name) + '</div><div class="cs">' + w.score + " points" + (w.byTiebreak ? " · won the buzzer tie-breaker" : "") + "</div></div>";
  const order = [1, 0, 2];
  $("podium").innerHTML = order.map(i => { const p = w.podium[i]; if (!p) return ""; return '<div class="pod p' + (i + 1) + '">' + avatarHTML(p, i === 0 ? 84 : 66) + '<div class="pnm">' + esc(p.name) + '</div><div class="psc">' + p.score + ' pts</div><div class="blk">' + (i + 1) + "</div></div>"; }).join("");
  $("winNote").textContent = "Every phone shows its own finishing place · " + w.board.length + " players · fun points only";
  const a = w.bonusAward, tb = $("tvBonus");
  if (tb) {
    const sp = n => n + (n === 1 ? " spin" : " spins");
    let h = "";
    if (a && a.enabled) {
      const parts = ["1st +" + a.winnerSpins];
      if ((a.secondIds || []).length) parts.push("2nd +" + a.secondSpins);
      if ((a.thirdIds || []).length) parts.push("3rd +" + a.thirdSpins);
      h += '<span class="tvc win">🎰 BONUS SPINS: ' + parts.join(" · ") + "</span>";
      if (a.luckySeatName) h += '<span class="tvc lucky">🍀 LUCKY SEAT: ' + esc(a.luckySeatName) + " +" + a.luckySeatSpins + "</span>";
    }
    tb.innerHTML = h;
  }
}

// Did anyone in the room get this question right? Uses the reveal results.
function roomGotItRight() {
  const res = Array.isArray(st && st.results) ? st.results : null;
  if (res) return res.some(r => r && r.correct);
  return true; // no results info: keep the friendly clap rather than booing blind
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

function onPhaseChange(prev, phase) {
  aoaPhaseCue(prev, phase, st);
  lastTickSec = null;
  syncStudioBeds(prev, phase);
  if (phase === "tiebreak") A.buzzOpen();
  // Fairground laps (26 Dec 2026): reveal with correct answer(s) = pub clap + grumble; nobody correct = buzzer/clown horn + crowd boo.
  if (phase === "reveal") {
    if (roomGotItRight()) A.clapGrumble(); else A.roomWhiff(0.6);
    if (prev === "question" && A.isLightsDownMoment({ phase: "question", q: st && st.q })) A.bigRevealHit(0.78);
  }
  // Final-stretch questions open on the Lights Down drop instead of the between-rounds bell, so the two don't pile up.
  if (phase === "question" && (prev === "lobby" || prev === "reveal") && !(st && A.isLightsDownMoment(st))) A.betweenRoundsBell();
  if (phase === "tiebreakReveal") A.bigRevealHit(0.78);
  if (phase === "finished") {
    A.bigRevealHit(0.58);
    setTimeout(() => { if (st && st.phase === "finished") A.championWin(); }, 480);
    confetti(); celebrateChampion("#champ");
  }
  if (phase !== "finished") stopWinLights();
  if (phase === "tiebreakReveal" && st.tie) {
    const last = st.tie.history[st.tie.history.length - 1];
    if (last) (last.correct ? A.clapGrumble : A.wrongAnswerLap)();
  }
  if (phase !== "finished") clearConfetti();
}

function confetti() {
  if (document.body.classList.contains("reduce")) return;
  clearConfetti();
  const c = document.createElement("div"); c.className = "confetti"; c.id = "confetti";
  const cols = ["#ff3fd1", "#2df3ff", "#ffc23d", "#7dff6b", "#fff"];
  for (let i = 0; i < 90; i++) { const e = document.createElement("i"); e.style.left = Math.random() * 100 + "vw"; e.style.background = cols[i % cols.length]; e.style.animationDuration = 2.5 + Math.random() * 2.5 + "s"; e.style.animationDelay = Math.random() * 1.5 + "s"; c.appendChild(e); }
  document.body.appendChild(c);
}
function clearConfetti() { const c = $("confetti"); if (c) c.remove(); }


// Lights Down studio tension (26 Dec 2026): drop + gentle pulse on the last 5 questions and tie-breakers;
// countdown slice 2s / 3s / 5s once per question; everything stops on reveal, podium or lobby.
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
  if (phase === "question" && A.isLightsDownMoment(st)) {
    const key = studioKey();
    if (studioHold !== key) { studioHold = key; A.lightsDownDrop(); }
    if (AOA_QUIZ_MUSIC_ON) A.startTensionPulse(); else A.stopTensionPulse(); // tension loop is background music: off
  } else if (phase === "tiebreak") {
    const key = studioKey();
    if (studioHold !== key) { studioHold = key; A.lightsDownDrop(); }
    if (AOA_QUIZ_MUSIC_ON) A.startTensionPulse(); else A.stopTensionPulse(); // tension loop is background music: off
  } else {
    A.stopTensionPulse();
    studioHold = "";
  }
}
function studioCountdown(rem) {
  if (!st) return;
  if (st.paused) { A.stopCountdownSlice(); return; }
  if (st.phase !== "question" && st.phase !== "tiebreak") return;
  const len = A.countdownLengthFor(st);
  if (rem <= len && rem > 0.04) A.countdownSlice(len, studioKey());
}

// countdown loop + ticks in final 6 seconds
function loop() {
  requestAnimationFrame(loop);
  if (!st) return;
  const scale = st.timeScale || 1;
  if (st.phase === "question" && st.q) {
    const rem = remaining(st, offset) / 1000 / scale;
    const total = st.q.seconds;
    $("qSecs").textContent = Math.ceil(rem);
    $("qBar").style.width = Math.max(0, Math.min(100, rem / total * 100)) + "%";
    $("qTimer").classList.toggle("urgent", rem <= 6 && rem > 0 && !st.paused);
    $("qPaused").classList.toggle("hidden", !st.paused);
    tickCheck(rem);
  } else if ((st.phase === "tiebreak" || st.phase === "bonus") && st.tie && st.tie.mode === "buzzer" && buzzerClock(st, offset, { secs: "tieSecs", bar: "tieBar", wrap: "tieTimer" })) {
    // TV-show buzzer clock drawn by the buzzer layer
  } else if (st.phase === "tiebreak") {
    const rem = remaining(st, offset) / 1000 / scale;
    const total = st.tie && st.tie.buzzedPid ? (st.tie.mode === "buzzer" ? 8 : 12) : (st.tie && st.tie.mode === "buzzer" ? 17.5 : 15);
    $("tieSecs").textContent = Math.ceil(rem);
    $("tieBar").style.width = Math.max(0, Math.min(100, rem / total * 100)) + "%";
    $("tieTimer").classList.toggle("urgent", rem <= 6 && rem > 0);
    if (st.tie && st.tie.buzzedPid) tickCheck(rem);
    else studioCountdown(rem);
  } else if (st.paused) {
    A.stopStudioBeds();
  }
  if (st.paused && (st.phase === "question" || st.phase === "tiebreak")) A.stopStudioBeds();
  else if (!st.paused && (st.phase === "question" || st.phase === "tiebreak") && A.isLightsDownMoment(st)) if (AOA_QUIZ_MUSIC_ON) A.startTensionPulse(); else A.stopTensionPulse(); // tension loop is background music: off
}
function tickCheck(rem) {
  if (st.paused) { A.stopCountdownSlice(); return; }
  studioCountdown(rem);
  const s = Math.ceil(rem);
  // The studio countdown clip carries the final seconds on the TV, so the old synth tick stays quiet under it.
  const len = A.countdownLengthFor(st);
  if (s <= len) return;
  if (s <= 6 && s >= 1 && s !== lastTickSec) { lastTickSec = s; A.tick(s); }
}
requestAnimationFrame(loop);

// controls
$("startBtn").onclick = () => { A.unlock(); sock.send({ t: "start" }); };
$("hostBtn").onclick = () => $("hostPanel").classList.toggle("hidden");
$("hpClose").onclick = () => $("hostPanel").classList.add("hidden");
$("hpStart").onclick = () => sock.send({ t: st && st.phase === "finished" ? "lobby" : "start" });
$("hpPause").onclick = () => sock.send({ t: st && st.paused ? "resume" : "pause" });
$("hpSkip").onclick = () => sock.send({ t: "skip" });
$("hpLobby").onclick = () => sock.send({ t: "lobby" });
function owner(msg) { sock.send(Object.assign({ pin }, msg)); }
$("pinGo").onclick = () => { pin = $("pinIn").value.trim(); owner({ t: "unlock" }); };
$("pinIn").addEventListener("keydown", e => { if (e.key === "Enter") $("pinGo").click(); });
document.querySelectorAll("[data-qc]").forEach(b => b.onclick = () => owner({ t: "settings", questionCount: Number(b.dataset.qc) }));
$("secRange").onchange = () => owner({ t: "settings", seconds: Number($("secRange").value) });
$("secRange").oninput = () => { $("secVal").textContent = $("secRange").value; };
$("revRange").onchange = () => owner({ t: "settings", revealSeconds: Number($("revRange").value) });
$("revRange").oninput = () => { $("revVal").textContent = $("revRange").value; };
$("speedTog").onchange = () => owner({ t: "settings", speedBonus: $("speedTog").checked });
if ($("pixWinTog")) $("pixWinTog").onchange = () => owner({ t: "settings", pixelatedWinnerReveal: $("pixWinTog").checked });
if ($("buzzTieTog")) $("buzzTieTog").onchange = () => owner({ t: "settings", buzzerTieBreaker: $("buzzTieTog").checked });
// TV-show buzzer owner dials (behind PIN 4444 via owner())
if ($("tvBzAns")) $("tvBzAns").onchange = () => owner({ t: "settings", buzzerAnswerSeconds: Number($("tvBzAns").value) });
if ($("tvBzPen")) $("tvBzPen").onchange = () => owner({ t: "settings", buzzerWrongPenalty: Number($("tvBzPen").value) });
$("hpAdd10").onclick = () => owner({ t: "bots", add: 10 });
$("hpFill").onclick = () => owner({ t: "bots", fill: true });
$("hpClear").onclick = () => owner({ t: "bots", clear: true });
$("hpTie").onclick = () => owner({ t: "testTie" });
$("hpResetAsked").onclick = () => owner({ t: "resetAsked" });
document.querySelectorAll("[data-deck]").forEach(b => b.onclick = () => owner({ t: "settings", questionDeckMode: b.dataset.deck }));
$("hpFreshStir").onclick = () => owner({ t: "freshStir" });
function deckLabel(d) { return d && d.mode === "weekly_set" ? "📅 This Week's Set" : "🔀 Fresh Venue Deck"; }
function paintDeckBadge() {
  const el = $("lobbyDeck"); if (!el) return;
  const d = st && st.deck;
  el.textContent = deckLabel(d) + (d && d.week ? " · " + d.week : "");
  el.dataset.mode = d ? d.mode : "fresh_venue";
  document.querySelectorAll("[data-deck]").forEach(b => b.classList.toggle("on", b.dataset.deck === (d ? d.mode : "fresh_venue")));
}

function syncHost() {
  if (!st) return;
  paintDeckBadge();
  document.querySelectorAll("[data-qc]").forEach(b => b.classList.toggle("on", Number(b.dataset.qc) === st.settings.questionCount));
  if (document.activeElement !== $("secRange")) { $("secRange").value = st.settings.seconds; $("secVal").textContent = st.settings.seconds; }
  $("speedTog").checked = !!st.settings.speedBonus;
  if ($("pixWinTog")) $("pixWinTog").checked = st.settings.pixelatedWinnerReveal !== false;
  if ($("buzzTieTog")) $("buzzTieTog").checked = st.settings.buzzerTieBreaker !== false;
  if ($("tvBzAns")) { const v = st.settings.buzzerAnswerSeconds || 6; $("tvBzAns").value = v; $("tvBzAnsV").textContent = v; }
  if ($("tvBzPen")) { const v = st.settings.buzzerWrongPenalty || 0; $("tvBzPen").value = v; $("tvBzPenV").textContent = v; }
  syncQuizDialsTV(st.settings);
  if ($("revRange") && document.activeElement !== $("revRange") && st.settings.revealSeconds) { $("revRange").value = st.settings.revealSeconds; $("revVal").textContent = st.settings.revealSeconds; }
  $("hpPause").textContent = st.paused ? "▶ Resume" : "⏸ Pause";
  $("hpStart").textContent = st.phase === "finished" ? "↩ Back to lobby" : "▶ Start";
  $("askedN").textContent = st.askedCount ?? 0; $("bankN").textContent = st.bankSize ?? 30;
}
window.__npq = { get state() { return st; }, get joinUrl() { return joinUrl; } };

// ---------- 1-tap Pub Room House Bots (JS47) ----------
const tvPub = wirePubBots({ bar: $("tvPubBar"), owner: $("tvPubOwner"), send: (m) => sock.send(m) });
const tvBanter = makeBanterLayer($("question"), "tv-banter");
document.querySelector("#question .qhead").appendChild(tvBanter.el);
function syncPubTv() {
  if (!st) return;
  tvPub.sync(st, { visible: st.phase === "lobby" });
  tvBanter.update(st, st.phase === "reveal" || st.phase === "tiebreakReveal" || st.phase === "finished");
}


// ---------- Pub Atmosphere Pack (26 Dec 2026, JS47): door clunk, pub murmur + glass clinks, thinking laps, Manu cameos ----------
{
  const paToast = (id) => { try { toast(MANU_TOAST + (id === "mackerel_oh_merde" ? "" : ""), 3200); } catch {} };
  const pubAtmos = createPubAtmosphere({ scope: "tv", onManu: paToast });
  mountPlayerSettings(document.getElementById("settings"));
  mountOwnerDials(document.getElementById("hostPanel"));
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
  const hud = mountHud({ scope: "tv", getSend: () => (m) => sock.send(m), getPin: () => pin || ($("pinIn") && $("pinIn").value.trim()) || "" });
  const prevRenderHud = render;
  render = function () { prevRenderHud(); window.__hudOffset = offset; try { hud.update(st); } catch (e) { console.warn("hud", e); } };
  window.__hud = hud;
}

// ---------- Landlord post-quiz add-ons (TV) ----------
{
  ensureBreakTV($("stage"));
  const slot = document.createElement("div"); slot.id = "tvLandlordSlot";
  $("winner").appendChild(slot);
  const ctl = mountLandlordAddons(slot, { scope: "tv", send: (m) => sock.send(m), getState: () => st, getOffset: () => offset });
  window.__llTV = ctl;
  const prevRenderLL = render;
  render = function () {
    prevRenderLL();
    if (!st) return;
    ctl.update(st);
    if (st.phase === "finished" && !st.brk) { paintSpotlightTV($("winner"), st); if (!st.spotlight) clearSpotlightClass($("winner")); }
    else clearSpotlightClass($("winner"));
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

// ---------- 1-tap ⛶ Fullscreen toggle (top bar). Hidden when the browser can't do fullscreen. Credit: JS47 ----------
{
  const btn = $("fsBtn");
  const el = document.documentElement;
  const supported = !!(el.requestFullscreen || el.webkitRequestFullscreen);
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  if (btn && supported) {
    btn.classList.remove("hidden");
    const paint = () => { const on = !!fsEl(); btn.textContent = on ? "🗗" : "⛶"; btn.setAttribute("aria-label", on ? "Exit fullscreen" : "Fullscreen"); btn.title = on ? "Exit fullscreen" : "Fullscreen"; btn.classList.toggle("on", on); };
    btn.onclick = () => {
      try {
        if (fsEl()) { const ex = document.exitFullscreen || document.webkitExitFullscreen; if (ex) Promise.resolve(ex.call(document)).catch(() => {}); }
        else { const rq = el.requestFullscreen || el.webkitRequestFullscreen; if (rq) Promise.resolve(rq.call(el)).catch(() => {}); }
      } catch { /* ignore */ }
    };
    document.addEventListener("fullscreenchange", paint);
    document.addEventListener("webkitfullscreenchange", paint);
    paint();
  }
}

const syncQuizDialsTV = mountQuizDialControls((m) => owner(m));
