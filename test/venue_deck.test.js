// Neon Pub Quiz — per-venue weekly question deck checks (JS47).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import { createQuizServer } from "../server/index.js";
import { isoWeekKey, venueKey, weeklySetSeed } from "../server/venueDeck.js";

function client(port) {
  const ws = new WebSocket("ws://127.0.0.1:" + port + "/ws");
  const c = { ws, msgs: [], state: null };
  ws.on("message", (d) => { const m = JSON.parse(String(d)); c.msgs.push(m); if (m.t === "state") c.state = m; });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.open = new Promise((res) => ws.on("open", res));
  c.wait = (fn, ms = 5000) => new Promise((res, rej) => {
    const iv = setInterval(() => { const hit = c.msgs.find(fn); if (hit) { clearInterval(iv); clearTimeout(to); res(hit); } }, 10);
    const to = setTimeout(() => { clearInterval(iv); rej(new Error("timeout")); }, ms);
  });
  c.untilState = (pred, ms = 5000) => new Promise((res, rej) => {
    const iv = setInterval(() => { if (c.state && pred(c.state)) { clearInterval(iv); clearTimeout(to); res(c.state); } }, 10);
    const to = setTimeout(() => { clearInterval(iv); rej(new Error("timeout state")); }, ms);
  });
  c.close = () => ws.close();
  return c;
}
const settle = (ms = 150) => new Promise(r => setTimeout(r, ms));

const live = [];
async function boot(file) {
  const srv = createQuizServer({ timeScale: 0.02, venueDeckFile: file ?? null, championFile: null });
  await new Promise(r => srv.server.listen(0, "127.0.0.1", r));
  live.push(srv);
  return { ...srv, port: srv.server.address().port };
}

/** Host a TV room with a venue name and one phone player. */
async function room(port, venueName) {
  const tv = client(port); await tv.open;
  tv.send({ t: "host" });
  const hosted = await tv.wait(m => m.t === "hosted");
  if (venueName) {
    tv.send({ t: "setVenueName", venueName });
    await tv.wait(m => m.t === "venueSaved");
  }
  const ph = client(port); await ph.open;
  ph.send({ t: "join", room: hosted.code, name: "Player " + Math.floor(Math.random() * 1e6) });
  await ph.wait(m => m.t === "joined");
  return { tv, ph, code: hosted.code };
}

async function play(srv, r, count = 20) {
  r.tv.send({ t: "start", questionCount: count });
  const rm = srv.rooms.get(r.code);
  for (let i = 0; i < 200 && !(rm.questions && rm.questions.length && rm.gameNo > 0 && rm.phase !== "lobby"); i++) await settle(10);
  await settle(30);
  return rm.questions.map(q => q.id);
}

function closeSrv(srv) {
  for (const ws of srv.wss.clients) ws.terminate();
  srv.server.close();
}

function tmpFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "npq-deck-")), "venue_decks.json");
}

test("venue deck helpers: ISO week key, normalised venue key, seed", () => {
  assert.match(isoWeekKey(new Date(2026, 11, 26)), /^2026-W\d\d$/);
  assert.equal(venueKey("  The   RED Lion "), "the red lion");
  assert.equal(venueKey(""), "default-venue");
  assert.equal(venueKey(null), "default-venue");
  assert.equal(weeklySetSeed("2026-W52", 20), weeklySetSeed("2026-W52", 20));
  assert.notEqual(weeklySetSeed("2026-W52", 20), weeklySetSeed("2026-W52", 30));
});

test("weekly_set: two separate rooms in the same week get the exact same question IDs and order", async () => {
  const srv = await boot(tmpFile());
  try {
    const a = await room(srv.port, "The Red Lion");
    a.tv.send({ t: "settings", questionDeckMode: "weekly_set", pin: "4444" });
    const saved = await a.tv.wait(m => m.t === "settingsSaved");
    assert.equal(saved.deck.mode, "weekly_set");
    const idsA = await play(srv, a, 20);
    assert.equal(idsA.length, 20);

    const b = await room(srv.port, "the red lion"); // same venue, different room (case-insensitive)
    assert.equal((await b.tv.untilState(s => s.deck)).deck.mode, "weekly_set", "venue keeps its chosen mode in a new room");
    const idsB = await play(srv, b, 20);
    assert.deepEqual(idsB, idsA);

    // A different pub in weekly_set mode gets the same fixed weekly set too (fair across pubs).
    const c = await room(srv.port, "The Crown");
    c.tv.send({ t: "settings", questionDeckMode: "weekly_set", pin: "4444" });
    await c.tv.wait(m => m.t === "settingsSaved");
    assert.deepEqual(await play(srv, c, 20), idsA);

    // Same room, next game: still the same set.
    a.tv.send({ t: "lobby" });
    await settle(60);
    assert.deepEqual(await play(srv, a, 20), idsA);

    // 30-question weekly set is its own fixed set.
    const d = await room(srv.port, "The Red Lion");
    const ids30 = await play(srv, d, 30);
    assert.equal(ids30.length, 30);
    const e = await room(srv.port, "The Red Lion");
    assert.deepEqual(await play(srv, e, 30), ids30);
  } finally { closeSrv(srv); }
});

