// Neon Pub Quiz — finale modes: quick selfie, pixelated winner reveal, fingers-on-buzzers tie-breaker. Credit: JS47.
import test from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { createQuizServer, SELFIE_MAX_CHARS } from "../server/index.js";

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
    const w = { fn, res };
    c.waiters.push(w);
    setTimeout(() => { const i = c.waiters.indexOf(w); if (i >= 0) { c.waiters.splice(i, 1); rej(new Error("timeout waiting")); } }, ms);
  });
  c.untilState = (pred, ms = 15000) => new Promise((res, rej) => {
    if (c.state && pred(c.state)) return res(c.state);
    const iv = setInterval(() => { if (c.state && pred(c.state)) { clearInterval(iv); clearTimeout(to); res(c.state); } }, 10);
    const to = setTimeout(() => { clearInterval(iv); rej(new Error("timeout state; phase=" + (c.state && c.state.phase))); }, ms);
  });
  c.untilYou = (pred, ms = 8000) => new Promise((res, rej) => {
    const iv = setInterval(() => { if (c.you && pred(c.you)) { clearInterval(iv); clearTimeout(to); res(c.you); } }, 10);
    const to = setTimeout(() => { clearInterval(iv); rej(new Error("timeout you")); }, ms);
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
  return { server, port: server.address().port, room: () => [...server.__quizRooms.values()][0] };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jpeg = (chars) => "data:image/jpeg;base64," + "A".repeat(chars);

async function setup(port, names, settings = {}) {
  const host = client(port); await host.open;
  host.send({ t: "host" });
  const { code } = await host.wait(m => m.t === "hosted");
  const ps = [];
  for (const n of names) { const p = client(port); await p.open; p.send({ t: "join", room: code, name: n }); ps.push(p); }
  await host.untilState(s => s.playerCount === names.length);
  host.send(Object.assign({ t: "settings", questionCount: 10, seconds: 10, speedBonus: false, pin: "4444" }, settings));
  await host.untilState(s => s.settings.questionCount === 10);
  return { host, ps, code };
}
async function playAll(host, room, ps, rightFlags) {
  host.send({ t: "start" });
  for (let qi = 0; qi < 10; qi++) {
    await host.untilState(s => s.phase === "question" && s.q.index === qi);
    const q = room.questions[qi];
    ps.forEach((p, i) => p.send({ t: "answer", choice: rightFlags[i] ? q.answer : (q.answer + 1) % 4 }));
    await host.untilState(s => s.phase === "reveal" && s.q.index === qi);
    host.send({ t: "skip" });
  }
}

test("finale defaults: Pixelated Winner Reveal + Fingers on Buzzers ON; owner toggles need PIN 4444", async () => {
  const { server, port } = await boot();
  const { host } = await setup(port, ["Ann"]);
  assert.equal(host.state.settings.pixelatedWinnerReveal, true);
  assert.equal(host.state.settings.buzzerTieBreaker, true);
  const other = client(port); await other.open;
  other.send({ t: "host", room: host.state.code });
  await other.wait(m => m.t === "hosted");
  other.send({ t: "settings", pixelatedWinnerReveal: false, pin: "0000" });
  await other.wait(m => m.t === "pinNeeded");
  await sleep(40);
  assert.equal(host.state.settings.pixelatedWinnerReveal, true, "wrong PIN cannot change finale toggles");
  host.send({ t: "settings", pixelatedWinnerReveal: false, buzzerTieBreaker: false, pin: "4444" });
  await host.untilState(s => s.settings.pixelatedWinnerReveal === false && s.settings.buzzerTieBreaker === false);
  assert.equal(host.state.settings.revealSeconds, 8, "existing pace dials untouched");
  host.ws.close(); other.ws.close();
  await shutdown(server);
});

test("selfie: data-URL validation + 45 KB cap, room memory only, clear, fallback when none set", async () => {
  const { server, port, room } = await boot();
  const host = client(port); await host.open;
  host.send({ t: "host" });
  const { code } = await host.wait(m => m.t === "hosted");
  const good = jpeg(400);
  const a = client(port), b = client(port);
  await a.open; await b.open;
  a.send({ t: "join", room: code, name: "Ann", selfie: good });
  b.send({ t: "join", room: code, name: "Ben", selfie: "data:text/html;base64,PHNjcmlwdD4=" });
  await host.untilState(s => s.playerCount === 2);
  const pa = () => host.state.players.find(p => p.name === "Ann");
  const pb = () => host.state.players.find(p => p.name === "Ben");
  assert.equal(pa().selfie, good);
  assert.equal(pb().selfie, null, "non-image data URL rejected");
  // too big
  b.send({ t: "selfie", selfie: jpeg(SELFIE_MAX_CHARS) });
  const bad = await b.wait(m => m.t === "selfieSaved");
  assert.equal(bad.ok, false);
  assert.equal(pb().selfie, null);
  // svg / script rejected
  b.send({ t: "selfie", selfie: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" });
  await sleep(40);
  assert.equal(pb().selfie, null);
  // add later from Settings, then clear
  b.send({ t: "selfie", selfie: jpeg(300) });
  await host.untilState(s => s.players.find(p => p.name === "Ben").selfie);
  b.send({ t: "selfie", selfie: null });
  await host.untilState(s => !s.players.find(p => p.name === "Ben").selfie);
  assert.equal(pb().selfie, null);
  // fallback: clear winner without selfie still gets a reveal (clients draw the avatar card)
  host.send({ t: "settings", questionCount: 10, seconds: 10, speedBonus: false, pin: "4444" });
  await playAll(host, room(), [a, b], [true, false]);
  const wr = await host.untilState(s => s.phase === "winner_reveal");
  assert.equal(wr.revealWinner.name, "Ann");
  assert.equal(wr.revealWinner.selfie, good);
  a.ws.close(); b.ws.close(); host.ws.close();
  await shutdown(server);
});

test("clear winner: winner_reveal phase on TV + phones, then completes to the podium", async () => {
  const { server, port, room } = await boot();
  const { host, ps } = await setup(port, ["Ann", "Ben", "Cat"]);
  const [a, b, c] = ps;
  b.send({ t: "selfie", selfie: jpeg(200) });
  await playAll(host, room(), ps, [false, true, false]);
  const wr = await host.untilState(s => s.phase === "winner_reveal");
  assert.equal(wr.revealWinner.name, "Ben");
  assert.ok(wr.revealWinner.selfie && wr.revealWinner.selfie.startsWith("data:image/"));
  assert.equal(wr.revealWinner.sharpenMs, 6500);
  assert.equal(wr.winner, undefined, "podium not shown yet");
  for (const p of ps) { const s = await p.untilState(s => s.phase === "winner_reveal"); assert.equal(s.revealWinner.name, "Ben"); }
  const fin = await host.untilState(s => s.phase === "finished");
  assert.equal(fin.winner.name, "Ben");
  assert.equal(fin.revealWinner, undefined);
  for (const p of ps) await p.untilState(s => s.phase === "finished");
  for (const p of [...ps, host]) p.ws.close();
  await shutdown(server);
});

test("clear winner with Pixelated Winner Reveal OFF goes straight to the podium; no-selfie winner still revealed", async () => {
  const { server, port, room } = await boot();
  const { host, ps } = await setup(port, ["Ann", "Ben"], { pixelatedWinnerReveal: false });
  await playAll(host, room(), ps, [true, false]);
  const fin = await host.untilState(s => s.phase === "finished" || s.phase === "winner_reveal");
  assert.equal(fin.phase, "finished");
  host.send({ t: "lobby" });
  await host.untilState(s => s.phase === "lobby");
  host.send({ t: "settings", pixelatedWinnerReveal: true, pin: "4444" });
  await playAll(host, room(), ps, [false, true]);
  const wr = await host.untilState(s => s.phase === "winner_reveal");
  assert.equal(wr.revealWinner.name, "Ben");
  assert.equal(wr.revealWinner.selfie, null, "no selfie: avatar card fallback");
  assert.ok(wr.revealWinner.avatar);
  host.send({ t: "skip" });
  const done = await host.untilState(s => s.phase === "finished");
  assert.equal(done.winner.name, "Ben");
  for (const p of [...ps, host]) p.ws.close();
  await shutdown(server);
});

test("buzzer tie-breaker: armed window, false start lock, valid buzz lock-in, wrong passes to rival, right wins", async () => {
  const { server, port, room } = await boot(0.2);
  const { host, ps } = await setup(port, ["Ann", "Ben", "Cat"]);
  const [a, b, c] = ps;
  await playAll(host, room(), [a, b], [true, true]);
  // Cat answered nothing? playAll only sent for a,b — Cat gets 0. Ann & Ben tie.
  const tb = await host.untilState(s => s.phase === "tiebreak");
  assert.equal(tb.tie.mode, "buzzer");
  assert.equal(tb.tie.contenders.length, 2);
  assert.equal(tb.tie.stage, "armed");
  assert.ok(tb.q && tb.q.text, "tie-breaker question shown during the armed countdown");
  const ids = tb.tie.contenders.map(x => x.pid);
  const byPid = {}; for (const p of ps) { await p.untilState(s => s.phase === "tiebreak"); byPid[p.you.pid] = p; }
  const [p1, p2] = ids.map(id => byPid[id]);
  // FALSE START during armed
  p1.send({ t: "buzz" });
  await p1.untilYou(y => y.tieFalseStart === true);
  assert.equal(host.state.tie.buzzedPid, null);
  assert.ok(host.state.tie.falseStartNames.includes(p1.you.name));
  await host.untilState(s => s.tie && s.tie.stage === "buzz");
  // still locked right after opening? lock is 2.5 s from the early buzz, armed is 2.5 s, so it may have just expired; buzz again after lock ends
  await p1.untilYou(y => y.tieFalseStart === false);
  // spectator cannot buzz
  c.send({ t: "buzz" });
  await sleep(40);
  assert.equal(host.state.tie.buzzedPid, null);
  assert.equal(c.you.tieEligible, false);
  // valid buzz locks in
  p2.send({ t: "buzz" });
  await host.untilState(s => s.tie && s.tie.buzzedPid === p2.you.pid);
  assert.equal(host.state.tie.stage, "answer");
  p1.send({ t: "buzz" });
  await sleep(40);
  assert.equal(host.state.tie.buzzedPid, p2.you.pid, "second buzz ignored");
  // wrong answer -> pass to rival
  p2.send({ t: "tieAnswer", choice: (room().tie.question.answer + 1) % 4 });
  const rv = await host.untilState(s => s.phase === "tiebreakReveal");
  assert.equal(rv.tie.history[0].correct, false);
  assert.equal(rv.tie.passed, true);
  host.send({ t: "skip" });
  // one rival left: they take the tie-breaker (never deadlocks)
  const after = await host.untilState(s => s.phase === "winner_reveal" || s.phase === "finished");
  const fin = after.phase === "finished" ? after : await host.untilState(s => s.phase === "finished");
  assert.equal(fin.winner.pid, p1.you.pid);
  assert.equal(fin.winner.byTiebreak, true);
  for (const p of [...ps, host]) p.ws.close();
  await shutdown(server);
});

test("buzzer tie-breaker: three-way tie, wrong answer passes to remaining rivals who buzz again; correct wins immediately", async () => {
  const { server, port, room } = await boot(0.05);
  const { host, ps } = await setup(port, ["Ann", "Ben", "Cat"]);
  await playAll(host, room(), ps, [true, true, true]);
  const tb = await host.untilState(s => s.phase === "tiebreak");
  assert.equal(tb.tie.contenders.length, 3);
  const byPid = {}; for (const p of ps) { await p.untilState(s => s.phase === "tiebreak"); byPid[p.you.pid] = p; }
  const [p1, p2, p3] = tb.tie.contenders.map(x => byPid[x.pid]);
  await host.untilState(s => s.tie.stage === "buzz");
  p1.send({ t: "buzz" });
  await host.untilState(s => s.tie.buzzedPid === p1.you.pid);
  p1.send({ t: "tieAnswer", choice: (room().tie.question.answer + 1) % 4 });
  await host.untilState(s => s.phase === "tiebreakReveal");
  host.send({ t: "skip" });
  const again = await host.untilState(s => s.phase === "tiebreak" && s.tie.round === 2);
  assert.equal(again.tie.aliveCount, 2);
  assert.equal(again.tie.stage, "armed", "next buzz attempt re-arms");
  p1.send({ t: "buzz" }); // out player cannot buzz
  await sleep(30);
  assert.equal(host.state.tie.buzzedPid, null);
  await host.untilState(s => s.tie.stage === "buzz");
  p3.send({ t: "buzz" });
  await host.untilState(s => s.tie.buzzedPid === p3.you.pid);
  p3.send({ t: "tieAnswer", choice: room().tie.question.answer });
  const rv = await host.untilState(s => s.phase === "tiebreakReveal");
  assert.equal(rv.tie.history[1].correct, true);
  host.send({ t: "skip" });
  await host.untilState(s => s.phase === "winner_reveal");
  assert.equal(host.state.revealWinner.pid, p3.you.pid);
  const fin = await host.untilState(s => s.phase === "finished");
  assert.equal(fin.winner.pid, p3.you.pid);
  assert.equal(fin.winner.byTiebreak, true);
  for (const p of [...ps, host]) p.ws.close();
  await shutdown(server);
});

test("buzzer tie-breaker: everyone misses keeps cycling and never deadlocks; classic mode when toggle OFF", async () => {
  const { server, port, room } = await boot(0.05);
  const { host, ps } = await setup(port, ["Ann", "Ben"]);
  await playAll(host, room(), ps, [true, true]);
  await host.untilState(s => s.phase === "tiebreak");
  for (let guard = 0; guard < 20; guard++) {
    const s = await host.untilState(s => s.phase === "finished" || s.phase === "winner_reveal" || s.phase === "tiebreakReveal" || (s.phase === "tiebreak" && s.tie.stage === "buzz" && !s.tie.buzzedPid), 20000);
    if (s.phase === "finished" || s.phase === "winner_reveal") break;
    if (s.phase === "tiebreakReveal") { host.send({ t: "skip" }); await sleep(20); continue; }
    const rm = room();
    const pid = rm.tie.contenders.find(x => !rm.tie.out.includes(x));
    const p = ps.find(x => x.you.pid === pid);
    p.send({ t: "buzz" });
    await host.untilState(s => s.tie && s.tie.buzzedPid, 5000);
    p.send({ t: "tieAnswer", choice: (rm.tie.question.answer + 1) % 4 });
    await host.untilState(s => s.phase === "tiebreakReveal", 5000);
    host.send({ t: "skip" });
  }
  const fin = await host.untilState(s => s.phase === "finished", 20000);
  assert.ok(fin.winner && fin.winner.byTiebreak, "all-miss tie still resolves");

  host.send({ t: "lobby" });
  await host.untilState(s => s.phase === "lobby");
  host.send({ t: "settings", buzzerTieBreaker: false, pixelatedWinnerReveal: false, pin: "4444" });
  await playAll(host, room(), ps, [true, true]);
  const tb = await host.untilState(s => s.phase === "tiebreak");
  assert.equal(tb.tie.mode, "classic");
  assert.equal(tb.tie.stage, "buzz", "classic mode opens buzzing straight away");
  ps[0].send({ t: "buzz" });
  await host.untilState(s => s.tie && s.tie.buzzedPid);
  ps.find(p => p.you.pid === host.state.tie.buzzedPid).send({ t: "tieAnswer", choice: room().tie.question.answer });
  await host.untilState(s => s.phase === "tiebreakReveal");
  host.send({ t: "skip" });
  const done = await host.untilState(s => s.phase === "finished");
  assert.equal(done.winner.byTiebreak, true);
  for (const p of [...ps, host]) p.ws.close();
  await shutdown(server);
});
