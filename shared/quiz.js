// Neon Pub Quiz Mk 2 — shared rules: question picking, answer checking, scoring, ranking. Credit: JS47.
// Free play only: fun points, no cash, no cash-out.
// Six question types mixed inside one normal game (no separate round modes):
//   mcq, tv_picture, odd_one_out  -> pick one of A/B/C/D
//   wheres_ball                  -> drop a pin (x, y in 0..100)
//   closest_guess                -> a number
//   put_in_order                 -> arrange 4 items
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const MAX_PLAYERS = 30;
export const LETTERS = ["A", "B", "C", "D"];
export const SCORE = { base: 100, speedMax: 50, streakBonus: 25, streakFrom: 3, tiebreakWin: 50 };
export const RESERVED_OWNER_NAMES = ["gav", "gavin"];
export function isReservedOwnerName(name) {
  const t = String(name || "").trim().toLowerCase();
  return t === "gav" || t === "gavin";
}
export const RESERVED_NAME_MSG = "Plain Gav / Gavin is reserved for the owner. Add something to it, like Gav B, Big Gav or Gavin 2.";

export const QTYPES = ["mcq", "tv_picture", "odd_one_out", "wheres_ball", "closest_guess", "put_in_order"];
export const CHOICE_TYPES = ["mcq", "tv_picture", "odd_one_out"];
export const TYPE_LABEL = {
  mcq: "Multiple Choice", tv_picture: "TV Picture Clue", odd_one_out: "Odd One Out",
  wheres_ball: "Where's the Ball?", closest_guess: "Closest Guess", put_in_order: "Put in Order",
};
export const qType = (q) => (q && QTYPES.includes(q.type)) ? q.type : "mcq";
export const isChoiceType = (q) => CHOICE_TYPES.includes(qType(q));

export function loadPack(file = path.join(ROOT, "packs", "classic_pub_01.json")) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/**
 * Default game bank: classic pub pack pooled with the British Pub-Night pack,
 * the Rotherham, Dalton & St Leonard's Local Legends pack, the British Pub Extra 100 pack
 * and the Batch 300 pack (285 questions + 15 tie-breakers).
 * loadPack() with no path stays the classic pack, so existing checks keep their original bank.
 * loadPack(explicitPath) still reads that one file.
 */
export const POOLED_PACK_FILES = [
  path.join(ROOT, "packs", "classic_pub_01.json"),
  path.join(ROOT, "packs", "british_pub_night_150.json"),
  path.join(ROOT, "packs", "rotherham_local_legends_30.json"),
  path.join(ROOT, "packs", "british_pub_extra_100.json"),
  path.join(ROOT, "packs", "batch_300_questions.json"),
  path.join(ROOT, "packs", "fresh_stir_js47.json"),
];
export function loadGamePack(files = POOLED_PACK_FILES) {
  const packs = files.map(f => loadPack(f));
  const rounds = [];
  const seenRound = new Map(); // id -> round name
  // A later pack may reuse a round id for a different round (Rotherham "sport" vs Terrace & Track).
  // Keep both: give the later round a unique id and point that pack's questions at it.
  const remaps = packs.map(() => ({}));
  packs.forEach((pack, pi) => {
    for (const r of pack.rounds || []) {
      if (!seenRound.has(r.id)) {
        seenRound.set(r.id, r.name);
        rounds.push(r);
        continue;
      }
      if (seenRound.get(r.id) === r.name) continue;
      // Earlier pooled packs already share ids on purpose; only split a later local pack
      // whose round id would otherwise inherit another pack's name and category.
      if (!String(pack.pack || "").startsWith("rotherham_")) continue;
      const prefix = String(pack.pack || "pack").replace(/[^a-z0-9]+/gi, "_");
      let nid = prefix + "_" + r.id;
      let n = 2;
      while (seenRound.has(nid)) nid = prefix + "_" + r.id + "_" + (n++);
      seenRound.set(nid, r.name);
      rounds.push({ ...r, id: nid });
      remaps[pi][r.id] = nid;
    }
  });
  const questions = [];
  const tiebreakers = [];
  const seenQ = new Set();
  const take = (q, pi) => {
    const nid = remaps[pi][q.round];
    return nid ? { ...q, round: nid } : q;
  };
  packs.forEach((pack, pi) => {
    for (const q of pack.questions || []) {
      if (seenQ.has(q.id)) continue;
      seenQ.add(q.id);
      questions.push(take(q, pi));
    }
    for (const q of pack.tiebreakers || []) {
      if (seenQ.has(q.id)) continue;
      seenQ.add(q.id);
      tiebreakers.push(take(q, pi));
    }
  });
  const base = packs[0] || {};
  return {
    ...base,
    pack: "neon_pub_pooled",
    title: "Neon Pub Quiz — pooled pub bank",
    rounds,
    questions,
    tiebreakers,
    pooledFrom: packs.map(p => p.pack),
  };
}

