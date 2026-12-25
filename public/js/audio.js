// Neon Pub Quiz — original Web Audio sounds (synthesised, no samples). Credit: JS47.
// Layers: master volume, tick volume, mute. Unlocked on first tap for iPhone / mobile.
const KEY = "npq.sound.v1";
const safe = (s) => { try { return JSON.parse(s || "{}") || {}; } catch { return {}; } };
export const sound = Object.assign({ master: 0.8, tick: 0.9, muted: false }, safe(localStorage.getItem(KEY)));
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

const EVS = ["touchend", "pointerdown", "mousedown", "keydown"];
function firstTap() { unlock(); if (ctx && ctx.state === "running") EVS.forEach(ev => window.removeEventListener(ev, firstTap, true)); }
EVS.forEach(ev => window.addEventListener(ev, firstTap, true));
window.addEventListener("pointerdown", () => { if (ctx && ctx.state !== "running") unlock(); }, true);
document.addEventListener("visibilitychange", () => { if (!document.hidden && ctx && ctx.state !== "running") unlock(); });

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
