// Neon Pub Quiz — original Web Audio sounds (synthesised, no samples). Credit: JS47.
// Layers: master volume, tick volume, mute. Unlocked on first tap for iPhone / mobile.
const KEY = "npq.sound.v1";
const safe = (s) => { try { return JSON.parse(s || "{}") || {}; } catch { return {}; } };
export const sound = Object.assign({ master: 0.8, tick: 0.9, muted: false }, safe(typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null));
let ctx = null, masterGain = null, tickGain = null;

function save() { try { localStorage.setItem(KEY, JSON.stringify(sound)); } catch {} }

export function unlock() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ctx = new AC();
      masterGain = ctx.createGain(); tickGain = ctx.createGain();
      masterGain.connect(ctx.destination); tickGain.connect(masterGain);
      apply();
      // iOS: play a silent buffer to fully unlock
      const b = ctx.createBuffer(1, 1, 22050); const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(0);
    }
    if (ctx.state !== "running") { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
  } catch {}
}
function apply() {
  if (!ctx) return;
  masterGain.gain.value = sound.muted ? 0 : sound.master;
  tickGain.gain.value = sound.tick;
}
export function setSound(patch) { Object.assign(sound, patch); apply(); save(); }
export function isUnlocked() { return !!ctx && ctx.state === "running"; }
/** Shared unlocked context + master bus for plug-in layers (Pub Atmosphere Pack). Null ctx until the first tap. */
export function audioGraph() { return { ctx, master: masterGain }; }

const EVS = ["touchend", "pointerdown", "mousedown", "keydown"];
function firstTap() { unlock(); if (ctx && ctx.state === "running") EVS.forEach(ev => window.removeEventListener(ev, firstTap, true)); }
if (typeof window !== "undefined") { EVS.forEach(ev => window.addEventListener(ev, firstTap, true));
window.addEventListener("pointerdown", () => { if (ctx && ctx.state !== "running") unlock(); }, true); }
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (!document.hidden && ctx && ctx.state !== "running") unlock(); });

