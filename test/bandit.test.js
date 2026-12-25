// Neon Pub Quiz — Bonus Bandit award checks (Winner Bonus + Lucky Seat, owner dials, fun-token-only). Credit: JS47.
import test from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import fs from "node:fs";
import { computeBonusAward, bonusForPlayer, cleanBonusSettings, bankSpins, BONUS_DEFAULTS } from "../shared/bonusAward.js";
import { createQuizServer } from "../server/index.js";

const board = (n, house = 0) => Array.from({ length: n }, (_, i) => ({ pid: "p" + i, name: "Player " + i, rank: i + 1, score: 100 - i, isHouse: i >= n - house }));

test("tiered bandit award: defaults 5 / 3 / 2, lucky seat only outside the top 3, deterministic", () => {
  assert.deepEqual({ ...BONUS_DEFAULTS }, { banditEnabled: true, bonusSpins: 5, secondSpins: 3, thirdSpins: 2, luckySeatEnabled: true, luckySpins: 1, banditPreset: "sweet" });
  const b = board(6);
  const a = computeBonusAward(b, {}, "ROOM#1");
  assert.equal(a.enabled, true);
  assert.deepEqual(a.winnerIds, ["p0"]);
  assert.deepEqual(a.secondIds, ["p1"]);
  assert.deepEqual(a.thirdIds, ["p2"]);
  assert.equal(a.winnerSpins, 5);
  assert.equal(a.secondSpins, 3);
  assert.equal(a.thirdSpins, 2);
  assert.deepEqual(a.podiumAwards.map(x => [x.pid, x.place, x.spins]), [["p0", 1, 5], ["p1", 2, 3], ["p2", 3, 2]]);
  assert.ok(["p3", "p4", "p5"].includes(a.luckySeatId), "lucky seat comes from outside the top 3");
  assert.equal(a.luckySeatSpins, 1);
  assert.equal(a.playMoneyOnly, true);
  assert.deepEqual(computeBonusAward(b, {}, "ROOM#1"), a, "same seed = same lucky seat");
  const seats = new Set(Array.from({ length: 40 }, (_, i) => computeBonusAward(b, {}, "ROOM#" + i).luckySeatId));
  assert.ok(seats.size >= 2, "lucky seat varies across games");
  assert.equal(bonusForPlayer(a, "p0").spins, 5);
  assert.equal(bonusForPlayer(a, "p1").kind, "second");
  assert.equal(bonusForPlayer(a, "p1").spins, 3);
  assert.equal(bonusForPlayer(a, "p2").kind, "third");
  assert.equal(bonusForPlayer(a, "p2").spins, 2);
  assert.equal(bonusForPlayer(a, a.luckySeatId).kind, "lucky");
  assert.equal(bonusForPlayer(a, a.luckySeatId).spins, 1);
  const other = b.find(p => ["p3", "p4", "p5"].includes(p.pid) && p.pid !== a.luckySeatId);
  assert.equal(bonusForPlayer(a, other.pid).kind, null);
});

test("tiered bandit award: 3 or fewer players = no lucky seat; prefers real phones outside top 3; joint places share", () => {
  for (const n of [1, 2, 3]) assert.equal(computeBonusAward(board(n), {}, "S" + n).luckySeatId, null, n + " players");
  assert.deepEqual(computeBonusAward(board(2), {}, "S2").thirdIds, []);
  for (let i = 0; i < 20; i++) {
    const a = computeBonusAward(board(6, 2), {}, "H" + i); // p4, p5 house; outside top 3 = p3, p4, p5
    assert.equal(a.luckySeatId, "p3", "only real phone outside the top 3 gets the lucky seat");
  }
  const tied = board(6); tied[1].rank = 1; tied[3].rank = tied[2].rank; // joint 1st (p0,p1), then p2 & p3 joint next place
  const t = computeBonusAward(tied, {}, "T");
  assert.deepEqual(t.winnerIds, ["p0", "p1"]);
  assert.deepEqual(t.secondIds, ["p2", "p3"]);
  assert.deepEqual(t.thirdIds, ["p4"]);
  assert.equal(t.luckySeatId, "p5");
  assert.equal(bonusForPlayer(t, "p3").spins, 3);
});

test("tiered bandit award: owner dials clamp and toggle for 1st / 2nd / 3rd / lucky seat", () => {
  assert.deepEqual(cleanBonusSettings({ bonusSpins: 14, secondSpins: 9, thirdSpins: -2, luckySpins: 0, banditPreset: "tight", banditEnabled: false, junk: 1 }),
    { bonusSpins: 10, secondSpins: 5, thirdSpins: 0, luckySpins: 1, banditPreset: "tight", banditEnabled: false });
  assert.deepEqual(cleanBonusSettings({ banditPreset: "cash" }), {});
  const off = computeBonusAward(board(6), { banditEnabled: false }, "X");
  assert.equal(off.enabled, false);
  assert.equal(bonusForPlayer(off, "p0").kind, null);
  const tuned = computeBonusAward(board(6), { bonusSpins: 8, secondSpins: 4, thirdSpins: 0 }, "X");
  assert.equal(bonusForPlayer(tuned, "p0").spins, 8);
  assert.equal(bonusForPlayer(tuned, "p1").spins, 4);
  assert.equal(bonusForPlayer(tuned, "p2").spins, 0, "3rd place can be switched off");
  assert.deepEqual(tuned.thirdIds, ["p2"], "3rd still counts as podium, so not lucky-seat eligible");
  const nl = computeBonusAward(board(6), { luckySeatEnabled: false }, "X");
  assert.equal(nl.luckySeatId, null);
  assert.equal(computeBonusAward(board(6), { luckySpins: 3 }, "X").luckySeatSpins, 3);
});

