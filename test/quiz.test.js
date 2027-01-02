// Neon Pub Quiz — automated checks. Credit: JS47.
import test from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import fs from "node:fs";
import { loadPack, validatePack, validateQuestion, pickQuestions, normaliseChoice, isCorrect, scoreAnswer, rankPlayers, leadersTied, scoreQuestion, normaliseResponse, botResponse, prepareQuestion } from "../shared/quiz.js";
import { createQuizServer } from "../server/index.js";

const pack = loadPack();

test("pack: 30+ original questions, all valid, 6 rounds, tie-breakers", () => {
  assert.equal(validatePack(pack).length, 0, validatePack(pack).join("; "));
  assert.ok(pack.questions.length >= 30);
  assert.equal(new Set(pack.questions.map(q => q.round)).size, 6);
  for (const q of pack.questions) { assert.equal(validateQuestion(q).length, 0); assert.ok(q.sources && q.sources.length >= 1, q.id + " needs a source"); }
});

test("answer validation: accepts 0-3 and A-D, rejects junk", () => {
  assert.equal(normaliseChoice(2), 2);
  assert.equal(normaliseChoice("c"), 2);
  assert.equal(normaliseChoice("D"), 3);
  for (const bad of [-1, 4, "E", "", null, undefined, 1.5, {}, "AB"]) assert.equal(normaliseChoice(bad), -1, String(bad));
  const q = { answer: 1 };
  assert.ok(isCorrect(q, "B")); assert.ok(!isCorrect(q, "A")); assert.ok(!isCorrect(q, "Z"));
});

test("scoring: base + speed + streak, wrong = 0, ranking", () => {
  assert.equal(scoreAnswer({ correct: true, elapsedMs: 0, limitMs: 20000, streakAfter: 1 }).points, 150);
  assert.equal(scoreAnswer({ correct: true, elapsedMs: 20000, limitMs: 20000, streakAfter: 1 }).points, 100);
  assert.equal(scoreAnswer({ correct: true, elapsedMs: 0, limitMs: 20000, streakAfter: 3 }).points, 175);
  assert.equal(scoreAnswer({ correct: false, elapsedMs: 0, limitMs: 20000, streakAfter: 0 }).points, 0);
  assert.equal(scoreAnswer({ correct: true, elapsedMs: 0, limitMs: 20000, streakAfter: 1, speedBonus: false }).points, 100);
  const r = rankPlayers([{ pid: "a", score: 100 }, { pid: "b", score: 300 }, { pid: "c", score: 100 }]);
  assert.equal(r[0].pid, "b");
  assert.equal(leadersTied([{ pid: "a", score: 5 }, { pid: "b", score: 5 }, { pid: "c", score: 1 }]).length, 2);
  assert.equal(leadersTied([{ pid: "a", score: 6 }, { pid: "b", score: 5 }]).length, 0);
});

// Send a correct (or deliberately wrong) answer for whatever question type is showing.
const CHOICE = ["mcq", "tv_picture", "odd_one_out"];
function answerFor(q, right = true) {
  const t = q.type || "mcq";
  if (CHOICE.includes(t)) return { t: "answer", choice: right ? q.answer : (q.answer + 1) % 4 };
  if (t === "wheres_ball") return right ? { t: "answer", x: q.ball.x, y: q.ball.y, lock: true } : { t: "answer", x: (q.ball.x + 45) % 100, y: (q.ball.y + 40) % 100, lock: true };
  if (t === "closest_guess") return { t: "answer", value: right ? q.answer : Math.min(q.max, q.answer + Math.round((q.max - q.min) * 0.4)) === q.answer ? q.min : Math.min(q.max, q.answer + Math.round((q.max - q.min) * 0.4)), lock: true };
  if (t === "put_in_order") { const correct = [0, 1, 2, 3].map(k => q.itemKeys.indexOf(k)); return { t: "answer", order: right ? correct : correct.slice().reverse(), lock: true }; }
}
// Deterministic pacing (2 Jan 2027, JS47): with timeScale 0.02 a reveal lasted ~160 ms, so the host's "skip"
// often arrived after the reveal had already moved on and cut the NEXT question short before anyone answered.
// Hold each reveal on the server until the test has checked it, then move on explicitly.
async function waitRevealHeld(rm, qi, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (rm.phase === "reveal" && rm.qIndex === qi) { holdReveal(rm, qi); return; }
    if (rm.phase === "finished" || String(rm.phase).startsWith("tiebreak") || rm.phase === "winner_reveal" || rm.qIndex > qi) return;
    await new Promise(r => setTimeout(r, 5));
  }
}
function holdReveal(rm, qi) {
  if (rm && rm.phase === "reveal" && rm.qIndex === qi) { clearTimeout(rm.timer); rm.timer = null; }
}
function advanceFromReveal(host, rm, qi) {
  if (rm && rm.phase === "reveal" && rm.qIndex === qi) host.send({ t: "skip" });
}

async function advanceAndSettle(host, rm, qi, ms = 8000) {
  if (!(rm && rm.phase === "reveal" && rm.qIndex === qi)) return;
  host.send({ t: "skip" });
  // Wait until the server has actually left this reveal, so the skip can never land on the next question.
  const t0 = Date.now();
  while (rm.phase === "reveal" && rm.qIndex === qi && Date.now() - t0 < ms) await new Promise(r => setTimeout(r, 5));
}
function bankSize() { return pack.questions.length; }

