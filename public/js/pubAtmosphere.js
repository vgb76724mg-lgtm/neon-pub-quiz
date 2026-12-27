// Neon Pub Quiz — Pub Atmosphere Pack (26 Dec 2026, JS47).
// Wooden bar-door clunk on entry, warm pub murmur + spaced pint-glass collection clinks in the lobby /
// waiting-to-start / between-games breather, 3–4 short rotating procedural thinking laps during questions,
// and Manu the Mackerel Man as a rare shuffle-bag cameo in breathers (never mid-question).
// Everything is synthesised in the shared, tap-unlocked Web Audio context (audio.js) and routed through its
// master bus, so the Sound volume slider and 🔊 mute apply. Every call is guarded: no autoplay errors, ever.
import * as A from "./audio.js";

// ---------------- pure helpers (unit-tested in node) ----------------
export const FISH_LAPS = [
  { id: "mackerel_A", url: "/sfx/pub/mackerel_A.mp3" },
  { id: "mackerel_B", url: "/sfx/pub/mackerel_B.mp3" },
  { id: "mackerel_title", url: "/sfx/pub/mackerel_title.mp3" },
  { id: "er_smell_fish", url: "/sfx/pub/er_smell_fish.mp3" },
  { id: "01_sakri_blur_mackerel", url: "/sfx/pub/01_sakri_blur_mackerel.mp3" },
  { id: "mackerel_oh_merde", url: "/sfx/pub/mackerel_oh_merde.mp3", cheeky: true },
];
export const CHEEKY_LAP = "mackerel_oh_merde";
export const MANU_TOAST = "🐟 Manu the Mackerel Man wanders past...";
export const THINKING_LAPS = [
  { id: "funky", name: "Funky Bassline", bpm: 104, bars: 7 },
  { id: "velvet", name: "Velvet Lounge", bpm: 84, bars: 6 },
  { id: "neon", name: "Neon Groove", bpm: 112, bars: 8 },
  { id: "organ", name: "Cheeky Pub Organ", bpm: 120, bars: 8 },
];
export const OWNER_PIN = "4444";
export const ATMOS_DEFAULTS = Object.freeze({ manuOn: true, manuRarity: 3, cheeky: false });
export const PLAYER_DEFAULTS = Object.freeze({ atmosOn: true, atmosVol: 0.8, lapsOn: true, lapsVol: 0.7 });

/** Laps Manu may pick from. Clean Pub (default) leaves out the cheeky one. */
export function manuPool(cheeky) { return FISH_LAPS.filter(l => cheeky || !l.cheeky).map(l => l.id); }

/** Shuffle bag: every item once per bag, never the same item twice in a row across bag edges. */
export function makeShuffleBag(items, rnd = Math.random) {
  let bag = [], last = null;
  const list = () => (typeof items === "function" ? items() : items).slice();
  return {
    next() {
      const all = list();
      if (!all.length) return null;
      bag = bag.filter(x => all.includes(x));
      if (!bag.length) {
        bag = all.slice();
        for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
        if (bag.length > 1 && bag[0] === last) { const k = 1 + Math.floor(rnd() * (bag.length - 1)); [bag[0], bag[k]] = [bag[k], bag[0]]; }
      }
      last = bag.shift();
      return last;
    },
    peekLast() { return last; },
  };
}

export function cleanAtmosSettings(v) {
  const o = Object.assign({}, ATMOS_DEFAULTS, v || {});
  const r = Math.round(Number(o.manuRarity));
  return { manuOn: o.manuOn !== false, manuRarity: Number.isFinite(r) ? Math.max(1, Math.min(5, r)) : 3, cheeky: o.cheeky === true };
}
export function cleanPlayerPrefs(v) {
  const o = Object.assign({}, PLAYER_DEFAULTS, v || {});
  const vol = (x, d) => { const n = Number(x); return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : d; };
  return { atmosOn: o.atmosOn !== false, atmosVol: vol(o.atmosVol, 0.8), lapsOn: o.lapsOn !== false, lapsVol: vol(o.lapsVol, 0.7) };
}

/** Which atmosphere mood a game phase maps to. */
export function moodForPhase(phase) {
  const p = String(phase || "");
  if (!p) return "off";
  if (p === "lobby" || p === "finished") return "breather";
  if (p === "question") return "thinking";
  if (p === "reveal" || p.startsWith("tiebreak")) return "duck";
  return "duck";
}

