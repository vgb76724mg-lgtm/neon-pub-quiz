// Neon Pub Quiz — TV-show buzzer round layer (phone + TV). Credit: JS47.
// Runs after the existing tie/bonus render and restyles it the TV-show way:
// question shown -> "BUZZERS LIVE" -> first buzz (server-decided) -> big name on TV -> answer countdown ->
// correct celebration / wrong re-opens buzzers with the answer kept secret. Own sound + glow layer.
import * as A from "./audio.js?v=fg3";

const isBuzzerPhase = (ph) => ph === "tiebreak" || ph === "bonus" || ph === "tiebreakReveal" || ph === "bonusReveal";
const isReveal = (ph) => ph === "tiebreakReveal" || ph === "bonusReveal";

// ---------- original sounds (synthesised, nothing borrowed) ----------
let ctxRef = null;
function ctx() {
  try { const g = A.audioGraph && A.audioGraph(); if (g && g.ctx) return g; } catch {}
  return null;
}
function out() {
  const g = ctx(); if (!g) return null;
  try { if (A.sound && A.sound.muted) return null; } catch {}
  return g;
}
function env(c, dest, t0, dur, peak) {
  const gn = c.createGain();
  gn.gain.setValueAtTime(0.0001, t0);
  gn.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
  gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  gn.connect(dest);
  return gn;
}
/** Contestant desk buzzer: bright two-tone "bzz-DING" with a short metallic tail. */
export function deskBuzzer() {
  const g = out(); if (!g) return;
  const c = g.ctx, t = c.currentTime, dest = g.master || c.destination;
  [[880, 0], [1175, 0.09]].forEach(([f, at], i) => {
    const o = c.createOscillator(); o.type = i ? "triangle" : "square";
    o.frequency.setValueAtTime(f, t + at);
    o.connect(env(c, dest, t + at, i ? 0.55 : 0.1, i ? 0.32 : 0.16));
    o.start(t + at); o.stop(t + at + 0.6);
  });
  const o2 = c.createOscillator(); o2.type = "sine"; o2.frequency.setValueAtTime(1760, t + 0.09);
  o2.connect(env(c, dest, t + 0.09, 0.4, 0.08)); o2.start(t + 0.09); o2.stop(t + 0.5);
}
/** "Buzzers live" cue: rising three-note chime. */
export function liveCue() {
  const g = out(); if (!g) return;
  const c = g.ctx, t = c.currentTime, dest = g.master || c.destination;
  [523, 659, 988].forEach((f, i) => {
    const o = c.createOscillator(); o.type = "triangle"; o.frequency.setValueAtTime(f, t + i * 0.08);
    o.connect(env(c, dest, t + i * 0.08, 0.22, 0.22)); o.start(t + i * 0.08); o.stop(t + i * 0.08 + 0.25);
  });
}
/** Soft low "nope" for a false start (gentle, not a harsh horn). */
export function softNope() {
  const g = out(); if (!g) return;
  const c = g.ctx, t = c.currentTime, dest = g.master || c.destination;
  const o = c.createOscillator(); o.type = "sine"; o.frequency.setValueAtTime(300, t); o.frequency.exponentialRampToValueAtTime(220, t + 0.25);
  o.connect(env(c, dest, t, 0.28, 0.16)); o.start(t); o.stop(t + 0.3);
}

// ---------- glow layer on the phone ----------
function ensureGlow() {
  let el = document.getElementById("bzGlow");
  if (!el) {
    el = document.createElement("div");
    el.id = "bzGlow";
    el.setAttribute("aria-hidden", "true");
    document.body.appendChild(el);
  }
  return el;
}
function setGlow(mode) {
  const el = ensureGlow();
  if (el.dataset.mode === mode) return;
  el.dataset.mode = mode || "";
  el.className = mode ? "bz-" + mode : "";
}