test("Mk 2 pack: six question types, all valid, 18+ new non-MCQ questions", () => {
  const types = ["mcq", "tv_picture", "odd_one_out", "wheres_ball", "closest_guess", "put_in_order"];
  const count = Object.fromEntries(types.map(t => [t, pack.questions.filter(q => (q.type || "mcq") === t).length]));
  assert.equal(count.mcq, 30, "keeps the 30 A/B/C/D questions");
  for (const t of types.slice(1)) assert.ok(count[t] >= 3, t + " needs questions");
  assert.ok(pack.questions.length - count.mcq >= 18, "at least 18 new questions");
  const arts = fs.readFileSync(new URL("../public/js/art.js", import.meta.url), "utf8");
  for (const q of pack.questions.filter(q => q.art)) {
    if (q.guessImg) {
      assert.ok(fs.existsSync(new URL("../public" + q.guessImg, import.meta.url)), q.id + " guess photo missing");
      assert.ok(fs.existsSync(new URL("../public" + q.revealImg, import.meta.url)), q.id + " reveal photo missing");
      continue;
    }
    assert.ok(arts.includes(q.art) || (q.art.startsWith("flag_") && arts.includes('kind === "' + q.art.slice(5) + '"')), q.id + " art " + q.art + " missing");
  }
  for (const q of pack.questions.filter(q => q.icons)) for (const ic of q.icons) assert.ok(arts.includes(ic + ":"), "icon " + ic);
  const all = JSON.stringify(pack) + arts;
  assert.ok(!/spot the ball|football pools|gavin turner|gav1n444/i.test(all), "no borrowed names or personal credits");
});

test("Mk 2 scoring: pin distance, closest guess, put in order partial credit, response validation", () => {
  const ball = { type: "wheres_ball", ball: { x: 50, y: 50 } };
  let r = scoreQuestion(ball, [{ pid: "a", value: { x: 51, y: 50 } }, { pid: "b", value: { x: 60, y: 50 } }, { pid: "c", value: { x: 95, y: 95 } }]);
  assert.equal(r.get("a").points, 150, "closest pin gets top points");
  assert.ok(r.get("b").points > 0 && r.get("b").points < 150, "near miss gets scaled proximity points");
  assert.equal(r.get("c").points, 0, "far pin gets 0");
  r = scoreQuestion(ball, [{ pid: "a", value: { x: 50, y: 50 } }, { pid: "b", value: { x: 50, y: 50 } }]);
  assert.equal(r.get("a").points, 150); assert.equal(r.get("b").points, 150, "tied closest share top points");
  const g = { type: "closest_guess", answer: 1995, min: 1970, max: 2020 };
  r = scoreQuestion(g, [{ pid: "a", value: 1995 }, { pid: "b", value: 1993 }, { pid: "c", value: 1971 }]);
  assert.equal(r.get("a").points, 150); assert.ok(r.get("a").exact);
  assert.ok(r.get("b").points >= 100 && r.get("b").points < 150, "closest non-exact guess rewarded");
  assert.ok(r.get("c").points < r.get("b").points);
  const o = { type: "put_in_order", itemKeys: [2, 0, 3, 1] }; // display index -> correct position
  const correctDisplay = [0, 1, 2, 3].map(k => o.itemKeys.indexOf(k));
  r = scoreQuestion(o, [{ pid: "a", value: correctDisplay }, { pid: "b", value: [correctDisplay[1], correctDisplay[0], correctDisplay[2], correctDisplay[3]] }, { pid: "c", value: correctDisplay.slice().reverse() }]);
  assert.equal(r.get("a").points, 150); assert.ok(r.get("a").correct);
  assert.equal(r.get("b").hits, 2); assert.equal(r.get("b").points, 50, "partial credit");
  // validation
  assert.equal(normaliseResponse(ball, { x: 120, y: -4 }).value.x, 100);
  assert.equal(normaliseResponse(ball, { x: "nope", y: 3 }), null);
  assert.equal(normaliseResponse(g, { value: 5000 }).value, 2020);
  assert.equal(normaliseResponse(o, { order: [1, 1] }), null);
  assert.equal(normaliseResponse(o, { order: [1, 0, 3, 2], lock: true }).lock, true);
  assert.equal(normaliseResponse(o, { order: [1, 0], lock: true }).lock, false, "partial order cannot lock");
  assert.equal(normaliseResponse({ type: "odd_one_out", answer: 1 }, { choice: "Z" }), null);
  // bots respond sensibly to every type
  for (const q of pack.questions) {
    const pq = prepareQuestion(q, null);
    const b = botResponse(pq, 0.7);
    assert.ok(normaliseResponse(pq, b), q.id + " bot response invalid");
  }
});

test("Mk 2 mix: 10/20/30 games include all six types, no repeats, tracker works across games", () => {
  for (const n of [10, 20, 30]) {
    for (let k = 0; k < 8; k++) {
      const g = pickQuestions(pack, n);
      const types = new Set(g.map(q => q.type));
      assert.equal(types.size, 6, n + "-question game should mix all six types: " + [...types]);
      assert.equal(new Set(g.map(q => q.id)).size, n);
    }
  }
  let used = [], seen = new Set();
  let games = 0;
  while (seen.size < bankSize() && games < 20) {
    const before = new Set(used);
    const g = pickQuestions(pack, 10, Math.random, used);
    const fresh = g.filter(q => !before.has(q.id));
    if (bankSize() - before.size >= 10) assert.equal(g.recycled, false);
    for (const q of fresh) { assert.ok(!seen.has(q.id), "repeat across games " + q.id); seen.add(q.id); }
    used = g.freshUsed; games++;
  }
  assert.equal(seen.size, bankSize());
  // the game that used the last fresh questions already began the new cycle
  const again = pickQuestions(pack, 10, Math.random, used);
  assert.equal(new Set(again.map(q => q.id)).size, 10);
});