/** Seconds between Manu checks / chance per check, from the rarity dial (1 = very rare … 5 = now and then). */
export function manuTiming(rarity) {
  const r = Math.max(1, Math.min(5, Math.round(Number(rarity) || 3)));
  return { every: [75, 60, 45, 34, 25][r - 1], chance: [0.35, 0.45, 0.55, 0.65, 0.75][r - 1], firstAfter: [40, 32, 24, 18, 12][r - 1] };
}

export const lapSeconds = (lap) => lap.bars * 4 * 60 / lap.bpm;

// ---------------- browser runtime ----------------
const isBrowser = typeof window !== "undefined" && typeof document !== "undefined";
const PKEY = "npq.pubAtmos.player.v1";
const OKEY = "npq.pubAtmos.owner.v1";
const readLS = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

export const playerPrefs = cleanPlayerPrefs(isBrowser ? readLS(PKEY) : null);
export const ownerCfg = cleanAtmosSettings(isBrowser ? readLS(OKEY) : null);
const listeners = new Set();
function notify() { for (const f of listeners) { try { f(); } catch {} } }
export function setPlayerPrefs(patch) { Object.assign(playerPrefs, cleanPlayerPrefs(Object.assign({}, playerPrefs, patch))); writeLS(PKEY, playerPrefs); notify(); try { engine && engine.refresh(); } catch {} }
export function setOwnerCfg(patch) { Object.assign(ownerCfg, cleanAtmosSettings(Object.assign({}, ownerCfg, patch))); writeLS(OKEY, ownerCfg); notify(); try { engine && engine.refresh(); } catch {} }

let engine = null;
const log = [];
function note(e) { log.push(Object.assign({ at: Math.round(performance.now()) }, e)); if (log.length > 80) log.shift(); }

function midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }

