// Neon Pub Quiz — Bonus Bandit award checks (Winner Bonus + Lucky Seat, owner dials, fun-token-only). Credit: JS47.
import test from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import fs from "node:fs";
import { computeBonusAward, bonusForPlayer, cleanBonusSettings, BONUS_DEFAULTS } from "../shared/bonusAward.js";
import { createQuizServer } from "../server/index.js";

const board = (n, house = 0) => Array.from({ length: n }, (_, i) => ({ pid: "p" + i, name: "Player " + i, rank: i + 1, score: 100 - i, isHouse: i >= n - house }));

test("bandit award: defaults, winner bonus, lucky seat excludes the winner and is deterministic", () => {
  assert.deepEqual({ ...BONUS_DEFAULTS }, { banditEnabled: true, bonusSpins: 3, luckySeatEnabled: true, luckySpins: 1, banditPreset: "sweet" });
  const b = board(6);
  const a = computeBonusAward(b, {}, "ROOM#1");
  assert.equal(a.enabled, true);
  assert.deepEqual(a.winnerIds, ["p0"]);
  assert.equal(a.winnerSpins, 3);
  assert.ok(a.luckySeatId && a.luckySeatId !== "p0", "lucky seat is not the winner");
  assert.equal(a.luckySeatSpins, 1);
  assert.equal(a.playMoneyOnly, true);
  assert.deepEqual(computeBonusAward(b, {}, "ROOM#1"), a, "same seed = same lucky seat");
  const seats = new Set(Array.from({ length: 40 }, (_, i) => computeBonusAward(b, {}, "ROOM#" + i).luckySeatId));
  assert.ok(seats.size >= 3, "lucky seat varies across games");
  assert.equal(bonusForPlayer(a, "p0").kind, "winner");
  assert.equal(bonusForPlayer(a, a.luckySeatId).kind, "lucky");
  const other = b.find(p => p.pid !== "p0" && p.pid !== a.luckySeatId);
  assert.equal(bonusForPlayer(a, other.pid).kind, null);
});

test("bandit award: single player has no lucky seat; prefers real phones over house regulars; tied leaders share winner bonus", () => {
  const solo = computeBonusAward(board(1), {}, "S");
  assert.equal(solo.luckySeatId, null);
  assert.deepEqual(solo.winnerIds, ["p0"]);
  for (let i = 0; i < 20; i++) {
    const a = computeBonusAward(board(5, 3), {}, "H" + i); // p2..p4 are house
    assert.equal(a.luckySeatId, "p1", "only real non-winner phone gets the lucky seat");
  }
  const tied = board(4); tied[1].rank = 1;
  const t = computeBonusAward(tied, {}, "T");
  assert.deepEqual(t.winnerIds, ["p0", "p1"]);
  assert.ok(["p2", "p3"].includes(t.luckySeatId));
});

test("bandit award: owner dials clamp and toggle", () => {
  assert.deepEqual(cleanBonusSettings({ bonusSpins: 9, luckySpins: 0, banditPreset: "tight", banditEnabled: false, junk: 1 }), { bonusSpins: 5, luckySpins: 1, banditPreset: "tight", banditEnabled: false });
  assert.deepEqual(cleanBonusSettings({ banditPreset: "cash" }), {});
  const off = computeBonusAward(board(4), { banditEnabled: false }, "X");
  assert.equal(off.enabled, false);
  assert.equal(bonusForPlayer(off, "p0").kind, null);
  const nl = computeBonusAward(board(4), { luckySeatEnabled: false, bonusSpins: 5, luckySpins: 3 }, "X");
  assert.equal(nl.luckySeatId, null);
  assert.equal(nl.winnerSpins, 5);
  assert.equal(computeBonusAward(board(4), { luckySpins: 3 }, "X").luckySeatSpins, 3);
});

function client(port) {
  const ws = new WebSocket("ws://127.0.0.1:" + port + "/ws");
  const c = { ws, msgs: [], state: null, you: null };
  ws.on("message", d => { const m = JSON.parse(String(d)); c.msgs.push(m); if (m.t === "state") c.state = m; if (m.t === "you") c.you = m; });
  c.send = o => ws.send(JSON.stringify(o));
  c.until = (pred, ms = 6000) => new Promise((res, rej) => {
    const iv = setInterval(() => { const hit = c.msgs.find(pred); if (hit) { clearInterval(iv); clearTimeout(to); res(hit); } }, 15);
    const to = setTimeout(() => { clearInterval(iv); rej(new Error("timeout")); }, ms);
  });
  c.untilState = (pred, ms = 6000) => new Promise((res, rej) => {
    const iv = setInterval(() => { if (c.state && pred(c.state)) { clearInterval(iv); clearTimeout(to); res(c.state); } }, 15);
    const to = setTimeout(() => { clearInterval(iv); rej(new Error("timeout state " + (c.state && c.state.phase))); }, ms);
  });
  c.open = new Promise(r => ws.on("open", r));
  return c;
}