test("no repeats within a game, and across games until the bank is exhausted", () => {
  for (const n of [10, 20, 30]) {
    const g = pickQuestions(pack, n);
    assert.equal(g.length, n);
    assert.equal(new Set(g.map(q => q.id)).size, n, "dup inside game " + n);
    for (const q of g) { if (CHOICE.includes(q.type)) { assert.equal(q.options.length, 4); assert.ok(q.answer >= 0 && q.answer < 4); } }
  }
  // 10-question games: games of 10 exhaust the whole bank, no overlap
  let used = [], seen = [];
  const cycles = Math.floor(bankSize() / 10);
  for (let i = 0; i < cycles; i++) {
    const g = pickQuestions(pack, 10, Math.random, used);
    assert.equal(g.recycled, false);
    for (const q of g) assert.ok(!seen.includes(q.id), "repeat across games: " + q.id);
    seen.push(...g.map(q => q.id));
    used = g.freshUsed;
  }
  assert.equal(new Set(seen).size, cycles * 10);
  const g4 = pickQuestions(pack, 30, Math.random, used);
  assert.equal(new Set(g4.map(q => q.id)).size, 30, "no dup inside game");

  // 20-question games: game 2 uses the 10 left + 10 recycled, still no dup inside the game
  const a = pickQuestions(pack, 20);
  const b = pickQuestions(pack, 20, Math.random, a.freshUsed);
  assert.equal(new Set(b.map(q => q.id)).size, 20);
  const fresh = b.filter(q => !a.freshUsed.includes(q.id)).length;
  assert.equal(fresh, Math.min(20, bankSize() - 20), "game 2 takes fresh questions first");
});

// ---------- live server helpers ----------
function client(port) {
  const ws = new WebSocket("ws://127.0.0.1:" + port + "/ws");
  const c = { ws, msgs: [], state: null, you: null, waiters: [] };
  ws.on("message", (d) => {
    const m = JSON.parse(String(d));
    c.msgs.push(m);
    if (m.t === "state") c.state = m;
    if (m.t === "you") c.you = m;
    for (const w of c.waiters.slice()) if (w.fn(m)) { c.waiters.splice(c.waiters.indexOf(w), 1); w.res(m); }
  });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.wait = (fn, ms = 8000) => new Promise((res, rej) => {
    const hit = c.msgs.find(fn); if (hit && fn.past !== false) { /* fallthrough to live check */ }
    const w = { fn, res };
    c.waiters.push(w);
    setTimeout(() => { const i = c.waiters.indexOf(w); if (i >= 0) { c.waiters.splice(i, 1); rej(new Error("timeout waiting; last state " + JSON.stringify(c.state && { phase: c.state.phase, n: c.state.playerCount }))); } }, ms);
  });
  c.untilState = (pred, ms = 15000) => new Promise((res, rej) => {
    if (c.state && pred(c.state)) return res(c.state);
    const iv = setInterval(() => { if (c.state && pred(c.state)) { clearInterval(iv); clearTimeout(to); res(c.state); } }, 15);
    const to = setTimeout(() => { clearInterval(iv); rej(new Error("timeout state; phase=" + (c.state && c.state.phase))); }, ms);
  });
  c.open = new Promise((res) => ws.on("open", res));
  return c;
}

async function shutdown(server) {
  for (const ws of server.__wss?.clients || []) ws.terminate();
  server.closeAllConnections?.();
  await new Promise(r => server.close(r));
}

async function boot(timeScale = 0.02) {
  const { server } = createQuizServer({ timeScale });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  return { server, port: server.address().port };
}

