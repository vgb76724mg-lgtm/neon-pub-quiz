// Neon Pub Quiz — landlord post-quiz add-ons: Buzzer Bonus 5/10, Refreshment Break, Winner Spotlight. Credit: JS47.
import test from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { createQuizServer, BONUS_POINTS, BREAK_SPECIALS_DEFAULT, SELFIE_MAX_CHARS } from "../server/index.js";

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
  c.untilState = (pred, ms = 20000) => new Promise((res, rej) => {
    if (c.state && pred(c.state)) return res(c.state);
    const iv = setInterval(() => { if (c.state && pred(c.state)) { clearInterval(iv); clearTimeout(to); res(c.state); } }, 10);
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
async function boot(timeScale = 0.02, breakScale = 1) {
  const { server } = createQuizServer({ timeScale, breakScale });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  return { server, port: server.address().port, room: () => [...server.__quizRooms.values()][0] };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jpeg = (chars) => "data:image/jpeg;base64," + "A".repeat(chars);

/** TV host + phones; plays a 10-question quiz where player 0 always wins, then lands on the podium. */
async function podium(port, room, names = ["Ann", "Bob", "Cat"]) {
  const host = client(port); await host.open;
  host.send({ t: "host" });
  const { code } = await host.wait(m => m.t === "hosted");
  const ps = [];
  for (const n of names) { const p = client(port); await p.open; p.send({ t: "join", room: code, name: n }); ps.push(p); }
  await host.untilState(s => s.playerCount === names.length);
  host.send({ t: "settings", questionCount: 10, seconds: 10, speedBonus: false, pixelatedWinnerReveal: false, pin: "4444" });
  await host.untilState(s => s.settings.questionCount === 10 && s.settings.pixelatedWinnerReveal === false);
  host.send({ t: "start" });
  for (let qi = 0; qi < 10; qi++) {
    await host.untilState(s => s.phase === "question" && s.q.index === qi);
    const q = room().questions[qi];
    ps.forEach((p, i) => p.send({ t: "answer", choice: i === 0 ? q.answer : (q.answer + 1) % 4 }));
    await host.untilState(s => s.phase === "reveal" && s.q.index === qi);
    host.send({ t: "skip" });
  }
  await host.untilState(s => s.phase === "finished");
  return { host, ps, code };
}

test("buzzer bonus: host-only, 5 Qs for the whole pub, +100 per correct buzz answer, back to podium with updated scores", async () => {
  const { server, port, room } = await boot(0.02);
  try {
    const { host, ps } = await podium(port, room);
    const before = Object.fromEntries(host.state.winner.board.map(p => [p.name, p.score]));
    assert.equal(host.state.winner.name, "Ann");
    // A normal player phone cannot start it.
    ps[1].send({ t: "buzzerBonus", count: 5 });
    await ps[1].wait(m => m.t === "error" && m.code === "not_host");
    host.send({ t: "buzzerBonus", count: 7 });
    await host.wait(m => m.t === "error" && m.code === "bad_count");
    host.send({ t: "buzzerBonus", count: 5 });
    const rounds = new Set();
    for (let i = 1; i <= 5; i++) {
      const s = await host.untilState(s => s.phase === "bonus" && s.tie && s.tie.bonusIndex === i && s.tie.stage === "buzz" && !s.tie.buzzedPid);
      rounds.add(i);
      assert.equal(s.tie.bonus, true);
      assert.equal(s.tie.bonusTotal, 5);
      assert.equal(s.tie.contenders.length, 3, "whole pub plays the bonus");
      assert.equal(s.q.roundName, "Buzzer Bonus");
      assert.equal(s.q.options.length, 4);
      // Bob buzzes and answers correctly.
      ps[1].send({ t: "buzz" });
      await host.untilState(s => s.phase === "bonus" && s.tie.buzzedName === "Bob");
      const ans = room().tie.question.answer;
      ps[1].send({ t: "tieAnswer", choice: ans });
      const rv = await host.untilState(s => s.phase === "bonusReveal" && s.tie.bonusIndex === i);
      const last = rv.tie.history[rv.tie.history.length - 1];
      assert.equal(last.correct, true);
      assert.equal(last.points, BONUS_POINTS);
      if (i < 5) host.send({ t: "skip" });
    }
    assert.equal(rounds.size, 5);
    const fin = await host.untilState(s => s.phase === "finished" && s.bonusRuns === 1);
    const after = Object.fromEntries(fin.winner.board.map(p => [p.name, p.score]));
    assert.equal(after.Bob, before.Bob + 5 * BONUS_POINTS);
    assert.equal(after.Ann, before.Ann);
    // Bob (+500) closes the gap on Ann; the board is re-ranked by the updated scores.
    const ranked = fin.winner.board.map(p => p.score);
    assert.deepEqual(ranked, ranked.slice().sort((a, b) => b - a), "podium board sorted by updated scores");
    assert.equal(fin.winner.score, Math.max(...Object.values(after)));
    assert.equal(fin.winner.name, after.Bob > after.Ann ? "Bob" : "Ann");
    const phone = await ps[1].untilState(s => s.phase === "finished" && s.bonusRuns === 1);
    assert.equal(phone.winner.board.find(p => p.name === "Bob").score, after.Bob);
  } finally { await shutdown(server); }
});

test("buzzer bonus 10 Qs: wrong answer passes to the rest, armed false start locks, nobody-buzz skip advances, ends after 10", async () => {
  const { server, port, room } = await boot(0.3);
  try {
    const { host, ps } = await podium(port, room);
    host.send({ t: "buzzerBonus", count: 10 });
    let s = await host.untilState(s => s.phase === "bonus" && s.tie.bonusIndex === 1);
    assert.equal(s.tie.bonusTotal, 10);
    assert.equal(s.tie.stage, "armed");
    // False start during armed window.
    ps[2].send({ t: "buzz" });
    s = await host.untilState(s => s.phase === "bonus" && (s.tie.falseStartNames || []).includes("Cat"));
    assert.ok(s.tie.armed);
    await host.untilState(s => s.phase === "bonus" && s.tie.stage === "buzz");
    // Cat is still locked briefly; Bob buzzes and answers wrong -> passes to others.
    ps[1].send({ t: "buzz" });
    await host.untilState(s => s.phase === "bonus" && s.tie.buzzedName === "Bob");
    const q = room().tie.question;
    ps[1].send({ t: "tieAnswer", choice: (q.answer + 1) % 4 });
    s = await host.untilState(s => s.phase === "bonusReveal" && s.tie.bonusIndex === 1);
    assert.ok(s.tie.out.includes("Bob"));
    // Reopens for the rest of the pub on the same question.
    s = await host.untilState(s => s.phase === "bonus" && s.tie.bonusIndex === 1 && !s.tie.buzzedPid && s.tie.out.includes("Bob"));
    await host.untilState(s => s.phase === "bonus" && s.tie.stage === "buzz" && !s.tie.buzzedPid);
    ps[1].send({ t: "buzz" }); // locked out, ignored
    await sleep(30);
    assert.equal(host.state.tie.buzzedPid, null);
    ps[0].send({ t: "buzz" });
    await host.untilState(s => s.phase === "bonus" && s.tie.buzzedName === "Ann");
    ps[0].send({ t: "tieAnswer", choice: room().tie.question.answer });
    await host.untilState(s => s.phase === "bonusReveal" && s.tie.bonusIndex === 1 && s.tie.lastCorrect !== false);
    // Skip through the remaining questions (nobody answers) until the podium returns.
    let guard = 0;
    while (host.state.phase !== "finished" && guard++ < 200) {
      if (host.state.phase === "bonus" || host.state.phase === "bonusReveal") host.send({ t: "skip" });
      await sleep(120);
    }
    const fin = await host.untilState(s => s.phase === "finished");
    assert.equal(fin.bonusRuns, 1);
    assert.equal(room().tie, null);
    const bob = fin.winner.board.find(p => p.name === "Bob");
    const ann = fin.winner.board.find(p => p.name === "Ann");
    assert.ok(ann.score >= BONUS_POINTS);
    assert.ok(bob);
  } finally { await shutdown(server); }
});

test("refreshment break: 5/10/15 presets, countdown end time, Start Next Round Now, auto-end, owner-PIN specials", async () => {
  const { server, port, room } = await boot(0.02);
  try {
    const { host, ps } = await podium(port, room);
    assert.equal(host.state.brk, null);
    assert.equal(host.state.breakSpecials, BREAK_SPECIALS_DEFAULT);
    ps[0].send({ t: "breakStart", minutes: 5 });
    await ps[0].wait(m => m.t === "error" && m.code === "not_host");
    host.send({ t: "breakStart", minutes: 7 });
    await host.wait(m => m.t === "error" && m.code === "bad_minutes");
    for (const mins of [5, 10, 15]) {
      const t0 = Date.now();
      host.send({ t: "breakStart", minutes: mins });
      const s = await host.untilState(s => s.brk && s.brk.minutes === mins);
      assert.equal(s.phase, "finished");
      const span = s.brk.endsAt - s.brk.startedAt;
      assert.equal(span, mins * 60000);
      assert.ok(s.brk.endsAt > t0 + mins * 60000 - 5000);
      const ph = await ps[2].untilState(s => s.brk && s.brk.minutes === mins);
      assert.equal(ph.brk.endsAt, s.brk.endsAt);
    }
    host.send({ t: "breakEnd" });
    await host.untilState(s => s.phase === "finished" && !s.brk);
    await ps[0].untilState(s => !s.brk);

    // Specials need owner PIN 4444.
    // A fresh TV socket that has not unlocked the owner dials must enter PIN 4444.
    const fresh = client(port); await fresh.open;
    fresh.send({ t: "host", room: host.state.code });
    await fresh.wait(m => m.t === "hosted");
    fresh.send({ t: "breakSpecials", text: "Two pies for a fiver", pin: "1111" });
    await fresh.wait(m => m.t === "pinNeeded" && m.for === "breakSpecials");
    assert.equal(host.state.breakSpecials, BREAK_SPECIALS_DEFAULT);
    fresh.send({ t: "breakSpecials", text: "Two pies for a fiver", pin: "4444" });
    await fresh.wait(m => m.t === "breakSpecialsSaved");
    await host.untilState(s => s.breakSpecials === "Two pies for a fiver");
    host.send({ t: "breakSpecials", text: "  Curry <night>   tonight  " + "x".repeat(120), pin: "4444" });
    const saved = await host.wait(m => m.t === "breakSpecialsSaved");
    assert.ok(saved.text.startsWith("Curry night tonight"));
    assert.ok(saved.text.length <= 90);
    await ps[1].untilState(s => s.breakSpecials === saved.text);
    host.send({ t: "breakSpecials", text: "" });
    const cleared = await host.wait(m => m.t === "breakSpecialsSaved");
    assert.equal(cleared.text, "", "PIN remembered on the socket; empty clears the line");

    // Break ends by itself when the countdown runs out (short fake break via direct room state is not exposed; use 5 min unscaled would be slow,
    // so check the server timer by starting a break and confirming it is still active, then end it).
    host.send({ t: "breakStart", minutes: 5 });
    await host.untilState(s => !!s.brk);
    // Starting the bonus ends a running break.
    host.send({ t: "buzzerBonus", count: 5 });
    await host.untilState(s => s.phase === "bonus");
    assert.equal(host.state.brk, null);
  } finally { await shutdown(server); }
});

test("refreshment break: countdown expiry returns to the podium automatically", async () => {
  const { server, port, room } = await boot(0.02, 0.002); // 5 min break -> 600 ms
  try {
    const { host, ps } = await podium(port, room);
    host.send({ t: "breakStart", minutes: 5 });
    const s = await host.untilState(s => !!s.brk);
    assert.equal(s.brk.endsAt - s.brk.startedAt, 600);
    await ps[0].untilState(s => !!s.brk);
    const fin = await host.untilState(s => s.phase === "finished" && !s.brk, 5000);
    assert.equal(fin.brk, null);
    assert.ok(fin.winner, "podium still there after the break");
    await ps[0].untilState(s => !s.brk);
  } finally { await shutdown(server); }
});

test("winner spotlight: landlord broadcasts a capped styled pic to TV + phones, room memory only, rejects bad/oversized", async () => {
  const { server, port, room } = await boot(0.02);
  try {
    const { host, ps } = await podium(port, room);
    ps[0].send({ t: "spotlight", image: jpeg(100), style: "genius" });
    await ps[0].wait(m => m.t === "error" && m.code === "not_host");
    host.send({ t: "spotlight", image: "data:text/html;base64,AAAA", style: "genius" });
    let r = await host.wait(m => m.t === "spotlightSaved");
    assert.equal(r.ok, false);
    host.send({ t: "spotlight", image: jpeg(SELFIE_MAX_CHARS), style: "genius" });
    r = await host.wait(m => m.t === "spotlightSaved");
    assert.equal(r.ok, false, "over the selfie cap");
    const img = jpeg(2000);
    host.send({ t: "spotlight", image: img, style: "genius" });
    r = await host.wait(m => m.t === "spotlightSaved");
    assert.equal(r.ok, true);
    const tv = await host.untilState(s => !!s.spotlight);
    assert.equal(tv.spotlight.style, "genius");
    assert.equal(tv.spotlight.image, img);
    assert.equal(tv.spotlight.name, "Ann");
    const ph = await ps[1].untilState(s => !!s.spotlight);
    assert.equal(ph.spotlight.style, "genius");
    host.send({ t: "spotlight", image: jpeg(500), style: "weird" });
    await host.untilState(s => s.spotlight && s.spotlight.style === "original");
    host.send({ t: "spotlightClear" });
    await host.untilState(s => !s.spotlight);
    // New game clears add-ons.
    host.send({ t: "spotlight", image: img, style: "pop" });
    await host.untilState(s => !!s.spotlight);
    host.send({ t: "lobby" });
    await host.untilState(s => s.phase === "lobby" && !s.spotlight && !s.brk);
  } finally { await shutdown(server); }
});