let lastBuzzSeq = 0, lastStage = "", lastFalseSeq = 0, lastRevealKey = "";
const lines = { wrong: 0, correct: 0 };
const WRONG_LINES = ["Not this time — buzzers open again!", "No luck — buzzers back open!", "Wrong answer — who's next on the buzzers?", "Ooh, close? Buzzers open again!"];
const TIMEOUT_LINES = ["Time's up — buzzers open again!", "Out of time — back to the buzzers!", "Clock's done — buzzers open again!"];
const pick = (arr, key) => { lines[key] = (lines[key] + 1) % arr.length; return arr[lines[key]]; };

function label(tie) { return tie.buzzedLabel || tie.buzzedName || ""; }

/** Phone: call after renderTie(). */
export function phoneBuzzer(st, you) {
  const tie = st && st.tie;
  const pt = document.getElementById("pt");
  if (!tie || !isBuzzerPhase(st.phase) || tie.mode !== "buzzer" || !pt || pt.classList.contains("hidden")) {
    setGlow(""); document.body.classList.remove("bzPhone"); return;
  }
  document.body.classList.add("bzPhone");
  const btn = document.getElementById("buzzBtn");
  const bonus = !!tie.bonus;
  const armed = tie.stage === "armed" && !tie.buzzedPid && !isReveal(st.phase);
  const live = st.phase !== "tiebreakReveal" && st.phase !== "bonusReveal" && !tie.buzzedPid && tie.stage === "buzz";
  const eligible = !!(you && you.tieEligible);
  const fs = !!(you && you.tieFalseStart);
  const iBuzzed = !!(you && you.tieBuzzed);
  const out = !!(you && you.tieOut);
  const head = document.getElementById("tHead"), sub = document.getElementById("tSub"), note = document.getElementById("tNote");
  const tag = bonus ? " · Q" + tie.bonusIndex + "/" + tie.bonusTotal : "";
  const title = bonus ? "⚡ BUZZER ROUND" + tag : "⚡ BUZZER TIE-BREAKER";

  btn.classList.remove("bzReady", "bzLocked", "bzIn", "bzSlow", "bzWait");
  let glow = "";
  const setBtn = (cls, text) => {
    btn.classList.add(cls);
    const lab = btn.querySelector(".buzz-label");
    if (lab) lab.innerHTML = text;
  };

  if (isReveal(st.phase)) {
    const last = tie.history[tie.history.length - 1];
    head.textContent = title;
    if (last && last.correct) {
      sub.textContent = "🎉 " + (last.label || last.name) + " got it! +" + (bonus ? tie.bonusPoints : 50);
      glow = "win";
    } else if (last && last.nobody) {
      sub.textContent = "No buzzes — here's the answer!";
      glow = "locked";
    } else if (tie.hideAnswer) {
      const who = last ? (last.label || last.name) : "";
      sub.textContent = (last && last.choice < 0 ? "⏱ " + who + " ran out of time" : "✗ " + who + " — wrong") + (last && last.penalty ? " (−" + last.penalty + ")" : "");
      note.innerHTML = '<span class="bzGhost">' + esc(tie.passed ? "Buzzers opening again for everyone else…" : "") + "</span>";
      glow = "locked";
    } else {
      glow = "locked";
    }
    if (last && last.correct) celebrate(pt, st.phase + tie.round + last.pid);
  } else if (!tie.buzzedPid) {
    head.textContent = title;
    if (armed) {
      sub.textContent = "Question coming… fingers on buzzers";
      if (eligible && !btn.classList.contains("hidden")) setBtn("bzWait", "FINGERS ON<br>BUZZERS…");
      glow = "wait";
      if (fs) { setBtn("bzLocked", "TOO<br>EARLY!"); note.innerHTML = '<span class="bzGhost">Too early! Your buzzer is locked for 1 second.</span>'; }
    } else {
      sub.textContent = tie.callLine || "BUZZERS LIVE!";
      if (eligible && !btn.classList.contains("hidden")) {
        if (fs) { setBtn("bzLocked", "LOCKED"); note.innerHTML = '<span class="bzGhost">Too early! Your buzzer is locked for 1 second.</span>'; glow = "locked"; }
        else if (out) { setBtn("bzLocked", "LOCKED"); glow = "locked"; }
        else { setBtn("bzReady", "READY<br><small>BUZZ!</small>"); glow = "live"; }
      } else {
        glow = out ? "locked" : "live";
        if (out) note.innerHTML = '<span class="bzGhost">You\'re locked out of this question — back in for the next one.</span>';
      }
    }
  } else {
    head.textContent = title;
    if (iBuzzed) {
      sub.textContent = "YOU'RE IN! Pick your answer";
      if (!btn.classList.contains("hidden")) btn.classList.add("hidden");
      glow = "in";
    } else {
      sub.textContent = "🔒 " + label(tie) + " buzzed first!";
      note.textContent = "Too slow this time — see if they get it right…";
      btn.classList.remove("hidden");
      setBtn("bzSlow", "TOO<br>SLOW");
      glow = "locked";
    }
  }
  // countdown visibility: show the answer countdown to everyone once someone buzzed; hide otherwise
  const timer = document.getElementById("tTimer");
  if (timer) timer.classList.toggle("bzShow", !!tie.buzzedPid && !isReveal(st.phase));
  setGlow(glow);
  soundCues(st, tie, you);
}