test("30 players join, full 10-question quiz, server scoring, winner for all", async () => {
  const { server, port } = await boot();
  const host = client(port); await host.open;
  host.send({ t: "host" });
  const hosted = await host.wait(m => m.t === "hosted");
  host.send({ t: "bots", fill: true, pin: "4444" });
  const phones = [];
  for (let i = 0; i < 30; i++) {
    const p = client(port); await p.open;
    p.send({ t: "join", room: hosted.code, name: "Tester " + (i + 1), avatar: "🎯" });
    phones.push(p);
  }
  await host.untilState(s => s.humanCount === 30);
  assert.equal(host.state.humanCount, 30);
  assert.equal(host.state.houseCount, 0, "house players step aside for real guests");
  // 31st is refused
  const extra = client(port); await extra.open;
  extra.send({ t: "join", room: hosted.code, name: "Late" });
  const err = await extra.wait(m => m.t === "error");
  assert.equal(err.code, "full");
  host.send({ t: "settings", questionCount: 10, seconds: 10, pin: "4444" });
  await host.wait(m => m.t === "settingsSaved");
  host.send({ t: "start" });
  let answered = 0;
  for (let qi = 0; qi < 10; qi++) {
    const s = await host.untilState(s => s.phase === "question" && s.q && s.q.index === qi);
    if (CHOICE.includes(s.q.type)) assert.equal(s.q.options.length, 4);
    if (s.q.type === "wheres_ball") assert.equal(s.q.ball, undefined, "ball position not leaked before reveal");
    if (s.q.type === "closest_guess") assert.equal(s.q.answer, undefined, "guess answer not leaked");
    assert.equal(s.q.answer, undefined, "answer not leaked before reveal");
    // phones answer: first 20 correct, rest wrong; invalid choice ignored
    await Promise.all(phones.map(p => p.untilState(x => x.phase === "question" && x.q && x.q.index === qi)));
    phones.forEach((p, i) => {
      const q = p.state.q;
      // we don't know the answer client-side; use server room to answer correctly for some
      p._qi = qi;
    });
    const room = [...server.__rooms || []][0];
    phones.forEach((p, i) => {
      if (i === 29 && qi === 0) { p.send({ t: "answer", choice: "Z" }); return; } // invalid ignored
    });
    await new Promise(r => setTimeout(r, 30));
    const rm = [...globalRooms(server).values()][0];
    const QQ = rm.questions[qi];
    const correct = QQ.answer;
    phones.forEach((p, i) => {
      if (i < 15) p.send(answerFor(QQ, true));
      else if (i < 29) p.send(answerFor(QQ, false));
      else if (qi !== 0) p.send(answerFor(QQ, true));
      answered++;
    });
    if (qi === 0) { await new Promise(r => setTimeout(r, 40)); phones[29].send(answerFor(QQ, true)); }
    // double answer ignored
    phones[0].send({ t: "answer", choice: (correct + 2) % 4, x: 1, y: 1, value: 1, order: [0, 1, 2, 3] });
    await waitRevealHeld(rm, qi);
    await host.untilState(s => (s.phase === "reveal" && s.q && s.q.index === qi) || s.phase === "finished" || s.phase.startsWith("tiebreak"), 4000).catch(() => {});
    const rv = host.state;
    holdReveal(rm, qi);
    if (rv.phase === "reveal" && CHOICE.includes(rv.q.type)) assert.equal(rv.q.answer, correct);
    if (rv.phase === "reveal" && rv.q.type === "wheres_ball") { assert.ok(rv.q.ball); assert.ok(rv.q.pins.length >= 29, "pins shown on reveal"); }
    await advanceAndSettle(host, rm, qi);
  }
  const fin = await host.untilState(s => s.phase === "finished" || s.phase.startsWith("tiebreak"), 20000);
  if (fin.phase.startsWith("tiebreak")) {
    // resolve tie naturally
    await resolveTie(host, phones, server);
  }
  const done = await host.untilState(s => s.phase === "finished", 20000);
  assert.ok(done.winner, "winner present");
  assert.equal(done.winner.podium.length, 3);
  assert.equal(done.winner.board.length, 30);
  // top 15 correct every time should be at top
  const top = done.winner.board[0];
  assert.ok(top.score >= 10 * 100, "winner scored at least base points: " + top.score);
  for (const p of phones) {
    await p.untilState(s => s.phase === "finished");
    assert.ok(p.you && p.you.rank >= 1 && p.you.rank <= 30, "each phone has own rank");
  }
  // scores sorted
  const scores = done.winner.board.map(b => b.score);
  for (let i = 1; i < scores.length; i++) assert.ok(scores[i - 1] >= scores[i]);
  for (const p of phones) p.ws.close();
  host.ws.close(); extra.ws.close();
  await shutdown(server);
});

function globalRooms(server) {
  return server.__quizRooms;
}
async function resolveTie(host, phones, server) {
  for (let guard = 0; guard < 12; guard++) {
    const s = await host.untilState(s => s.phase === "finished" || (s.phase === "tiebreak" && s.tie && !s.tie.buzzedPid) || s.phase === "tiebreakReveal", 20000);
    if (s.phase === "finished") return;
    if (s.phase === "tiebreakReveal") { host.send({ t: "skip" }); await new Promise(r => setTimeout(r, 30)); continue; }
    const rm = [...server.__quizRooms.values()][0];
    const pid = rm.tie.contenders.find(x => !rm.tie.out.includes(x));
    const idx = [...rm.players.values()].filter(p => !p.isHouse).findIndex(p => p.pid === pid);
    phones[idx].send({ t: "buzz" });
    await host.untilState(s => s.tie && s.tie.buzzedPid, 5000);
    phones[idx].send({ t: "tieAnswer", choice: rm.tie.question.answer });
    await host.untilState(s => s.phase === "tiebreakReveal" || s.phase === "finished", 5000);
    host.send({ t: "skip" });
  }
}

