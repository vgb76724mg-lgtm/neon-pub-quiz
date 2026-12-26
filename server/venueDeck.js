// Neon Pub Quiz — per-venue weekly question deck (26 Dec 2026, JS47).
// Two landlord modes behind PIN 4444:
//   fresh_venue  🔀 Fresh Venue Deck (default): each venue works through the 628-question bank with zero repeats
//                across rooms and nights in the same ISO week, then wraps around cleanly.
//   weekly_set   📅 This Week's Set: deterministic pick seeded from weekKey + "|" + questionCount, so every game
//                that week gets the exact same questions in the exact same order.
import fs from "node:fs";
import path from "node:path";
import { isoWeekKey } from "./champion.js";

export const DECK_MODES = ["fresh_venue", "weekly_set"];
export const DECK_MODE_DEFAULT = "fresh_venue";
export const DEFAULT_VENUE_KEY = "default-venue";
export const DECK_MODE_LABEL = { fresh_venue: "🔀 Fresh Venue Deck", weekly_set: "📅 This Week's Set" };

export { isoWeekKey };

/** Normalised venue key: cleaned name, lower-cased, whitespace collapsed; empty -> "default-venue". */
export function venueKey(name) {
  const t = String(name ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  return t || DEFAULT_VENUE_KEY;
}

/** Small deterministic string hash (FNV-1a) -> 32-bit seed. */
export function hashSeed(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** mulberry32 seeded PRNG. */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function weeklySetSeed(weekKey, questionCount) {
  return hashSeed(String(weekKey) + "|" + String(questionCount));
}

export function createVenueDeckStore(opts = {}) {
  const file = opts.file === null ? null : (opts.file || null);
  const now = typeof opts.now === "function" ? opts.now : () => new Date();
  // data: { venues: { [key]: { label, mode, weeks: { [week]: { used: [], stir } } } } }
  const data = { venues: {} };
  if (file) {
    try {
      const j = JSON.parse(fs.readFileSync(file, "utf8"));
      if (j && j.venues && typeof j.venues === "object") {
        for (const [k, v] of Object.entries(j.venues)) {
          if (!v || typeof v !== "object") continue;
          const rec = { label: typeof v.label === "string" ? v.label : "", mode: DECK_MODES.includes(v.mode) ? v.mode : DECK_MODE_DEFAULT, weeks: {} };
          if (v.weeks && typeof v.weeks === "object") {
            for (const [wk, w] of Object.entries(v.weeks)) {
              if (!w || typeof w !== "object") continue;
              rec.weeks[wk] = { used: Array.isArray(w.used) ? w.used.filter(x => typeof x === "string") : [], stir: Number.isFinite(Number(w.stir)) ? Number(w.stir) : 0 };
            }
          }
          data.venues[k] = rec;
        }
      }
    } catch { /* first run or unreadable: start fresh */ }
  }
  function save() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
      fs.renameSync(tmp, file);
    } catch { /* disk unavailable: keep going in memory */ }
  }
  function venue(name) {
    const key = venueKey(name);
    let rec = data.venues[key];
    if (!rec) { rec = { label: key === DEFAULT_VENUE_KEY ? "" : String(name || "").trim(), mode: DECK_MODE_DEFAULT, weeks: {} }; data.venues[key] = rec; }
    return rec;
  }
  function weekRec(name, wk = isoWeekKey(now())) {
    const rec = venue(name);
    // Drop older weeks so the file stays small.
    for (const k of Object.keys(rec.weeks)) if (k !== wk) delete rec.weeks[k];
    if (!rec.weeks[wk]) rec.weeks[wk] = { used: [], stir: 0 };
    return rec.weeks[wk];
  }
  const week = () => isoWeekKey(now());
  return {
    week,
    mode(name) { return venue(name).mode; },
    setMode(name, mode) {
      if (!DECK_MODES.includes(mode)) return venue(name).mode;
      venue(name).mode = mode; save();
      return mode;
    },
    used(name) { return weekRec(name).used.slice(); },
    setUsed(name, ids) { weekRec(name).used = [...new Set(ids)]; save(); },
    stirCount(name) { return weekRec(name).stir; },
    /** Fresh Stir: clear this venue's used list for this week and bump its stir counter. */
    stir(name) {
      const w = weekRec(name);
      w.used = []; w.stir++;
      save();
      return { week: week(), stir: w.stir };
    },
    snapshot(name) {
      const key = venueKey(name);
      const rec = venue(name);
      const w = weekRec(name);
      return { mode: rec.mode, label: DECK_MODE_LABEL[rec.mode], week: week(), venueKey: key, usedCount: w.used.length, stir: w.stir };
    },
    file,
  };
}
