// Neon Pub Quiz — reveal hold pacing + Owner PIN 4444 Reveal Hold dial (26 Dec 2026, JS47).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import WebSocket from "ws";
import { createQuizServer, REVEAL_HOLD_DEFAULT, REVEAL_NUGGET_EXTRA } from "../server/index.js";

function client(port) {
  const ws = new WebSocket("ws://127.0.0.1:" + port + "/ws");
  const c = { ws, msgs: [], state: null, waiters: [] };
  c.open = new Promise(r => ws.on("open", r));
  ws.on("message", (d) => {
    const m = JSON.parse(String(d));
    c.msgs.push(m);
    if (m.t === "state") c.state = m;
    for (const w of c.waiters.slice()) if (w.fn(m)) { c.waiters.splice(c.waiters.indexOf(w), 1); w.res(m); }
  });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.wait = (fn, ms = 8000) => new Promise((res, rej) => {
    const hit = c.msgs.find(fn);
    if (hit) return res(hit);
    c.waiters.push({ fn, res });
    setTimeout(() => rej(new Error("timeout")), ms);
  });
  c.untilState = (pred, ms = 15000) => new Promise((res, rej) => {
    if (c.state && pred(c.state)) return res(c.state);
    const fn = (m) => m.t === "state" && pred(m);
    c.waiters.push({ fn, res });
    setTimeout(() => rej(new Error("timeout waiting for state; phase " + (c.state && c.state.phase))), ms);
  });
  return c;
}
async function shutdown(server) {
  for (const ws of server.__wss?.clients || []) ws.terminate();
  server.closeAllConnections?.();
  await new Promise(r => server.close(r));
}
const holdOf = (s) => Math.round((s.endsAt - s.startedAt) / (s.timeScale || 1));
// The server stamps phaseStartedAt and phaseEndsAt with two separate Date.now() calls, so the measured hold can
// read 1 ms long (e.g. 10001 for 10000). Allow 2 ms; the 8 s / 9 s / nugget differences being checked are seconds.
const near = (actual, expected, msg) => assert.ok(Math.abs(actual - expected) <= 2, msg + ": " + actual + " vs " + expected);

test("reveal hold: default 8 s + 2 s nugget time, Owner PIN 4444 Reveal Hold dial 3–10 s", async () => {
  assert.equal(REVEAL_HOLD_DEFAULT, 8);
  assert.equal(REVEAL_NUGGET_EXTRA, 2);
  const { server } = createQuizServer({ timeScale: 1 });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const host = client(port); await host.open;
  host.send({ t: "host" });
  const { code } = await host.wait(m => m.t === "hosted");
  const phone = client(port); await phone.open;
  phone.send({ t: "join", room: code, name: "Pace Pat" });
  await phone.wait(m => m.t === "joined");
  const room = [...server.__quizRooms.values()][0];
  assert.equal(room.settings.revealSeconds, 8, "default reveal hold is 8 s");
  assert.equal(room.settings.seconds, 24, "question time is a relaxed 24 s");

  host.send({ t: "start" });
  await host.untilState(s => s.phase === "question");
  host.send({ t: "skip" });
  let rv = await host.untilState(s => s.phase === "reveal");
  const q0 = room.questions[room.qIndex];
  const nug0 = String(q0.nugget || q0.fact || "").trim() ? 2 : 0;
  near(holdOf(rv), (8 + nug0) * 1000, "default reveal hold (+nugget extra)");

  // Wrong PIN cannot move the dial.
  const stranger = client(port); await stranger.open;
  stranger.send({ t: "host", room: code });
  stranger.send({ t: "settings", revealSeconds: 10, pin: "1234" });
  await stranger.wait(m => m.t === "pinNeeded");
  assert.equal(room.settings.revealSeconds, 8, "wrong PIN leaves the dial alone");

  // Owner PIN 4444 sets it, and re-times the reveal currently on screen.
  host.send({ t: "settings", revealSeconds: 9, pin: "4444" });
  await host.wait(m => m.t === "settingsSaved" && m.settings.revealSeconds === 9);
  assert.equal(room.settings.revealSeconds, 9);
  rv = await host.untilState(s => s.phase === "reveal" && s.settings.revealSeconds === 9);
  near(holdOf(rv), (9 + nug0) * 1000, "dial change re-times the live reveal");

  // Dial range clamps to 3–10.
  host.send({ t: "settings", revealSeconds: 25, pin: "4444" });
  await host.wait(m => m.t === "settingsSaved" && m.settings.revealSeconds === 10);
  host.send({ t: "settings", revealSeconds: 1, pin: "4444" });
  await host.wait(m => m.t === "settingsSaved" && m.settings.revealSeconds === 3);
  host.send({ t: "settings", revealSeconds: 8, pin: "4444" });
  await host.wait(m => m.t === "settingsSaved" && m.settings.revealSeconds === 8);

  // Next reveal uses the dial + nugget extra.
  host.send({ t: "skip" });
  await host.untilState(s => s.phase === "question" && s.q.index === 1);
  host.send({ t: "skip" });
  rv = await host.untilState(s => s.phase === "reveal" && s.q.index === 1);
  const q1 = room.questions[1];
  const nug1 = String(q1.nugget || q1.fact || "").trim() ? 2 : 0;
  near(holdOf(rv), (8 + nug1) * 1000, "next reveal uses the dial + nugget extra");

  // Dial is exposed behind the owner PIN on TV and phone host panels.
  const tv = fs.readFileSync(new URL("../public/tv.html", import.meta.url), "utf8");
  const play = fs.readFileSync(new URL("../public/play.html", import.meta.url), "utf8");
  assert.ok(/id="revRange"[^>]*min="3"[^>]*max="10"/.test(tv), "TV owner Reveal Hold dial 3–10");
  assert.ok(/id="hRev"[^>]*min="3"[^>]*max="10"/.test(play), "phone host Reveal Hold dial 3–10");
  host.ws.close(); phone.ws.close(); stranger.ws.close();
  await shutdown(server);
});

test("reveal hold: test fast-timer flag (timeScale) still speeds reveals up", async () => {
  const { server } = createQuizServer({ timeScale: 0.02 });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const host = client(port); await host.open;
  host.send({ t: "host" });
  await host.wait(m => m.t === "hosted");
  const phone = client(port); await phone.open;
  phone.send({ t: "join", room: host.state.code, name: "Fast Fran" });
  await phone.wait(m => m.t === "joined");
  host.send({ t: "start" });
  await host.untilState(s => s.phase === "question");
  host.send({ t: "skip" });
  const rv = await host.untilState(s => s.phase === "reveal");
  const real = rv.endsAt - rv.startedAt;
  assert.ok(real <= 10 * 1000 * 0.02 + 5, "scaled reveal is short in tests: " + real);
  await host.untilState(s => s.phase !== "reveal", 3000);
  host.ws.close(); phone.ws.close();
  await shutdown(server);
});