test("buzzer tie-breaker: forced test trigger, first buzz locks, wrong answer passes on, correct wins", async () => {
  const { server, port } = await boot();
  const host = client(port); await host.open;
  host.send({ t: "host" });
  const { code } = await host.wait(m => m.t === "hosted");
  const a = client(port), b = client(port), c = client(port);
  for (const p of [a, b, c]) await p.open;
  a.send({ t: "join", room: code, name: "Ann" });
  b.send({ t: "join", room: code, name: "Ben" });
  c.send({ t: "join", room: code, name: "Cat" });
  await host.untilState(s => s.playerCount === 3);
  // PIN required
  host.send({ t: "testTie" });
  await host.wait(m => m.t === "pinNeeded");
  // Play one question so Cat drops behind: Ann and Ben level at the top, Cat watching.
  host.send({ t: "settings", questionCount: 10, seconds: 10, pin: "4444" });
  host.send({ t: "start" });
  await host.untilState(s => s.phase === "question" && s.q.index === 0);
  const rm0 = [...server.__quizRooms.values()][0];
  const Q0 = rm0.questions[0];
  const c0 = Q0.answer;
  a.send(answerFor(Q0, true)); b.send(answerFor(Q0, true)); c.send(answerFor(Q0, false));
  await host.untilState(s => s.phase === "reveal");
  // stay on the reveal so the scores are kept
  // a second host socket with the wrong PIN is refused
  const host2 = client(port); await host2.open;
  host2.send({ t: "host", room: code });
  await host2.wait(m => m.t === "hosted");
  host2.send({ t: "testTie", pin: "0000" });
  await host2.wait(m => m.t === "pinNeeded");
  await new Promise(r => setTimeout(r, 50));
  assert.equal(host.state.phase, "reveal", "wrong PIN does nothing");
  host2.ws.close();
  host.send({ t: "testTie", pin: "4444" });
  const tb = await host.untilState(s => s.phase === "tiebreak");
  assert.equal(tb.tie.forced, true);
  assert.equal(tb.tie.contenders.length, 2, "Ann and Ben are level at the top");
  const rm = [...server.__quizRooms.values()][0];
  const contenders = tb.tie.contenders.map(x => x.pid);
  const byPid = {};
  for (const p of [a, b, c]) { await p.untilState(s => s.phase === "tiebreak"); byPid[p.you.pid] = p; }
  const [p1, p2] = contenders.map(id => byPid[id]);
  const watcher = [a, b, c].find(p => !contenders.includes(p.you.pid));
  assert.equal(watcher.you.tieEligible, false);
  watcher.send({ t: "buzz" }); // non-tied cannot buzz
  await new Promise(r => setTimeout(r, 40));
  assert.equal(host.state.tie.buzzedPid, null);
  p2.send({ t: "buzz" });
  await host.untilState(s => s.tie && s.tie.buzzedPid);
  const first = host.state.tie.buzzedPid;
  assert.equal(first, p2.you.pid);
  p1.send({ t: "buzz" }); // second buzz ignored
  await new Promise(r => setTimeout(r, 40));
  assert.equal(host.state.tie.buzzedPid, first);
  p1.send({ t: "tieAnswer", choice: rm.tie.question.answer }); // not the buzzer
  await new Promise(r => setTimeout(r, 40));
  assert.equal(host.state.phase, "tiebreak");
  // wrong answer -> p2 is out; with one contender left (p1), p1 wins the tie-breaker
  p2.send({ t: "tieAnswer", choice: (rm.tie.question.answer + 1) % 4 });
  await host.untilState(s => s.phase === "tiebreakReveal");
  assert.equal(host.state.tie.history[0].correct, false);
  host.send({ t: "skip" });
  const fin = await host.untilState(s => s.phase === "finished");
  assert.equal(fin.winner.pid, p1.you.pid);
  assert.equal(fin.winner.byTiebreak, true);
  for (const p of [a, b, c]) { await p.untilState(s => s.phase === "finished"); assert.ok(p.state.winner); }
  for (const p of [a, b, c, host]) p.ws.close();
  await shutdown(server);
});

test("natural tie at the top after the last question triggers the buzzer; asked questions carry to next game and reset", async () => {
  const { server, port } = await boot();
  const host = client(port); await host.open;
  host.send({ t: "host", usedQuestionIds: [] });
  const { code } = await host.wait(m => m.t === "hosted");
  const a = client(port), b = client(port);
  await a.open; await b.open;
  a.send({ t: "join", room: code, name: "Ann" });
  b.send({ t: "join", room: code, name: "Ben" });
  await host.untilState(s => s.playerCount === 2);
  host.send({ t: "settings", questionCount: 10, seconds: 10, speedBonus: false, pin: "4444" });
  host.send({ t: "start" });
  const rm = [...server.__quizRooms.values()][0];
  const game1 = [];
  for (let qi = 0; qi < 10; qi++) {
    await host.untilState(s => s.phase === "question" && s.q.index === qi);
    game1.push(rm.questions[qi].id);
    const correct = rm.questions[qi].answer;
    a.send(answerFor(rm.questions[qi], true));
    b.send(answerFor(rm.questions[qi], true));
    await host.untilState(s => s.phase === "reveal" && s.q.index === qi);
    host.send({ t: "skip" });
  }
  const tb = await host.untilState(s => s.phase === "tiebreak");
  assert.equal(tb.tie.forced, false);
  assert.equal(tb.tie.contenders.length, 2);
  assert.equal(new Set(game1).size, 10);
  a.send({ t: "buzz" });
  await host.untilState(s => s.tie && s.tie.buzzedPid);
  a.send({ t: "tieAnswer", choice: rm.tie.question.answer });
  const fin = await host.untilState(s => s.phase === "tiebreakReveal");
  host.send({ t: "skip" });
  const done = await host.untilState(s => s.phase === "finished");
  assert.equal(done.winner.name, "Ann");
  assert.equal(done.askedCount, 10);
  // next game skips those 10
  host.send({ t: "lobby" });
  await host.untilState(s => s.phase === "lobby");
  host.send({ t: "start" });
  await host.untilState(s => s.phase === "question");
  const game2 = rm.questions.map(q => q.id);
  assert.equal(game2.length, 10);
  for (const id of game2) assert.ok(!game1.includes(id), "game 2 repeated " + id);
  // reset
  host.send({ t: "resetAsked", pin: "4444" });
  await host.wait(m => m.t === "askedReset");
  assert.equal(host.state.askedCount, 0);
  for (const p of [a, b, host]) p.ws.close();
  await shutdown(server);
});


