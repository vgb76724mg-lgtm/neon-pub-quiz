/* Arcades on Acid · Bonus Bandit prize engine (local only, 24 Dec 2026, JS47)
   Shared by the Acid Wallet mock and the game fragment hook.
   Free play-money only · no cash value · no cash-out · tokens and pulls are earned, never bought.

   Rules (Bonus Bandit study 24 Dec 2026, sections 1-13, plus the owner's decisions):
   - Preset C "Pub Sweet Spot" defaults (25 Dec 2026): 3 fragments per game win, every game including Perp Boy.
     8 fragments = 1 Full Brass Token = 4 pulls (pullsPerToken is an Owner PIN dial). 1 dud (blank) stop per main reel.
   - Fragment-paying wins capped per day (6). Big Win: +2 fragments and a stamp; 3 stamps = +1 pull.
   - Honest reels: each reel stops at random on one of its own stops; the prize is what the reels show.
   - A Free Pass can ONLY be won on the bandit (owner, 7:32 PM).
   - Prize Meter: every pull without a pass adds a pip; 30 pips = +1 Free Pass Day.
   - Fourth bonus reel: gold star + three gifts = super rare Free 2/3/4-Week Pass.
   - Dice gamble on chip wins only. Keep it / text it on giftable passes.
*/
(function (root) {
  "use strict";
  var WALLET_KEY = "aoa_wallet_mock_v1";
  var OWNER_KEY = "aoa_bandit_owner_v1";
  var SYNC_COOKIE = "aoa_wallet_sync";
  var FRAG_PER_TOKEN = 8, PULLS_PER_TOKEN = 5;
  var DAY = 86400000;

  var SYMBOLS = ["bar", "oxo", "frog", "gift", "target", "dud"];
  var DEFAULT_OWNER = {
    v: 2,                   // 2 = Preset C defaults (25 Dec 2026)
    fragsPerWin: 3,
    fragPerToken: 8,
    pullsPerToken: 4,
    bigWinExtraFrags: 2,
    dailyFragWins: 6,
    rouletteDailyFragWins: 3,   // study section 4: Roulette spins are quick
    stampsPerPull: 3,
    stops: { bar: 1, oxo: 1, frog: 1, gift: 1, target: 1, dud: 1 }, // stops on each of the 3 main reels
    bonusStar: 1, bonusBlanks: 4,
    twoKindChips: 100,
    threeKindChips: 500,
    overCapChips: 500,
    meterTarget: 30,
    capPassDayPerDay: 1,
    capWeekendPerWeek: 1,
    maxBankedPassDays: 3,
    superRareWeeks: 2,
    superRareCapDays: 28,
    giftablePerWeek: 1,
    giftExpiryDays: 7,
    senderThankYouFrags: 2,
    welcomePulls: 5,
    diceMaxGambles: 3,
    pokerBigPotBB: 20,
    holdButtons: false          // HOLD is hidden: a held reel would change the printed odds
  };

  // One-tap owner presets. Each only sets the payout-curve dials; every other dial stays as the owner left it.
  var PRESETS = {
    sweet: { label: "Pub Sweet Spot (default)", dud: 1, fragsPerWin: 3, pullsPerToken: 4, meterTarget: 30, twoKindChips: 100, threeKindChips: 500, overCapChips: 500 },
    original: { label: "Original / Generous", dud: 0, fragsPerWin: 4, pullsPerToken: 5, meterTarget: 40, twoKindChips: 250, threeKindChips: 1000, overCapChips: 1000 },
    tight: { label: "Tight", dud: 2, fragsPerWin: 3, pullsPerToken: 3, meterTarget: 30, twoKindChips: 100, threeKindChips: 250, overCapChips: 250 }
  };
  var PRESET_KEYS = ["fragsPerWin", "pullsPerToken", "meterTarget", "twoKindChips", "threeKindChips", "overCapChips"];

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  // ---------- cross-port sync through a cookie (cookies ignore the port, localStorage does not) ----------
  function cookieRead() {
    try {
      var m = document.cookie.match(/(?:^|; )aoa_wallet_sync=([^;]*)/);
      if (!m) return null;
      return JSON.parse(decodeURIComponent(m[1]));
    } catch (e) { return null; }
  }
  function cookieWrite(S) {
    try {
      var c = clone(S); delete c.hist;
      var txt = encodeURIComponent(JSON.stringify(c));
      if (txt.length > 3800) { c.gifts = (c.gifts || []).slice(-6); txt = encodeURIComponent(JSON.stringify(c)); }
      document.cookie = SYNC_COOKIE + "=" + txt + "; path=/; max-age=31536000; SameSite=Lax";
    } catch (e) {}
  }

  function today() { var d = new Date(); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }
  function weekKey() { // Monday-based week
    var d = new Date(); var day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day);
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }

  function walletDefaults() {
    return { chips: 5000, sprite: "perp_boy", streakDay: 3, claimed: false, frags: 5, tokens: 1, pulls: 5, passDays: 0, weekend: 0,
      freeSpinUsed: false, usedCodes: [], holds: [false, false, false], reels: ["bar", "frog", "gift"], hist: [] };
  }
  function banditDefaults() {
    return { meter: 0, stamps: 0, trophies: 0, longPasses: [], giftPulls: 0,
      day: "", fragWinsToday: 0, fragWinsByGame: {}, passDaysToday: 0, freeSpinDay: "",
      week: "", weekendThisWeek: 0, giftableThisWeek: 0,
      superRareAt: 0, gifts: [], receivedGifts: [], rev: 0, seenInbox: 0 };
  }

  function loadOwner() {
    var o = lsGet(OWNER_KEY) || {};
    var d = clone(DEFAULT_OWNER);
    Object.keys(o).forEach(function (k) { if (k === "stops") d.stops = Object.assign(d.stops, o.stops || {}); else d[k] = o[k]; });
    // Saved dials from before Preset C (v1) move to the new defaults once, unless the owner had changed that dial.
    if (o && Object.keys(o).length && !(o.v >= 2)) {
      var OLD = { fragsPerWin: 4, meterTarget: 40, twoKindChips: 250, threeKindChips: 1000, overCapChips: 1000 };
      Object.keys(OLD).forEach(function (k) { if (o[k] === undefined || o[k] === OLD[k]) d[k] = DEFAULT_OWNER[k]; });
      if (!o.stops || o.stops.dud === undefined || o.stops.dud === 0) d.stops.dud = DEFAULT_OWNER.stops.dud;
      d.v = 2;
      lsSet(OWNER_KEY, d);
    }
    d.fragPerToken = Math.max(1, Math.floor(+d.fragPerToken || FRAG_PER_TOKEN));
    d.pullsPerToken = Math.max(1, Math.floor(+d.pullsPerToken || DEFAULT_OWNER.pullsPerToken));
    return d;
  }
  function saveOwner(o) { o = Object.assign({}, o, { v: 2 }); lsSet(OWNER_KEY, o); }
  function fragPerToken(O) { return (O || loadOwner()).fragPerToken; }
  function pullsPerToken(O) { return (O || loadOwner()).pullsPerToken; }
  function applyPreset(id) {
    var p = PRESETS[id]; if (!p) return null;
    var O = loadOwner();
    PRESET_KEYS.forEach(function (k) { O[k] = p[k]; });
    O.stops.dud = p.dud;
    saveOwner(O);
    return loadOwner();
  }
  function currentPreset(O) {
    O = O || loadOwner();
    var ids = Object.keys(PRESETS);
    for (var i = 0; i < ids.length; i++) {
      var p = PRESETS[ids[i]];
      if (+O.stops.dud === p.dud && PRESET_KEYS.every(function (k) { return +O[k] === p[k]; })) return ids[i];
    }
    return "custom";
  }
  function resetOwner() { try { localStorage.removeItem(OWNER_KEY); } catch (e) {} }

  function load() {
    var local = lsGet(WALLET_KEY);
    var ck = cookieRead();
    var S;
    if (ck && (!local || (ck.bandit && (ck.bandit.rev || 0) > ((local.bandit && local.bandit.rev) || 0)))) {
      S = Object.assign(walletDefaults(), local || {}, ck);
      if (local && local.hist && !ck.hist) S.hist = local.hist;
    } else S = Object.assign(walletDefaults(), local || {});
    S.bandit = Object.assign(banditDefaults(), S.bandit || {});
    rollover(S);
    settleGifts(S);
    return S;
  }
  function save(S) {
    S.bandit = S.bandit || banditDefaults();
    S.bandit.rev = (S.bandit.rev || 0) + 1;
    S.bandit.savedAt = Date.now();
    lsSet(WALLET_KEY, S);
    cookieWrite(S);
  }
  function rollover(S) {
    var b = S.bandit, t = today(), w = weekKey();
    if (b.day !== t) { b.day = t; b.fragWinsToday = 0; b.fragWinsByGame = {}; b.passDaysToday = 0; S.freeSpinUsed = false; b.freeSpinDay = t; }
    if (b.week !== w) { b.week = w; b.weekendThisWeek = 0; b.giftableThisWeek = 0; }
  }
  function addHist(S, ic, t, amt, k) { S.hist = Array.isArray(S.hist) ? S.hist : []; S.hist.unshift({ ic: ic, t: t, d: "Just now", amt: amt, k: k || "c" }); S.hist = S.hist.slice(0, 14); }

  // ---------- fragments ----------
  function addFragments(S, n, label) {
    var made = 0, O = loadOwner(), fpt = O.fragPerToken, ppt = O.pullsPerToken;
    S.frags = (S.frags || 0) + n;
    while (S.frags >= fpt) { S.frags -= fpt; S.tokens = (S.tokens || 0) + 1; S.pulls = (S.pulls || 0) + ppt; made++; }
    if (n > 0) addHist(S, "🥉", label, "+" + n + " frag", "b");
    if (made) addHist(S, "🪙", "Full Brass Token ×" + made, "+" + (made * ppt) + " pulls", "b");
    return made;
  }

  var GAME_NAMES = { poker: "Perpoker Face", bingo: "Seaside 90-Ball Bingo", pontoon: "Acid Pontoon", roulette: "Acid Roulette", perpboy: "Perp Boy" };

  // Record a win in a game. Never gives a Free Pass (owner: passes only from the bandit).
  function recordGameWin(game, big, detail) {
    var S = load(), O = loadOwner(), b = S.bandit;
    var cap = game === "roulette" ? O.rouletteDailyFragWins : O.dailyFragWins;
    var used = b.fragWinsByGame[game] || 0;
    var res = { game: game, name: GAME_NAMES[game] || game, big: !!big, frags: 0, tokensMade: 0, stamps: b.stamps, bonusPull: 0, capped: false, detail: detail || "" };
    if (used >= cap || b.fragWinsToday >= O.dailyFragWins) {
      res.capped = true;
    } else {
      b.fragWinsByGame[game] = used + 1; b.fragWinsToday++;
      res.frags = O.fragsPerWin + (big ? O.bigWinExtraFrags : 0);
      res.tokensMade = addFragments(S, res.frags, res.name + (big ? " · BIG WIN" : ""));
    }
    if (big) {
      b.stamps++;
      if (b.stamps >= O.stampsPerPull) { b.stamps -= O.stampsPerPull; S.pulls++; res.bonusPull = 1; addHist(S, "⭐", O.stampsPerPull + " Big Win stamps", "+1 pull", "b"); }
      res.stamps = b.stamps;
    }
    res.fragsNow = S.frags; res.pulls = S.pulls; res.tokens = S.tokens;
    res.winsLeftToday = Math.max(0, Math.min(cap - (b.fragWinsByGame[game] || 0), O.dailyFragWins - b.fragWinsToday));
    save(S);
    try { window.dispatchEvent(new CustomEvent("aoa-bandit-change", { detail: res })); } catch (e) {}
    return res;
  }

  // ---------- reels ----------
  function strip(O) {
    var s = [];
    SYMBOLS.forEach(function (k) { var n = Math.max(0, Math.floor(O.stops[k] || 0)); for (var i = 0; i < n; i++) s.push(k); });
    if (!s.length) s = ["bar", "oxo", "frog", "gift", "target"];
    return s;
  }
  function bonusStrip(O) {
    var s = [], i;
    for (i = 0; i < Math.max(0, Math.floor(O.bonusStar)); i++) s.push("star");
    for (i = 0; i < Math.max(1, Math.floor(O.bonusBlanks)); i++) s.push("blank");
    return s;
  }
  function rand(n) {
    if (root.crypto && root.crypto.getRandomValues) { var a = new Uint32Array(1); root.crypto.getRandomValues(a); return a[0] % n; }
    return Math.floor(Math.random() * n);
  }
  // Each reel is spun on its own and stops where it stops. Nothing is picked first.
  function spinReels(O, held) {
    var st = strip(O), bs = bonusStrip(O), out = [];
    for (var i = 0; i < 3; i++) out.push(held && held[i] ? held[i] : st[rand(st.length)]);
    return { reels: out, bonus: bs[rand(bs.length)] };
  }

  function classify(reels, bonus) {
    var c = {};
    reels.forEach(function (s) { c[s] = (c[s] || 0) + 1; });
    if (c.gift === 3 && bonus === "star") return "super";
    if (c.gift === 3) return "weekend";
    if (c.frog === 3) return "passday";
    if (c.bar === 3 || c.oxo === 3 || c.target === 3) return "threekind";
    if (c.gift === 2) return "twogifts";
    var two = ["bar", "oxo", "frog", "target"].some(function (k) { return c[k] === 2; });
    if (two) return "twokind";
    return "none";
  }
  function isPass(kind) { return kind === "super" || kind === "weekend" || kind === "passday"; }

  // Exact odds from the current dials, by counting every possible stop combination.
  function odds(O) {
    O = O || loadOwner();
    var st = strip(O), bs = bonusStrip(O), counts = {}, total = 0;
    for (var a = 0; a < st.length; a++) for (var b = 0; b < st.length; b++) for (var c = 0; c < st.length; c++) for (var d = 0; d < bs.length; d++) {
      var k = classify([st[a], st[b], st[c]], bs[d]); counts[k] = (counts[k] || 0) + 1; total++;
    }
    var out = { total: total, mainStops: st.length, bonusStops: bs.length };
    ["twokind", "twogifts", "threekind", "passday", "weekend", "super", "none"].forEach(function (k) { out[k] = { n: counts[k] || 0, p: (counts[k] || 0) / total }; });
    out.anyPass = { p: out.passday.p + out.weekend.p + out.super.p };
    out.anyPrize = { p: 1 - out.none.p };
    return out;
  }

  // ---------- awarding ----------
  function awardPassDay(S, O, source) {
    var b = S.bandit;
    if (b.passDaysToday >= O.capPassDayPerDay || (S.passDays || 0) >= O.maxBankedPassDays) {
      S.chips += O.overCapChips; b.trophies++;
      return { kind: "passday", capped: true, chips: O.overCapChips, text: "Pass limit reached — +" + O.overCapChips.toLocaleString("en-GB") + " Acid Chips and a trophy instead" };
    }
    S.passDays = (S.passDays || 0) + 1; b.passDaysToday++;
    addHist(S, "🎫", "Bonus Bandit · +1 Free Pass Day" + (source === "meter" ? " (Prize Meter)" : ""), "+1 day", "b");
    return { kind: "passday", pass: true, text: "+1 FREE PASS DAY" };
  }

  // One pull. force is ONLY honoured when the test switch is on (see testForce()).
  function pull(opts) {
    opts = opts || {};
    var S = load(), O = loadOwner(), b = S.bandit;
    var useFree = false;
    if (opts.free) { if (S.freeSpinUsed) return { ok: false, reason: "free used" }; useFree = true; }
    else if (S.pulls > 0) S.pulls--;
    else if (b.giftPulls > 0) b.giftPulls--;
    else if (!S.freeSpinUsed) useFree = true;
    else return { ok: false, reason: "nopulls" };
    if (useFree) S.freeSpinUsed = true;

    var held = O.holdButtons ? (S.holds || null) : null;
    var heldSyms = held ? [held[0] ? S.reels[0] : null, held[1] ? S.reels[1] : null, held[2] ? S.reels[2] : null] : null;
    var r = spinReels(O, heldSyms);
    var forced = testForce();
    if (forced) r = forced;
    S.reels = r.reels; S.bonusReel = r.bonus; S.holds = [false, false, false];
    var kind = classify(r.reels, r.bonus);
    var out = { ok: true, reels: r.reels, bonus: r.bonus, kind: kind, free: useFree, chips: 0, pass: null, giftable: false, extraPull: 0, meterPaid: false, notes: [] };

    if (kind === "twokind") { S.chips += O.twoKindChips; out.chips = O.twoKindChips; addHist(S, "🎰", "Bonus Bandit · two of a kind", "+" + O.twoKindChips); }
    else if (kind === "twogifts") { S.pulls++; out.extraPull = 1; addHist(S, "🎁", "Bonus Bandit · two gifts", "+1 pull", "b"); }
    else if (kind === "threekind") { S.chips += O.threeKindChips; out.chips = O.threeKindChips; b.trophies++; addHist(S, "🏆", "Bonus Bandit · three of a kind", "+" + O.threeKindChips); }
    else if (kind === "passday") { out.pass = awardPassDay(S, O, "reels"); if (out.pass.capped) out.chips = out.pass.chips; }
    else if (kind === "weekend") {
      if (b.weekendThisWeek >= O.capWeekendPerWeek) { S.chips += O.overCapChips; b.trophies++; out.pass = { kind: "weekend", capped: true, chips: O.overCapChips }; out.chips = O.overCapChips; }
      else { S.weekend = (S.weekend || 0) + 1; b.weekendThisWeek++; out.pass = { kind: "weekend" }; addHist(S, "🎫", "Bonus Bandit · Free Weekend Pass", "+1", "b"); }
    }
    else if (kind === "super") {
      if (b.superRareAt && Date.now() - b.superRareAt < O.superRareCapDays * DAY) { S.chips += O.overCapChips; b.trophies++; out.pass = { kind: "super", capped: true, chips: O.overCapChips }; out.chips = O.overCapChips; }
      else { var wks = [2, 3, 4].indexOf(+O.superRareWeeks) >= 0 ? +O.superRareWeeks : 2; b.longPasses.push({ weeks: wks, at: Date.now() }); b.superRareAt = Date.now(); out.pass = { kind: "super", weeks: wks }; addHist(S, "🌟", "Bonus Bandit · SUPER RARE Free " + wks + "-Week Pass", "+1", "b"); }
    }
    var gotPass = !!(out.pass && !out.pass.capped);
    // Prize Meter: every pull with no pass adds a pip
    if (gotPass && out.pass.kind !== "super") b.meter = 0;
    else if (!gotPass) {
      b.meter++;
      if (b.meter >= O.meterTarget) {
        b.meter = 0;
        var mp = awardPassDay(S, O, "meter");
        out.meterPaid = true; out.meterResult = mp;
        if (!gotPass) { out.pass = mp; if (!mp.capped) gotPass = true; }
      }
    }
    if (gotPass) {
      out.giftable = b.giftableThisWeek < O.giftablePerWeek;
    }
    out.meter = b.meter; out.pulls = S.pulls; out.state = S;
    if (kind === "none" && !out.meterPaid) addHist(S, "🎰", useFree ? "Bonus Bandit · free daily spin" : "Bonus Bandit pull", "—", "b");
    save(S);
    return out;
  }

  // Test-only forced outcomes. Off unless the owner switched it on behind the PIN, or ?banditTest=<pin>&force=<kind>.
  var TEST_PIN = null;
  function testForce() {
    var O = lsGet(OWNER_KEY) || {};
    var f = null;
    try {
      var q = new URLSearchParams(location.search);
      if (q.get("banditTest") && q.get("banditTest") === ownerPin() && q.get("force")) f = q.get("force");
    } catch (e) {}
    if (!f && O.testMode === true && O.testForce) f = O.testForce;
    var map = {
      pass: { reels: ["frog", "frog", "frog"], bonus: "blank" },
      weekend: { reels: ["gift", "gift", "gift"], bonus: "blank" },
      super: { reels: ["gift", "gift", "gift"], bonus: "star" },
      star: { reels: ["bar", "frog", "gift"], bonus: "star" },
      chips: { reels: ["bar", "target", "bar"], bonus: "blank" },
      bigchips: { reels: ["oxo", "oxo", "oxo"], bonus: "blank" },
      twogifts: { reels: ["gift", "bar", "gift"], bonus: "blank" },
      none: { reels: ["bar", "frog", "gift"], bonus: "blank" }
    };
    return f && map[f] ? clone(map[f]) : null;
  }
  function testDice() {
    var O = lsGet(OWNER_KEY) || {};
    var f = null;
    try { var q = new URLSearchParams(location.search); if (q.get("banditTest") === ownerPin() && q.get("dice")) f = q.get("dice"); } catch (e) {}
    if (!f && O.testMode === true && O.testDice) f = O.testDice;
    return f ? String(f).split(",").map(Number).filter(function (n) { return n >= 1 && n <= 6; }) : null;
  }
  function ownerPin() { return TEST_PIN || "4444"; } // same default as the Hub owner PIN (HUB_OWNER_PIN)

  // ---------- dice gamble (chip wins only) ----------
  function diceRoll() { var t = testDice(); if (t && t.length) { var n = t.shift(); var O = lsGet(OWNER_KEY) || {}; if (O.testMode === true && O.testDice) { O.testDice = t.join(","); saveOwner(O); } return n; } return 1 + rand(6); }
  function gambleStart(chips) { return { pot: chips, first: diceRoll(), second: null, count: 0, done: false, msg: "" }; }
  function gamblePick(g, side) {
    var O = loadOwner();
    if (g.done) return g;
    var s = diceRoll(); g.second = s; g.lastSecond = s; g.count++;
    if (s === g.first) g.msg = "Same number — you keep " + g.pot.toLocaleString("en-GB") + "!";
    else if ((side === "higher" && s > g.first) || (side === "lower" && s < g.first)) { g.pot *= 2; g.msg = "Correct! Doubled to " + g.pot.toLocaleString("en-GB") + "!"; }
    else { g.pot = 0; g.done = true; g.msg = "Unlucky — the chip win is gone."; return g; }
    if (g.count >= O.diceMaxGambles) { g.done = true; g.msg += " " + O.diceMaxGambles + " gambles done — collected."; }
    else { g.first = s; g.second = null; }
    return g;
  }
  function gambleCollect(g) {
    var S = load();
    if (g.pot > 0 && g.count > 0) { S.chips += g.pot - (g.base || 0); addHist(S, "🎲", "Bonus Bandit · dice gamble collected", "+" + g.pot); save(S); }
    g.done = true; return g;
  }

  // ---------- giftable passes ----------
  function newId() { var a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", s = ""; for (var i = 0; i < 8; i++) s += a[rand(a.length)]; return s; }
  function makeGift(pass) {
    var S = load(), O = loadOwner(), b = S.bandit;
    if (b.giftableThisWeek >= O.giftablePerWeek) return null;
    var id = newId();
    b.gifts.push({ id: id, kind: pass.kind, weeks: pass.weeks || 0, at: Date.now(), exp: Date.now() + O.giftExpiryDays * DAY, status: "sent", thanked: false });
    b.giftableThisWeek++;
    // the pass leaves the sender's wallet while it travels
    if (pass.kind === "passday") S.passDays = Math.max(0, S.passDays - 1);
    if (pass.kind === "weekend") S.weekend = Math.max(0, S.weekend - 1);
    if (pass.kind === "super") { for (var i = b.longPasses.length - 1; i >= 0; i--) if (b.longPasses[i].weeks === pass.weeks) { b.longPasses.splice(i, 1); break; } }
    addHist(S, "💬", "Free Pass texted to a friend", "sent", "b");
    save(S);
    return id;
  }
  function keepPass() { var S = load(); S.bandit.giftableThisWeek++; save(S); }
  function giftLink(id, hubBase) { return (hubBase || (location.origin + "/")) + "?passgift=" + id; }
  function giftText(id, hubBase) { return "I won a Free Pass on the Arcades on Acid Bonus Bandit and it's yours! Tap to claim 🎁 " + giftLink(id, hubBase); }

  function findGift(S, id) { var g = S.bandit.gifts || []; for (var i = 0; i < g.length; i++) if (g[i].id === id) return g[i]; return null; }
  // Sender side: thank-you when claimed (same browser/phone in this local preview), return if unclaimed after 7 days.
  function settleGifts(S) {
    var b = S.bandit, O = loadOwner(), changed = false;
    (b.gifts || []).forEach(function (g) {
      if (g.status === "sent" && Date.now() > g.exp) { g.status = "returned"; returnPass(S, g); addHist(S, "↩️", "Gift Pass not claimed in " + O.giftExpiryDays + " days · back to you", "+1", "b"); changed = true; }
      if (g.status === "claimed" && !g.thanked) { g.thanked = true; addFragments(S, O.senderThankYouFrags, "Thank-you · your mate claimed your Free Pass"); changed = true; }
    });
    if (changed) { S.bandit.rev = (S.bandit.rev || 0) + 1; lsSet(WALLET_KEY, S); cookieWrite(S); }
  }
  function returnPass(S, g) {
    if (g.kind === "passday") S.passDays = (S.passDays || 0) + 1;
    else if (g.kind === "weekend") S.weekend = (S.weekend || 0) + 1;
    else if (g.kind === "super") S.bandit.longPasses.push({ weeks: g.weeks, at: Date.now(), gift: false });
  }
  // Friend side: open a gift link on the Hub.
  function claimGift(id) {
    var S = load(), O = loadOwner(), b = S.bandit;
    id = String(id || "").toUpperCase();
    var already = (b.receivedGifts || []).filter(function (r) { return r.id === id; })[0];
    if (already) return { ok: false, reason: "used", msg: "This Free Pass link has already been used." };
    var g = findGift(S, id);
    if (!g) return { ok: false, reason: "unknown", msg: "This Free Pass link isn't valid on this phone." };
    if (g.status === "returned" || Date.now() > g.exp) { if (g.status === "sent") { g.status = "returned"; returnPass(S, g); save(S); } return { ok: false, reason: "expired", msg: "This Free Pass link has expired. It went back to your mate." }; }
    if (g.status !== "sent") return { ok: false, reason: "used", msg: "This Free Pass link has already been used." };
    g.status = "claimed"; g.claimedAt = Date.now();
    b.receivedGifts.push({ id: id, kind: g.kind, weeks: g.weeks, at: Date.now(), regiftable: false });
    if (g.kind === "passday") S.passDays = (S.passDays || 0) + 1;
    if (g.kind === "weekend") S.weekend = (S.weekend || 0) + 1;
    if (g.kind === "super") S.bandit.longPasses.push({ weeks: g.weeks, at: Date.now(), gift: true });
    S.pulls = (S.pulls || 0) + O.welcomePulls;
    addHist(S, "🎁", "A mate sent you a Free Pass · welcome token", "+" + O.welcomePulls + " pulls", "b");
    // sender thank-you (same preview phone)
    if (!g.thanked) { g.thanked = true; addFragments(S, O.senderThankYouFrags, "Thank-you · your mate claimed your Free Pass"); }
    save(S);
    return { ok: true, kind: g.kind, weeks: g.weeks, welcomePulls: O.welcomePulls };
  }

  function summary() {
    var S = load(), O = loadOwner();
    return { S: S, O: O, odds: odds(O) };
  }

  root.AOABandit = {
    WALLET_KEY: WALLET_KEY, OWNER_KEY: OWNER_KEY, FRAG_PER_TOKEN: FRAG_PER_TOKEN, PULLS_PER_TOKEN: PULLS_PER_TOKEN, SYMBOLS: SYMBOLS,
    PRESETS: PRESETS, applyPreset: applyPreset, currentPreset: currentPreset, fragPerToken: fragPerToken, pullsPerToken: pullsPerToken,
    DEFAULT_OWNER: DEFAULT_OWNER, GAME_NAMES: GAME_NAMES,
    load: load, save: save, loadOwner: loadOwner, saveOwner: saveOwner, resetOwner: resetOwner, ownerPin: ownerPin,
    addFragments: addFragments, recordGameWin: recordGameWin, addHist: addHist,
    strip: strip, bonusStrip: bonusStrip, spinReels: spinReels, classify: classify, odds: odds, pull: pull, isPass: isPass,
    diceRoll: diceRoll, gambleStart: gambleStart, gamblePick: gamblePick, gambleCollect: gambleCollect,
    makeGift: makeGift, keepPass: keepPass, giftLink: giftLink, giftText: giftText, claimGift: claimGift,
    testForce: testForce, today: today, summary: summary
  };
})(window);
