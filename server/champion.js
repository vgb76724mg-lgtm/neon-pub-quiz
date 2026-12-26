// Neon Pub Quiz — WANTED: PUB CHAMPION weekly board + Stage Lighting state (26 Dec 2026, JS47).
// Free fun tokens / bragging rights only: £0 cash value, no cash-out.
import fs from "node:fs";
import path from "node:path";

export const LIGHT_PRESETS = { off: 0, dim: 0.35, normal: 0.7, full: 1 };
export const BOUNTY_TOKENS = 250;

export function isoWeekKey(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const ys = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const wk = Math.ceil(((t - ys) / 86400000 + 1) / 7);
  return t.getUTCFullYear() + "-W" + String(wk).padStart(2, "0");
}

const cleanName = (n) => String(n ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 24);
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

export function createChampionStore(opts = {}) {
  const file = opts.file === null ? null : (opts.file || process.env.QUIZ_CHAMPION_FILE || null);
  const data = {
    week: isoWeekKey(),
    entries: [], // best result per player name this week
    woodenSpoon: true,
    lights: { preset: "full", intensity: 1 },
  };
  if (file) {
    try {
      const j = JSON.parse(fs.readFileSync(file, "utf8"));
      if (j && typeof j === "object") {
        if (typeof j.week === "string") data.week = j.week;
        if (Array.isArray(j.entries)) data.entries = j.entries.filter(e => e && cleanName(e.name)).map(e => ({
          name: cleanName(e.name), score: num(e.score), streak: num(e.streak), correct: num(e.correct),
          avatar: typeof e.avatar === "string" ? e.avatar.slice(0, 40) : "🎯", wins: num(e.wins), games: num(e.games, 1), at: num(e.at),
        }));
        if (typeof j.woodenSpoon === "boolean") data.woodenSpoon = j.woodenSpoon;
        if (j.lights && typeof j.lights === "object") setLights(j.lights, false);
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
  function rollWeek() {
    const wk = isoWeekKey();
    if (wk !== data.week) { data.week = wk; data.entries = []; save(); }
  }
  function setLights(l, persist = true) {
    const next = Object.assign({}, data.lights);
    if (l && l.intensity !== undefined && Number.isFinite(Number(l.intensity))) {
      next.intensity = Math.round(Math.max(0, Math.min(1.4, Number(l.intensity))) * 100) / 100;
      next.preset = Object.keys(LIGHT_PRESETS).find(k => Math.abs(LIGHT_PRESETS[k] - next.intensity) < 0.001) || "custom";
    }
    if (l && typeof l.preset === "string" && l.preset in LIGHT_PRESETS && (l.intensity === undefined)) {
      next.preset = l.preset; next.intensity = LIGHT_PRESETS[l.preset];
    }
    data.lights = next;
    if (persist) save();
    return next;
  }
  const byScore = (a, b) => b.score - a.score || b.streak - a.streak || a.at - b.at;
  /** Record a finished TV-room game. Only real phone players (no house players / Pub Bots) go on the board. */
  function recordGame(board) {
    rollWeek();
    const humans = (board || []).filter(p => p && !p.isHouse && cleanName(p.name));
    if (!humans.length) return false;
    const prevTop = data.entries.slice().sort(byScore)[0] || null;
    const now = Date.now();
    const winnerName = cleanName(humans[0].name).toLowerCase();
    for (const p of humans) {
      const name = cleanName(p.name);
      const key = name.toLowerCase();
      const won = key === winnerName;
      let e = data.entries.find(x => x.name.toLowerCase() === key);
      if (!e) { e = { name, score: 0, streak: 0, correct: 0, avatar: p.avatar || "🎯", wins: 0, games: 0, at: now }; data.entries.push(e); }
      e.games++;
      if (won) e.wins++;
      const score = num(p.score);
      if (score > e.score || !e.score) {
        e.score = score; e.streak = num(p.streak); e.correct = num(p.correct); e.avatar = p.avatar || e.avatar; e.at = now;
      } else if (num(p.streak) > e.streak) e.streak = num(p.streak);
      e.lastScore = score;
    }
    // Keep the file small.
    data.entries = data.entries.sort(byScore).slice(0, 60);
    const newTop = data.entries[0];
    data.lastRecord = !!(prevTop && newTop && newTop.score > prevTop.score && newTop.name !== prevTop.name) || !!(!prevTop && newTop);
    save();
    return true;
  }
  function reset() { data.entries = []; data.week = isoWeekKey(); data.lastRecord = false; save(); }
  function setWoodenSpoon(on) { data.woodenSpoon = !!on; save(); }
  function snapshot() {
    rollWeek();
    const sorted = data.entries.slice().sort(byScore);
    const top = sorted.slice(0, 5).map((e, i) => ({ rank: i + 1, name: e.name, score: e.score, streak: e.streak, wins: e.wins, avatar: e.avatar }));
    const spoon = sorted.length >= 2 ? sorted[sorted.length - 1] : null;
    return {
      week: data.week, top, champion: top[0] || null,
      woodenSpoonOn: data.woodenSpoon,
      woodenSpoon: spoon ? { name: spoon.name, score: spoon.score } : null,
      newRecord: !!data.lastRecord,
      bounty: BOUNTY_TOKENS,
      lights: Object.assign({}, data.lights),
    };
  }
  return { recordGame, reset, snapshot, setLights, setWoodenSpoon, get lights() { return data.lights; } };
}