test("Mk 2 live: drafts can be adjusted, lock-in, house bots play every type, reveal payloads", async () => {
  const { server, port } = await boot();
  const host = client(port); await host.open;
  host.send({ t: "host" });
  const { code } = await host.wait(m => m.t === "hosted");
  const a = client(port); await a.open;
  a.send({ t: "join", room: code, name: "Ann" });
  await host.untilState(s => s.humanCount === 1);
  host.send({ t: "bots", fill: true, pin: "4444" });
  host.send({ t: "settings", questionCount: 30, seconds: 30, pin: "4444" });
  await host.untilState(s => s.playerCount === 30);
  host.send({ t: "start" });
  const rm = [...server.__quizRooms.values()][0];
  const seenTypes = new Set();
  for (let qi = 0; qi < 30; qi++) {
    await host.untilState(s => s.phase === "question" && s.q.index === qi);
    const Q = rm.questions[qi];
    seenTypes.add(Q.type);
    if (Q.type === "wheres_ball") {
      if (rm.phase === "question" && rm.qIndex === qi) {
        a.send({ t: "answer", x: 10, y: 10, lock: false });
        try { await a.untilState(() => a.you && a.you.response && a.you.response.x === 10, 1500); } catch {}
        if (a.you && a.you.response && a.you.response.x === 10) assert.equal(a.you.locked, false, "draft pin is not locked");
        a.send({ t: "answer", x: Q.ball.x, y: Q.ball.y, lock: false }); // re-tap adjusts
        try { await a.untilState(() => a.you && a.you.response && Math.abs(a.you.response.x - Q.ball.x) < 0.2 && Math.abs(a.you.response.y - Q.ball.y) < 0.2, 1500); } catch {}
        a.send({ t: "answer", x: Q.ball.x, y: Q.ball.y, lock: true });
      }
    } else if (Q.type === "put_in_order") {
      a.send({ t: "answer", order: [0, 1], lock: false });
      a.send(answerFor(Q, true));
    } else if (Q.type === "closest_guess") {
      a.send({ t: "answer", value: Q.min, lock: false });
      a.send(answerFor(Q, true));
    } else a.send(answerFor(Q, true));
    // bots answer on their own timers; skip to reveal once Ann is locked and bots have had time
    for (let tries = 0; tries < 8 && !(a.you && a.you.locked); tries++) {
      if (Q.type === "wheres_ball") a.send({ t: "answer", x: Q.ball.x, y: Q.ball.y, lock: true });
      else a.send(answerFor(Q, true));
      try { await a.untilState(() => a.you && a.you.locked, 700); } catch { /* retry if the answer landed between phases */ }
    }
    await a.untilState(() => a.you && a.you.locked, 4000);
    // wait until the bots have answered (or the question already revealed), then reveal this same question
    await host.untilState(s => (s.phase === "reveal" && s.q && s.q.index === qi) || (s.phase === "question" && s.q && s.q.index === qi && s.q.responded >= s.playerCount - 1) || s.phase === "finished" || s.phase.startsWith("tiebreak"));
    // Do not send "skip" to force the reveal: if the question reveals on its own first (everyone answered),
    // a late skip lands on the reveal and jumps to the next question. Wait for the natural reveal and hold it.
    await waitRevealHeld(rm, qi, 12000);
    const rv = await host.untilState(s => (s.phase === "reveal" && s.q && s.q.index === qi) || s.phase === "finished" || s.phase.startsWith("tiebreak"), 4000);
    if (rv.phase !== "reveal") break; // quiz ended (tie-breaker)
    await a.untilState(() => a.you && a.you.last);
    assert.ok(a.you.last.points >= 100, Q.id + " " + Q.type + " correct answer scored " + a.you.last.points);
    const botResults = rv.results.filter(r => r.pid.startsWith("house_"));
    assert.ok(botResults.length >= 25);
    assert.ok(botResults.filter(r => r.value !== null).length >= botResults.length * 0.9, "house bots took part in " + Q.type);
    if (Q.type === "wheres_ball") assert.ok(rv.q.pins.length >= 27, "30-player pin reveal");
    if (Q.type === "put_in_order") assert.equal(rv.q.correctItems.length, 4);
    await advanceAndSettle(host, rm, qi);
  }
  assert.ok(seenTypes.size >= 5, "mixed types seen: " + [...seenTypes]);
  for (const p of [a, host]) p.ws.close();
  await shutdown(server);
});