function createEngine(opts) {
  const scope = opts.scope === "tv" ? "tv" : "play";
  const onManu = typeof opts.onManu === "function" ? opts.onManu : null;
  let atmosBus = null, lapBus = null, lapCurve = null, manuBus = null, wiredCtx = null;
  let noiseBuf = null;
  let mood = "off", phase = "", paused = false, secondsLeft = null;
  let bedNodes = null, clinkTimer = null, manuTimer = null, manuBreatherAt = 0;
  let lap = null, lapTimer = null, lapKey = "";
  const lapBag = makeShuffleBag(THINKING_LAPS.map(l => l.id));
  let manuBag = makeShuffleBag(() => manuPool(ownerCfg.cheeky));
  const buffers = new Map();
  let doorPlayed = false, pendingDoor = false, manuPlaying = null;


  function aoaMusicCurve(v) {
    v = Number(v);
    if (!isFinite(v)) return 0;
    v = Math.max(0, Math.min(1, v));
    if (v <= 0.35) return 0;
    const t = (v - 0.35) / 0.65;
    return t * t;
  }
  function syncLapCurve() {
    if (!lapCurve) return;
    let m = 0;
    try { m = A.sound.muted ? 0 : Number(A.sound.master) || 0; } catch { m = 0; }
    const scale = m > 0 ? aoaMusicCurve(m) / m : 0;
    try { lapCurve.gain.value = Math.max(0, Math.min(1, scale)); } catch {}
  }
  const graph = () => { try { return A.audioGraph(); } catch { return { ctx: null, master: null }; } };
  const silenced = () => { try { return !!A.sound.muted || !(Number(A.sound.master) > 0); } catch { return false; } };

  function ready() {
    const g = graph();
    if (!g.ctx || !g.master) return null;
    if (wiredCtx !== g.ctx) {
      wiredCtx = g.ctx;
      atmosBus = g.ctx.createGain(); lapBus = g.ctx.createGain(); lapCurve = g.ctx.createGain(); manuBus = g.ctx.createGain();
      atmosBus.connect(g.master); lapBus.connect(lapCurve).connect(g.master); manuBus.connect(g.master);
      lapCurve.gain.value = 1;
      syncLapCurve();
      atmosBus.gain.value = 0; lapBus.gain.value = 0; manuBus.gain.value = 0.9;
      noiseBuf = null; bedNodes = null;
    }
    return g.ctx;
  }
  function noise(c) {
    if (noiseBuf) return noiseBuf;
    const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } // brown-ish
    noiseBuf = b; return b;
  }
  function ramp(param, v, secs) {
    const c = wiredCtx; if (!c) return;
    try { const t = c.currentTime; param.cancelScheduledValues(t); param.setTargetAtTime(v, t, Math.max(0.02, secs / 3)); } catch { try { param.value = v; } catch {} }
  }

  // ---- warm pub murmur bed ----
  function startBed() {
    const c = ready(); if (!c || bedNodes) return;
    try {
      const src = c.createBufferSource(); src.buffer = noise(c); src.loop = true;
      const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 520; lp.Q.value = 0.6;
      const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 120;
      const g = c.createGain(); g.gain.value = 0.55;
      // slow swell so the room "breathes"
      const lfo = c.createOscillator(); lfo.frequency.value = 0.07;
      const lfoG = c.createGain(); lfoG.gain.value = 0.18;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      const hum = c.createOscillator(); hum.type = "sine"; hum.frequency.value = 82;
      const humG = c.createGain(); humG.gain.value = 0.025;
      src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(atmosBus);
      hum.connect(humG); humG.connect(atmosBus);
      src.start(); lfo.start(); hum.start();
      bedNodes = { src, lfo, hum };
      note({ bed: "start" });
    } catch { bedNodes = null; }
  }

  // ---- pint-glass collection clinks ----
  function clink(at, f, amp) {
    const c = wiredCtx; if (!c) return;
    const t = c.currentTime + at;
    [1, 2.76, 5.4].forEach((m, i) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = "sine"; o.frequency.value = f * m * (1 + (Math.random() - 0.5) * 0.01);
      const d = [0.55, 0.28, 0.14][i];
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(amp / (i + 1), t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(atmosBus); o.start(t); o.stop(t + d + 0.02);
    });
  }
  function glassTray() {
    if (!wiredCtx) return;
    try {
      const n = 2 + Math.floor(Math.random() * 4); // a few glasses on the tray
      let at = 0;
      for (let i = 0; i < n; i++) { clink(at, 1800 + Math.random() * 2200, 0.10 + Math.random() * 0.06); at += 0.06 + Math.random() * 0.16; }
      // soft tray knock
      const c = wiredCtx, t = c.currentTime;
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.12);
      g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g); g.connect(atmosBus); o.start(t); o.stop(t + 0.16);
      note({ clinks: n });
    } catch {}
  }
  function scheduleClinks() {
    clearTimeout(clinkTimer);
    clinkTimer = setTimeout(() => {
      if (mood === "breather" && playerPrefs.atmosOn && !document.hidden) glassTray();
      scheduleClinks();
    }, 4500 + Math.random() * 8000);
  }

  // ---- wooden bar-door clunk ----
  function doorClunk() {
    const c = ready(); if (!c) { pendingDoor = true; return false; }
    pendingDoor = false; doorPlayed = true;
    if (!playerPrefs.atmosOn) { note({ door: "off" }); return false; }
    try {
      const t = c.currentTime + 0.02;
      // creak: slow rising saw through a narrow band
      const cr = c.createOscillator(), cf = c.createBiquadFilter(), cg = c.createGain();
      cr.type = "sawtooth"; cr.frequency.setValueAtTime(140, t); cr.frequency.linearRampToValueAtTime(230, t + 0.42);
      cf.type = "bandpass"; cf.frequency.value = 900; cf.Q.value = 6;
      cg.gain.setValueAtTime(0.0001, t); cg.gain.exponentialRampToValueAtTime(0.05, t + 0.12); cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      cr.connect(cf); cf.connect(cg); cg.connect(atmosBus); cr.start(t); cr.stop(t + 0.5);
      // heavy wooden door thud
      const t1 = t + 0.46;
      const th = c.createOscillator(), tg = c.createGain();
      th.type = "sine"; th.frequency.setValueAtTime(120, t1); th.frequency.exponentialRampToValueAtTime(42, t1 + 0.28);
      tg.gain.setValueAtTime(0.0001, t1); tg.gain.exponentialRampToValueAtTime(0.9, t1 + 0.006); tg.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.38);
      th.connect(tg); tg.connect(atmosBus); th.start(t1); th.stop(t1 + 0.42);
      const nb = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain();
      nb.buffer = noise(c); nf.type = "lowpass"; nf.frequency.value = 380;
      ng.gain.setValueAtTime(0.5, t1); ng.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.16);
      nb.connect(nf); nf.connect(ng); ng.connect(atmosBus); nb.start(t1); nb.stop(t1 + 0.2);
      // brass latch metallic click
      const t2 = t1 + 0.07;
      [2350, 3170, 4720].forEach((f, i) => {
        const o = c.createOscillator(), g = c.createGain();
        o.type = "triangle"; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t2); g.gain.exponentialRampToValueAtTime(0.12 / (i + 1), t2 + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t2 + 0.09);
        o.connect(g); g.connect(atmosBus); o.start(t2); o.stop(t2 + 0.11);
      });
      // brief warm swell of pub murmur
      const sw = c.createBufferSource(), sf = c.createBiquadFilter(), sg = c.createGain();
      sw.buffer = noise(c); sf.type = "bandpass"; sf.frequency.value = 700; sf.Q.value = 0.7;
      sg.gain.setValueAtTime(0.0001, t1); sg.gain.exponentialRampToValueAtTime(0.5, t1 + 0.5); sg.gain.exponentialRampToValueAtTime(0.0001, t1 + 1.8);
      sw.connect(sf); sf.connect(sg); sg.connect(atmosBus); sw.start(t1); sw.stop(t1 + 1.9);
      note({ door: "clunk" });
      doorKnock();
      return true;
    } catch { return false; }
  }
  function doorKnock() {
    // subtle iPhone / Android haptic knock, only when sound is on and volume >= 50%
    try {
      if (A.sound.muted || !(Number(A.sound.master) >= 0.5) || !playerPrefs.atmosOn) { note({ knock: "skipped-quiet" }); return; }
      let v = false;
      try { if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") v = !!navigator.vibrate(45); } catch {}
      if (!v && scope === "play") { const lbl = document.getElementById("hapLbl"); if (lbl) lbl.click(); }
      note({ knock: v ? "vibrate" : "switch" });
    } catch {}
  }

  // ---- thinking laps (procedural, scheduled ahead) ----
  const PATTERNS = {
    funky: { // E minor funk: slap bass + kick/snare + clav chop
      bass: [[40, 0, .5], [40, .75, .25], [43, 1, .5], [45, 1.5, .25], [47, 2, .5], [45, 2.75, .25], [43, 3, .5], [38, 3.5, .5]],
      chords: [[52, 55, 59, 62]], chordAt: [1.5, 3.25], chordType: "square", kick: [0, 1.75, 2.5], snare: [1, 3], hat: "8" },
    velvet: { // velvet lounge: Rhodes-ish 7th chords + soft walking bass + brushed hat
      bass: [[45, 0, 1.8], [52, 2, 1.8]],
      chords: [[57, 60, 64, 67], [53, 57, 60, 64], [50, 53, 57, 60], [52, 56, 59, 62]], chordAt: [0], chordType: "sine", kick: [0], snare: [], hat: "brush" },
    neon: { // neon groove: octave synth bass + bright stabs
      bass: [[36, 0, .4], [48, .5, .3], [36, 1, .4], [46, 1.5, .3], [36, 2, .4], [48, 2.5, .3], [43, 3, .4], [41, 3.5, .3]],
      chords: [[60, 63, 67], [58, 62, 65]], chordAt: [0.5, 2.5], chordType: "sawtooth", kick: [0, 1, 2, 3], snare: [1, 3], hat: "16" },
    organ: { // cheeky pub organ: bouncy bass + organ chords on the off-beats
      bass: [[43, 0, .6], [50, 1, .6], [43, 2, .6], [47, 3, .6]],
      chords: [[55, 59, 62], [55, 59, 62, 65]], chordAt: [0.5, 1.5, 2.5, 3.5], chordType: "organ", kick: [0, 2], snare: [1, 3], hat: "8" },
  };
  function env(c, g, t, peak, a, d) {
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function voice(c, t, freq, dur, type, peak, lp) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = type === "organ" ? "square" : type; o.frequency.value = freq;
    env(c, g, t, peak, 0.012, dur);
    let tail = g;
    if (lp) { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = lp; g.connect(f); tail = f; }
    o.connect(g); tail.connect(lap.out); o.start(t); o.stop(t + dur + 0.05);
    lap.nodes.push(o);
    if (type === "organ") { const o2 = c.createOscillator(), g2 = c.createGain(); o2.type = "sine"; o2.frequency.value = freq * 2; env(c, g2, t, peak * 0.5, 0.012, dur); o2.connect(g2); g2.connect(lap.out); o2.start(t); o2.stop(t + dur + 0.05); lap.nodes.push(o2); }
    if (type === "sine" && lp === 0) { /* noop */ }
  }
  function drum(c, t, kind) {
    if (kind === "kick") {
      const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      env(c, g, t, 0.7, 0.004, 0.16); o.connect(g); g.connect(lap.out); o.start(t); o.stop(t + 0.2); lap.nodes.push(o);
    } else {
      const n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      n.buffer = noise(c); f.type = kind === "snare" ? "bandpass" : "highpass"; f.frequency.value = kind === "snare" ? 1800 : 7000;
      const d = kind === "snare" ? 0.12 : kind === "brush" ? 0.09 : 0.035;
      env(c, g, t, kind === "hat" ? 0.12 : 0.22, 0.003, d); n.connect(f); f.connect(g); g.connect(lap.out); n.start(t); n.stop(t + d + 0.03); lap.nodes.push(n);
    }
  }
  function scheduleBar(c, barStart, bar) {
    const L = lap, P = PATTERNS[L.id], beat = 60 / L.bpm;
    for (const [n, b, d] of P.bass) voice(c, barStart + b * beat, midi(n), d * beat, L.id === "velvet" ? "triangle" : "sawtooth", 0.32, L.id === "velvet" ? 600 : 420);
    const ch = P.chords[bar % P.chords.length];
    for (const b of P.chordAt) for (const n of ch) voice(c, barStart + b * beat, midi(n), 0.45 * beat, P.chordType, P.chordType === "sawtooth" ? 0.05 : 0.09, P.chordType === "sine" ? 0 : 1400);
    for (const b of P.kick) drum(c, barStart + b * beat, "kick");
    for (const b of P.snare) drum(c, barStart + b * beat, "snare");
    if (P.hat === "brush") { for (let b = 0; b < 4; b++) drum(c, barStart + (b + 0.5) * beat, "brush"); }
    else { const step = P.hat === "16" ? 0.25 : 0.5; for (let b = 0; b < 4; b += step) drum(c, barStart + b * beat, "hat"); }
  }
  function startLap(id) {
    // Interval-only music (Gavin, 27 Dec 2026): Thinking Laps are background tunes, so they no longer play during
    // questions or reveals. Background tunes play only in the lobby / breathers (the rotating aoaSfx tune bed).
    note({ lap: id, skipped: "interval-only music" });
    return;
    // eslint-disable-next-line no-unreachable
    const c = ready(); if (!c) return;
    stopLap(0.3);
    const def = THINKING_LAPS.find(l => l.id === id) || THINKING_LAPS[0];
    try {
      const out = c.createGain(); out.gain.value = 1;
      const lift = c.createGain(); lift.gain.value = 1; // final-5s lift
      out.connect(lift); lift.connect(lapBus);
      lap = { id: def.id, def, out, lift, nodes: [], bar: 0, nextBar: c.currentTime + 0.08, startedAt: c.currentTime };
      lapTimer = setInterval(() => {
        if (!lap) return;
        try { while (lap.nextBar < c.currentTime + 0.35) { scheduleBar(c, lap.nextBar, lap.bar); lap.bar++; lap.nextBar += 4 * 60 / lap.def.bpm; } } catch {}
      }, 90);
      note({ lap: def.id, start: true });
    } catch { lap = null; }
  }
  function stopLap(fade = 0.4) {
    clearInterval(lapTimer); lapTimer = null;
    if (!lap) return;
    const L = lap; lap = null;
    try {
      const c = wiredCtx, t = c.currentTime;
      L.out.gain.cancelScheduledValues(t); L.out.gain.setTargetAtTime(0.0001, t, Math.max(0.02, fade / 3));
      setTimeout(() => { for (const n of L.nodes) { try { n.stop(); } catch {} } try { L.out.disconnect(); L.lift.disconnect(); } catch {} }, fade * 1000 + 150);
      note({ lap: L.id, stop: true });
    } catch {}
  }

  // ---- Manu cameo ----
  async function decode(url) {
    if (buffers.has(url)) return buffers.get(url);
    const c = ready(); if (!c) return null;
    try {
      const res = await fetch(url); if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const buf = await new Promise((resolve) => {
        let done = false; const ok = b => { if (!done) { done = true; resolve(b); } }; const bad = () => { if (!done) { done = true; resolve(null); } };
        const r = c.decodeAudioData(arr.slice(0), ok, bad); if (r && r.then) r.then(ok, bad);
      });
      if (buf) buffers.set(url, buf);
      return buf;
    } catch { return null; }
  }
  function preloadManu() { for (const l of FISH_LAPS) decode(l.url); }
  async function playManu(force = false) {
    if (mood !== "breather" && !force) return null;
    if (!ownerCfg.manuOn && !force) return null;
    const id = manuBag.next();
    const lapDef = FISH_LAPS.find(l => l.id === id); if (!lapDef) return null;
    const buf = await decode(lapDef.url);
    if (mood !== "breather" && !force) { note({ manu: id, skipped: "left breather" }); return null; }
    const c = ready();
    if (buf && c) {
      try {
        if (manuPlaying) { try { manuPlaying.stop(); } catch {} }
        const s = c.createBufferSource(); s.buffer = buf; s.connect(manuBus); s.start();
        manuPlaying = s; s.onended = () => { if (manuPlaying === s) manuPlaying = null; };
      } catch {}
    }
    note({ manu: id, played: !!buf });
    if (onManu) { try { onManu(id); } catch {} }
    return id;
  }
  function stopManu() { if (manuPlaying) { try { manuPlaying.stop(); } catch {} manuPlaying = null; } }
  function scheduleManu() {
    clearTimeout(manuTimer);
    if (mood !== "breather" || !ownerCfg.manuOn) return;
    const tm = manuTiming(ownerCfg.manuRarity);
    const since = (performance.now() - manuBreatherAt) / 1000;
    const wait = since < tm.firstAfter ? (tm.firstAfter - since) : tm.every * (0.7 + Math.random() * 0.6);
    manuTimer = setTimeout(() => {
      if (mood === "breather" && ownerCfg.manuOn && !document.hidden && Math.random() < tm.chance) playManu();
      scheduleManu();
    }, wait * 1000);
  }

  // ---- mix ----
  function refresh() {
    const c = ready(); if (!c) return;
    syncLapCurve();
    const atmosLvl = playerPrefs.atmosOn ? playerPrefs.atmosVol : 0;
    const lapLvl = playerPrefs.lapsOn ? playerPrefs.lapsVol : 0;
    if (mood === "breather") { startBed(); ramp(atmosBus.gain, 0.9 * atmosLvl, 1.6); }
    else if (mood === "thinking") ramp(atmosBus.gain, 0.10 * atmosLvl, 1.2); // murmur stays faintly underneath
    else if (mood === "duck") ramp(atmosBus.gain, 0.05 * atmosLvl, 0.8);
    else ramp(atmosBus.gain, 0, 0.5);
    if (lap) stopLap(0.4); // interval-only music: no thinking-lap tunes during questions / reveals
    if (false && mood === "thinking" && lap) {
      const lift = secondsLeft != null && secondsLeft <= 5 && secondsLeft > 0 ? 1.35 : 1;
      ramp(lapBus.gain, 0.42 * lapLvl, 0.8);
      ramp(lap.lift.gain, lift, 1.0);
    } else if (mood === "duck") ramp(lapBus.gain, 0.06 * lapLvl, 0.5);
    else ramp(lapBus.gain, 0, 0.6);
    ramp(manuBus.gain, playerPrefs.atmosOn ? 0.95 * Math.max(0.3, playerPrefs.atmosVol) : 0, 0.3);
  }

  function setPhase(st, left) {
    try {
      if (!st) return;
      secondsLeft = typeof left === "number" ? left : null;
      const ph = String(st.phase || "");
      const nextMood = st.paused ? "duck" : moodForPhase(ph);
      const changed = ph !== phase;
      phase = ph; paused = !!st.paused;
      if (changed && ph === "question" && st.q) {
        const key = (st.code || "") + "|" + st.q.index + "|" + (st.startedAt || "");
        if (key !== lapKey) { lapKey = key; if (playerPrefs.lapsOn) startLap(lapBag.next()); }
      }
      if (nextMood !== mood) {
        const prevMood = mood;
        mood = nextMood;
        if (mood === "breather") { manuBreatherAt = performance.now(); scheduleClinks(); scheduleManu(); if (prevMood !== "off" || ph === "finished") stopLap(0.6); }
        if (mood !== "breather") { clearTimeout(clinkTimer); clearTimeout(manuTimer); stopManu(); }
        if (mood === "off") stopLap(0.3);
        if (ph === "finished" || ph === "lobby") stopLap(0.8);
        note({ mood, phase: ph });
      }
      if (changed && ph === "lobby" && !doorPlayed) doorClunk();
      if (mood === "thinking" && !lap && playerPrefs.lapsOn && ready()) startLap(lapBag.next());
      if (!playerPrefs.lapsOn && lap) stopLap(0.3);
      refresh();
    } catch {}
  }

  // first-tap unlock: build buses, warm Manu clips, play a pending door clunk
  const onTap = () => { setTimeout(() => { try { if (ready()) { preloadManu(); if (pendingDoor && mood === "breather") doorClunk(); refresh(); if (mood === "thinking" && !lap && playerPrefs.lapsOn) startLap(lapBag.next()); } } catch {} }, 30); };
  ["pointerdown", "touchend", "mousedown", "keydown"].forEach(ev => window.addEventListener(ev, onTap, true));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { try { refresh(); } catch {} } });
  document.addEventListener("input", () => { try { syncLapCurve(); } catch {} }, true);
  document.addEventListener("change", () => { try { syncLapCurve(); } catch {} }, true);

  return {
    scope, setPhase, refresh, doorClunk, playManu,
    state: () => ({ mood, phase, lap: lap && lap.id, doorPlayed, pendingDoor, atmosGain: atmosBus ? atmosBus.gain.value : null, lapGain: lapBus ? lapBus.gain.value : null, unlocked: !!ready(), log: log.slice() }),
  };
}

