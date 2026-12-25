// Neon Pub Quiz — end-of-quiz Bonus Bandit award logic (pure, shared by server + tests). Credit: JS47.
// Fun play-money only: the award is a number of free Bonus Bandit spins. No cash, no cash-out, no real-world value.

export const BONUS_DEFAULTS = Object.freeze({
  banditEnabled: true,     // Bonus Bandit ON / OFF
  bonusSpins: 3,           // Winner Bonus spins (1-5)
  luckySeatEnabled: true,  // Lucky Seat Bonus ON / OFF
  luckySpins: 1,           // Lucky Seat spins (1-3)
  banditPreset: "sweet",   // Pub Sweet Spot (default) / original / tight
});
export const BANDIT_PRESETS = ["sweet", "original", "tight"];

const clampInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };

/** Validate owner dial values coming in on a settings message. Returns only the keys present and valid. */
export function cleanBonusSettings(m = {}) {
  const out = {};
  if (typeof m.banditEnabled === "boolean") out.banditEnabled = m.banditEnabled;
  if (typeof m.luckySeatEnabled === "boolean") out.luckySeatEnabled = m.luckySeatEnabled;
  if (m.bonusSpins !== undefined && Number.isFinite(Number(m.bonusSpins))) out.bonusSpins = clampInt(m.bonusSpins, 1, 5, BONUS_DEFAULTS.bonusSpins);
  if (m.luckySpins !== undefined && Number.isFinite(Number(m.luckySpins))) out.luckySpins = clampInt(m.luckySpins, 1, 3, BONUS_DEFAULTS.luckySpins);
  if (BANDIT_PRESETS.includes(m.banditPreset)) out.banditPreset = m.banditPreset;
  return out;
}

/** Small deterministic string hash (FNV-1a) so every phone and the TV agree on the same Lucky Seat. */
export function hashSeed(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/**
 * Decide the end-of-quiz bonus.
 * board: final ranked board [{ pid, name, rank, isHouse }] (rank 1 = winner; ties share rank 1 only if fully level).
 * settings: room settings (bonus dials).
 * seed: stable per-game string (room code + game number + final scores).
 */
export function computeBonusAward(board, settings = {}, seed = "") {
  const cfg = Object.assign({}, BONUS_DEFAULTS, cleanBonusSettings(settings));
  const list = Array.isArray(board) ? board.filter(p => p && p.pid) : [];
  const award = {
    enabled: !!cfg.banditEnabled,
    gameKey: String(seed),
    winnerIds: [], winnerNames: [], winnerSpins: cfg.bonusSpins,
    luckySeatId: null, luckySeatName: null, luckySeatSpins: 0, luckySeatIsHouse: false,
    preset: cfg.banditPreset,
    playMoneyOnly: true,
  };
  if (!award.enabled || !list.length) return award;
  const winners = list.filter(p => p.rank === 1);
  const win = winners.length ? winners : [list[0]];
  award.winnerIds = win.map(p => p.pid);
  award.winnerNames = win.map(p => p.name);
  if (cfg.luckySeatEnabled && list.length >= 2) {
    let pool = list.filter(p => !award.winnerIds.includes(p.pid));
    // Prefer real phones over house regulars, so a pub guest actually gets to spin.
    const humans = pool.filter(p => !p.isHouse);
    if (humans.length) pool = humans;
    pool = pool.slice().sort((a, b) => String(a.pid).localeCompare(String(b.pid)));
    if (pool.length) {
      const pick = pool[hashSeed("lucky|" + seed + "|" + pool.map(p => p.pid).join(",")) % pool.length];
      award.luckySeatId = pick.pid;
      award.luckySeatName = pick.name;
      award.luckySeatSpins = cfg.luckySpins;
      award.luckySeatIsHouse = !!pick.isHouse;
    }
  }
  return award;
}

/** What one player gets: { kind: "winner" | "lucky" | null, spins }. Winner takes priority if somehow both. */
export function bonusForPlayer(award, pid) {
  if (!award || !award.enabled || !pid) return { kind: null, spins: 0 };
  if ((award.winnerIds || []).includes(pid)) return { kind: "winner", spins: award.winnerSpins };
  if (award.luckySeatId && award.luckySeatId === pid) return { kind: "lucky", spins: award.luckySeatSpins };
  return { kind: null, spins: 0 };
}
