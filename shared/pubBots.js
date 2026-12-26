// Neon Pub Quiz — 1-tap Pub Room House Bots: the 6 Arcades on Acid British Pub Regulars (same cast as Perpoker Face). Credit: JS47.
// Free play only: fun points, no cash, no cash-out.
import { qType, CHOICE_TYPES, shuffle, isReservedOwnerName } from "./quiz.js";

/** Names no house bot may ever take (plain, case-insensitive): reserved for the owner. */
export function isReservedBotName(name) {
  return isReservedOwnerName(name);
}

export const PUB_DIFFICULTIES = ["easy", "regular", "brainbox"];
export const PUB_DIFFICULTY_LABEL = { easy: "Easy", regular: "Pub Regular", brainbox: "Brainbox" };
// Shift applied to every regular's base accuracy.
const DIFF_SHIFT = { easy: -0.15, regular: 0, brainbox: 0.13 };
export const PUB_CAP_MIN = 1, PUB_CAP_MAX = 6;

export const PUB_REGULARS = [
  { key: "pub_kev", name: "Big Kev", avatar: "pub_kev", accuracy: 0.68, strong: [], tempo: "steady",
    banter: {
      right: ["Steady on. Knew that one.", "Right then. Get that down you."],
      wrong: ["Ah well, next one.", "Not my round, that."],
      idle: ["No rush, plenty of quiz left.", "Pint's still cold. Good."],
    } },
  { key: "pub_brenda", name: "Brenda", avatar: "pub_brenda", accuracy: 0.65, strong: ["music"], tempo: "quick",
    banter: {
      right: ["Get in! Told ya, chuck!", "Ooh, lovely jubbly!"],
      wrong: ["Well I never!", "Cheeky question, that!"],
      idle: ["Pass the crisps, love.", "Ooh, this is a good one!"],
    } },
  { key: "pub_dave", name: "Dodgy Dave", avatar: "pub_dave", accuracy: 0.45, strong: [], tempo: "fast",
    banter: {
      right: ["Told you it was legit!", "Easy. Totally knew that, honest."],
      wrong: ["Somebody's been peeking…", "The answer sheet was upside down."],
      idle: ["Trust me, I've got a system.", "Nothing dodgy going on here."],
    } },
  { key: "pub_nigel", name: "Posh Nigel", avatar: "pub_nigel", accuracy: 0.78, strong: ["gk", "science"], tempo: "slow",
    banter: {
      right: ["As expected. Quite.", "Elementary, naturally."],
      wrong: ["Outrageous. Simply outrageous.", "That question was frightfully vulgar."],
      idle: ["Do keep up, everyone.", "Standards, people."],
    } },
  { key: "pub_pat", name: "Auntie Pat", avatar: "pub_pat", accuracy: 0.70, strong: ["film", "pub"], tempo: "steady",
    banter: {
      right: ["Ooh, get Auntie, duck!", "Lovely, poppet!"],
      wrong: ["Cheeky beggars, duck!", "Never mind, duck, next one."],
      idle: ["Come on then, duck!", "Eyes down, duck!"],
    } },
  { key: "pub_sid", name: "Sparky Sid", avatar: "pub_sid", accuracy: 0.55, strong: [], tempo: "wild",
    banter: {
      right: ["Fully charged!", "Lit up like Blackpool!"],
      wrong: ["Short circuit!", "Fuse blown on that one."],
      idle: ["Spark it up!", "Testing the circuit…"],
    } },
];
export const PUB_KEYS = new Set(PUB_REGULARS.map(b => b.key));
export const isPubKey = (k) => !!k && PUB_KEYS.has(k);
export const pubRegular = (k) => PUB_REGULARS.find(b => b.key === k) || null;

/** Roster with reserved names stripped, so a bot can never sit down as plain Gav / Gavin. */
export function safePubRoster() {
  return PUB_REGULARS.filter(b => !isReservedBotName(b.name));
}

export function cleanPubSettings(s = {}) {
  const cap = Number(s.cap);
  const difficulty = PUB_DIFFICULTIES.includes(s.difficulty) ? s.difficulty : "regular";
  return {
    cap: Number.isFinite(cap) ? Math.max(PUB_CAP_MIN, Math.min(PUB_CAP_MAX, Math.round(cap))) : PUB_CAP_MAX,
    difficulty,
    banter: typeof s.banter === "boolean" ? s.banter : true,
  };
}