/** Create + wire the atmosphere engine for /play or /tv. */
export function createPubAtmosphere(opts = {}) {
  if (!isBrowser) return null;
  try { engine = createEngine(opts); } catch { engine = null; }
  if (typeof window !== "undefined") window.__npqPub = { state: () => engine && engine.state(), playManu: (f) => engine && engine.playManu(f), door: () => engine && engine.doorClunk(), playerPrefs, ownerCfg, moodForPhase };
  return engine;
}

// ---------------- settings UI ----------------
function row(html) { const d = document.createElement("div"); d.innerHTML = html; return d.firstElementChild; }

/** Player Settings (⚙️): Pub Atmosphere + Thinking Laps on/off and volume. */
export function mountPlayerSettings(sheet) {
  if (!isBrowser || !sheet) return;
  const card = sheet.querySelector(".card") || sheet;
  if (card.querySelector("[data-pubatmos-player]")) return;
  const box = document.createElement("div");
  box.setAttribute("data-pubatmos-player", "");
  box.innerHTML =
    '<hr style="border-color:rgba(255,255,255,.15)">' +
    '<div class="row"><label for="paAtmosOn">🍻 Pub Atmosphere <small class="note">(door clunk, murmur, glass collection)</small></label><input id="paAtmosOn" type="checkbox" data-testid="pa-atmos-on" style="width:28px;height:28px"></div>' +
    '<div class="row"><label for="paAtmosVol">Pub Atmosphere volume</label><input id="paAtmosVol" type="range" min="0" max="100" data-testid="pa-atmos-vol"></div>' +
    '<div class="row"><label for="paLapsOn">🎶 Thinking Laps <small class="note">(short rotating tunes)</small></label><input id="paLapsOn" type="checkbox" data-testid="pa-laps-on" style="width:28px;height:28px"></div>' +
    '<div class="row"><label for="paLapsVol">Thinking Laps volume</label><input id="paLapsVol" type="range" min="0" max="100" data-testid="pa-laps-vol"></div>';
  const done = card.querySelector(".row [data-close]") ? card.querySelector(".row [data-close]").closest(".row") : null;
  if (done) card.insertBefore(box, done); else card.appendChild(box);
  const sync = () => {
    box.querySelector("#paAtmosOn").checked = playerPrefs.atmosOn;
    box.querySelector("#paAtmosVol").value = Math.round(playerPrefs.atmosVol * 100);
    box.querySelector("#paLapsOn").checked = playerPrefs.lapsOn;
    box.querySelector("#paLapsVol").value = Math.round(playerPrefs.lapsVol * 100);
  };
  box.querySelector("#paAtmosOn").onchange = (e) => setPlayerPrefs({ atmosOn: e.target.checked });
  box.querySelector("#paAtmosVol").oninput = (e) => setPlayerPrefs({ atmosVol: Number(e.target.value) / 100 });
  box.querySelector("#paLapsOn").onchange = (e) => setPlayerPrefs({ lapsOn: e.target.checked });
  box.querySelector("#paLapsVol").oninput = (e) => setPlayerPrefs({ lapsVol: Number(e.target.value) / 100 });
  listeners.add(sync); sync();
}