const distinct4 = (arr) => Array.isArray(arr) && arr.length === 4 && arr.every(o => typeof o === "string" && o.trim()) && new Set(arr.map(o => o.trim().toLowerCase())).size === 4;

/** Validates one question according to its type. */
export function validateQuestion(q) {
  const errs = [];
  if (!q || typeof q !== "object") return ["not an object"];
  if (q.type !== undefined && !QTYPES.includes(q.type)) errs.push("unknown type " + q.type);
  if (typeof q.q !== "string" || !q.q.trim()) errs.push("missing question text");
  const t = qType(q);
  if (CHOICE_TYPES.includes(t)) {
    if (!Array.isArray(q.options) || q.options.length !== 4) errs.push("needs exactly 4 options");
    else {
      if (q.options.some(o => typeof o !== "string" || !o.trim())) errs.push("empty option");
      if (new Set(q.options.map(o => String(o).trim().toLowerCase())).size !== 4) errs.push("duplicate options");
    }
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) errs.push("answer must be 0-3");
    if (t === "tv_picture" && (typeof q.art !== "string" || !q.art)) errs.push("tv_picture needs art");
    if (t === "odd_one_out") {
      if (typeof q.why !== "string" || !q.why.trim()) errs.push("odd_one_out needs a why line");
      if (q.icons && (!Array.isArray(q.icons) || q.icons.length !== 4)) errs.push("icons must have 4 entries");
    }
  } else if (t === "wheres_ball") {
    if (typeof q.art !== "string" || !q.art) errs.push("wheres_ball needs art");
    if (!q.ball || !Number.isFinite(q.ball.x) || !Number.isFinite(q.ball.y) || q.ball.x < 0 || q.ball.x > 100 || q.ball.y < 0 || q.ball.y > 100) errs.push("ball must be x,y in 0..100");
  } else if (t === "closest_guess") {
    if (!Number.isFinite(q.answer)) errs.push("closest_guess needs a numeric answer");
    if (!Number.isFinite(q.min) || !Number.isFinite(q.max) || !(q.min < q.max)) errs.push("closest_guess needs min < max");
    else if (Number.isFinite(q.answer) && (q.answer < q.min || q.answer > q.max)) errs.push("answer outside min..max");
    if (q.step !== undefined && !(Number.isFinite(q.step) && q.step > 0)) errs.push("bad step");
  } else if (t === "put_in_order") {
    if (!distinct4(q.items)) errs.push("put_in_order needs 4 distinct items (in the correct order)");
    if (typeof q.orderLabel !== "string" || !q.orderLabel.trim()) errs.push("put_in_order needs orderLabel");
  }
  return errs;
}

export function validatePack(pack) {
  const errs = [];
  const ids = new Set();
  const rounds = new Set((pack.rounds || []).map(r => r.id));
  for (const q of [...(pack.questions || []), ...(pack.tiebreakers || [])]) {
    for (const e of validateQuestion(q)) errs.push((q && q.id) + ": " + e);
    if (ids.has(q.id)) errs.push(q.id + ": duplicate id");
    ids.add(q.id);
    if (pack.questions.includes(q) && !rounds.has(q.round)) errs.push(q.id + ": unknown round " + q.round);
  }
  for (const q of pack.tiebreakers || []) if (!isChoiceType(q)) errs.push(q.id + ": tie-breakers must be A/B/C/D");
  if ((pack.questions || []).length < 30) errs.push("pack needs at least 30 questions");
  if ((pack.tiebreakers || []).length < 3) errs.push("pack needs at least 3 tie-breakers");
  return errs;
}

