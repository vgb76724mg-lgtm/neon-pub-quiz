// Arcades on Acid: Neon Pub Quiz — Node + Express + ws. LOCAL build (JS47). Free play only: fun points, no cash, no cash-out.
import express from "express";
import { mountTraffic } from "./aoaTrafficRelay.js"; // anonymous Players & Traffic relay (JS47)
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { installVenueWs } from "./aoaVenueSide.js";
import { qrSvgPath } from "../shared/qr.js";
import { speedStatic, keepMediaCache } from "./speedStatic.js";
import { createChampionStore } from "./champion.js";
import { createVenueDeckStore, weeklySetSeed, seededRandom, DECK_MODES, DECK_MODE_LABEL, venueKey } from "./venueDeck.js";
import {
  loadPack, loadGamePack, pickQuestions, withShuffledOptions, shuffle, normaliseChoice, rankPlayers, leadersTied,
  normaliseResponse, scoreQuestion, botResponse, qType, isChoiceType, CHOICE_TYPES, TYPE_LABEL,
  MAX_PLAYERS, QUESTION_COUNTS, SCORE,
  isReservedOwnerName, RESERVED_NAME_MSG, QUIZ_CATEGORIES, categoryOf,
} from "../shared/quiz.js";
import { BONUS_DEFAULTS, cleanBonusSettings, computeBonusAward } from "../shared/bonusAward.js";
import {
  safePubRoster, isPubKey, pubRegular, pubBotResponse, pubBotDelay, pubBanterLine, makePubBag,
  cleanPubSettings, PUB_CAP_MAX, isReservedBotName,
} from "../shared/pubBots.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
// Reveal Hold pacing (Gavin, 26 Dec 2026: "game is fast .. answers correct or not are not clear").
// Base hold 8 s (owner dial 3–10 s behind PIN 4444) — lengthened 26 Dec 2026 so the pub can read the reveal + 2 s extra whenever a "Did you know?" nugget is on screen.
export const REVEAL_HOLD_DEFAULT = 8;
export const REVEAL_HOLD_MIN = 3;
export const REVEAL_HOLD_MAX = 10;
export const REVEAL_NUGGET_EXTRA = 2;
export const OWNER_PIN = process.env.QUIZ_OWNER_PIN || "4444";
export const SELFIE_MAX_CHARS = 45 * 1024;
// Finale timings (unscaled ms)
export const WINNER_REVEAL_MS = 9500;      // ~6.5 s pixel sharpening + ~3 s "WINNER!!" hold, then the podium
export const BUZZ_ARM_MS = 2500;           // "FINGERS ON BUZZERS..." before "BUZZ NOW!!"
export const FALSE_START_LOCK_MS = 1000;   // TV-show buzzer: early buzz locks that player out for 1 second (was 2500)
export const BUZZ_ANSWER_DEFAULT = 6;      // TV-show buzzer: seconds to answer after buzzing (owner dial 5-7)
export const BUZZ_REOPEN_MIN_MS = 3000;    // reopened buzzers get at least 3 s so the others can react
export const BUZZ_WRONG_HOLD_MS = 2200;    // short "wrong" beat before the buzzers re-open
// Landlord post-quiz add-ons
export const BONUS_POINTS = 100;            // Buzzer Bonus: fun points for the first correct buzz-in answer
export const BONUS_COUNTS = [5, 10];
export const BONUS_REVEAL_MS = 4500;
export const BREAK_MINUTES = [5, 10, 15];
export const BREAK_SPECIALS_DEFAULT = "Pint & crisp deals at the bar — ask the landlord!";
export const BREAK_SPECIALS_MAX = 90;
export const SPOTLIGHT_STYLES = ["original", "ink", "pop", "genius"];
const PACK = loadGamePack();
const ROUND_BY_ID = Object.fromEntries(PACK.rounds.map(r => [r.id, r]));

function loadRoster() {
  const candidates = [path.join(ROOT, "shared", "house_roster.json"), "/workspace/aoa_house_bots/roster.json"];
  for (const f of candidates) {
    try {
      const d = JSON.parse(fs.readFileSync(f, "utf8"));
      const bots = (d.bots || []).filter(b => b && b.id && b.name && !isReservedOwnerName(b.name));
      if (bots.length) return bots.map(b => ({ id: b.id, name: b.name, avatar: b.id }));
    } catch { /* try next */ }
  }
  return [{ id: "old_bo", name: "Old Bo", avatar: "old_bo" }, { id: "karen", name: "Karen", avatar: "karen" }];
}
const ROSTER = loadRoster();
const AVATAR_IDS = new Set(fs.readdirSync(path.join(ROOT, "public", "avatars")).filter(f => f.endsWith(".svg")).map(f => f.replace(/\.svg$/, "")).filter(id => !id.startsWith("pub_")));
const FUN_AVATARS = ["🍺", "🎯", "🐸", "🦊", "🐙", "🦉", "🎸", "🚀", "⭐", "🍋", "🦔", "🐧"];

export const VENUE_NAME_MAX = 36;
/** Pub / Venue Name: strip control + invisible chars, collapse whitespace, trim, cap at 36 chars. Plain text only (clients render with textContent). */
export function cleanVenueName(v) {
  if (typeof v !== "string" && typeof v !== "number") return "";
  let t = String(v)
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028\u2029\u2060\uFEFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const chars = Array.from(t);
  if (chars.length > VENUE_NAME_MAX) t = chars.slice(0, VENUE_NAME_MAX).join("").trim();
  return t;
}

export function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === "IPv4" && !a.internal) out.push(a.address);
  return out;
}

let ridSeq = 0;
const rid = (n = 8) => (++ridSeq).toString(36) + Math.random().toString(36).slice(2, 2 + n);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createQuizServer(opts = {}) {
  const timeScale = Number(opts.timeScale ?? process.env.QUIZ_TIME_SCALE ?? 1) || 1;
  const breakScale = Number(opts.breakScale ?? 1) || 1; // tests only: shrink Refreshment Break countdowns
  const app = express();
  const rooms = new Map();
  // WANTED: PUB CHAMPION weekly board + Stage Lighting (persisted to JSON unless disabled, e.g. in tests).
  const champFile = opts.championFile !== undefined ? opts.championFile : (process.env.QUIZ_CHAMPION_FILE || (process.env.NODE_TEST_CONTEXT ? null : path.join(ROOT, "data", "pub_champion.json")));
  const champions = createChampionStore({ file: champFile });
  // Per-venue weekly question deck (persisted to data/venue_decks.json unless disabled, e.g. in tests).
  const deckFile = opts.venueDeckFile !== undefined ? opts.venueDeckFile : (process.env.QUIZ_VENUE_DECK_FILE || (process.env.NODE_TEST_CONTEXT ? null : path.join(ROOT, "data", "venue_decks.json")));
  const decks = createVenueDeckStore({ file: deckFile, now: opts.now });
  const broadcastAll = () => { for (const r of rooms.values()) broadcast(r); };
  app.use(speedStatic([path.join(ROOT, "public")]));
  app.use("/shared", express.static(path.join(ROOT, "shared")));
  app.use(express.static(path.join(ROOT, "public"), { extensions: ["html"], setHeaders: keepMediaCache }));
  app.get("/favicon.ico", (_q, res) => res.redirect(301, "/favicon.svg"));
  app.get("/", (_q, res) => res.sendFile(path.join(ROOT, "public", "index.html")));
  app.get("/tv", (_q, res) => res.sendFile(path.join(ROOT, "public", "tv.html")));
  app.get("/play", (_q, res) => res.sendFile(path.join(ROOT, "public", "play.html")));
  app.get("/host", (_q, res) => res.redirect(302, "/tv"));
  // Direct inline vCard 3.0 for Save to Contacts: iOS Safari opens Create New Contact (no Share Sheet) (JS47).
  const AOA_VCARD = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    "N:;Arcades on Acid — Neon Pub Quiz;;;",
    "FN:Arcades on Acid — Neon Pub Quiz",
    "ORG:Arcades on Acid",
    "URL:https://arcades-on-acid-hub.onrender.com/?game=quiz",
    "NOTE:Neon Pub Quiz & free pub arcade games — tap the link to pick your game! (JS47)",
    "END:VCARD",
    ""
  ].join("\r\n");
  app.get("/arcades-on-acid.vcf", (_req, res) => {
    res.setHeader("Content-Type", "text/vcard; charset=utf-8");
    res.setHeader("Content-Disposition", 'inline; filename="arcades-on-acid.vcf"');
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(AOA_VCARD);
  });