function celebrate(root, key) {
  if (lastRevealKey === key) return;
  lastRevealKey = key;
  root.classList.remove("bzCelebrate"); void root.offsetWidth; root.classList.add("bzCelebrate");
}

function soundCues(st, tie, you) {
  const stageKey = st.phase + "|" + tie.round + "|" + tie.stage + "|" + (tie.buzzedPid || "") + "|" + (tie.passed ? 1 : 0);
  if (stageKey !== lastStage) {
    const prev = lastStage;
    lastStage = stageKey;
    if (!isReveal(st.phase) && tie.stage === "buzz" && !tie.buzzedPid && prev) liveCue();
    if (tie.buzzSeq && tie.buzzSeq !== lastBuzzSeq) { lastBuzzSeq = tie.buzzSeq; deskBuzzer(); }
  }
  if (you && you.tieFalseStart && tie.falseStartSeq !== lastFalseSeq) { lastFalseSeq = tie.falseStartSeq; softNope(); }
}

/** TV: call after renderTie(). */
export function tvBuzzer(st) {
  const tie = st && st.tie;
  const root = document.getElementById("tie");
  if (!tie || !isBuzzerPhase(st.phase) || tie.mode !== "buzzer" || !root) { document.body.classList.remove("bzTv"); return; }
  document.body.classList.add("bzTv");
  const bonus = !!tie.bonus;
  const title = document.getElementById("tieTitle"), sub = document.getElementById("tieSub"), call = document.getElementById("tieBuzzCall");
  const tag = bonus ? " · Q" + tie.bonusIndex + "/" + tie.bonusTotal : "";
  let banner = document.getElementById("bzTvName");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "bzTvName";
    banner.className = "hidden";
    root.insertBefore(banner, document.getElementById("tieContenders"));
  }
  banner.classList.add("hidden");
  root.classList.remove("bzHasBuzz");
  const armed = tie.stage === "armed" && !tie.buzzedPid;
  title.textContent = (bonus ? "⚡ BUZZER ROUND" : "⚡ BUZZER TIE-BREAKER") + tag;

  // Show the question on the TV while buzzers are armed/live (TV show: question read, then buzzers live).
  const q = st.q;
  const tieQ = document.getElementById("tieQ"), tieA = document.getElementById("tieAnswers");
  if (!isReveal(st.phase) && !tie.buzzedPid && q) {
    tieQ.classList.remove("hidden");
    tieQ.textContent = q.text;
    tieA.classList.add("hidden"); // options stay hidden until someone buzzes in
  }

  if (isReveal(st.phase)) {
    const last = tie.history[tie.history.length - 1];
    const res = document.getElementById("tieResult");
    res.classList.remove("hidden");
    tieQ.classList.remove("hidden"); tieA.classList.remove("hidden");
    if (q) {
      tieQ.textContent = q.text;
      const key = "bz" + q.text + tie.round + st.phase + (tie.hideAnswer ? "h" : "r") + tie.history.length;
      if (tieA.dataset.key !== key) { tieA.innerHTML = answersHTML(q, { disabled: true }); tieA.dataset.key = key; }
      paintAnswers(tieA, q, { reveal: !tie.hideAnswer, wrongPick: last && !last.correct ? last.choice : null });
    }
    if (last && last.correct) {
      res.innerHTML = '<span class="neon-amber bzBigWin">🎉 ' + esc(last.label || last.name) + " — CORRECT! +" + (bonus ? tie.bonusPoints : 50) + "</span>";
      root.classList.remove("bzCelebrate"); void root.offsetWidth; root.classList.add("bzCelebrate");
    } else if (last && last.nobody) {
      res.innerHTML = '<span style="color:#ff5a6e">No buzzes — the answer is ' + esc(answerText(q)) + "</span>";
    } else if (tie.hideAnswer) {
      const who = last ? (last.label || last.name) : "";
      res.innerHTML = '<span style="color:#ff8a9a">' + esc(who) + (last && last.choice < 0 ? " — TIME'S UP" : " — WRONG") + (last && last.penalty ? " (−" + last.penalty + ")" : "") + '</span> <span class="bzGhost">Buzzers open again!</span>';
    } else if (last) {
      res.innerHTML = '<span style="color:#ff5a6e">' + esc(last.label || last.name) + (last.choice < 0 ? " ran out of time" : " got it wrong") + " — the answer is " + esc(answerText(q)) + "</span>";
    }
  } else if (!tie.buzzedPid) {
    call.classList.remove("hidden");
    call.classList.toggle("armed", armed); call.classList.toggle("live", !armed);
    const txt = armed ? "FINGERS ON BUZZERS…" : (tie.callLine || "BUZZERS LIVE!");
    call.innerHTML = "<span>" + esc(txt) + "</span>";
    sub.textContent = armed ? "Listen to the question…" : ((tie.falseStartNames || []).length ? "Too early: " + tie.falseStartNames.join(", ") + " — locked for 1 second" : (tie.passed ? "Wrong answer — buzzers open again for everyone else!" : "First to buzz gets to answer!"));
  } else {
    sub.textContent = "";
    call.classList.add("hidden");
    banner.classList.remove("hidden");
    banner.innerHTML = '<div class="bzKicker">⚡ BUZZED IN FIRST</div><div class="bzWho">' + esc(label(tie)) + '</div><div class="bzAsk">Your answer?</div>';
    root.classList.add("bzHasBuzz");
    tieA.classList.remove("hidden");
  }
  const timer = document.getElementById("tieTimer");
  if (timer) timer.classList.toggle("bzShow", !!tie.buzzedPid && !isReveal(st.phase));
  soundCues(st, tie, null);
}