const RARITY_NAMES = ["Very rare", "Rare", "Occasional", "Sometimes", "Now & then"];
/** Owner dials behind PIN 4444: Manu on/off, rarity, Clean Pub / Cheeky (all 6). host = element to append into. */
export function mountOwnerDials(host) {
  if (!isBrowser || !host) return;
  if (host.querySelector("[data-pubatmos-owner]")) return;
  const box = document.createElement("div");
  box.className = "pubowner";
  box.setAttribute("data-pubatmos-owner", "");
  box.setAttribute("data-testid", "pa-owner");
  box.innerHTML =
    '<div class="row pubowner-locked"><label>🐟 Manu the Mackerel Man owner dials</label><input class="pin" type="password" inputmode="numeric" maxlength="4" placeholder="PIN" aria-label="Owner PIN for Manu the Mackerel Man" data-testid="pa-pin"><button type="button" class="btn small" data-testid="pa-pin-go">Unlock</button><span class="err" data-pa-bad></span></div>' +
    '<div class="pubowner-open hidden" data-testid="pa-owner-open">' +
    '<div class="row"><label>🐟 Manu the Mackerel Man cameos</label><input type="checkbox" data-testid="pa-manu-on" style="width:26px;height:26px"></div>' +
    '<div class="row"><label>Manu rarity <b data-pa-rar></b></label><input type="range" min="1" max="5" step="1" data-testid="pa-manu-rarity"></div>' +
    '<div class="row"><label>Manu fish laps</label><span class="seg"><button type="button" data-pa-mode="clean" data-testid="pa-clean">Clean Pub (5)</button><button type="button" data-pa-mode="cheeky" data-testid="pa-cheeky">Cheeky (all 6)</button></span></div>' +
    '</div>';
  host.appendChild(box);
  const locked = box.querySelector(".pubowner-locked"), open = box.querySelector(".pubowner-open");
  const unlock = () => {
    const v = box.querySelector("[data-testid=pa-pin]").value.trim();
    if (v !== OWNER_PIN) { box.querySelector("[data-pa-bad]").textContent = "Wrong PIN"; return; }
    box.querySelector("[data-pa-bad]").textContent = "";
    locked.classList.add("hidden"); open.classList.remove("hidden");
  };
  box.querySelector("[data-testid=pa-pin-go]").onclick = unlock;
  box.querySelector("[data-testid=pa-pin]").addEventListener("keydown", e => { if (e.key === "Enter") unlock(); });
  const sync = () => {
    box.querySelector("[data-testid=pa-manu-on]").checked = ownerCfg.manuOn;
    box.querySelector("[data-testid=pa-manu-rarity]").value = ownerCfg.manuRarity;
    box.querySelector("[data-pa-rar]").textContent = RARITY_NAMES[ownerCfg.manuRarity - 1];
    box.querySelectorAll("[data-pa-mode]").forEach(b => b.classList.toggle("on", (b.dataset.paMode === "cheeky") === ownerCfg.cheeky));
  };
  box.querySelector("[data-testid=pa-manu-on]").onchange = (e) => setOwnerCfg({ manuOn: e.target.checked });
  box.querySelector("[data-testid=pa-manu-rarity]").oninput = (e) => setOwnerCfg({ manuRarity: Number(e.target.value) });
  box.querySelectorAll("[data-pa-mode]").forEach(b => b.onclick = () => setOwnerCfg({ cheeky: b.dataset.paMode === "cheeky" }));
  listeners.add(sync); sync();
}