// Hello TV (item 10 fold-in, JS47): public list of room codes currently open, for the Hub "Live TV game on right now" shortcut.
app.get("/api/live-tv", (_req, res) => {
  let codes = [];
  try { codes = [...rooms.keys()].map(String); } catch { codes = []; }
  res.set("Cache-Control", "no-store").json({ rooms: codes });
});
  app.get("/api/info", (_q, res) => res.set("Cache-Control", "no-store").json({ lan: lanAddresses(), game: "Neon Pub Quiz", credit: "JS47", maxPlayers: MAX_PLAYERS }));
  app.get("/api/avatars", (_q, res) => res.json({ cast: [...AVATAR_IDS], fun: FUN_AVATARS }));
  // PLAYERS & TRAFFIC (JS47): light anonymous room snapshot; counts only, no names or wallet ids.
  const pmSeen = new Map();
  mountTraffic(app, "quiz", () => [...rooms.values()].map((room) => {
    const k = pmSeen.get(room.code) || { finished: 0, st: "" };
    if (room.phase === "finished" && k.st !== "finished") k.finished++;
    k.st = room.phase; pmSeen.set(room.code, k);
    const humans = [...room.players.values()].filter((p) => !p.isHouse && (!p.sockets || p.sockets.size > 0)).length;
    return { code: room.code, players: humans, tvs: room.hosts.size, started: room.gameNo || 0, finished: k.finished, state: room.phase, venue: room.venueName || "" };
  }));
  app.get("/api/pack", (_q, res) => res.json({ pack: PACK.pack, questions: PACK.questions.length, rounds: PACK.rounds, tiebreakers: PACK.tiebreakers.length }));
  app.get("/qr.svg", (req, res) => {
    const text = String(req.query.text || "").slice(0, 200);
    if (!text) return res.status(400).send("missing text");
    const { size, d } = qrSvgPath(text);
    res.type("image/svg+xml").set("Cache-Control", "no-store").send(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + " " + size + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="' + d + '"/></svg>');
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 64 * 1024 });

  const send = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };

  function newCode() {
    let c;
    do { c = Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join(""); } while (rooms.has(c));
    return c;
  }

  function mergeUsed(room, ids) {
    if (!Array.isArray(ids) || room.gameNo > 0) return; // only seed a room that hasn't played yet
    const valid = new Set(PACK.questions.map(q => q.id));
    for (const id of ids.slice(0, 500)) if (valid.has(id)) room.usedQuestionIds.add(id);
  }

  function makeRoom() {
    const room = {
      code: newCode(), hosts: new Set(), players: new Map(), createdAt: Date.now(),
      settings: { questionCount: 20, seconds: 24, speedBonus: true, botsAnswer: true, revealSeconds: REVEAL_HOLD_DEFAULT, pixelatedWinnerReveal: true, buzzerTieBreaker: true, buzzerAnswerSeconds: BUZZ_ANSWER_DEFAULT, buzzerWrongPenalty: 0, quizCategoriesOff: [], difficultyMix: "balanced", ...BONUS_DEFAULTS },
      phase: "lobby", questions: [], qIndex: -1, timer: null, botTimers: [],
      phaseEndsAt: 0, phaseStartedAt: 0, paused: false, pausedLeft: 0, tick: 0,
      tie: null, winner: null, lastResult: null, solo: false, gameNo: 0,
      usedQuestionIds: new Set(), recycledLast: false,
      venueName: "",
      // Landlord post-quiz add-ons (room memory only)
      brk: null, breakSpecials: BREAK_SPECIALS_DEFAULT, breakTimer: null,
      spotlight: null, spotlightSeq: 0,
      finalTieWinner: null, bonusRuns: 0,
      // 1-tap Pub Room House Bots (owner dials behind PIN 4444)
      pub: cleanPubSettings({}), pubBag: makePubBag(), pubBanter: [], pubBanterSeq: 0,
    };
    rooms.set(room.code, room);
    return room;
  }

  const humans = room => [...room.players.values()].filter(p => !p.isHouse);
  const houses = room => [...room.players.values()].filter(p => p.isHouse);
  const pubBots = room => [...room.players.values()].filter(p => p.pubKey);
  const oldHouses = room => [...room.players.values()].filter(p => p.isHouse && !p.pubKey);

  function ownerClaim(m) {
    return !!(m && (m.owner === true || m.owner === "1") && String(m.ownerPin || "") === OWNER_PIN);
  }
  function reservedBlocked(name, m) {
    return isReservedOwnerName(name) && !ownerClaim(m);
  }

  function cleanName(n) {
    const t = String(n || "").replace(/[<>]/g, "").trim().slice(0, 16);
    return !t || /^you$/i.test(t) ? "" : t;
  }
  // Quick selfie (optional): data:image JPEG/PNG/WebP only, whole data URL capped at 45 KB. Kept in room memory only, never written to disk.
  function cleanSelfie(s) {
    if (typeof s !== "string") return null;
    if (s.length > SELFIE_MAX_CHARS) return null;
    const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(s);
    if (!m || m[2].length < 16) return null;
    return s;
  }
  function cleanAvatar(a) {
    const s = String(a || "");
    if (AVATAR_IDS.has(s) || FUN_AVATARS.includes(s)) return s;
    return null;
  }

  function clearTimers(room) {
    clearTimeout(room.timer); room.timer = null;
    for (const t of room.botTimers) clearTimeout(t);
    room.botTimers = [];
  }

  function schedule(room, ms, fn) {
    clearTimeout(room.timer);
    const real = Math.max(0, ms * timeScale);
    room.phaseStartedAt = Date.now();
    room.phaseEndsAt = Date.now() + real;
    room.timer = setTimeout(() => { room.timer = null; try { fn(); } catch (e) { console.error("timer error", e); } }, real);
  }

  // ---------- views ----------
  function publicPlayer(p) {
    return { pid: p.pid, name: p.name, avatar: p.avatar, selfie: p.selfie || null, isHouse: !!p.isHouse, isPub: !!p.pubKey, pubKey: p.pubKey || null, score: p.score, correct: p.correct, streak: p.streak, connected: p.isHouse || p.sockets.size > 0 };
  }
  function board(room) {
    const ranked = rankPlayers([...room.players.values()].map(p => ({ pid: p.pid, score: p.score, correct: p.correct, totalMs: p.totalMs, joinedAt: p.joinedAt })));
    return ranked.map(r => ({ ...publicPlayer(room.players.get(r.pid)), rank: r.rank }));
  }
  // "Chris @ The Plough" when the player carries a venue (name + pub step from the shared TV build); plain name otherwise.
  function buzzLabel(p) {
    if (!p) return null;
    const v = typeof p.venue === "string" ? p.venue.trim() : "";
    return v ? p.name + " @ " + v : p.name;
  }
  const BUZZ_LIVE_LINES = ["BUZZERS LIVE!", "BUZZERS LIVE — GO!", "BUZZERS ARE LIVE — IN YOU GO!", "LIVE! FIRST BUZZER ANSWERS!"];
  const BUZZ_REOPEN_LINES = ["BUZZERS OPEN AGAIN!", "BACK TO THE BUZZERS — WHO'S NEXT?", "BUZZERS LIVE AGAIN!", "OPEN AGAIN — HAVE A GO!"];
  function nextLine(room, key, lines) {
    room[key] = ((room[key] ?? -1) + 1 + (Math.random() < 0.3 ? 1 : 0)) % lines.length;
    return lines[room[key]];
  }
  function isTiePhase(room) { return room.phase === "tiebreak" || room.phase === "tiebreakReveal" || room.phase === "bonus" || room.phase === "bonusReveal"; }
  function currentQ(room) {
    if (isTiePhase(room)) return room.tie && room.tie.question;
    return room.questions[room.qIndex] || null;
  }
  function publicState(room) {
    const q = currentQ(room);
    const inQ = room.phase === "question" || room.phase === "tiebreak" || room.phase === "bonus";
    const reveal = room.phase === "reveal" || room.phase === "tiebreakReveal" || room.phase === "bonusReveal";
    const st = {
      t: "state", code: room.code, phase: room.phase, solo: room.solo, paused: room.paused,
      venueName: room.venueName || "",
      champion: champions.snapshot(),
      settings: room.settings,
      pub: room.pub, pubCount: pubBots(room).length, serverNow: Date.now(), timeScale,
      endsAt: room.paused ? 0 : room.phaseEndsAt, pausedLeft: room.paused ? room.pausedLeft : 0,
      startedAt: room.phaseStartedAt,
      playerCount: room.players.size, humanCount: humans(room).length, houseCount: houses(room).length, maxPlayers: MAX_PLAYERS,
      players: [...room.players.values()].sort((a, b) => a.joinedAt - b.joinedAt).map(p => {
        const pub = publicPlayer(p);
        // Stats tab: locked-in tick only (never what they answered).
        if (room.phase === "question") { const a = p.answer && p.answer.q === room.qIndex ? p.answer : null; pub.locked = !!(a && a.locked); }
        return pub;
      }),
      rounds: PACK.rounds,
      usedQuestionIds: [...room.usedQuestionIds], askedCount: room.usedQuestionIds.size, bankSize: PACK.questions.length, recycledLast: room.recycledLast,
      deck: decks.snapshot(room.venueName),
    };
    if (q && (inQ || reveal || room.phase === "tiebreakWait")) {
      const isTie = isTiePhase(room);
      const isBonus = room.phase === "bonus" || room.phase === "bonusReveal";
      const type = isTie ? "mcq" : qType(q);
      st.q = {
        index: isTie ? room.tie.round : room.qIndex, total: room.questions.length,
        number: isTie ? null : room.qIndex + 1,
        roundName: isBonus ? "Buzzer Bonus" : isTie ? "Quick-Fire Tie-Breaker" : q.roundName, topic: isBonus ? "Bonus" : isTie ? "Tie-breaker" : q.topic, round: q.round,
        type, typeLabel: isBonus ? "⚡ Buzzer Bonus" : isTie ? "Quick-Fire Tie-Breaker" : TYPE_LABEL[type],
        text: q.q, seconds: isTie ? room.tie.answerSeconds : room.settings.seconds,
        answered: isTie ? 0 : [...room.players.values()].filter(p => p.answer && p.answer.q === room.qIndex && p.answer.locked).length,
        responded: isTie ? 0 : [...room.players.values()].filter(p => p.answer && p.answer.q === room.qIndex && hasResponse(q, p.answer)).length,
      };
      if (CHOICE_TYPES.includes(type)) { st.q.options = q.options; if (q.icons) st.q.icons = q.icons; if (q.art) st.q.art = q.art; }
      if (type === "wheres_ball") {
        st.q.art = q.art; st.q.ballKind = q.ballKind;
        if (q.guessImg) st.q.guessImg = q.guessImg;
        if (reveal && q.revealImg) st.q.revealImg = q.revealImg;
      }
      if (type === "closest_guess") Object.assign(st.q, { min: q.min, max: q.max, step: q.step, unit: q.unit, start: q.start });
      if (type === "put_in_order") Object.assign(st.q, { items: q.items, orderLabel: q.orderLabel });
      if (reveal) {
        st.q.fact = q.fact;
        if (CHOICE_TYPES.includes(type)) { st.q.answer = q.answer; if (q.why) st.q.why = q.why; }
        if (!isTie && type === "wheres_ball") {
          st.q.ball = q.ball;
          st.q.pins = (room.lastResult || []).filter(r => r.value && typeof r.value === "object").map(r => {
            const p = room.players.get(r.pid) || {};
            return { pid: r.pid, name: p.name, avatar: p.avatar, selfie: p.selfie || null, isHouse: !!p.isHouse, x: r.value.x, y: r.value.y, dist: r.dist, points: r.points, closest: !!r.closest };
          });
        }
        if (!isTie && type === "closest_guess") {
          st.q.answer = q.answer;
          st.q.guesses = (room.lastResult || []).filter(r => Number.isFinite(r.value)).map(r => {
            const p = room.players.get(r.pid) || {};
            return { pid: r.pid, name: p.name, value: r.value, diff: r.diff, points: r.points, closest: !!r.closest, exact: !!r.exact };
          }).sort((a, b) => a.diff - b.diff);
        }
        if (!isTie && type === "put_in_order") st.q.correctItems = [0, 1, 2, 3].map(k => q.items[q.itemKeys.indexOf(k)]);
      }
    }
    if (room.phase === "reveal" || room.phase === "leaderboard" || room.phase === "finished" || isTiePhase(room)) st.board = board(room);
    if (room.phase === "reveal") st.results = room.lastResult;
    if (room.pub.banter && room.pubBanter.length && ["reveal", "tiebreakReveal", "finished"].includes(room.phase)) st.pubBanter = room.pubBanter;
    if (room.tie && isTiePhase(room)) {
      const now = Date.now();
      st.tie = {
        round: room.tie.round, contenders: room.tie.contenders.map(pid => publicPlayer(room.players.get(pid))).filter(Boolean),
        buzzedPid: room.tie.buzzedPid, buzzedName: room.tie.buzzedPid && room.players.get(room.tie.buzzedPid) ? room.players.get(room.tie.buzzedPid).name : null,
        buzzedLabel: room.tie.buzzedPid ? buzzLabel(room.players.get(room.tie.buzzedPid)) : null,
        buzzSeq: room.tie.buzzSeq || 0,
        buzzStamp: room.tie.buzzStamp || null,
        callLine: room.tie.callLine || null,
        answerSeconds: room.tie.answerSeconds,
        hideAnswer: !!room.tie.hideAnswer,
        reopen: !!room.tie.reopen,
        wrongPenalty: room.settings.buzzerWrongPenalty || 0,
        buzzWindowLeftMs: room.tie.buzzWindowLeftMs ?? null,
        stage: room.tie.stage, history: room.tie.history, forced: room.tie.forced, out: room.tie.out.map(pid => room.players.get(pid)?.name).filter(Boolean),
        mode: room.tie.mode || "classic",
        buzzOpensAt: room.tie.mode === "buzzer" ? room.tie.buzzOpensAt || 0 : 0,
        armed: room.tie.mode === "buzzer" && room.tie.stage === "armed",
        falseStartNames: room.tie.mode === "buzzer" ? Object.entries(room.tie.falseStarts || {}).filter(([, until]) => until > now).map(([pid]) => room.players.get(pid)?.name).filter(Boolean) : [],
        falseStartSeq: room.tie.falseStartSeq || 0,
        lastFalseStartName: room.tie.lastFalseStartName || null,
        passed: !!room.tie.passed,
        aliveCount: room.tie.contenders.filter(pid => !room.tie.out.includes(pid)).length,
        bonus: !!room.tie.bonus,
        bonusTotal: room.tie.bonus ? room.tie.bonusTotal : 0,
        bonusIndex: room.tie.bonus ? room.tie.round : 0,
        bonusPoints: room.tie.bonus ? BONUS_POINTS : 0,
        bonusScored: room.tie.bonus ? room.tie.bonusScored || [] : [],
      };
    }
    if (room.phase === "winner_reveal" && room.revealWinner) {
      st.revealWinner = room.revealWinner;
      st.board = board(room);
    }
    if (room.phase === "finished" && room.winner) st.winner = Object.assign({}, room.winner, { bonusAward: bonusAwardFor(room) });
    // Landlord post-quiz add-ons
    st.brk = room.brk ? { minutes: room.brk.minutes, endsAt: room.brk.endsAt, startedAt: room.brk.startedAt } : null;
    st.breakSpecials = room.breakSpecials;
    st.spotlight = room.spotlight;
    st.bonusRuns = room.bonusRuns || 0;
    st.gameNo = room.gameNo;
    return st;
  }
  function youState(room, p) {
    const b = board(room);
    const me = b.find(x => x.pid === p.pid) || {};
    const ans = p.answer && p.answer.q === room.qIndex ? p.answer : null;
    const y = {
      t: "you", pid: p.pid, name: p.name, avatar: p.avatar, selfie: p.selfie || null, score: p.score, correct: p.correct, streak: p.streak,
      rank: me.rank || null, of: room.players.size, isHost: !!p.isHost,
      choice: ans && Number.isInteger(ans.choice) ? ans.choice : null, locked: !!(ans && ans.locked),
      response: ans ? ans.value : null, responded: !!(ans && hasResponse(room.questions[room.qIndex], ans)),
    };
    if (ans && (room.phase === "reveal" || room.phase === "leaderboard" || room.phase === "finished")) y.last = { choice: Number.isInteger(ans.choice) ? ans.choice : null, value: ans.value, correct: ans.correct, points: ans.points, speed: ans.speed, streakBonus: ans.streakBonus, dist: ans.dist, diff: ans.diff, hits: ans.hits, closest: ans.closest, exact: ans.exact };
    if (!ans && room.phase === "reveal") y.last = { choice: null, correct: false, points: 0 };
    if (room.tie && isTiePhase(room)) {
      y.tieEligible = room.tie.contenders.includes(p.pid) && !room.tie.out.includes(p.pid);
      y.tieBuzzed = room.tie.buzzedPid === p.pid;
      y.tieChoice = room.tie.answers[p.pid] ?? null;
      const fs = room.tie.falseStarts && room.tie.falseStarts[p.pid];
      y.tieFalseStart = !!(room.tie.mode === "buzzer" && fs && fs > Date.now() && (room.phase === "tiebreak" || room.phase === "bonus") && !room.tie.buzzedPid);
      y.tieOut = room.tie.out.includes(p.pid);
    }
    return y;
  }
  function broadcast(room) {
    const st = publicState(room);
    for (const h of room.hosts) send(h, st);
    for (const p of room.players.values()) for (const s of p.sockets) { send(s, st); send(s, youState(room, p)); }
  }

  // ---------- house players ----------
  function addHouse(room, n) {
    const taken = new Set([...room.players.values()].map(p => p.name.toLowerCase()));
    const pool = shuffle(ROSTER.filter(b => !taken.has(b.name.toLowerCase())));
    let added = 0;
    for (const b of pool) {
      if (added >= n || room.players.size >= MAX_PLAYERS) break;
      const pid = "house_" + rid();
      room.players.set(pid, mkPlayer({ pid, name: b.name, avatar: b.avatar, isHouse: true }));
      added++;
    }
    return added;
  }
  function removeHouse(room, n) {
    const hs = shuffle(houses(room));
    for (const h of hs.slice(0, n)) room.players.delete(h.pid);
  }
  function mkPlayer({ pid, name, avatar, selfie = null, isHouse = false, pubKey = null }) {
    return { pid, name, avatar, selfie, isHouse, pubKey, sockets: new Set(), score: 0, correct: 0, streak: 0, totalMs: 0, answer: null, joinedAt: Date.now() + Math.random(), skill: isHouse ? 0.45 + Math.random() * 0.45 : 0 };
  }

  // ---------- 1-tap Pub Room House Bots ----------
  function addPubBots(room, n) {
    const seated = pubBots(room);
    let added = 0;
    for (let i = 0; i < n; i++) {
      if (pubBots(room).length >= room.pub.cap || room.players.size >= MAX_PLAYERS) break;
      const takenKeys = new Set(pubBots(room).map(p => p.pubKey));
      const takenNames = new Set([...room.players.values()].map(p => p.name.trim().toLowerCase()));
      for (const b of safePubRoster()) if (takenNames.has(b.name.toLowerCase())) takenKeys.add(b.key);
      const bot = room.pubBag.next(takenKeys);
      if (!bot || isReservedBotName(bot.name)) break;
      const pid = "pub_" + rid();
      room.players.set(pid, mkPlayer({ pid, name: bot.name, avatar: bot.avatar, isHouse: true, pubKey: bot.key }));
      added++;
    }
    void seated;
    return added;
  }
  function clearPubBots(room) {
    const list = pubBots(room);
    for (const b of list) room.players.delete(b.pid);
    room.pubBanter = [];
    return list.length;
  }
  function trimPubBots(room) {
    const list = pubBots(room).sort((a, b) => b.joinedAt - a.joinedAt);
    while (list.length > room.pub.cap) room.players.delete(list.shift().pid);
  }
  function schedulePubBot(room, b, limit, fromMs = 0) {
    const q = room.questions[room.qIndex];
    const delay = Math.max(300, pubBotDelay(b.pubKey, q, limit) - fromMs);
    const t = setTimeout(() => {
      if (room.phase !== "question" || room.paused || room.questions[room.qIndex] !== q) return;
      recordResponse(room, b, pubBotResponse(q, b.pubKey, room.pub.difficulty));
    }, delay * timeScale);
    room.botTimers.push(t);
  }
  /** Short pub banter bubbles on the reveal (2–3 s on screen). Never delays the round. */
  function makeBanter(room, results) {
    room.pubBanterSeq++;
    const bots = pubBots(room);
    if (!room.pub.banter || !bots.length) { room.pubBanter = []; return; }
    const byPid = new Map((results || []).map(r => [r.pid, r]));
    const picks = shuffle(bots).slice(0, Math.min(bots.length, 2 + (room.pubBanterSeq % 2)));
    room.pubBanter = picks.map(b => {
      const r = byPid.get(b.pid);
      const kind = !r || r.value === null || r.value === undefined ? "idle" : (r.correct ? "right" : "wrong");
      const text = pubBanterLine(b.pubKey, kind, Math.random, b.lastBanter || "");
      b.lastBanter = text;
      return { pid: b.pid, pubKey: b.pubKey, name: b.name, avatar: b.avatar, text, kind, seq: room.pubBanterSeq };
    });
  }
  function resetScores(room) {
    for (const p of room.players.values()) { p.score = 0; p.correct = 0; p.streak = 0; p.totalMs = 0; p.answer = null; }
  }

  // ---------- game flow ----------
  const QUIZ_CATEGORY_IDS = QUIZ_CATEGORIES.map(c => c[0]);
  function pickOpts(room) { return { categoriesOff: room.settings.quizCategoriesOff || [], difficultyMix: room.settings.difficultyMix || "balanced" }; }
  // Recent question ids remembered per phone/TV device, so the same phones are less likely to see repeats on later nights.
  const deviceSeen = new Map();
  function deviceUsed(room) {
    const out = [];
    for (const id of room.deviceIds || []) for (const q of deviceSeen.get(id) || []) out.push(q);
    return out;
  }
  function rememberDevices(room) {
    const ids = room.questions.map(q => q.id);
    for (const id of room.deviceIds || []) {
      const prev = deviceSeen.get(id) || [];
      deviceSeen.set(id, [...prev.filter(x => !ids.includes(x)), ...ids].slice(-600));
    }
  }
  function noteDevice(room, id) {
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{6,64}$/.test(id)) return;
    room.deviceIds = room.deviceIds || new Set();
    room.deviceIds.add(id);
  }

  function startGame(room, count) {
    if (room.players.size < 1) return false;
    clearTimers(room);
    if (QUESTION_COUNTS.includes(Number(count))) room.settings.questionCount = Number(count);
    room.gameNo++;
    const mode = decks.mode(room.venueName);
    let picked;
    if (mode === "weekly_set") {
      // Same fixed set + order for every game this ISO week with this question count.
      const rnd = seededRandom(weeklySetSeed(decks.week(), room.settings.questionCount));
      picked = pickQuestions(PACK, room.settings.questionCount, rnd, [], pickOpts(room));
      room.usedQuestionIds = new Set(picked.map(q => q.id));
    } else {
      // Fresh Venue Deck: the venue's own used list for this week (shared across its rooms and nights).
      const venueUsed = decks.used(room.venueName);
      picked = pickQuestions(PACK, room.settings.questionCount, Math.random, [...new Set([...venueUsed, ...deviceUsed(room)])], pickOpts(room));
      decks.setUsed(room.venueName, picked.freshUsed);
      room.usedQuestionIds = new Set(picked.freshUsed);
    }
    room.questions = picked;
    room.recycledLast = !!picked.recycled;
    rememberDevices(room);
    room.qIndex = -1; room.tie = null; room.winner = null; room.revealWinner = null; room.paused = false; room.lastResult = null;
    clearAddons(room);
    resetScores(room);
    nextQuestion(room);
    return true;
  }

  function nextQuestion(room) {
    clearTimers(room);
    room.paused = false;
    room.qIndex++;
    if (room.qIndex >= room.questions.length) return endQuestions(room);
    room.phase = "question";
    for (const p of room.players.values()) p.answer = null;
    const limit = room.settings.seconds * 1000;
    schedule(room, limit, () => revealQuestion(room));
    if (room.settings.botsAnswer) scheduleBots(room, limit);
    for (const b of pubBots(room)) schedulePubBot(room, b, limit);
    room.pubBanter = [];
    broadcast(room);
  }

  function scheduleBots(room, limit) {
    for (const b of oldHouses(room)) {
      const delay = limit * (0.12 + Math.random() * 0.7);
      const t = setTimeout(() => {
        if (room.phase !== "question" || room.paused) return;
        const q = room.questions[room.qIndex];
        recordResponse(room, b, botResponse(q, b.skill));
      }, delay * timeScale);
      room.botTimers.push(t);
    }
  }

  function hasResponse(q, a) {
    if (!a || !q) return false;
    if (qType(q) === "put_in_order") return Array.isArray(a.value) && a.value.length === 4;
    return a.value !== null && a.value !== undefined;
  }

  /** Old MCQ message shape {choice}. */
  function recordAnswer(room, p, choice) { return recordResponse(room, p, { choice }); }

  /**
   * Any question type. A/B/C/D taps lock straight away (as in Mk 1).
   * Pin / slider / order answers can be adjusted (lock:false drafts) until the player presses LOCK IN;
   * an unlocked draft still counts at time-up.
   */
  function recordResponse(room, p, m) {
    if (room.phase !== "question" || room.paused) return false;
    const q = room.questions[room.qIndex];
    if (!q) return false;
    const r = normaliseResponse(q, m || {});
    if (!r) return false;
    const prev = p.answer && p.answer.q === room.qIndex ? p.answer : null;
    if (prev && prev.locked) return false; // locked in
    const elapsed = Math.max(0, (Date.now() - room.phaseStartedAt) / timeScale);
    const a = { q: room.qIndex, value: r.value, locked: r.lock, elapsed };
    if (isChoiceType(q)) a.choice = r.value;
    p.answer = a;
    const everyone = [...room.players.values()].every(x => x.answer && x.answer.q === room.qIndex && x.answer.locked);
    if (everyone) revealQuestion(room); else broadcast(room);
    return true;
  }

  function revealQuestion(room) {
    if (room.phase !== "question") return;
    clearTimers(room);
    room.paused = false;
    const q = room.questions[room.qIndex];
    const limit = room.settings.seconds * 1000;
    const results = [];
    const answered = [];
    for (const p of room.players.values()) {
      const a = p.answer && p.answer.q === room.qIndex ? p.answer : null;
      if (a && hasResponse(q, a)) answered.push({ pid: p.pid, value: a.value, elapsed: a.elapsed });
    }
    const streaks = Object.fromEntries([...room.players.values()].map(p => [p.pid, p.streak]));
    const scored = scoreQuestion(q, answered, { limitMs: limit, speedBonus: room.settings.speedBonus, streaks });
    for (const p of room.players.values()) {
      const a = p.answer && p.answer.q === room.qIndex ? p.answer : null;
      const s = scored.get(p.pid) || { points: 0, correct: false, speed: 0, streakBonus: 0 };
      const correct = !!s.correct;
      if (correct) { p.correct++; p.streak++; } else p.streak = 0;
      p.score += s.points;
      if (a && hasResponse(q, a)) p.totalMs += a.elapsed;
      if (a) { a.locked = true; a.correct = correct; a.points = s.points; a.speed = s.speed; a.streakBonus = s.streak; a.dist = s.dist; a.diff = s.diff; a.hits = s.hits; a.closest = s.closest; a.exact = s.exact; }
      results.push({ pid: p.pid, choice: a && Number.isInteger(a.choice) ? a.choice : null, value: a && hasResponse(q, a) ? a.value : null, correct, points: s.points, dist: s.dist, diff: s.diff, hits: s.hits, closest: s.closest, exact: s.exact });
    }
    room.lastResult = results;
    makeBanter(room, results);
    room.phase = "reveal";
    schedule(room, revealHoldMs(room), () => afterReveal(room));
    broadcast(room);
  }

  /** Reveal hold in (unscaled) ms: owner Reveal Hold dial + nugget reading time. */
  function revealHoldMs(room) {
    const q = room.questions[room.qIndex];
    const nug = q ? String(q.nugget || q.fact || "").trim() : "";
    return (room.settings.revealSeconds + (nug ? REVEAL_NUGGET_EXTRA : 0)) * 1000;
  }
  /** Owner moved the Reveal Hold dial mid-reveal: re-time the reveal that is on screen now. */
  function retimeReveal(room) {
    if (room.phase !== "reveal") return;
    const total = revealHoldMs(room) * timeScale;
    if (room.paused) {
      const elapsed = room.pausedElapsed;
      room.pausedLeft = Math.max(0, total - elapsed);
      room.phaseEndsAt = 0;
      return;
    }
    const left = room.phaseStartedAt + total - Date.now();
    clearTimeout(room.timer);
    room.phaseEndsAt = room.phaseStartedAt + total;
    room.timer = setTimeout(() => { room.timer = null; try { afterReveal(room); } catch (e) { console.error("timer error", e); } }, Math.max(0, left));
  }

  function afterReveal(room) {
    if (room.phase !== "reveal") return;
    if (room.qIndex >= room.questions.length - 1) return endQuestions(room);
    nextQuestion(room);
  }

  function endQuestions(room) {
    clearTimers(room);
    const tied = leadersTied([...room.players.values()]);
    if (tied.length >= 2) return startTiebreak(room, tied.map(p => p.pid), false);
    if (room.settings.pixelatedWinnerReveal && room.players.size >= 1) return startWinnerReveal(room, null);
    finish(room, null);
  }

  /** Clear winner: build the final board, then show the pixelated "WHAT'S THIS?!" fake-out before the podium. */
  function startWinnerReveal(room, tieWinnerPid) {
    clearTimers(room);
    room.paused = false;
    computeFinal(room, tieWinnerPid);
    if (!room.winner) return finish(room, tieWinnerPid, true);
    const w = room.winner;
    room.revealWinner = { pid: w.pid, name: w.name, avatar: w.avatar, selfie: w.selfie || null, score: w.score, isHouse: w.isHouse, byTiebreak: w.byTiebreak, sharpenMs: 6500, totalMs: WINNER_REVEAL_MS };
    room.pendingTieWinner = tieWinnerPid || null;
    room.phase = "winner_reveal";
    schedule(room, WINNER_REVEAL_MS, () => finish(room, room.pendingTieWinner, true));
    broadcast(room);
  }

  function startTiebreak(room, pids, forced) {
    clearTimers(room);
    room.paused = false;
    const bag = shuffle(PACK.tiebreakers);
    const buzzer = room.settings.buzzerTieBreaker !== false;
    room.tie = { contenders: pids.slice(), out: [], round: 0, buzzedPid: null, question: null, bag, history: [], answers: {}, forced, answerSeconds: buzzer ? (room.settings.buzzerAnswerSeconds || BUZZ_ANSWER_DEFAULT) : 12, buzzSeconds: 15, mode: buzzer ? "buzzer" : "classic", falseStarts: {}, falseStartSeq: 0, lastFalseStartName: null, passed: false };
    tiebreakBuzz(room);
  }

  function tiebreakTimeout(room) {
    const tie = room.tie;
    if (room.phase !== "tiebreak" || !tie) return;
    if (tie.buzzedPid) { const b = room.players.get(tie.buzzedPid); if (b) tiebreakAnswer(room, b, -1); return; }
    const alive = tie.contenders.filter(pid => !tie.out.includes(pid));
    const pick = alive.map(pid => room.players.get(pid)).sort((a, b) => a.totalMs - b.totalMs)[0];
    if (pick) onBuzz(room, pick);
  }

  function tiebreakBuzz(room) {
    clearTimers(room);
    const tie = room.tie;
    tie.round++;
    tie.buzzedPid = null; tie.answers = {}; tie.falseStarts = {}; tie.passed = false;
    const src = tie.bag[(tie.round - 1) % tie.bag.length];
    tie.question = withShuffledOptions(src, ROUND_BY_ID[src.round] || { name: "Tie-breaker", topic: "Tie-breaker" });
    room.phase = "tiebreak";
    const arm = tie.mode === "buzzer" ? BUZZ_ARM_MS : 0;
    tie.stage = arm ? "armed" : "buzz";
    tie.hideAnswer = false;
    tie.callLine = arm ? "QUESTION COMING — FINGERS ON BUZZERS" : nextLine(room, "buzzLiveIdx", BUZZ_LIVE_LINES);
    tie.buzzOpensAt = Date.now() + arm * timeScale;
    if (arm) {
      const t = setTimeout(() => {
        if (room.phase !== "tiebreak" || tie.stage !== "armed" || room.paused) return;
        tie.stage = "buzz";
        tie.callLine = nextLine(room, "buzzLiveIdx", BUZZ_LIVE_LINES);
        broadcast(room);
      }, arm * timeScale);
      room.botTimers.push(t);
    }
    schedule(room, arm + tie.buzzSeconds * 1000, () => {
      // Nobody buzzed: the contender who answered fastest across the quiz gets first shot.
      if (room.phase !== "tiebreak" || tie.buzzedPid) return;
      const alive = tie.contenders.filter(pid => !tie.out.includes(pid));
      const pick = alive.map(pid => room.players.get(pid)).sort((a, b) => a.totalMs - b.totalMs)[0];
      if (pick) { if (tie.falseStarts) delete tie.falseStarts[pick.pid]; onBuzz(room, pick); }
    });
    for (const pid of tie.contenders.filter(x => !tie.out.includes(x))) {
      const b = room.players.get(pid);
      if (!b || !b.isHouse) continue;
      const t = setTimeout(() => { if (room.phase === "tiebreak" && !tie.buzzedPid && !room.paused) onBuzz(room, b); }, (arm + houseReactionMs(b)) * timeScale);
      room.botTimers.push(t);
    }
    broadcast(room);
  }

  // House Players buzz like people: mostly 0.5-2.2 s after the buzzers go live, quicker ones a bit faster.
  function houseReactionMs(b) {
    const skill = b && b.pubKey ? pubRegular(b.pubKey).accuracy : (b && Number.isFinite(b.skill) ? b.skill : 0.6);
    const base = 450 + Math.random() * 1100 + Math.random() * 700;
    return Math.round(base + (1 - Math.max(0, Math.min(1, skill))) * 600);
  }

  function onBuzz(room, p, stamp) {
    const tie = room.tie;
    if (room.phase !== "tiebreak" || room.paused || !tie || tie.buzzedPid) return false;
    if (!tie.contenders.includes(p.pid) || tie.out.includes(p.pid)) return false;
    if (tie.mode === "buzzer") {
      if (tie.stage === "armed" && Date.now() < tie.buzzOpensAt) {
        // FALSE START: jumped the gun before "BUZZ NOW!!" — locked out for this buzz attempt.
        tie.falseStarts[p.pid] = Date.now() + FALSE_START_LOCK_MS * timeScale;
        tie.falseStartSeq = (tie.falseStartSeq || 0) + 1;
        tie.lastFalseStartName = p.name;
        broadcast(room);
        const t = setTimeout(() => { if (room.phase === "tiebreak" && !tie.buzzedPid) broadcast(room); }, FALSE_START_LOCK_MS * timeScale + 30);
        room.botTimers.push(t);
        return false;
      }
      if (tie.falseStarts[p.pid] && tie.falseStarts[p.pid] > Date.now()) return false;
      tie.stage = "answer";
    }
    tie.buzzedPid = p.pid;
    tie.stage = "answer";
    tie.buzzedAt = Date.now();
    tie.buzzStamp = String(stamp ?? process.hrtime.bigint());
    tie.buzzSeq = (tie.buzzSeq || 0) + 1;
    clearTimers(room);
    schedule(room, tie.answerSeconds * 1000, () => tiebreakAnswer(room, p, -1));
    if (p.isHouse) {
      const t = setTimeout(() => {
        if (room.phase !== "tiebreak" || tie.buzzedPid !== p.pid) return;
        const q = tie.question;
        let c = q.answer;
        const tieSkill = p.pubKey ? Math.max(0.5, pubRegular(p.pubKey).accuracy + (room.pub.difficulty === "brainbox" ? 0.1 : room.pub.difficulty === "easy" ? -0.1 : 0)) : Math.max(0.6, p.skill);
        if (Math.random() > tieSkill) { const w = [0, 1, 2, 3].filter(i => i !== q.answer); c = w[Math.floor(Math.random() * w.length)]; }
        tiebreakAnswer(room, p, c);
      }, (1800 + Math.random() * 3000) * timeScale);
      room.botTimers.push(t);
    }
    broadcast(room);
    return true;
  }

  function tiebreakAnswer(room, p, choice) {
    const tie = room.tie;
    if (room.phase !== "tiebreak" || !tie || tie.buzzedPid !== p.pid) return false;
    const c = normaliseChoice(choice);
    clearTimers(room);
    const correct = c >= 0 && c === tie.question.answer;
    tie.answers[p.pid] = c;
    tie.history.push({ round: tie.round, pid: p.pid, name: p.name, choice: c, correct, answer: tie.question.answer });
    room.phase = "tiebreakReveal";
    tie.lastCorrect = correct;
    if (correct) { p.score += SCORE.tiebreakWin; tie.winnerPid = p.pid; }
    else { tie.out.push(p.pid); tie.passed = true; }
    schedule(room, 5000, () => afterTieReveal(room));
    broadcast(room);
    return true;
  }

  function afterTieReveal(room) {
    if (room.phase !== "tiebreakReveal") return;
    const tie = room.tie;
    const done = (pid) => (room.settings.pixelatedWinnerReveal ? startWinnerReveal(room, pid) : finish(room, pid));
    if (tie.winnerPid) return done(tie.winnerPid);
    const alive = tie.contenders.filter(pid => !tie.out.includes(pid));
    if (alive.length === 1) return done(alive[0]);
    if (alive.length === 0) { tie.out = []; } // everyone missed: all contenders get another go
    if (tie.round >= 8) { // safety: decide on quiz stats
      const best = rankPlayers(alive.map(pid => room.players.get(pid)).map(p => ({ pid: p.pid, score: p.score, correct: p.correct, totalMs: p.totalMs, joinedAt: p.joinedAt })))[0];
      return done(best.pid);
    }
    tiebreakBuzz(room);
  }

  function computeFinal(room, tieWinnerPid) {
    let b = board(room);
    if (tieWinnerPid) {
      // Tie-break winner takes the top spot outright.
      const w = b.find(x => x.pid === tieWinnerPid);
      b = [w, ...b.filter(x => x.pid !== tieWinnerPid)].map((x, i) => ({ ...x, rank: i + 1 }));
      room.finalBoard = b;
    } else room.finalBoard = b;
    const top = b[0] || null;
    room.winner = top ? {
      pid: top.pid, name: top.name, avatar: top.avatar, selfie: top.selfie, score: top.score, isHouse: top.isHouse,
      byTiebreak: !!tieWinnerPid, podium: b.slice(0, 3), board: b, tieHistory: room.tie ? room.tie.history : [],
    } : null;
  }

  function finish(room, tieWinnerPid, keepFinal = false) {
    clearTimers(room);
    room.paused = false;
    if (!keepFinal || !room.winner) computeFinal(room, tieWinnerPid);
    room.finalTieWinner = tieWinnerPid || null;
    room.revealWinner = null;
    room.phase = "finished";
    // Weekly Pub Champion board: TV-room games with real phone players only.
    if (!room.solo && room.finalBoard && champions.recordGame(room.finalBoard)) { broadcastAll(); return; }
    broadcast(room);
  }

  // End-of-quiz Bonus Bandit award: deterministic from the room code, game number and final board,
  // so every phone and the TV see the same Winner Bonus + Lucky Seat. Fun play-money spins only.
  function bonusAwardFor(room) {
    const b = room.finalBoard || (room.winner && room.winner.board) || [];
    const seed = room.code + "#" + room.gameNo + "#" + b.map(x => x.pid + ":" + x.score).join(",");
    return computeBonusAward(b, room.settings, seed);
  }

  // ---------- Landlord post-quiz add-ons ----------
  function cleanSpecials(v) {
    if (typeof v !== 'string') return BREAK_SPECIALS_DEFAULT;
    const t = v.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028\u2029\u2060\uFEFF<>]/g, ' ').replace(/\s+/g, ' ').trim();
    return Array.from(t).slice(0, BREAK_SPECIALS_MAX).join('').trim();
  }
  function clearAddons(room) {
    clearTimeout(room.breakTimer); room.breakTimer = null;
    room.brk = null; room.spotlight = null; room.finalTieWinner = null;
  }
  function startBreak(room, mins) {
    clearTimeout(room.breakTimer);
    const now = Date.now();
    room.brk = { minutes: mins, startedAt: now, endsAt: now + mins * 60000 * breakScale };
    room.breakTimer = setTimeout(() => { room.breakTimer = null; if (room.brk) { room.brk = null; broadcast(room); } }, mins * 60000 * breakScale + 20);
    broadcast(room);
  }
  function endBreak(room, notify) {
    clearTimeout(room.breakTimer); room.breakTimer = null;
    const had = !!room.brk;
    room.brk = null;
    if (notify || had) broadcast(room);
  }

  function bonusPool(room) {
    const mcq = PACK.questions.filter(q => qType(q) === 'mcq' && Array.isArray(q.options) && q.options.length === 4);
    const fresh = mcq.filter(q => !room.usedQuestionIds.has(q.id));
    const tb = PACK.tiebreakers.filter(q => Array.isArray(q.options) && q.options.length === 4);
    const off = new Set(room.settings.quizCategoriesOff || []);
    const allowed = (q) => !off.has(categoryOf(q));
    const pool = shuffle(fresh.length >= 10 ? fresh : mcq).concat(shuffle(tb)).filter(allowed);
    // Buzzer questions should be short and snappy to read aloud: short ones first, longer ones only as backup.
    const short = pool.filter(q => String(q.q || "").length <= 80);
    const longer = pool.filter(q => String(q.q || "").length > 80);
    return short.length >= 10 ? short.concat(longer) : pool;
  }
  function startBonus(room, n) {
    clearTimers(room);
    room.paused = false;
    room.bonusRuns = (room.bonusRuns || 0) + 1;
    room.tie = { bonus: true, bonusTotal: n, bonusScored: [], contenders: [...room.players.keys()], out: [], round: 0, buzzedPid: null, question: null, bag: bonusPool(room), history: [], answers: {}, forced: false, answerSeconds: room.settings.buzzerAnswerSeconds || BUZZ_ANSWER_DEFAULT, buzzSeconds: 12, mode: 'buzzer', falseStarts: {}, falseStartSeq: 0, lastFalseStartName: null, passed: false, reopen: false };
    bonusQuestion(room);
  }
  // arm > 0: question shown, buzzers "armed" (not live yet) for arm ms, then BUZZERS LIVE.
  // arm = 0: re-open straight to BUZZERS LIVE with the time left on this question's buzzer window.
  function armBonus(room, arm, windowMs) {
    const tie = room.tie;
    tie.answerSeconds = room.settings.buzzerAnswerSeconds || BUZZ_ANSWER_DEFAULT;
    tie.hideAnswer = false;
    const win = windowMs ?? tie.buzzSeconds * 1000;
    tie.stage = arm ? 'armed' : 'buzz';
    tie.callLine = arm ? "QUESTION COMING — FINGERS ON BUZZERS" : nextLine(room, "buzzReopenIdx", BUZZ_REOPEN_LINES);
    tie.buzzOpensAt = Date.now() + arm * timeScale;
    if (arm) {
      const t = setTimeout(() => {
        if (room.phase !== 'bonus' || tie.stage !== 'armed' || room.paused) return;
        tie.stage = 'buzz';
        tie.callLine = nextLine(room, "buzzLiveIdx", BUZZ_LIVE_LINES);
        broadcast(room);
      }, arm * timeScale);
      room.botTimers.push(t);
    }
    tie.buzzLiveAt = tie.buzzOpensAt;
    schedule(room, arm + win, () => bonusTimeout(room));
    for (const b of room.players.values()) {
      if (!b.isHouse || tie.out.includes(b.pid)) continue;
      const bt = setTimeout(() => { if (room.phase === 'bonus' && !tie.buzzedPid && !room.paused && !tie.out.includes(b.pid) && tie.stage === 'buzz') bonusBuzz(room, b); }, (arm + houseReactionMs(b)) * timeScale);
      room.botTimers.push(bt);
    }
  }
  function bonusQuestion(room) {
    clearTimers(room);
    const tie = room.tie;
    tie.round++;
    tie.out = []; tie.buzzedPid = null; tie.answers = {}; tie.falseStarts = {}; tie.passed = false; tie.lastCorrect = null; tie.reopen = false;
    tie.buzzWindowLeftMs = null; tie.hideAnswer = false;
    const src = tie.bag[(tie.round - 1) % tie.bag.length];
    tie.question = withShuffledOptions(src, ROUND_BY_ID[src.round] || { name: 'Buzzer Bonus', topic: 'Bonus' });
    if (src.id) room.usedQuestionIds.add(src.id);
    room.phase = 'bonus';
    armBonus(room, BUZZ_ARM_MS);
    broadcast(room);
  }
  function bonusTimeout(room) {
    const tie = room.tie;
    if (room.phase !== 'bonus' || !tie) return;
    if (tie.buzzedPid) { const b = room.players.get(tie.buzzedPid); if (b) bonusAnswer(room, b, -1); return; }
    // Nobody buzzed: reveal the answer, no points, next bonus question.
    clearTimers(room);
    tie.history.push({ round: tie.round, pid: null, name: '', choice: -1, correct: false, answer: tie.question.answer, nobody: true });
    tie.lastCorrect = false;
    tie.reopen = false;
    tie.hideAnswer = false;
    room.phase = 'bonusReveal';
    schedule(room, BONUS_REVEAL_MS, () => afterBonusReveal(room));
    broadcast(room);
  }
  function bonusSkip(room) {
    const tie = room.tie;
    if (room.phase !== 'bonus' || !tie) return;
    if (tie.buzzedPid) { const b = room.players.get(tie.buzzedPid); if (b) return bonusAnswer(room, b, -1); }
    bonusTimeout(room);
  }
  function bonusBuzz(room, p, stamp) {
    const tie = room.tie;
    if (room.phase !== 'bonus' || room.paused || !tie || tie.buzzedPid) return false;
    if (tie.out.includes(p.pid)) return false;
    if (tie.stage === 'armed' && Date.now() < tie.buzzOpensAt) {
      tie.falseStarts[p.pid] = Date.now() + FALSE_START_LOCK_MS * timeScale;
      tie.falseStartSeq = (tie.falseStartSeq || 0) + 1;
      tie.lastFalseStartName = p.name;
      broadcast(room);
      const t = setTimeout(() => { if (room.phase === 'bonus' && !tie.buzzedPid) broadcast(room); }, FALSE_START_LOCK_MS * timeScale + 30);
      room.botTimers.push(t);
      return false;
    }
    if (tie.falseStarts[p.pid] && tie.falseStarts[p.pid] > Date.now()) return false;
    tie.buzzedPid = p.pid;
    tie.stage = 'answer';
    tie.buzzedAt = Date.now();
    // First buzz wins: decided here on the server by arrival order, stamped with the server's receive time.
    tie.buzzStamp = String(stamp ?? process.hrtime.bigint());
    tie.buzzSeq = (tie.buzzSeq || 0) + 1;
    // Freeze the buzzer window: the others get whatever was left when this buzz landed.
    tie.buzzWindowLeftMs = Math.max(0, Math.round((room.phaseEndsAt - Date.now()) / timeScale));
    clearTimers(room);
    schedule(room, tie.answerSeconds * 1000, () => bonusAnswer(room, p, -1));
    if (p.isHouse) {
      const t = setTimeout(() => {
        if (room.phase !== 'bonus' || tie.buzzedPid !== p.pid) return;
        const q = tie.question;
        let c = q.answer;
        const skill = p.pubKey ? Math.max(0.5, pubRegular(p.pubKey).accuracy) : Math.max(0.6, p.skill);
        if (Math.random() > skill) { const w = [0, 1, 2, 3].filter(i => i !== q.answer); c = w[Math.floor(Math.random() * w.length)]; }
        bonusAnswer(room, p, c);
      }, (1800 + Math.random() * 3000) * timeScale);
      room.botTimers.push(t);
    }
    broadcast(room);
    return true;
  }
  function bonusAnswer(room, p, choice) {
    const tie = room.tie;
    if (room.phase !== 'bonus' || !tie || tie.buzzedPid !== p.pid) return false;
    const c = normaliseChoice(choice);
    clearTimers(room);
    const correct = c >= 0 && c === tie.question.answer;
    tie.answers[p.pid] = c;
    const penalty = correct ? 0 : (room.settings.buzzerWrongPenalty || 0);
    if (penalty) p.score = Math.max(0, p.score - penalty);
    tie.history.push({ round: tie.round, pid: p.pid, name: p.name, label: buzzLabel(p), choice: c, correct, answer: tie.question.answer, points: correct ? BONUS_POINTS : -penalty, penalty });
    tie.reopen = false;
    tie.hideAnswer = false;
    if (correct) {
      p.score += BONUS_POINTS;
      tie.bonusScored.push({ pid: p.pid, name: p.name, points: BONUS_POINTS, round: tie.round });
      tie.lastCorrect = true;
      room.phase = 'bonusReveal';
      schedule(room, BONUS_REVEAL_MS, () => afterBonusReveal(room));
      broadcast(room);
      return true;
    }
    // Wrong / time-up: locked out of this question; the rest of the pub buzzes again.
    tie.out.push(p.pid);
    tie.passed = true;
    tie.lastCorrect = false;
    const alive = tie.contenders.filter(pid => !tie.out.includes(pid) && room.players.has(pid));
    room.phase = 'bonusReveal';
    if (alive.length) {
      tie.reopen = true;
      tie.hideAnswer = true; // TV show: the answer stays secret while others can still buzz
      schedule(room, BUZZ_WRONG_HOLD_MS, () => {
        if (room.phase !== 'bonusReveal' || !tie.reopen) return;
        tie.reopen = false;
        bonusReopen(room);
      });
    } else {
      schedule(room, BONUS_REVEAL_MS, () => afterBonusReveal(room));
    }
    broadcast(room);
    return true;
  }
  function bonusReopen(room) {
    clearTimers(room);
    const tie = room.tie;
    tie.buzzedPid = null; tie.answers = {}; tie.falseStarts = {}; tie.passed = true;
    tie.hideAnswer = false;
    room.phase = 'bonus';
    const left = Math.max(BUZZ_REOPEN_MIN_MS, tie.buzzWindowLeftMs ?? tie.buzzSeconds * 1000);
    tie.buzzWindowLeftMs = left;
    armBonus(room, 0, left);
    broadcast(room);
  }
  function afterBonusReveal(room) {
    if (room.phase !== 'bonusReveal') return;
    if (room.tie.reopen) { room.tie.reopen = false; return bonusReopen(room); }
    if (room.tie.round >= room.tie.bonusTotal) return endBonus(room);
    bonusQuestion(room);
  }
  function endBonus(room) {
    clearTimers(room);
    room.paused = false;
    // Re-rank the podium with the bonus points. A tie-break winner keeps top spot only while still level at the top.
    let b = board(room);
    const tw = room.finalTieWinner && b.find(x => x.pid === room.finalTieWinner);
    if (tw && b[0] && tw.score === b[0].score) b = [tw, ...b.filter(x => x.pid !== tw.pid)].map((x, i) => ({ ...x, rank: i + 1 }));
    else if (tw && b[0] && tw.score !== b[0].score) room.finalTieWinner = null;
    room.finalBoard = b;
    const top = b[0] || null;
    if (top) {
      room.winner = {
        pid: top.pid, name: top.name, avatar: top.avatar, selfie: top.selfie, score: top.score, isHouse: top.isHouse,
        byTiebreak: !!(tw && tw.pid === top.pid && room.finalTieWinner), podium: b.slice(0, 3), board: b, tieHistory: room.winner ? room.winner.tieHistory : [],
        bonusPlayed: room.bonusRuns,
      };
    }
    if (room.spotlight && top && room.spotlight.pid && room.spotlight.pid !== top.pid) room.spotlight = null;
    room.tie = null;
    room.revealWinner = null;
    room.phase = 'finished';
    broadcast(room);
  }
  function backToLobby(room) {
    clearTimers(room);
    room.phase = "lobby"; room.qIndex = -1; room.questions = []; room.tie = null; room.winner = null; room.revealWinner = null; room.paused = false;
    clearAddons(room);
    resetScores(room);
    broadcast(room);
  }

  function pause(room) {
    if (room.paused || !["question", "reveal", "tiebreak", "tiebreakReveal", "bonus", "bonusReveal", "winner_reveal"].includes(room.phase)) return;
    room.pausedLeft = Math.max(0, room.phaseEndsAt - Date.now());
    room.pausedElapsed = Date.now() - room.phaseStartedAt;
    clearTimeout(room.timer); room.timer = null;
    for (const t of room.botTimers) clearTimeout(t);
    room.botTimers = [];
    room.paused = true;
    broadcast(room);
  }
  function resume(room) {
    if (!room.paused) return;
    room.paused = false;
    const left = room.pausedLeft / timeScale;
    const ph = room.phase;
    room.phaseStartedAt = Date.now() - room.pausedElapsed;
    room.phaseEndsAt = Date.now() + room.pausedLeft;
    const fn = ph === "question" ? () => revealQuestion(room)
      : ph === "reveal" ? () => afterReveal(room)
      : ph === "tiebreakReveal" ? () => afterTieReveal(room)
      : ph === "tiebreak" ? () => tiebreakTimeout(room)
      : ph === "bonus" ? () => bonusTimeout(room)
      : ph === "bonusReveal" ? () => afterBonusReveal(room)
      : ph === "winner_reveal" ? () => finish(room, room.pendingTieWinner, true)
      : () => {};
    room.timer = setTimeout(() => { room.timer = null; fn(); }, left);
    if ((ph === "tiebreak" || ph === "bonus") && room.tie && room.tie.mode === "buzzer" && room.tie.stage === "armed") {
      const bonusArm = ph === "bonus";
      const leftArm = room.tie.buzzOpensAt - Date.now();
      const tie = room.tie;
      const t = setTimeout(() => { if (room.phase === (bonusArm ? "bonus" : "tiebreak") && tie.stage === "armed" && !room.paused) { tie.stage = "buzz"; tie.callLine = nextLine(room, "buzzLiveIdx", BUZZ_LIVE_LINES); broadcast(room); } }, Math.max(0, leftArm));
      room.botTimers.push(t);
    }
    if (ph === "question" && room.settings.botsAnswer) {
      const limit = room.settings.seconds * 1000;
      for (const b of oldHouses(room)) {
        if (b.answer && b.answer.q === room.qIndex) continue;
        const t = setTimeout(() => { if (room.phase !== "question" || room.paused) return; const q = room.questions[room.qIndex]; recordResponse(room, b, botResponse(q, b.skill)); }, Math.random() * Math.max(500, limit - room.pausedElapsed / timeScale) * 0.6 * timeScale);
        room.botTimers.push(t);
      }
    }
    if (ph === "question") {
      for (const b of pubBots(room)) {
        if (b.answer && b.answer.q === room.qIndex && b.answer.locked) continue;
        schedulePubBot(room, b, room.settings.seconds * 1000, room.pausedElapsed / timeScale);
      }
    }
    broadcast(room);
  }
  function skip(room) {
    if (room.paused) { room.paused = false; }
    if (room.phase === "question") revealQuestion(room);
    else if (room.phase === "reveal") afterReveal(room);
    else if (room.phase === "tiebreakReveal") afterTieReveal(room);
    else if (room.phase === "winner_reveal") finish(room, room.pendingTieWinner, true);
    else if (room.phase === "bonusReveal") afterBonusReveal(room);
    else if (room.phase === "bonus") bonusSkip(room);
  }

  function applySettings(room, m) {
    if (QUESTION_COUNTS.includes(Number(m.questionCount))) room.settings.questionCount = Number(m.questionCount);
    if (m.seconds !== undefined && Number.isFinite(Number(m.seconds))) room.settings.seconds = clamp(Math.round(Number(m.seconds)), 10, 30);
    if (typeof m.speedBonus === "boolean") room.settings.speedBonus = m.speedBonus;
    if (typeof m.botsAnswer === "boolean") room.settings.botsAnswer = m.botsAnswer;
    if (typeof m.pixelatedWinnerReveal === "boolean") room.settings.pixelatedWinnerReveal = m.pixelatedWinnerReveal;
    if (typeof m.buzzerTieBreaker === "boolean") room.settings.buzzerTieBreaker = m.buzzerTieBreaker;
    if (m.buzzerAnswerSeconds !== undefined && Number.isFinite(Number(m.buzzerAnswerSeconds))) room.settings.buzzerAnswerSeconds = clamp(Math.round(Number(m.buzzerAnswerSeconds)), 5, 7);
    if (Array.isArray(m.quizCategoriesOff)) room.settings.quizCategoriesOff = m.quizCategoriesOff.filter(c => QUIZ_CATEGORY_IDS.includes(c));
    if (["balanced", "easy", "hard"].includes(m.difficultyMix)) room.settings.difficultyMix = m.difficultyMix;
    if (m.buzzerWrongPenalty !== undefined && Number.isFinite(Number(m.buzzerWrongPenalty))) room.settings.buzzerWrongPenalty = clamp(Math.round(Number(m.buzzerWrongPenalty)), 0, 100);
    if (m.revealSeconds !== undefined && Number.isFinite(Number(m.revealSeconds))) room.settings.revealSeconds = clamp(Math.round(Number(m.revealSeconds)), REVEAL_HOLD_MIN, REVEAL_HOLD_MAX);
    retimeReveal(room);
    Object.assign(room.settings, cleanBonusSettings(m)); // Bonus Bandit owner dials
    if (DECK_MODES.includes(m.questionDeckMode)) decks.setMode(room.venueName, m.questionDeckMode);
  }

  // Deck mode belongs to the venue: when the venue name changes, other rooms follow that venue's saved mode via state.
  function broadcastVenuePeers(room) {
    const key = venueKey(room.venueName);
    for (const r of rooms.values()) if (r !== room && venueKey(r.venueName) === key) broadcast(r);
  }

  function isController(ws) {
    return ws.role === "host" || (ws.role === "player" && ws.player && ws.player.isHost);
  }

  wss.on("connection", (ws) => {
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });
    ws.on("message", (raw) => {
      let m; try { m = JSON.parse(String(raw)); } catch { return; }
      if (!m || typeof m.t !== "string") return;
      try { handle(ws, m); } catch (e) { console.error("ws error", e); send(ws, { t: "error", msg: "Something went wrong — try again" }); }
    });
    ws.on("close", () => {
      const room = ws.room; if (!room) return;
      if (ws.role === "host") room.hosts.delete(ws);
      if (ws.role === "player" && ws.player) { ws.player.sockets.delete(ws); broadcast(room); }
    });
  });

  function handle(ws, m) {
    if (m.t === "ping") return send(ws, { t: "pong", now: Date.now() });
    if (m.t === "host") {
      let room = m.room && rooms.get(String(m.room).toUpperCase());
      if (!room) room = makeRoom();
      if (m.settings) applySettings(room, m.settings);
      mergeUsed(room, m.usedQuestionIds);
      noteDevice(room, m.deviceId);
      room.hosts.add(ws); ws.room = room; ws.role = "host";
      send(ws, { t: "hosted", code: room.code, lan: lanAddresses() }); send(ws, publicState(room));
      return;
    }
    // Pub / Venue Name: the TV host (landlord / first host) sets it with no Owner PIN needed.
    if (m.t === "setVenueName" || m.t === "tv:setVenueName" || m.t === "host:setVenueName") {
      if (ws.role !== "host" || !ws.room) return send(ws, { t: "error", code: "not_host", msg: "Only the TV host can set the pub name" });
      const vr = ws.room;
      if (m.code !== undefined && m.code !== null && String(m.code).toUpperCase().trim() !== vr.code) return send(ws, { t: "error", code: "wrong_room", msg: "Room code does not match" });
      vr.venueName = cleanVenueName(m.venueName);
      broadcast(vr);
      broadcastVenuePeers(vr);
      send(ws, { t: "venueSaved", venueName: vr.venueName });
      return;
    }
    if (m.t === "solo") {
      // Quick solo: one phone hosts its own room and plays (house players optional for company).
      const room = makeRoom();
      room.solo = true;
      noteDevice(room, m.deviceId);
      applySettings(room, m);
      mergeUsed(room, m.usedQuestionIds);
      const pid = rid();
      if (reservedBlocked(cleanName(m.name), m)) return send(ws, { t: "error", code: "reserved_name", msg: RESERVED_NAME_MSG });
      const p = mkPlayer({ pid, name: cleanName(m.name) || "Player 1", avatar: cleanAvatar(m.avatar) || "🎯", selfie: cleanSelfie(m.selfie) });
      p.isHost = true;
      room.players.set(pid, p);
      if (m.bots) addHouse(room, clamp(Number(m.bots) || 0, 0, MAX_PLAYERS - 1));
      p.sockets.add(ws); ws.room = room; ws.role = "player"; ws.player = p;
      send(ws, { t: "joined", pid, code: room.code, solo: true });
      broadcast(room);
      return;
    }
    if (m.t === "join") {
      let room = rooms.get(String(m.room || "").toUpperCase().trim());
      if (!room && m.room === "ANY") room = [...rooms.values()].filter(r => r.phase === "lobby" && !r.solo).sort((a, b) => b.createdAt - a.createdAt)[0];
      if (!room) return send(ws, { t: "error", code: "no_room", msg: "Room not found — scan the QR code on the TV again, or check the 4 letters" });
      noteDevice(room, m.deviceId);
      let p = m.pid && room.players.get(String(m.pid));
      if (p && p.isHouse) p = null;
      if (reservedBlocked(cleanName(m.name), m)) return send(ws, { t: "error", code: "reserved_name", msg: RESERVED_NAME_MSG });
      if (!p) {
        if (room.phase !== "lobby" && room.phase !== "finished") return send(ws, { t: "error", code: "in_progress", msg: "This quiz has already started — you'll be able to join the next one" });
        if (room.players.size >= MAX_PLAYERS) {
          const h = houses(room)[0];
          if (h) room.players.delete(h.pid); // a house player gives up its seat for a real guest
          else return send(ws, { t: "error", code: "full", msg: "This room is full (30 players)" });
        }
        const pid = rid();
        const avatar = cleanAvatar(m.avatar) || [...AVATAR_IDS][humans(room).length % AVATAR_IDS.size];
        p = mkPlayer({ pid, name: cleanName(m.name) || ("Player " + (humans(room).length + 1)), avatar, selfie: cleanSelfie(m.selfie) });
        room.players.set(pid, p);
      } else {
        if (cleanName(m.name)) p.name = cleanName(m.name);
        if (cleanAvatar(m.avatar)) p.avatar = cleanAvatar(m.avatar);
        if (m.selfie !== undefined) p.selfie = cleanSelfie(m.selfie);
      }
      p.sockets.add(ws); ws.room = room; ws.role = "player"; ws.player = p;
      send(ws, { t: "joined", pid: p.pid, code: room.code });
      broadcast(room);
      return;
    }
    const room = ws.room; if (!room) return;
    const p = ws.player;

    // Bonus Bandit owner dials: any phone/TV that enters the owner PIN may change them (not only the host).
    if (m.t === "bonusSettings") {
      if (!ws.ownerOk) {
        if (String(m.pin || "") !== OWNER_PIN) return send(ws, { t: "pinNeeded", for: m.t });
        ws.ownerOk = true;
      }
      Object.assign(room.settings, cleanBonusSettings(m));
      broadcast(room); send(ws, { t: "settingsSaved", settings: room.settings });
      return;
    }
    // Pub Room House Bots owner dials: PIN checked on the server every time.
    if (m.t === "pubSettings") {
      if (String(m.pin || "") !== OWNER_PIN) return send(ws, { t: "pinNeeded", for: m.t });
      ws.ownerOk = true;
      const next = Object.assign({}, room.pub);
      if (m.cap !== undefined) next.cap = m.cap;
      if (m.difficulty !== undefined) next.difficulty = m.difficulty;
      if (typeof m.banter === "boolean") next.banter = m.banter;
      room.pub = cleanPubSettings(next);
      if (!room.pub.banter) room.pubBanter = [];
      if (room.phase === "lobby" || room.phase === "finished") trimPubBots(room);
      broadcast(room); send(ws, { t: "pubSettingsSaved", pub: room.pub });
      return;
    }
    // 1-tap Pub Room House Bots: TV host or the solo-phone host, lobby / finished only (never mid-question).
    if (m.t === "pubBots") {
      if (!isController(ws)) return send(ws, { t: "error", code: "not_host", msg: "Only the host can add Pub Bots" });
      if (room.phase !== "lobby" && room.phase !== "finished") return send(ws, { t: "pubBotsLocked", msg: "Pub Bots can be changed in the lobby" });
      if (m.clear) clearPubBots(room);
      else if (m.fill) addPubBots(room, PUB_CAP_MAX);
      else addPubBots(room, 1);
      broadcast(room);
      return;
    }
    // Stage Lighting: a landlord may tap the TV corner 💡 or use Settings on any screen in the room (visual only).
    if (m.t === "stageLights") {
      champions.setLights({ preset: m.preset, intensity: m.intensity });
      broadcastAll();
      return;
    }
    // Landlord Reset Leaderboard + Wooden Spoon toggle: Owner PIN checked on the server every time.
    if (m.t === "championReset" || m.t === "woodenSpoon") {
      if (String(m.pin || "") !== OWNER_PIN && !ws.ownerOk) return send(ws, { t: "pinNeeded", for: m.t });
      if (m.t === "championReset") champions.reset();
      else champions.setWoodenSpoon(!!m.on);
      broadcastAll();
      send(ws, { t: m.t === "championReset" ? "championResetDone" : "woodenSpoonSaved" });
      return;
    }
    if (m.t === "unlock" && !isController(ws)) { if (String(m.pin || "") === OWNER_PIN) ws.ownerOk = true; send(ws, { t: ws.ownerOk ? "unlocked" : "pinBad" }); return; }

    if (p && (m.t === "answer")) { recordResponse(room, p, m); return; }
    if (p && m.t === "buzz") { const stamp = process.hrtime.bigint(); if (room.phase === "bonus") bonusBuzz(room, p, stamp); else onBuzz(room, p, stamp); return; }
    if (p && m.t === "tieAnswer") { if (room.phase === "bonus") bonusAnswer(room, p, m.choice); else tiebreakAnswer(room, p, m.choice); return; }
    // Optional quick selfie: add / replace / clear anytime (room memory only).
    if (p && m.t === "selfie") {
      p.selfie = m.selfie === null || m.selfie === "" ? null : cleanSelfie(m.selfie);
      send(ws, { t: "selfieSaved", ok: m.selfie === null || m.selfie === "" || !!p.selfie, selfie: p.selfie });
      broadcast(room); return;
    }
    if (p && m.t === "rename") {
      if (reservedBlocked(cleanName(m.name), m)) return send(ws, { t: "error", code: "reserved_name", msg: RESERVED_NAME_MSG });
      if (cleanName(m.name)) p.name = cleanName(m.name);
      if (cleanAvatar(m.avatar)) p.avatar = cleanAvatar(m.avatar);
      broadcast(room); return;
    }

    // ---------- Landlord post-quiz add-ons (host / landlord only, podium only) ----------
    if (["buzzerBonus", "breakStart", "breakEnd", "breakSpecials", "spotlight", "spotlightClear"].includes(m.t)) {
      if (!isController(ws)) return send(ws, { t: "error", code: "not_host", msg: "Only the host can use the landlord add-ons" });
      if (m.t === "breakSpecials") {
        if (String(m.pin || "") !== OWNER_PIN && !ws.ownerOk) return send(ws, { t: "pinNeeded", for: m.t });
        room.breakSpecials = cleanSpecials(m.text);
        broadcast(room); send(ws, { t: "breakSpecialsSaved", text: room.breakSpecials });
        return;
      }
      if (room.phase !== "finished") return send(ws, { t: "addonLocked", msg: "Landlord add-ons are for the podium screen" });
      if (m.t === "buzzerBonus") {
        const n = Number(m.count);
        if (!BONUS_COUNTS.includes(n)) return send(ws, { t: "error", code: "bad_count", msg: "Buzzer Bonus is 5 or 10 questions" });
        if (room.players.size < 1) return;
        endBreak(room, false);
        startBonus(room, n);
        return;
      }
      if (m.t === "breakStart") {
        const mins = Number(m.minutes);
        if (!BREAK_MINUTES.includes(mins)) return send(ws, { t: "error", code: "bad_minutes", msg: "Refreshment Break is 5, 10 or 15 minutes" });
        startBreak(room, mins);
        return;
      }
      if (m.t === "breakEnd") { endBreak(room, true); return; }
      if (m.t === "spotlight") {
        const img = cleanSelfie(m.image);
        if (!img) return send(ws, { t: "spotlightSaved", ok: false, msg: "Picture too big or not a JPEG/PNG" });
        const style = SPOTLIGHT_STYLES.includes(m.style) ? m.style : "original";
        const w = room.winner || {};
        room.spotlightSeq++;
        room.spotlight = { image: img, style, name: w.name || "", pid: w.pid || null, seq: room.spotlightSeq };
        broadcast(room); send(ws, { t: "spotlightSaved", ok: true });
        return;
      }
      if (m.t === "spotlightClear") { room.spotlight = null; broadcast(room); return; }
    }
    if (!isController(ws)) return;
    // Owner controls: PIN checked once per socket, then remembered.
    // Fresh Stir: Owner PIN checked on the server every time (a remembered unlock is not enough).
    if (m.t === "freshStir") {
      if (String(m.pin || "") !== OWNER_PIN) return send(ws, { t: "pinNeeded", for: m.t });
      ws.ownerOk = true;
      const res = decks.stir(room.venueName);
      if (decks.mode(room.venueName) === "fresh_venue") { room.usedQuestionIds = new Set(); room.recycledLast = false; }
      const key = venueKey(room.venueName);
      for (const r of rooms.values()) if (venueKey(r.venueName) === key) {
        if (r !== room && decks.mode(r.venueName) === "fresh_venue") { r.usedQuestionIds = new Set(); r.recycledLast = false; }
        broadcast(r);
      }
      const label = room.venueName ? room.venueName : "this venue";
      send(ws, { t: "freshStirDone", venueName: room.venueName || "", week: res.week, stir: res.stir, msg: "🔀 Fresh Stir — " + label + " starts a fresh mix for " + res.week });
      return;
    }
    const needsPin = ["settings", "bots", "testTie", "clearHouse", "resetAsked"];
    if (needsPin.includes(m.t) && !ws.ownerOk) {
      if (String(m.pin || "") !== OWNER_PIN) return send(ws, { t: "pinNeeded", for: m.t });
      ws.ownerOk = true;
    }
    if (m.pin !== undefined && String(m.pin) === OWNER_PIN) ws.ownerOk = true;

    switch (m.t) {
      case "unlock": send(ws, { t: ws.ownerOk ? "unlocked" : "pinBad" }); break;
      case "start": if (room.phase === "lobby" || room.phase === "finished") startGame(room, m.questionCount); break;
      case "settings": applySettings(room, m); broadcast(room); broadcastVenuePeers(room); send(ws, { t: "settingsSaved", settings: room.settings, deck: decks.snapshot(room.venueName) }); break;
      case "bots": {
        if (room.phase !== "lobby" && room.phase !== "finished") break;
        if (m.fill) addHouse(room, MAX_PLAYERS - room.players.size);
        else if (m.clear) removeHouse(room, houses(room).length);
        else if (Number.isFinite(Number(m.add))) { const n = Number(m.add); if (n >= 0) addHouse(room, n); else removeHouse(room, -n); }
        broadcast(room); break;
      }
      case "pause": pause(room); break;
      case "resume": resume(room); break;
      case "skip": case "next": skip(room); break;
      case "testTie": {
        if (room.players.size < 2) addHouse(room, 2 - room.players.size + 3);
        const b = board(room);
        const top = b[0];
        let tied = b.filter(x => x.score === top.score);
        if (tied.length < 2) tied = b.slice(0, 2);
        startTiebreak(room, tied.map(x => x.pid), true);
        break;
      }
      case "lobby": backToLobby(room); break;
      case "resetAsked": room.usedQuestionIds = new Set(); room.recycledLast = false; if (decks.mode(room.venueName) === "fresh_venue") decks.setUsed(room.venueName, []); broadcast(room); send(ws, { t: "askedReset" }); break;
      case "syncUsed": mergeUsed(room, m.usedQuestionIds); broadcast(room); break;
      case "end": if (room.phase !== "lobby") finish(room, null); break;
    }
  }

  const hb = setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 30000);
  // Drop rooms idle for 6 hours.
  const gc = setInterval(() => { const now = Date.now(); for (const r of rooms.values()) if (!r.hosts.size && ![...r.players.values()].some(p => p.sockets.size) && now - r.createdAt > 6 * 3600e3) { clearTimers(r); clearTimeout(r.breakTimer); rooms.delete(r.code); } }, 600e3);
  server.on("close", () => { clearInterval(hb); clearInterval(gc); for (const r of rooms.values()) { clearTimers(r); clearTimeout(r.breakTimer); } });
  server.__quizRooms = rooms; server.__wss = wss;
  installVenueWs(wss, app, "quiz");
  return { app, server, wss, rooms };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8137);
  const { server } = createQuizServer();
  server.listen(port, "0.0.0.0", () => {
    console.log("Neon Pub Quiz is running (free play, fun points only):");
    console.log("  TV / host:   http://localhost:" + port + "/tv");
    console.log("  Phone / solo: http://localhost:" + port + "/play");
    for (const ip of lanAddresses()) console.log("  On your Wi-Fi: http://" + ip + ":" + port + "/tv");
  });
  const stop = () => { server.close(); process.exit(0); };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
}
