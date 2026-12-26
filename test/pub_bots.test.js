// Neon Pub Quiz — 1-tap Pub Room House Bots checks. Credit: JS47.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import WebSocket from "ws";
import { createQuizServer } from "../server/index.js";
import { loadPack, withShuffledOptions, normaliseResponse, qType, CHOICE_TYPES } from "../shared/quiz.js";
import {
  PUB_REGULARS, safePubRoster, isReservedBotName, pubAccuracy, pubBotResponse, pubBotDelay, makePubBag, cleanPubSettings,
} from "../shared/pubBots.js";

const PACK = loadPack();
const ROOT = path.resolve(new URL("..", import.meta.url).pathname);

function seeded(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

test("pub bots: six regulars, caricature SVG files exist, plain Gav/Gavin never used", () => {
  assert.equal(PUB_REGULARS.length, 6);
  assert.deepEqual(PUB_REGULARS.map(b => b.name), ["Big Kev", "Brenda", "Dodgy Dave", "Posh Nigel", "Auntie Pat", "Sparky Sid"]);
  for (const b of PUB_REGULARS) {
    assert.ok(fs.existsSync(path.join(ROOT, "public", "avatars", b.avatar + ".svg")), b.avatar);
    assert.equal(isReservedBotName(b.name), false);
  }
  assert.equal(isReservedBotName(" Gav "), true);
  assert.equal(isReservedBotName("GAVIN"), true);
  const fake = [...PUB_REGULARS, { key: "x", name: "gavin" }];
  assert.equal(fake.filter(b => !isReservedBotName(b.name)).length, 6);
  assert.equal(safePubRoster().length, 6);
});

test("pub bots: valid answers generated for every question type in the pack", () => {
  const types = new Set();
  const rnd = seeded(7);
  for (const src of PACK.questions) {
    const q = withShuffledOptions(src, PACK.rounds.find(r => r.id === src.round) || {});
    for (const b of PUB_REGULARS) for (const d of ["easy", "regular", "brainbox"]) {
      const resp = pubBotResponse(q, b, d, rnd);
      const n = normaliseResponse(q, resp);
      assert.ok(n, src.id + " " + b.name + " " + JSON.stringify(resp));
      if (CHOICE_TYPES.includes(qType(q))) assert.ok([0, 1, 2, 3].includes(n.value));
      if (qType(q) === "put_in_order") assert.equal(n.value.length, 4);
      if (qType(q) === "closest_guess") assert.ok(n.value >= q.min && n.value <= q.max);
      types.add(qType(q));
    }
  }
  for (const t of ["mcq", "tv_picture", "odd_one_out", "wheres_ball", "closest_guess", "put_in_order"]) assert.ok(types.has(t), t);
  assert.ok(PACK.questions.some(q => String(q.art || "").startsWith("pun_bonnie_")), "Bonnie visual puns in pack");
});

test("pub bots: varied accuracy matches personalities and difficulty dial", () => {
  const rnd = seeded(42);
  const mcq = PACK.questions.filter(q => (q.type || "mcq") === "mcq");
  const rate = {};
  for (const b of PUB_REGULARS) {
    let ok = 0, n = 0;
    for (let i = 0; i < 4000; i++) {
      const q = mcq[i % mcq.length];
      if (pubBotResponse(q, b, "regular", rnd).choice === q.answer) ok++;
      n++;
    }
    rate[b.key] = ok / n;
  }
  assert.ok(rate.pub_nigel > rate.pub_kev && rate.pub_kev > rate.pub_dave, JSON.stringify(rate));
  assert.ok(rate.pub_dave < 0.55 && rate.pub_nigel > 0.68, JSON.stringify(rate));
  assert.ok(Math.max(...Object.values(rate)) - Math.min(...Object.values(rate)) > 0.2);
  const nigel = PUB_REGULARS.find(b => b.key === "pub_nigel");
  assert.ok(pubAccuracy(nigel, null, "easy") < pubAccuracy(nigel, null, "regular"));
  assert.ok(pubAccuracy(nigel, null, "brainbox") > pubAccuracy(nigel, null, "regular"));
  const brenda = PUB_REGULARS.find(b => b.key === "pub_brenda");
  assert.ok(pubAccuracy(brenda, { round: "music" }) > pubAccuracy(brenda, { round: "sport" }));
});

test("pub bots: staggered delays stay roughly 1.5s–7s and before time-up", () => {
  const rnd = seeded(3);
  const ds = [];
  for (const b of PUB_REGULARS) for (let i = 0; i < 300; i++) {
    const d = pubBotDelay(b, { round: "gk" }, 20000, rnd);
    assert.ok(d >= 1500 && d <= 7000, b.name + " " + d);
    ds.push(d);
    const short = pubBotDelay(b, { round: "gk" }, 5000, rnd);
    assert.ok(short <= 4100, "short " + short);
  }
  assert.ok(Math.max(...ds) - Math.min(...ds) > 3000);
});

test("pub bots: shuffle bag rotates through all six before repeating", () => {
  const bag = makePubBag(seeded(9));
  for (let lap = 0; lap < 4; lap++) {
    const seen = new Set();
    for (let i = 0; i < 6; i++) seen.add(bag.next().key);
    assert.equal(seen.size, 6);
  }
  assert.deepEqual(cleanPubSettings({ cap: 99, difficulty: "nope" }), { cap: 6, difficulty: "regular", banter: true });
  assert.equal(cleanPubSettings({ cap: 0 }).cap, 1);
});

// ---------- live server ----------
function client(port) {
  const ws = new WebSocket("ws://127.0.0.1:" + port + "/ws");
  const c = { ws, msgs: [], state: null };
  ws.on("message", (d) => { const m = JSON.parse(String(d)); c.msgs.push(m); if (m.t === "state") c.state = m; });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.open = new Promise((res) => ws.on("open", res));
  c.untilState = (pred, ms = 8000) => new Promise((res, rej) => {
    const iv = setInterval(() => { if (c.state && pred(c.state)) { clearInterval(iv); clearTimeout(to); res(c.state); } }, 10);
    const to = setTimeout(() => { clearInterval(iv); rej(new Error("timeout state " + JSON.stringify(c.state && { phase: c.state.phase, pub: c.state.pubCount }))); }, ms);
  });
  c.wait = (fn, ms = 5000) => new Promise((res, rej) => {
    const iv = setInterval(() => { const hit = c.msgs.find(fn); if (hit) { clearInterval(iv); clearTimeout(to); res(hit); } }, 10);
    const to = setTimeout(() => { clearInterval(iv); rej(new Error("timeout")); }, ms);
  });
  c.close = () => ws.close();
  return c;
}
const settle = (ms = 150) => new Promise(r => setTimeout(r, ms));

test("pub bots live: 1-tap fill/+1/clear, owner dials need PIN 4444 on the server, bots answer and banter", async () => {
  const { server, rooms, wss } = createQuizServer({ timeScale: 0.25 });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const tv = client(port); await tv.open;
  tv.send({ t: "host" });
  const hosted = await tv.wait(m => m.t === "hosted");
  const room = rooms.get(hosted.code);

  // guest phone cannot add bots
  const guest = client(port); await guest.open;
  guest.send({ t: "join", room: hosted.code, name: "Quizzy Lizzy" });
  await guest.wait(m => m.t === "joined");
  guest.send({ t: "pubBots", fill: true });
  await settle();
  assert.equal(room.players.size, 1);

  tv.send({ t: "pubBots", add: 1 });
  let st = await tv.untilState(s => s.pubCount === 1);
  tv.send({ t: "pubBots", fill: true });
  st = await tv.untilState(s => s.pubCount === 6);
  const pubs = st.players.filter(p => p.isPub);
  assert.equal(new Set(pubs.map(p => p.name)).size, 6);
  for (const p of pubs) { assert.ok(!isReservedBotName(p.name)); assert.ok(p.avatar.startsWith("pub_")); assert.equal(p.isHouse, true); }
  tv.send({ t: "pubBots", clear: true });
  st = await tv.untilState(s => s.pubCount === 0);
  assert.equal(st.players.length, 1);

  // owner dials: wrong PIN refused server-side, even from the host
  tv.send({ t: "pubSettings", pin: "1234", cap: 2 });
  await tv.wait(m => m.t === "pinNeeded" && m.for === "pubSettings");
  assert.equal(room.pub.cap, 6);
  tv.send({ t: "pubSettings", pin: "4444", cap: 3, difficulty: "brainbox", banter: true });
  await tv.wait(m => m.t === "pubSettingsSaved");
  assert.deepEqual(room.pub, { cap: 3, difficulty: "brainbox", banter: true });
  tv.send({ t: "pubBots", fill: true });
  st = await tv.untilState(s => s.pubCount === 3);
  tv.send({ t: "pubSettings", pin: "4444", cap: 6, difficulty: "regular" });
  await tv.wait(m => m.t === "pubSettingsSaved" && m.pub.cap === 6);
  tv.send({ t: "pubBots", fill: true });
  st = await tv.untilState(s => s.pubCount === 6);

  // play: bots answer questions
  tv.send({ t: "settings", pin: "4444", seconds: 10 });
  tv.send({ t: "start", questionCount: 10 });
  await tv.untilState(s => s.phase === "question");
  tv.send({ t: "pubBots", clear: true });
  await tv.wait(m => m.t === "pubBotsLocked");
  assert.equal(room.players.size, 7);
  const answered = await tv.untilState(s => s.phase === "question" && [...room.players.values()].filter(p => p.pubKey && p.answer).length === 6, 15000);
  assert.ok(answered);
  const rev = await tv.untilState(s => s.phase === "reveal", 15000);
  assert.equal(rev.results.filter(r => r.value !== null && rev.board.some(p => p.isPub && p.pid === r.pid)).length, 6);
  assert.ok(Array.isArray(rev.pubBanter) && rev.pubBanter.length >= 1 && rev.pubBanter.length <= 3);
  for (const b of rev.pubBanter) assert.ok(b.text && b.name && b.avatar.startsWith("pub_"));
  assert.ok(rev.board.some(p => p.isPub && p.avatar.startsWith("pub_")));

  tv.close(); guest.close();
  for (const c of wss.clients) c.terminate();
  await new Promise(r => server.close(r));
});

test("pub bots live: solo phone host can fill the room; joined guest cannot", async () => {
  const { server, rooms, wss } = createQuizServer({ timeScale: 0.25 });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const solo = client(port); await solo.open;
  solo.send({ t: "solo", name: "Phone Host" });
  const j = await solo.wait(m => m.t === "joined");
  solo.send({ t: "pubBots", fill: true });
  const st = await solo.untilState(s => s.pubCount === 6);
  assert.equal(st.playerCount, 7);
  solo.send({ t: "pubBots", clear: true });
  await solo.untilState(s => s.pubCount === 0);
  solo.close();
  void rooms; void j;
  for (const c of wss.clients) c.terminate();
  await new Promise(r => server.close(r));
});