function answerText(q) { return q && q.options && Number.isInteger(q.answer) ? ["A", "B", "C", "D"][q.answer] + " · " + q.options[q.answer] : ""; }
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
let answersHTML = () => "", paintAnswers = () => {};
export function bindHelpers(h) { answersHTML = h.answersHTML; paintAnswers = h.paintAnswers; }

/** Countdown numbers for the answer clock, shared by phone + TV loops. */
export function buzzerClock(st, offset, ids) {
  if (!st || !st.tie || st.tie.mode !== "buzzer") return false;
  if (st.phase !== "bonus" && st.phase !== "tiebreak") return false;
  const scale = st.timeScale || 1;
  const rem = remaining(st, offset) / 1000 / scale;
  const tie = st.tie;
  const total = tie.buzzedPid ? (tie.answerSeconds || 6) : ((tie.buzzWindowLeftMs || (tie.bonus ? 12000 : 15000)) / 1000 + (tie.stage === "armed" ? 2.5 : 0));
  const s = document.getElementById(ids.secs), b = document.getElementById(ids.bar), w = document.getElementById(ids.wrap);
  if (s) s.textContent = Math.max(0, Math.ceil(rem));
  if (b) b.style.width = Math.max(0, Math.min(100, rem / total * 100)) + "%";
  if (w) w.classList.toggle("urgent", rem <= 3 && rem > 0 && !!tie.buzzedPid);
  return true;
}
let remaining = () => 0;
export function bindRemaining(fn) { remaining = fn; }