test("reserved names: plain Gav/Gavin only for the owner phone; extended names join", async () => {
  const { isReservedOwnerName } = await import("../shared/quiz.js");
  assert.equal(isReservedOwnerName(" Gav "), true);
  assert.equal(isReservedOwnerName("GAVIN"), true);
  assert.equal(isReservedOwnerName("Gav B"), false);
  assert.equal(isReservedOwnerName("Gavin 2"), false);
  const roster = JSON.parse(fs.readFileSync(new URL("../shared/house_roster.json", import.meta.url), "utf8"));
  const names = [];
  (function walk(o) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (typeof o.name === "string") names.push(o.name); Object.values(o).forEach(walk); } })(roster);
  assert.ok(!names.some(n => isReservedOwnerName(n)), "no house bot is plain Gav or Gavin");

  const { server, port } = await boot();
  const host = client(port); await host.open;
  host.send({ t: "host" });
  const { code } = await host.wait(m => m.t === "hosted");

  const stranger = client(port); await stranger.open;
  stranger.send({ t: "join", room: code, name: "  gAvIn " });
  const blocked = await stranger.wait(m => m.t === "error" || m.t === "joined");
  assert.equal(blocked.t, "error");
  assert.equal(blocked.code, "reserved_name");
  assert.match(blocked.msg, /reserved/i);
  assert.match(blocked.msg, /Gav B/);

  const ext = client(port); await ext.open;
  ext.send({ t: "join", room: code, name: "Gav B" });
  await ext.wait(m => m.t === "joined");
  const ext2 = client(port); await ext2.open;
  ext2.send({ t: "join", room: code, name: "Gavin 2" });
  await ext2.wait(m => m.t === "joined");

  const owner = client(port); await owner.open;
  owner.send({ t: "join", room: code, name: "Gav", owner: true, ownerPin: "4444" });
  await owner.wait(m => m.t === "joined");

  const fake = client(port); await fake.open;
  fake.send({ t: "join", room: code, name: "Gavin", owner: true, ownerPin: "0000" });
  const fakeRes = await fake.wait(m => m.t === "error" || m.t === "joined");
  assert.equal(fakeRes.code, "reserved_name");

  ext.send({ t: "rename", name: "Gavin" });
  const ren = await ext.wait(m => m.t === "error");
  assert.equal(ren.code, "reserved_name");

  host.send({ t: "bots", fill: true, pin: "4444" });
  const filled = await host.untilState(s => s.playerCount === 30);
  assert.ok(!filled.players.some(p => p.isHouse && isReservedOwnerName(p.name)), "house fill never uses Gav/Gavin");
  assert.ok(filled.players.some(p => p.name === "Gav" && !p.isHouse), "owner keeps plain Gav");
  assert.ok(filled.players.some(p => p.name === "Gav B"));

  for (const c of [host, stranger, ext, ext2, owner, fake]) c.ws.close();
  await shutdown(server);
});

test("real-photo Where's the Ball?: four scenes load and score", async () => {
  const balls = pack.questions.filter(q => q.type === "wheres_ball");
  assert.equal(balls.length, 4);
  for (const q of balls) {
    assert.ok(q.guessImg && q.revealImg, q.id + " has photo paths");
    for (const img of [q.guessImg, q.revealImg]) {
      const file = new URL("../public" + img, import.meta.url);
      const buf = fs.readFileSync(file);
      assert.ok(buf.length > 40000 && buf.length < 190000, img + " size " + buf.length);
      assert.equal(buf[0], 0xff); assert.equal(buf[1], 0xd8);
    }
    assert.ok(q.ball.x >= 0 && q.ball.x <= 100 && q.ball.y >= 0 && q.ball.y <= 100);
    const hit = scoreQuestion(q, [{ pid: "ann", value: { x: q.ball.x, y: q.ball.y } }]);
    assert.ok(hit.get("ann").points > 0, q.id + " exact pin scores");
  }
  const lic = JSON.parse(fs.readFileSync(new URL("../public/img/wheres_ball/LICENSES.json", import.meta.url), "utf8"));
  assert.equal(lic.scenes.length, 4);

  const { server, port } = await boot();
  const host = client(port); await host.open;
  host.send({ t: "host" });
  const { code } = await host.wait(m => m.t === "hosted");
  const a = client(port); await a.open;
  a.send({ t: "join", room: code, name: "Ann" });
  await a.wait(m => m.t === "joined");
  host.send({ t: "settings", questionCount: 30, seconds: 30, pin: "4444" });
  host.send({ t: "start" });
  await host.untilState(s => s.phase === "question" && s.q && s.q.index === 0);
  const rm = [...server.__quizRooms.values()][0];
  const { prepareQuestion } = await import("../shared/quiz.js");
  const rounds = Object.fromEntries(pack.rounds.map(r => [r.id, r]));
  rm.questions = balls.map(q => prepareQuestion(q, rounds[q.round], Math.random));
  rm.qIndex = 0;
  a.send({ t: "answer", x: 5, y: 5, lock: false });
  await host.untilState(s => s.phase === "question" && s.q && s.q.type === "wheres_ball" && s.q.guessImg);
  const seen = new Set();
  for (let qi = 0; qi < 4 && seen.size < 4; qi++) {
    await host.untilState(s => s.phase === "question" && s.q && s.q.index === qi);
    const Q = rm.questions[qi];
    if (Q.type === "wheres_ball") {
      assert.ok(host.state.q.guessImg, "guess photo sent");
      assert.equal(host.state.q.revealImg, undefined, "reveal photo hidden until reveal");
      assert.equal(host.state.q.ball, undefined);
      a.send({ t: "answer", x: Q.ball.x, y: Q.ball.y, lock: true });
      await a.untilState(() => a.you && a.you.locked);
      if (host.state.phase === "question") host.send({ t: "skip" });
      const rv = await host.untilState(s => s.phase === "reveal" && s.q && s.q.index === qi);
      assert.equal(rv.q.revealImg, Q.revealImg);
      assert.ok(rv.q.ball);
      seen.add(Q.id);
    }
    if (host.state.phase === "question") host.send({ t: "skip" });
    await host.untilState(s => s.phase === "reveal" || s.phase === "finished" || String(s.phase).startsWith("tiebreak"));
    if (host.state.phase === "reveal") host.send({ t: "skip" });
  }
  assert.equal(seen.size, 4, "all four real-photo scenes appeared: " + [...seen]);
  host.ws.close(); a.ws.close();
  await shutdown(server);
});