test("bandit live: podium carries bonusAward, owner PIN guards dials, non-host owner phone can change them", async () => {
  const { server } = createQuizServer({ timeScale: 0.02 });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  try {
    const host = client(port); await host.open;
    host.send({ t: "host" });
    const hosted = await host.until(m => m.t === "hosted");
    const phones = [];
    for (let i = 0; i < 4; i++) {
      const p = client(port); await p.open;
      p.send({ t: "join", room: hosted.code, name: "Guest " + (i + 1) });
      phones.push(p);
    }
    await host.untilState(s => s.humanCount === 4);
    assert.equal(host.state.settings.banditEnabled, true);
    assert.equal(host.state.settings.bonusSpins, 3);
    assert.equal(host.state.settings.banditPreset, "sweet");
    host.send({ t: "start", questionCount: 10 });
    await host.untilState(s => s.phase === "question");
    // Guest 1 answers the first question correctly so there is a clear winner.
    const rm = [...server.__quizRooms.values()][0];
    const q0 = rm.questions[0];
    phones[0].send({ t: "answer", choice: q0.answer ?? 0, x: q0.ball && q0.ball.x, y: q0.ball && q0.ball.y, value: q0.answer, order: q0.itemKeys ? [0, 1, 2, 3].map(k => q0.itemKeys.indexOf(k)) : undefined, lock: true });
    await new Promise(r => setTimeout(r, 150));
    host.send({ t: "skip" }); // reveal scores the answered question
    await host.untilState(s => s.phase === "reveal");
    host.send({ t: "end" });
    const fin = await phones[0].untilState(s => s.phase === "finished");
    const a = fin.winner.bonusAward;
    assert.ok(a && a.enabled, "bonusAward on podium state");
    assert.equal(a.winnerIds.length >= 1, true);
    assert.ok(a.luckySeatId && !a.winnerIds.includes(a.luckySeatId));
    assert.equal(a.winnerSpins, 3);
    assert.equal(a.luckySeatSpins, 1);
    const tv = await host.untilState(s => s.phase === "finished");
    assert.deepEqual(tv.winner.bonusAward, a, "TV sees the same award");

    // Wrong PIN from a guest phone is refused.
    phones[1].send({ t: "bonusSettings", banditEnabled: false, pin: "0000" });
    const need = await phones[1].until(m => m.t === "pinNeeded");
    assert.equal(need.for, "bonusSettings");
    // Right PIN from a non-host guest phone (owner's phone) works.
    phones[1].send({ t: "bonusSettings", bonusSpins: 5, luckySpins: 2, banditPreset: "tight", pin: "4444" });
    const upd = await phones[0].untilState(s => s.phase === "finished" && s.settings.bonusSpins === 5);
    assert.equal(upd.winner.bonusAward.winnerSpins, 5);
    assert.equal(upd.winner.bonusAward.luckySeatSpins, 2);
    assert.equal(upd.winner.bonusAward.preset, "tight");
    assert.equal(upd.winner.bonusAward.luckySeatId, a.luckySeatId, "lucky seat stays stable when dials change");
    phones[1].send({ t: "bonusSettings", banditEnabled: false });
    const offS = await phones[0].untilState(s => s.phase === "finished" && s.settings.banditEnabled === false);
    assert.equal(offS.winner.bonusAward.enabled, false);
    host.ws.close(); phones.forEach(p => p.ws.close());
  } finally {
    for (const ws of server.__wss?.clients || []) ws.terminate();
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
  }
});

test("bandit files: shared core copied unchanged, wrapper wired, JS47 only, fun-token-only wording", () => {
  const core = fs.readFileSync(new URL("../public/aoa-bandit/aoaBanditCore.js", import.meta.url));
  const orig = fs.readFileSync("/workspace/bonus_bandit_build/plugin/aoaBanditCore.js");
  assert.ok(core.equals(orig), "aoaBanditCore.js is identical to the shared plugin");
  const html = fs.readFileSync(new URL("../public/play.html", import.meta.url), "utf8");
  assert.ok(html.includes("/aoa-bandit/aoaBanditCore.js") );
  const wrap = fs.readFileSync(new URL("../public/js/quiz-bandit.js", import.meta.url), "utf8");
  assert.ok(wrap.includes("B.pull()") && wrap.includes("B.applyPreset"), "wrapper drives the shared engine");
  assert.ok(wrap.includes("no cash-out"));
  for (const f of ["../public/js/quiz-bandit.js", "../public/css/bandit.css", "../shared/bonusAward.js", "../public/play.html", "../public/tv.html"]) {
    const txt = fs.readFileSync(new URL(f, import.meta.url), "utf8");
    assert.ok(!/gav1n444|Gavin Turner/i.test(txt), f + " keeps public credit to JS47");
    assert.ok(!/cash out now|withdraw|£|\$\d/i.test(txt.replace(/no cash-out/gi, "")), f + " has no cash wording");
  }
});