test("banked spins: credited once per game (idempotent via gameKey) and accumulate across games", () => {
  let w = {};
  let r = bankSpins(w, "ROOM#1#a", 5); w = r.wallet;
  assert.equal(r.added, 5); assert.equal(w.banditBankedSpins, 5);
  r = bankSpins(w, "ROOM#1#a", 5); w = r.wallet;
  assert.equal(r.added, 0, "same game never banks twice"); assert.equal(w.banditBankedSpins, 5);
  r = bankSpins(w, "ROOM#2#b", 3); w = r.wallet;
  assert.equal(w.banditBankedSpins, 8, "second game adds on top (5 -> 8)");
  w.banditBankedSpins -= 2; // two bandit spins used
  r = bankSpins(w, "ROOM#2#b", 3); w = r.wallet;
  assert.equal(w.banditBankedSpins, 6, "re-render after spinning does not re-bank");
  r = bankSpins(w, "ROOM#3#c", 0); w = r.wallet;
  assert.equal(w.banditBankedSpins, 6);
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
    assert.equal(host.state.settings.bonusSpins, 5);
    assert.equal(host.state.settings.secondSpins, 3);
    assert.equal(host.state.settings.thirdSpins, 2);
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
    // Spread the other scores so 2nd, 3rd and 4th are distinct places.
    [300, 200, 100, 50].forEach((sc, i) => { rm.players.get(phones[i].you.pid).score = sc; });
    host.send({ t: "end" });
    await new Promise(r => setTimeout(r, 300));
    const fin = await phones[0].untilState(s => s.phase === "finished");
    const a = fin.winner.bonusAward;
    assert.ok(a && a.enabled, "bonusAward on podium state");
    assert.equal(a.winnerIds.length >= 1, true);
    assert.ok(a.luckySeatId && !a.winnerIds.includes(a.luckySeatId));
    assert.equal(a.winnerSpins, 5);
    assert.equal(a.secondIds.length, 1);
    assert.equal(a.thirdIds.length, 1);
    assert.ok(![...a.winnerIds, ...a.secondIds, ...a.thirdIds].includes(a.luckySeatId), "lucky seat outside top 3");
    assert.equal(a.podiumAwards.length, 3);
    assert.equal(a.luckySeatSpins, 1);
    const tv = await host.untilState(s => s.phase === "finished");
    assert.deepEqual(tv.winner.bonusAward, a, "TV sees the same award");

    // Wrong PIN from a guest phone is refused.
    phones[1].send({ t: "bonusSettings", banditEnabled: false, pin: "0000" });
    const need = await phones[1].until(m => m.t === "pinNeeded");
    assert.equal(need.for, "bonusSettings");
    // Right PIN from a non-host guest phone (owner's phone) works.
    phones[1].send({ t: "bonusSettings", bonusSpins: 7, secondSpins: 4, thirdSpins: 0, luckySpins: 2, banditPreset: "tight", pin: "4444" });
    const upd = await phones[0].untilState(s => s.phase === "finished" && s.settings.bonusSpins === 7);
    assert.equal(upd.winner.bonusAward.winnerSpins, 7);
    assert.equal(upd.winner.bonusAward.secondSpins, 4);
    assert.equal(upd.winner.bonusAward.thirdSpins, 0);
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
  // Identical to the shared plugin except the 3 comment lines scrubbed to "owner" (25 Dec 2026).
  const norm = b => b.toString("utf8").split("\n").filter((_, i) => ![4, 9, 175].includes(i)).join("\n");
  assert.equal(norm(core), norm(orig), "aoaBanditCore.js matches the shared plugin apart from scrubbed comments");
  assert.ok(!/gavin/i.test(core.toString("utf8")), "no first name left in the bandit core");
  const html = fs.readFileSync(new URL("../public/play.html", import.meta.url), "utf8");
  assert.ok(html.includes("/aoa-bandit/aoaBanditCore.js") );
  const wrap = fs.readFileSync(new URL("../public/js/quiz-bandit.js", import.meta.url), "utf8");
  assert.ok(wrap.includes("B.pull()") && wrap.includes("B.applyPreset"), "wrapper drives the shared engine");
  assert.ok(wrap.includes("no cash-out"));
  for (const f of ["../public/js/quiz-bandit.js", "../public/css/bandit.css", "../shared/bonusAward.js", "../public/play.html", "../public/tv.html", "../public/aoa-bandit/aoaBanditCore.js"]) {
    const txt = fs.readFileSync(new URL(f, import.meta.url), "utf8");
    assert.ok(!/gav1n444|Gavin/i.test(txt), f + " keeps public credit to JS47");
    assert.ok(!/cash out now|withdraw|£|\$\d/i.test(txt.replace(/no cash-out/gi, "")), f + " has no cash wording");
  }
});