test("phone payloads carry every TV picture: picture-clue art, odd-one-out icons, Where's the Ball? photos + reveal", async () => {
  const { server } = createQuizServer({ timeScale: 1 });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const host = client(port); await host.open;
  host.send({ t: "host" });
  const { code } = await host.wait(m => m.t === "hosted");
  const phone = client(port); await phone.open;
  phone.send({ t: "join", room: code, name: "Pic Pat" });
  await phone.wait(m => m.t === "joined");
  host.send({ t: "settings", questionCount: 30, seconds: 30, pin: "4444" });
  host.send({ t: "start" });
  const rm = [...server.__quizRooms.values()][0];
  const seen = { tv_picture: 0, wheres_ball: 0, odd_icons: 0 };
  await phone.untilState(s => s.phase === "question" && s.q && s.q.index === 0);
  // Deterministic coverage (2 Jan 2027, JS47): the random 30-question draw sometimes had no odd-one-out with icons
  // (only 2 in the bank), so this check failed by chance. Make sure questions 1..3 carry the three picture types;
  // question 0 is already on the phones and is left alone. The payload checks below are unchanged.
  [
    pack.questions.find(q => q.type === "tv_picture"),
    pack.questions.find(q => q.type === "wheres_ball"),
    pack.questions.find(q => q.type === "odd_one_out" && q.icons),
  ].forEach((q, k) => {
    if (!rm.questions.slice(1).some(x => x.id === q.id)) rm.questions[1 + k] = q;
  });
  for (let qi = 0; qi < 30; qi++) {
    let st;
    try { st = await phone.untilState(s => s.phase === "question" && s.q && s.q.index === qi, 6000); } catch { break; }
    const Q = rm.questions[qi];
    if (Q.type === "tv_picture") {
      assert.ok(Q.art && st.q.art === Q.art, Q.id + " picture art sent to phone");
      assert.equal(st.q.answer, undefined, "answer not leaked with the picture");
      seen.tv_picture++;
    }
    if (Q.type === "odd_one_out" && Q.icons) { assert.deepEqual(st.q.icons, Q.icons, "odd-one-out icons sent to phone"); seen.odd_icons++; }
    if (Q.type === "wheres_ball") {
      assert.equal(st.q.guessImg, Q.guessImg, "guess photo sent to phone");
      assert.equal(st.q.revealImg, undefined, "reveal photo hidden until reveal");
      assert.equal(st.q.ball, undefined, "ball position hidden until reveal");
      phone.send({ t: "answer", x: 20, y: 30, lock: true });
    } else if (Q.type === "closest_guess") phone.send({ t: "answer", value: Q.answer, lock: true });
    else if (Q.type === "put_in_order") phone.send(answerFor(Q, true));
    else phone.send(answerFor(Q, true));
    await new Promise(r => setTimeout(r, 60));
    await waitRevealHeld(rm, qi, 12000); // hold the reveal instead of a "skip" that can race past it
    let rv;
    try { rv = await phone.untilState(s => (s.phase === "reveal" && s.q && s.q.index === qi) || s.phase === "finished" || String(s.phase).startsWith("tiebreak"), 6000); } catch { break; }
    if (rv.phase !== "reveal") break;
    if (Q.type === "tv_picture") assert.equal(rv.q.art, Q.art, Q.id + " picture art still on phone at reveal");
    if (Q.type === "wheres_ball") {
      assert.equal(rv.q.revealImg, Q.revealImg, "reveal photo sent to phone");
      assert.ok(rv.q.ball && Number.isFinite(rv.q.ball.x), "ball position sent for the ring");
      assert.ok(Array.isArray(rv.q.pins) && rv.q.pins.some(p => p.pid === phone.you.pid), "player's own pin in reveal");
      seen.wheres_ball++;
    }
    if (seen.tv_picture && seen.wheres_ball && seen.odd_icons) break;
    await advanceAndSettle(host, rm, qi);
  }
  assert.ok(seen.tv_picture >= 1, "saw a TV picture clue on the phone");
  assert.ok(seen.wheres_ball >= 1, "saw a Where's the Ball? reveal on the phone");
  assert.ok(seen.odd_icons >= 1, "saw odd-one-out icons on the phone");
  const html = fs.readFileSync(new URL("../public/play.html", import.meta.url), "utf8");
  const js = fs.readFileSync(new URL("../public/js/play.js", import.meta.url), "utf8");
  assert.ok(html.includes('id="picStage"') && !html.includes("EYES ON THE TV"));
  assert.ok(js.includes('type === "tv_picture" && !!q.art'));
  assert.ok(js.includes("setPointerCapture") && js.includes("requestAnimationFrame"), "pin drag uses pointer capture + animation frames");
  const css = fs.readFileSync(new URL("../public/css/play.css", import.meta.url), "utf8");
  assert.ok(css.includes(".ballring") && css.includes(".photopin"), "phone stylesheet draws the ball ring and pins");
  host.ws.close(); phone.ws.close();
  await shutdown(server);
});
