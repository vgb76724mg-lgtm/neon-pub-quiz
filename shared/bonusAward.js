// Neon Pub Quiz — end-of-quiz Bonus Bandit award logic (pure, shared by server + tests). Credit: JS47.
// Fun play-money only: the award is a number of free Bonus Bandit spins. No cash, no cash-out, no real-world value.
// Tiered podium (owner, 25 Dec 2026): 1st = 5 spins, 2nd = 3 spins, 3rd = 2 spins, Lucky Seat = 1 spin for one finisher outside the top 3.

export const BONUS_DEFAULTS = Object.freeze({
  banditEnabled: true,     // Bonus Bandit ON / OFF
  bonusSpins: 5,           // 1st place (Winner) spins (1-10)
  secondSpins: 3,          // 2nd place (Runner-up) spins (0-5; 0 = off)
  thirdSpins: 2,           // 3rd place spins (0-5; 0 = off)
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
  if (m.bonusSpins !== undefined && Number.isFinite(Number(m.bonusSpins))) out.bonusSpins = clampInt(m.bonusSpins, 1, 10, BONUS_DEFAULTS.bonusSpins);
  if (m.secondSpins !== undefined && Number.isFinite(Number(m.secondSpins))) out.secondSpins = clampInt(m.secondSpins, 0, 5, BONUS_DEFAULTS.secondSpins);
  if (m.thirdSpins !== undefined && Number.isFinite(Number(m.thirdSpins))) out.thirdSpins = clampInt(m.thirdSpins, 0, 5, BONUS_DEFAULTS.thirdSpins);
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
 * Split the final ranked board into podium places.
 * Place = position among distinct ranks in finishing order, so fully level players share a place
 * (e.g. two joint 2nd) and the next player takes the following place.
 */
export function podiumPlaces(board) {
  const list = Array.isArray(board) ? board.filter(p => p && p.pid) : [];
  const ranks = [];
  for (const p of list) { const r = p.rank ?? (ranks.length + 1); if (!ranks.includes(r)) ranks.push(r); }
  const placeOf = p => ranks.indexOf(p.rank ?? 1) + 1;
  return {
    first: list.filter(p => placeOf(p) === 1),
    second: list.filter(p => placeOf(p) === 2),
    third: list.filter(p => placeOf(p) === 3),
    rest: list.filter(p => placeOf(p) > 3),
  };
}

/**
 * Decide the end-of-quiz bonus.
 * board: final ranked board [{ pid, name, rank, isHouse }].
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
    secondIds: [], secondNames: [], secondSpins: cfg.secondSpins,
    thirdIds: [], thirdNames: [], thirdSpins: cfg.thirdSpins,
    podiumAwards: [],
    luckySeatId: null, luckySeatName: null, luckySeatSpins: 0, luckySeatIsHouse: false,
    preset: cfg.banditPreset,
    playMoneyOnly: true,
  };
  if (!award.enabled || !list.length) return award;
  const pl = podiumPlaces(list);
  const first = pl.first.length ? pl.first : [list[0]];
  award.winnerIds = first.map(p => p.pid);
  award.winnerNames = first.map(p => p.name);
  award.secondIds = pl.second.map(p => p.pid);
  award.secondNames = pl.second.map(p => p.name);
  award.thirdIds = pl.third.map(p => p.pid);
  award.thirdNames = pl.third.map(p => p.name);
  const add = (players, place, spins) => { for (const p of players) award.podiumAwards.push({ pid: p.pid, name: p.name, place, spins }); };
  add(first, 1, cfg.bonusSpins);
  add(pl.second, 2, cfg.secondSpins);
  add(pl.third, 3, cfg.thirdSpins);
  if (cfg.luckySeatEnabled && pl.rest.length) {
    let pool = pl.rest;
    // Prefer real phones over house regulars, so a pub guest actually gets to spin.
    const humans = pool.filter(p => !p.isHouse);
    if (humans.length) pool = humans;
    pool = pool.slice().sort((a, b) => String(a.pid).localeCompare(String(b.pid)));
    const pick = pool[hashSeed("lucky|" + seed + "|" + pool.map(p => p.pid).join(",")) % pool.length];
    award.luckySeatId = pick.pid;
    award.luckySeatName = pick.name;
    award.luckySeatSpins = cfg.luckySpins;
    award.luckySeatIsHouse = !!pick.isHouse;
  }
  return award;
}

/** What one player gets: { kind, place, spins }. Podium place wins over Lucky Seat. */
export function bonusForPlayer(award, pid) {
  if (!award || !award.enabled || !pid) return { kind: null, place: null, spins: 0 };
  const pa = (award.podiumAwards || []).find(x => x.pid === pid);
  if (pa) return { kind: pa.place === 1 ? "winner" : pa.place === 2 ? "second" : "third", place: pa.place, spins: pa.spins || 0 };
  if ((award.winnerIds || []).includes(pid)) return { kind: "winner", place: 1, spins: award.winnerSpins };
  if (award.luckySeatId && award.luckySeatId === pid) return { kind: "lucky", place: null, spins: award.luckySeatSpins };
  return { kind: null, place: null, spins: 0 };
}

/**
 * Bank a game's earned spins into a wallet's banked-spin balance, once per game (idempotent via gameKey).
 * wallet: { banditBankedSpins, banditBankedGames: [] }. Returns { wallet, added }.
 */
export function bankSpins(wallet, gameKey, spins) {
  const w = Object.assign({ banditBankedSpins: 0, banditBankedGames: [] }, wallet || {});
  w.banditBankedGames = Array.isArray(w.banditBankedGames) ? w.banditBankedGames.slice() : [];
  const n = Math.max(0, Math.floor(Number(spins) || 0));
  if (!gameKey || w.banditBankedGames.includes(gameKey)) return { wallet: w, added: 0 };
  w.banditBankedGames.push(gameKey);
  w.banditBankedGames = w.banditBankedGames.slice(-60);
  w.banditBankedSpins = Math.max(0, Math.floor(w.banditBankedSpins || 0)) + n;
  return { wallet: w, added: n };
}