test("fresh_venue (default): persists across rooms for the same venue, no repeats; other venues independent; survives restart", async () => {
  const file = tmpFile();
  let srv = await boot(file);
  let first, second;
  try {
    const a = await room(srv.port, "The Red Lion");
    const s0 = await a.tv.untilState(s => s.deck);
    assert.equal(s0.deck.mode, "fresh_venue", "default mode");
    first = await play(srv, a, 20);
    assert.equal(first.length, 20);

    const b = await room(srv.port, "THE RED LION");
    second = await play(srv, b, 20);
    const overlap = second.filter(id => first.includes(id));
    assert.deepEqual(overlap, [], "game 2 at the same venue never repeats game 1");

    // Different venue: its own deck, untouched by The Red Lion.
    const c = await room(srv.port, "The Crown");
    const crown = await play(srv, c, 20);
    assert.equal(crown.length, 20);
    const disk = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(disk.venues["the red lion"].weeks[isoWeekKey()].used.length, 40);
    assert.equal(disk.venues["the crown"].weeks[isoWeekKey()].used.length, 20);
    for (const id of crown) assert.ok(disk.venues["the crown"].weeks[isoWeekKey()].used.includes(id));
  } finally { closeSrv(srv); }

  // Restart the server: the venue's used list is still on disk.
  srv = await boot(file);
  try {
    const d = await room(srv.port, "The Red Lion");
    const third = await play(srv, d, 20);
    assert.deepEqual(third.filter(id => first.includes(id) || second.includes(id)), [], "after restart still no repeats this week");
  } finally { closeSrv(srv); }
});

test("fresh_venue: wraps around cleanly once the 798-question bank is used up", async () => {
  const file = tmpFile();
  const srv = await boot(file);
  try {
    const seen = new Set();
    let wrapped = false;
    for (let g = 0; g < 28; g++) {
      const r = await room(srv.port, "Wrap Arms");
      const ids = await play(srv, r, 30);
      assert.equal(new Set(ids).size, 30, "no repeat inside one game");
      const rm = srv.rooms.get(r.code);
      if (rm.recycledLast) { wrapped = true; break; }
      for (const id of ids) { assert.ok(!seen.has(id), "repeat before wrap " + id); seen.add(id); }
    }
    assert.ok(wrapped, "deck wraps after the bank runs dry");
    assert.ok(seen.size > 798 - 30, "almost the whole bank used before wrapping: " + seen.size);
  } finally { closeSrv(srv); }
});

test("Fresh Stir behind PIN 4444 resets that venue's deck and rejects a wrong PIN", async () => {
  const file = tmpFile();
  const srv = await boot(file);
  try {
    const a = await room(srv.port, "Stir Inn");
    const first = await play(srv, a, 30);
    let disk = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(disk.venues["stir inn"].weeks[isoWeekKey()].used.length, 30);

    // Wrong PIN on a fresh socket: rejected, deck untouched.
    const b = await room(srv.port, "Stir Inn");
    b.tv.send({ t: "freshStir", pin: "1234" });
    const bad = await b.tv.wait(m => m.t === "pinNeeded" && m.for === "freshStir");
    assert.ok(bad);
    disk = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(disk.venues["stir inn"].weeks[isoWeekKey()].used.length, 30, "wrong PIN does not reset");

    // Mode change also needs the PIN.
    b.tv.send({ t: "settings", questionDeckMode: "weekly_set", pin: "0000" });
    await b.tv.wait(m => m.t === "pinNeeded" && m.for === "settings");
    assert.equal((await b.tv.untilState(s => s.deck)).deck.mode, "fresh_venue");

    b.tv.send({ t: "freshStir", pin: "4444" });
    const done = await b.tv.wait(m => m.t === "freshStirDone");
    assert.match(done.msg, /Fresh Stir/);
    assert.equal(done.stir, 1);
    disk = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(disk.venues["stir inn"].weeks[isoWeekKey()].used.length, 0, "stir clears the venue's used list");

    // Even after unlocking with the right PIN, a later wrong PIN is still rejected.
    b.tv.send({ t: "freshStir", pin: "9999" });
    await b.tv.wait(m => m.t === "pinNeeded" && m.for === "freshStir");

    // After the stir the venue may draw game 1's questions again (fresh mix) — deck starts over.
    const again = await play(srv, b, 30);
    assert.equal(again.length, 30);
    disk = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(disk.venues["stir inn"].weeks[isoWeekKey()].used.length, 30);
    assert.equal(disk.venues["stir inn"].weeks[isoWeekKey()].stir, 1);
    void first;
  } finally { closeSrv(srv); }
});

test("deck controls live in the owner panels and the lobby badge markup exists", () => {
  const tv = fs.readFileSync(new URL("../public/tv.html", import.meta.url), "utf8");
  const play = fs.readFileSync(new URL("../public/play.html", import.meta.url), "utf8");
  for (const html of [tv, play]) {
    assert.ok(html.includes("📅 This Week's Set"));
    assert.ok(html.includes("🔀 Fresh Venue Deck"));
    assert.ok(html.includes("🔀 Fresh Stir"));
    assert.ok(html.includes('data-testid="deck-badge"'));
  }
  const ownerTv = tv.slice(tv.indexOf('id="ownerBox"'));
  assert.ok(ownerTv.includes('id="hpFreshStir"'), "TV deck controls sit inside the PIN-unlocked owner box");
  const ownerPlay = play.slice(play.indexOf('id="hOwner"'));
  assert.ok(ownerPlay.includes('id="hFreshStir"'), "phone host deck controls sit inside the PIN-unlocked owner box");
});