export function shuffle(arr, rnd = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const QUESTION_COUNTS = [10, 20, 30];
// How many of each type a game aims for, so every game naturally mixes the ways of answering.
const TYPE_PLAN = {
  10: { mcq: 4, tv_picture: 1, odd_one_out: 1, wheres_ball: 1, closest_guess: 2, put_in_order: 1 },
  20: { mcq: 8, tv_picture: 3, odd_one_out: 2, wheres_ball: 2, closest_guess: 3, put_in_order: 2 },
  30: { mcq: 12, tv_picture: 4, odd_one_out: 4, wheres_ball: 3, closest_guess: 4, put_in_order: 3 },
};
export { TYPE_PLAN };

/**
 * Pick a type mix (TYPE_PLAN), preferring a spread of rounds inside each type.
 * Never repeats a question within a game.
 * Across games: used lists ids already asked in this room/host. Fresh (unused) questions are taken first;
 * only when the unused bank runs dry is the bank recycled (questions already chosen for THIS game are still never repeated).
 * Returns an array of prepared questions; .recycled; .freshUsed (store as the new usedQuestionIds).
 */
export function pickQuestions(pack, count, rnd = Math.random, used = [], opts = {}) {
  const n = QUESTION_COUNTS.includes(Number(count)) ? Number(count) : 20;
  let all = pack.questions;
  if (Array.isArray(opts.categoriesOff) && opts.categoriesOff.length) {
    const off = new Set(opts.categoriesOff);
    const kept = all.filter(q => !off.has(categoryOf(q)));
    if (kept.length >= n) all = kept;
  }
  let usedSet = new Set((used || []).filter(id => all.some(q => q.id === id)));
  let recycled = false;
  if (all.every(q => usedSet.has(q.id))) { usedSet = new Set(); recycled = true; }
  const chosen = [];
  const chosenIds = new Set();
  const roundUse = {};
  const take = (pool) => {
    // prefer the round used least so far in this game
    const best = pool.slice().sort((a, b) => (roundUse[a.round] || 0) - (roundUse[b.round] || 0));
    const minUse = best.length ? (roundUse[best[0].round] || 0) : 0;
    const cands = shuffle(best.filter(q => (roundUse[q.round] || 0) === minUse), rnd);
    const q = cands[0];
    if (!q) return false;
    chosen.push(q); chosenIds.add(q.id); roundUse[q.round] = (roundUse[q.round] || 0) + 1;
    return true;
  };
  const plan = TYPE_PLAN[n];
  for (const t of QTYPES) {
    for (let k = 0; k < plan[t]; k++) take(all.filter(q => qType(q) === t && !usedSet.has(q.id) && !chosenIds.has(q.id)));
  }
  // top up from any fresh question if a type ran short
  while (chosen.length < n && take(all.filter(q => !usedSet.has(q.id) && !chosenIds.has(q.id)))) { /* keep topping up from fresh questions */ }
  let cycleUsed = new Set([...usedSet, ...chosenIds]);
  if (chosen.length < n) {
    recycled = true;
    const refill = [];
    while (chosen.length < n) {
      const before = chosen.length;
      if (!take(all.filter(q => !chosenIds.has(q.id)))) break;
      if (chosen.length > before) refill.push(chosen[chosen.length - 1].id);
    }
    cycleUsed = new Set(refill);
  }
  // Interleave types so the same way of answering rarely comes twice in a row.
  const byType = {};
  for (const q of shuffle(chosen, rnd)) (byType[qType(q)] ||= []).push(q);
  const seq = [];
  let last = null;
  while (seq.length < chosen.length) {
    const avail = QTYPES.filter(t => byType[t] && byType[t].length);
    let pickFrom = avail.filter(t => t !== last);
    if (!pickFrom.length) pickFrom = avail;
    // weighted by remaining count so big groups spread out
    const bag = [];
    for (const t of pickFrom) for (let i = 0; i < byType[t].length; i++) bag.push(t);
    const t = bag[Math.floor(rnd() * bag.length)];
    seq.push(byType[t].pop()); last = t;
  }
  const arranged = arrangeNight(seq, rnd, opts);
  const roundById = Object.fromEntries((pack.rounds || []).map(r => [r.id, r]));
  const out = arranged.map(q => prepareQuestion(q, roundById[q.round], rnd));
  out.recycled = recycled;
  out.freshUsed = [...cycleUsed];
  return out;
}

/** Back-compat name: prepares any question type for play (shuffles options/items where relevant). */
export function withShuffledOptions(q, round, rnd = Math.random) { return prepareQuestion(q, round, rnd); }

export function prepareQuestion(q, round, rnd = Math.random) {
  const t = qType(q);
  const base = {
    id: q.id, type: t, round: q.round, roundName: round ? round.name : q.round, topic: round ? round.topic : "",
    difficulty: q.difficulty, q: q.q, fact: q.fact || "",
  };
  if (CHOICE_TYPES.includes(t)) {
    const order = shuffle([0, 1, 2, 3], rnd);
    Object.assign(base, { options: order.map(i => q.options[i]), answer: order.indexOf(q.answer) });
    if (t === "tv_picture") base.art = q.art;
    if (t === "odd_one_out") {
      base.why = q.why;
      if (q.icons) base.icons = order.map(i => q.icons[i]);
    }
  } else if (t === "wheres_ball") {
    Object.assign(base, { art: q.art, ball: { x: q.ball.x, y: q.ball.y }, ballKind: q.ballKind || "football" });
    if (q.guessImg) base.guessImg = q.guessImg;
    if (q.revealImg) base.revealImg = q.revealImg;
  } else if (t === "closest_guess") {
    Object.assign(base, { answer: q.answer, min: q.min, max: q.max, step: q.step || 1, unit: q.unit || "", start: q.start ?? Math.round((q.min + q.max) / 2) });
  } else if (t === "put_in_order") {
    // items are stored in the correct order; show them shuffled, each tagged with its correct position.
    let perm = shuffle([0, 1, 2, 3], rnd);
    if (perm.every((v, i) => v === i)) perm = [1, 0, 3, 2];
    Object.assign(base, { items: perm.map(i => q.items[i]), itemKeys: perm, orderLabel: q.orderLabel, answer: [0, 1, 2, 3] });
  }
  return base;
}

/** Accepts 0-3 or "A"-"D". Returns -1 when invalid. */
export function normaliseChoice(c) {
  if (Number.isInteger(c) && c >= 0 && c <= 3) return c;
  if (typeof c === "string") {
    const s = c.trim().toUpperCase();
    if (/^[0-3]$/.test(s)) return Number(s);
    const i = LETTERS.indexOf(s);
    if (i >= 0) return i;
  }
  return -1;
}

export function isCorrect(question, choice) {
  const c = normaliseChoice(choice);
  return c >= 0 && !!question && c === question.answer;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * Validate and normalise a player's response for the question type.
 * Returns null when invalid, otherwise a response object {value, lock}.
 * lock=false means a draft (pin moved / slider moved / partial order) that still counts at time-up.
 */
export function normaliseResponse(q, m) {
  const t = qType(q);
  const lock = m.lock !== false;
  if (CHOICE_TYPES.includes(t)) {
    const c = normaliseChoice(m.choice);
    return c < 0 ? null : { value: c, lock: true };
  }
  if (t === "wheres_ball") {
    const x = Number(m.x), y = Number(m.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { value: { x: r1(clamp(x, 0, 100)), y: r1(clamp(y, 0, 100)) }, lock };
  }
  if (t === "closest_guess") {
    const v = Number(m.value);
    if (!Number.isFinite(v)) return null;
    return { value: Math.round(clamp(v, q.min, q.max)), lock };
  }
  if (t === "put_in_order") {
    if (!Array.isArray(m.order) || m.order.length > 4) return null;
    const o = m.order.map(Number);
    if (o.some(i => !Number.isInteger(i) || i < 0 || i > 3) || new Set(o).size !== o.length) return null;
    return { value: o, lock: lock && o.length === 4 };
  }
  return null;
}

/**
 * Points for one A/B/C/D answer. Base 100 + speed bonus up to 50 + 25 streak bonus from 3 in a row.
 */
export function scoreAnswer({ correct, elapsedMs, limitMs, streakAfter, speedBonus = true }) {
  if (!correct) return { points: 0, base: 0, speed: 0, streak: 0 };
  const frac = limitMs > 0 ? Math.max(0, Math.min(1, 1 - elapsedMs / limitMs)) : 0;
  const speed = speedBonus ? Math.round(SCORE.speedMax * frac) : 0;
  const streak = streakAfter >= SCORE.streakFrom ? SCORE.streakBonus : 0;
  return { points: SCORE.base + speed + streak, base: SCORE.base, speed, streak };
}

export function pinDistance(p, ball) {
  // picture is 4:3, so scale y to keep distances visually even
  return Math.hypot(p.x - ball.x, (p.y - ball.y) * 0.75);
}

/**
 * Score a whole question at once. answers: [{pid, value}] for players who responded.
 * Returns Map pid -> {points, correct, ...detail}. Players missing from answers score 0.
 */
export function scoreQuestion(q, answers, { limitMs = 20000, speedBonus = true, streaks = {} } = {}) {
  const t = qType(q);
  const out = new Map();
  if (CHOICE_TYPES.includes(t)) {
    for (const a of answers) {
      const correct = a.value === q.answer;
      const streakAfter = correct ? (streaks[a.pid] || 0) + 1 : 0;
      const s = scoreAnswer({ correct, elapsedMs: a.elapsed || 0, limitMs, streakAfter, speedBonus });
      out.set(a.pid, { points: s.points, correct, speed: s.speed, streakBonus: s.streak });
    }
    return out;
  }
  if (t === "wheres_ball") {
    const ds = answers.map(a => ({ pid: a.pid, d: pinDistance(a.value, q.ball) }));
    const best = ds.length ? Math.min(...ds.map(x => x.d)) : Infinity;
    for (const x of ds) {
      const closest = x.d <= best + 0.05;
      const prox = Math.round(100 * Math.max(0, 1 - x.d / 30));
      const points = closest ? 150 : prox;
      out.set(x.pid, { points, correct: closest || x.d <= 5, closest, dist: r1(x.d), speed: 0, streakBonus: 0 });
    }
    return out;
  }
  if (t === "closest_guess") {
    const ds = answers.map(a => ({ pid: a.pid, d: Math.abs(a.value - q.answer) }));
    const best = ds.length ? Math.min(...ds.map(x => x.d)) : Infinity;
    // "closest guesses": the nearest guess(es); if someone was exact, the nearest non-exact guess(es) too
    const nonExact = ds.filter(x => x.d > 0).map(x => x.d);
    const bestNear = best === 0 && nonExact.length ? Math.min(...nonExact) : best;
    const span = Math.max(1, q.max - q.min);
    for (const x of ds) {
      const exact = x.d === 0;
      const closest = x.d <= best + 1e-9 || x.d <= bestNear + 1e-9;
      let points = exact ? 150 : Math.round(80 * Math.max(0, 1 - x.d / (span * 0.25)));
      if (!exact && closest) points = Math.max(points, 100);
      out.set(x.pid, { points, correct: exact || closest, exact, closest, diff: x.d, speed: 0, streakBonus: 0 });
    }
    return out;
  }
  if (t === "put_in_order") {
    for (const a of answers) {
      const keys = (a.value || []).map(i => q.itemKeys[i]);
      let hits = 0;
      for (let i = 0; i < 4; i++) if (keys[i] === i) hits++;
      const exact = hits === 4 && keys.length === 4;
      out.set(a.pid, { points: exact ? 150 : hits * 25, correct: exact, hits, speed: 0, streakBonus: 0 });
    }
    return out;
  }
  return out;
}

/** A house bot's response for any question type (skill 0..1 = how sharp the bot is). */
export function botResponse(q, skill = 0.6, rnd = Math.random) {
  const t = qType(q);
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) * 2; // ~ -3..3, bell shaped
  if (CHOICE_TYPES.includes(t)) {
    if (rnd() < skill) return { choice: q.answer };
    const wrong = [0, 1, 2, 3].filter(i => i !== q.answer);
    return { choice: wrong[Math.floor(rnd() * wrong.length)] };
  }
  if (t === "wheres_ball") {
    const spread = 4 + (1 - skill) * 16;
    return { x: r1(clamp(q.ball.x + gauss() * spread * 0.6, 1, 99)), y: r1(clamp(q.ball.y + gauss() * spread * 0.6, 1, 99)), lock: true };
  }
  if (t === "closest_guess") {
    const span = q.max - q.min;
    const spread = span * (0.02 + (1 - skill) * 0.12);
    return { value: Math.round(clamp(q.answer + gauss() * spread, q.min, q.max)), lock: true };
  }
  if (t === "put_in_order") {
    const correctDisplay = [0, 1, 2, 3].map(k => q.itemKeys.indexOf(k));
    let order = correctDisplay.slice();
    if (rnd() > skill) { const i = Math.floor(rnd() * 3); [order[i], order[i + 1]] = [order[i + 1], order[i]]; }
    if (rnd() > skill + 0.2) order = shuffle(order, rnd);
    return { order, lock: true };
  }
  return { choice: 0 };
}

/** Rank: score, then correct answers, then faster total answering time, then join order. */
export function rankPlayers(players) {
  const sorted = players.slice().sort((a, b) =>
    (b.score - a.score) || ((b.correct || 0) - (a.correct || 0)) || ((a.totalMs || 0) - (b.totalMs || 0)) || ((a.joinedAt || 0) - (b.joinedAt || 0)));
  let rank = 0, prev = null;
  return sorted.map((p, i) => {
    const key = p.score + "|" + (p.correct || 0) + "|" + (p.totalMs || 0);
    if (key !== prev) rank = i + 1;
    prev = key;
    return { ...p, rank };
  });
}

/** Players level with the leader on score (the tie-breaker trigger). */
export function leadersTied(players) {
  if (players.length < 2) return [];
  const top = Math.max(...players.map(p => p.score));
  const tied = players.filter(p => p.score === top);
  return tied.length >= 2 ? tied : [];
}

/** Category bucket for a question: its own category, else its round (Rotherham local rounds count as UK & Local). */
export function categoryOf(q) {
  if (q && q.category) return q.category;
  const r = q ? String(q.round || "") : "";
  if (["dalton", "town", "wentworth", "legends"].includes(r) || r.startsWith("rotherham_")) return "uk";
  return r || "gk";
}
export const QUIZ_CATEGORIES = [
  ["gk", "General knowledge"], ["uk", "UK & local"], ["music", "Music"], ["film", "Film & TV"], ["sport", "Sport"],
  ["history", "History"], ["geo", "Geography"], ["pub", "Food & drink"], ["science", "Science & nature"], ["fun", "Fun & daft"],
];
const DIFF_RANK = { easy: 0, medium: 1, hard: 2 };
/**
 * Night order: rounds get harder as they go (easy early, hard late, shaped by the difficulty mix),
 * and the same category never comes twice in a row where the mix allows it.
 */
export function arrangeNight(seq, rnd = Math.random, opts = {}) {
  const n = seq.length;
  if (n < 2) return seq.slice();
  const mix = opts.difficultyMix || "balanced";
  const target = (i) => {
    const f = i / (n - 1);
    if (mix === "easy") return f < 0.6 ? 0 : f < 0.9 ? 1 : 2;
    if (mix === "hard") return f < 0.15 ? 0 : f < 0.5 ? 1 : 2;
    return f < 0.34 ? 0 : f < 0.7 ? 1 : 2;
  };
  const pool = shuffle(seq, rnd);
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = out.length ? categoryOf(out[out.length - 1]) : null;
    const want = target(i);
    let best = -1, bestScore = Infinity;
    pool.forEach((q, k) => {
      const d = DIFF_RANK[q.difficulty] ?? 1;
      let score = Math.abs(d - want) * 2 + rnd() * 0.5;
      if (categoryOf(q) === prev) score += 10;
      if (score < bestScore) { bestScore = score; best = k; }
    });
    out.push(pool.splice(best, 1)[0]);
  }
  return out;
}