function tone({ freq = 440, end = null, dur = 0.12, type = "sine", gain = 0.5, at = 0, out = null, attack = 0.004 }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + at;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (end) o.frequency.exponentialRampToValueAtTime(end, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(out || masterGain);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
function noise({ dur = 0.05, gain = 0.3, at = 0, hp = 2000, out = null }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + at;
  const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const s = ctx.createBufferSource(); s.buffer = b;
  const f = ctx.createBiquadFilter(); f.type = "highpass"; f.frequency.value = hp;
  const g = ctx.createGain(); g.gain.value = gain;
  s.connect(f); f.connect(g); g.connect(out || masterGain); s.start(t0);
}

// Final-seconds tick: a crisp "neon pulse" — short bright click + a glassy ping, alternating high/low (tick / tock),
// getting a touch louder and brighter as the clock runs down. Original; not a melody.
export function tick(secondsLeft) {
  if (!ctx) return;
  const k = Math.max(0, Math.min(1, (6 - secondsLeft) / 6)); // 0 at 6s -> 1 at 0s
  const high = Math.round(secondsLeft) % 2 === 0;
  const f = high ? 1760 : 1320;
  const g = 0.35 + 0.35 * k;
  noise({ dur: 0.025, gain: 0.25 + 0.2 * k, hp: 3500, out: tickGain });
  tone({ freq: f, dur: 0.07, type: "triangle", gain: g, out: tickGain });
  tone({ freq: f * 2.01, dur: 0.04, type: "sine", gain: g * 0.35, out: tickGain });
  if (secondsLeft <= 1.2) tone({ freq: 220, end: 110, dur: 0.18, type: "sine", gain: 0.35, out: tickGain });
}
export function lockIn() { tone({ freq: 900, end: 1500, dur: 0.08, type: "square", gain: 0.18 }); noise({ dur: 0.03, gain: 0.2, hp: 2500 }); }
export function correct() { [660, 880, 1320].forEach((f, i) => tone({ freq: f, dur: 0.16, type: "triangle", gain: 0.35, at: i * 0.09 })); }
export function wrong() { tone({ freq: 220, end: 140, dur: 0.35, type: "sawtooth", gain: 0.22 }); tone({ freq: 233, end: 150, dur: 0.35, type: "square", gain: 0.1 }); }
export function buzzer() {
  // pub quiz horn: two detuned saws with a growl
  tone({ freq: 180, end: 150, dur: 0.55, type: "sawtooth", gain: 0.35 });
  tone({ freq: 226, end: 190, dur: 0.55, type: "square", gain: 0.18 });
  tone({ freq: 90, dur: 0.55, type: "sawtooth", gain: 0.25 });
}
export function buzzOpen() { [520, 780].forEach((f, i) => tone({ freq: f, dur: 0.12, type: "square", gain: 0.18, at: i * 0.12 })); }
export function fanfare() {
  const seq = [[392, 0], [523, 0.14], [659, 0.28], [784, 0.42], [659, 0.62], [784, 0.74], [1046, 0.88]];
  for (const [f, at] of seq) { tone({ freq: f, dur: 0.26, type: "triangle", gain: 0.32, at }); tone({ freq: f / 2, dur: 0.26, type: "sine", gain: 0.18, at }); }
  [523, 659, 784, 1046].forEach(f => tone({ freq: f, dur: 1.1, type: "triangle", gain: 0.2, at: 1.15 }));
}
export function timeUp() { tone({ freq: 440, end: 330, dur: 0.3, type: "triangle", gain: 0.3 }); }

// ---- Fairground sound laps (26 Dec 2026, JS47): Gavin-approved MP3 laps from Seaside Bingo, played through the
// unlocked Web Audio context. iOS Safari safe: fetched + decoded once (warmed on the first unlock tap) and played via
// AudioBufferSourceNode, so they fire instantly from WebSocket state updates. Routed through masterGain, so they follow
// the Sound volume slider and the 🔊 mute. If a lap can't be decoded/played, the old synth cue plays instead.
const LAP_URLS = {
  win: "/sfx/fairground_win.mp3",
  buzzer: "/sfx/false_call_buzzer.mp3",
  boo: "/sfx/false_call_boo_crowd.mp3",
  between: "/sfx/between_rounds_bell.mp3",
  horn: "/sfx/clown_horn_honk.mp3",
  line: "/sfx/line_win_clap_grumble.mp3",
};
const lapBuffers = new Map(), lapPending = new Map();
export const lapLog = [];
function lapNote(e) { lapLog.push({ at: Math.round(performance.now()), ...e }); if (lapLog.length > 60) lapLog.shift(); }
function decodeLap(name) {
  if (lapBuffers.has(name)) return Promise.resolve(lapBuffers.get(name));
  if (lapPending.has(name)) return lapPending.get(name);
  if (!ctx || typeof fetch !== "function") return Promise.resolve(null);
  const c = ctx;
  const p = (async () => {
    try {
      const res = await fetch(LAP_URLS[name]);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const arr = await res.arrayBuffer();
      const buf = await new Promise((resolve, reject) => {
        let done = false;
        const ok = b => { if (!done) { done = true; resolve(b); } };
        const bad = e => { if (!done) { done = true; reject(e); } };
        const r = c.decodeAudioData(arr.slice(0), ok, bad); // callback form keeps old iOS Safari happy
        if (r && r.then) r.then(ok, bad);
      });
      lapBuffers.set(name, buf);
      return buf;
    } catch { return null; }
    finally { lapPending.delete(name); }
  })();
  lapPending.set(name, p);
  return p;
}
export function preloadFairgroundLaps() { if (!ctx) return; for (const k of Object.keys(LAP_URLS)) decodeLap(k); }
// Warm the laps as soon as the audio context is unlocked by the first tap.
if (typeof window !== "undefined") { EVS.forEach(ev => window.addEventListener(ev, () => preloadFairgroundLaps(), true));
window.addEventListener("pointerdown", () => preloadFairgroundLaps(), true); }

const lapLive = {};
function startLap(name, buf, { when = 0, gain = 1 } = {}) {
  const prev = lapLive[name];
  if (prev) { try { prev.stop(0); } catch {} }
  const src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = buf;
  g.gain.value = gain;
  src.connect(g); g.connect(masterGain || ctx.destination);
  lapLive[name] = src;
  src.onended = () => { if (lapLive[name] === src) delete lapLive[name]; };
  src.start(ctx.currentTime + Math.max(0, when));
  lapNote({ lap: name, played: true, when, ctxState: ctx.state });
}
function silenced() { return sound.muted || !(sound.master > 0); }
/** Play a lap; fallback() is the old synth cue, used only if the MP3 can't be decoded/played in time. */
function playLap(name, fallback, opts = {}) {
  unlock();
  if (silenced()) { lapNote({ lap: name, played: false, reason: "muted" }); return false; }
  if (!ctx) { try { fallback && fallback(); } catch {} return false; }
  const useFallback = why => { lapNote({ lap: name, played: false, fallback: true, reason: why }); try { fallback && fallback(); } catch {} };
  if (lapBuffers.has(name)) { try { startLap(name, lapBuffers.get(name), opts); return true; } catch { useFallback("start failed"); return false; } }
  let settled = false;
  const timer = setTimeout(() => { if (!settled) { settled = true; useFallback("decode slow"); } }, 700);
  decodeLap(name).then(buf => {
    if (settled) return; settled = true; clearTimeout(timer);
    if (!buf) { useFallback("decode failed"); return; }
    try { if (ctx.state !== "running") { const r = ctx.resume(); if (r && r.catch) r.catch(() => {}); } startLap(name, buf, opts); }
    catch { useFallback("start failed"); }
  }).catch(() => { if (!settled) { settled = true; clearTimeout(timer); useFallback("decode error"); } });
  return true;
}
/** Wrong answer / bad buzz Part 1: alternate the comic wah-wah buzzer and the clown horn (shuffle bag of two). */
let wrongBag = [], lastWrong = null;
export function nextWrongLap() {
  if (!wrongBag.length) {
    wrongBag = Math.random() < 0.5 ? ["buzzer", "horn"] : ["horn", "buzzer"];
    if (lastWrong && wrongBag[0] === lastWrong) wrongBag.reverse();
  }
  lastWrong = wrongBag.shift();
  return lastWrong;
}
export function wrongAnswerLap() { return nextWrongLap() === "horn" ? playLap("horn", wrong) : playLap("buzzer", wrong); }
/** Room whiff / nobody correct: buzzer (or clown horn) straight away, then the pub crowd boo ~0.6 s later. */
export function roomWhiff(gap = 0.6) { const a = wrongAnswerLap(); playLap("boo", null, { when: gap }); return a; }
/** Reveal with correct answer(s) / round leader: polite pub clap + cheeky crowd grumble. */
export function clapGrumble() { return playLap("line", correct); }
/** New game / between rounds: seaside calliope + brass bell dings. */
export function betweenRoundsBell() { return playLap("between", null); }
/** Final Quiz Champion podium: the full fairground win lap. */
export function championWin() { return playLap("win", fanfare); }
if (typeof window !== "undefined") window.__npqSfx = { lapLog, lapBuffers: () => [...lapBuffers.keys()], sound };

// ---- Lights Down studio tension (26 Dec 2026, JS47): Gavin-approved original MP3s.
// lights_down_drop, tension_pulse (loop), big_reveal_hit, final_5s_ticks (sliced 2s / 3s / 5s).
// Played through the unlocked Web Audio context and masterGain, so Sound volume and mute apply.
// Beds (drop, pulse, countdown) are stopped the instant reveal / podium / lobby arrives.
Object.assign(LAP_URLS, {
  lightsDown: "/sfx/lights_down_drop.mp3",
  tension: "/sfx/tension_pulse.mp3",
  revealHit: "/sfx/big_reveal_hit.mp3",
  ticks: "/sfx/final_5s_ticks.mp3",
});

const studioLive = { drop: null, tension: null, ticks: null, hit: null };
const studioStarting = { drop: false, tension: false, ticks: false, hit: false };
let studioGen = 0;
const countdownFired = new Set();

function stopStudioNode(key, fade = 0.04) {
  studioStarting[key] = false;
  const node = studioLive[key];
  if (!node) return;
  studioLive[key] = null;
  try {
    const t = ctx ? ctx.currentTime : 0;
    if (node.gain && ctx) {
      node.gain.gain.cancelScheduledValues(t);
      node.gain.gain.setValueAtTime(Math.max(0.0001, node.gain.gain.value), t);
      node.gain.gain.exponentialRampToValueAtTime(0.0001, t + fade);
      node.src.stop(t + fade + 0.01);
    } else node.src.stop(0);
  } catch { try { node.src.stop(0); } catch {} }
}

/** Stop drop, tension loop and countdown slice. Reveal hit is left to finish unless asked. */
export function stopStudioBeds({ hit = false } = {}) {
  studioGen++;
  stopStudioNode("drop");
  stopStudioNode("tension", 0.06);
  stopStudioNode("ticks", 0.03);
  if (hit) stopStudioNode("hit", 0.03);
}

function startStudio(key, buf, { gain = 1, loop = false, offset = 0, duration = null, when = 0 } = {}) {
  stopStudioNode(key, 0.02);
  const src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = buf;
  if (loop) {
    src.loop = true;
    // keep the loop inside the decoded audio, away from any encoder padding at the edges
    const pad = Math.min(0.02, buf.duration / 8);
    src.loopStart = pad;
    src.loopEnd = Math.max(pad + 0.05, buf.duration - pad);
  }
  g.gain.value = gain;
  src.connect(g); g.connect(masterGain || ctx.destination);
  const node = { src, gain: g };
  studioLive[key] = node;
  src.onended = () => { if (studioLive[key] === node) studioLive[key] = null; };
  const t0 = ctx.currentTime + Math.max(0, when);
  if (duration != null) src.start(t0, offset, duration);
  else if (offset) src.start(t0, offset);
  else src.start(t0);
  lapNote({ lap: key, played: true, offset, duration, loop, ctxState: ctx.state });
  return node;
}

function playStudio(key, name, opts) {
  unlock();
  if (silenced()) { lapNote({ lap: key, played: false, reason: "muted" }); return false; }
  if (!ctx) return false;
  const gen = studioGen;
  studioStarting[key] = true;
  const go = buf => {
    if (!studioStarting[key]) return;
    studioStarting[key] = false;
    if (!buf || gen !== studioGen) return;
    try {
      if (ctx.state !== "running") { const r = ctx.resume(); if (r && r.catch) r.catch(() => {}); }
      startStudio(key, buf, opts);
    } catch { lapNote({ lap: key, played: false, reason: "start failed" }); }
  };
  if (lapBuffers.has(name)) { go(lapBuffers.get(name)); return true; }
  decodeLap(name).then(go).catch(() => {});
  return true;
}

/** Final-stretch question or tie-breaker starts. */
export function lightsDownDrop() { return playStudio("drop", "lightsDown", { gain: 0.9 }); }

/** Gentle loop under final-stretch questions and tie-breakers. */
export function startTensionPulse() {
  if (studioLive.tension || studioStarting.tension) return true;
  return playStudio("tension", "tension", { gain: 0.35, loop: true });
}
export function stopTensionPulse() { stopStudioNode("tension", 0.06); }

/**
 * Countdown slice of final_5s_ticks.mp3, once per question key.
 * len 2 -> offset 3.0, duration 2.0; len 3 -> offset 2.0, duration 3.0; len 5 -> offset 0, duration 5.0.
 */
export function countdownSlice(len, key) {
  const L = len === 5 ? 5 : len === 3 ? 3 : 2;
  const id = String(key || "") + "|" + L;
  if (countdownFired.has(id)) return false;
  countdownFired.add(id);
  if (countdownFired.size > 80) countdownFired.delete(countdownFired.values().next().value);
  const offset = 5 - L;
  return playStudio("ticks", "ticks", { gain: 0.95, offset, duration: L });
}
export function stopCountdownSlice() { stopStudioNode("ticks", 0.03); }

/** Final-stretch reveal, tie-breaker reveal, or champion podium. */
export function bigRevealHit(gain = 0.85) { return playStudio("hit", "revealHit", { gain }); }

export function studioLiveKeys() { return Object.keys(studioLive).filter(k => studioLive[k]); }

/**
 * Which countdown length a question uses.
 * Tie-breaker, last third, or final 5 questions -> 5s.
 * First third -> 2s. Middle third -> 3s.
 */
export function countdownLengthFor(st) {
  if (!st) return 2;
  if (String(st.phase || "").startsWith("tiebreak")) return 5;
  const q = st.q;
  if (!q || !q.total) return 2;
  const total = q.total, idx = q.index;
  if (idx >= Math.floor(total * 2 / 3) || idx >= total - 5) return 5;
  if (idx < Math.floor(total / 3)) return 2;
  return 3;
}

/** Lights Down + tension: last 5 questions of the game, or any tie-breaker. */
export function isLightsDownMoment(st) {
  if (!st) return false;
  if (String(st.phase || "").startsWith("tiebreak")) return true;
  const q = st.q;
  if (!q || !q.total) return false;
  return q.index >= q.total - 5;
}

if (typeof window !== "undefined" && window.__npqSfx) {
  window.__npqSfx.studioLive = studioLiveKeys;
  window.__npqSfx.countdownLengthFor = countdownLengthFor;
  window.__npqSfx.isLightsDownMoment = isLightsDownMoment;
}