/** Chance this regular gets a question right (choice types) or lands it cleanly (pin / slider / order). */
export function pubAccuracy(bot, q, difficulty = "regular") {
  const b = typeof bot === "string" ? pubRegular(bot) : bot;
  if (!b) return 0.6;
  let a = b.accuracy + (DIFF_SHIFT[difficulty] ?? 0);
  if (q && b.strong.includes(q.round)) a += 0.1;
  if (q && q.difficulty === "hard") a -= 0.06;
  if (q && q.difficulty === "easy") a += 0.04;
  return Math.max(0.12, Math.min(0.95, a));
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * A pub regular's response for any question type, in the same message shape a phone sends.
 * Returns {choice} | {x, y, lock} | {value, lock} | {order, lock}.
 */
export function pubBotResponse(q, bot, difficulty = "regular", rnd = Math.random) {
  const acc = pubAccuracy(bot, q, difficulty);
  const t = qType(q);
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) * 2;
  if (CHOICE_TYPES.includes(t)) {
    if (rnd() < acc) return { choice: q.answer };
    const wrong = [0, 1, 2, 3].filter(i => i !== q.answer);
    return { choice: wrong[Math.floor(rnd() * wrong.length)] };
  }
  if (t === "wheres_ball") {
    const spread = 3 + (1 - acc) * 18;
    return { x: r1(clamp(q.ball.x + gauss() * spread * 0.6, 1, 99)), y: r1(clamp(q.ball.y + gauss() * spread * 0.6, 1, 99)), lock: true };
  }
  if (t === "closest_guess") {
    const span = q.max - q.min;
    const spread = span * (0.015 + (1 - acc) * 0.13);
    let v = Math.round(clamp(q.answer + gauss() * spread, q.min, q.max));
    const step = Number(q.step) > 0 ? Number(q.step) : 1;
    if (step !== 1) v = Math.round(clamp(q.min + Math.round((v - q.min) / step) * step, q.min, q.max));
    return { value: v, lock: true };
  }
  if (t === "put_in_order") {
    const correctDisplay = [0, 1, 2, 3].map(k => q.itemKeys.indexOf(k));
    let order = correctDisplay.slice();
    if (rnd() > acc) { const i = Math.floor(rnd() * 3); [order[i], order[i + 1]] = [order[i + 1], order[i]]; }
    if (rnd() > acc + 0.25) order = shuffle(order, rnd);
    return { order, lock: true };
  }
  return { choice: 0 };
}

/**
 * Natural staggered answering delay in ms (about 1.5s–7s), always landing before time-up.
 * limitMs = question length.
 */
export function pubBotDelay(bot, q, limitMs = 20000, rnd = Math.random) {
  const b = typeof bot === "string" ? pubRegular(bot) : bot;
  const tempo = b ? b.tempo : "steady";
  const span = (lo, hi) => lo + rnd() * (hi - lo);
  let d;
  if (tempo === "fast") d = span(1500, 3200);            // Dodgy Dave: fast wild guesser
  else if (tempo === "quick") d = span(1800, 4200);       // Brenda
  else if (tempo === "slow") d = span(3200, 6500);        // Posh Nigel: thinks it over
  else if (tempo === "wild") d = rnd() < 0.5 ? span(1500, 2400) : span(5200, 7000); // Sparky Sid
  else d = span(2400, 5200);                              // steady
  if (q && b && b.strong.includes(q.round)) d *= 0.8;     // quicker on their favourite topics
  const latest = Math.max(800, limitMs - 900);
  return Math.round(clamp(d, Math.min(1500, latest), Math.min(7000, latest)));
}

/** Pick a short banter line for a regular, avoiding the line it used last time. */
export function pubBanterLine(bot, kind, rnd = Math.random, last = "") {
  const b = typeof bot === "string" ? pubRegular(bot) : bot;
  if (!b) return "";
  const pool = (b.banter[kind] || b.banter.idle).filter(l => l !== last);
  const list = pool.length ? pool : b.banter.idle;
  return list[Math.floor(rnd() * list.length)];
}

/** Shuffle-bag: hands out the 6 regulars in a shuffled order, reshuffling when the bag runs dry. */
export function makePubBag(rnd = Math.random) {
  let bag = [];
  return {
    next(exclude = new Set()) {
      for (let tries = 0; tries < 3; tries++) {
        if (!bag.length) bag = shuffle(safePubRoster().slice(), rnd);
        const i = bag.findIndex(b => !exclude.has(b.key));
        if (i >= 0) return bag.splice(i, 1)[0];
        bag = [];
      }
      return null;
    },
  };
}
