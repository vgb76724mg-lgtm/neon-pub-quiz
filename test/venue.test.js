
// Neon Pub Quiz — Pub / Venue Name checks. Credit: JS47.
import test from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { createQuizServer, cleanVenueName, VENUE_NAME_MAX } from "../server/index.js";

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
    const to = setTimeout(() => { clearInterval(iv); rej(new Error("timeout state " + JSON.stringify(c.state && c.state.venueName))); }, ms);
  });
  c.close = () => ws.close();
  return c;
}
async function boot() {
  const { server } = createQuizServer({ timeScale: 0.02 });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  return { server, port: server.address().port };
}
const settle = (ms = 120) => new Promise(r => setTimeout(r, ms));

test("venue name: sanitising trims, collapses spaces, strips control chars", () => {
  assert.equal(VENUE_NAME_MAX, 36);
  assert.equal(cleanVenueName("  The   Red \n\t Lion  "), "The Red Lion");
  assert.equal(cleanVenueName("The\u0000Red\u0007Lion\u200b"), "The Red Lion");
  assert.equal(cleanVenueName("The\u2028Crown   &   Anchor"), "The Crown & Anchor");
  assert.equal(cleanVenueName(""), "");
  assert.equal(cleanVenueName("   "), "");
  assert.equal(cleanVenueName(null), "");
  assert.equal(cleanVenueName(undefined), "");
  assert.equal(cleanVenueName({ evil: true }), "");
  // Plain text is kept as typed (rendered with textContent on screen, never innerHTML)
  assert.equal(cleanVenueName("<b>The Crown</b>"), "<b>The Crown</b>");
  assert.equal(cleanVenueName("The King's Head"), "The King's Head");
});

test("venue name: capped at 36 characters", () => {
  const long = "The Very Long Public House Name Of Somewhere In England";
  const out = cleanVenueName(long);
  assert.equal(Array.from(out).length <= 36, true);
  assert.equal(out, long.slice(0, 36).trim());
  assert.equal(cleanVenueName("a".repeat(36)), "a".repeat(36));
  assert.equal(cleanVenueName("a".repeat(37)), "a".repeat(36));
  assert.equal(cleanVenueName("🍺".repeat(40)), "🍺".repeat(36), "emoji counted as whole characters");
});

test("venue name: TV host sets it without the Owner PIN, TV + phones get it, clearing reverts", async () => {
  const { server, port } = await boot();
  try {
    const tv = client(port); await tv.open;
    tv.send({ t: "host" });
    const hosted = await tv.wait(m => m.t === "hosted");
    const s0 = await tv.untilState(() => true);
    assert.equal(s0.venueName, "", "default venueName is empty");

    const phone = client(port); await phone.open;
    phone.send({ t: "join", room: hosted.code, name: "Landlord Larry" });
    const p0 = await phone.untilState(() => true);
    assert.equal(p0.venueName, "");

    // No PIN sent at all
    tv.send({ t: "tv:setVenueName", code: hosted.code, venueName: "   The    Red \n Lion " });
    const saved = await tv.wait(m => m.t === "venueSaved");
    assert.equal(saved.venueName, "The Red Lion");
    assert.equal((await tv.untilState(s => s.venueName === "The Red Lion")).venueName, "The Red Lion");
    assert.equal((await phone.untilState(s => s.venueName === "The Red Lion")).venueName, "The Red Lion");
    assert.equal(tv.msgs.some(m => m.t === "pinNeeded"), false, "no PIN prompt");

    // Late joiner sees it straight away
    const late = client(port); await late.open;
    late.send({ t: "join", room: hosted.code, name: "Late Liz" });
    assert.equal((await late.untilState(() => true)).venueName, "The Red Lion");

    // 36-char cap through the socket, alias handler name
    tv.send({ t: "host:setVenueName", code: hosted.code, venueName: "The Very Long Public House Name Of Somewhere In England" });
    const capped = await phone.untilState(s => s.venueName.startsWith("The Very Long"));
    assert.equal(capped.venueName.length <= 36, true);

    // A player phone cannot change the pub name
    phone.send({ t: "setVenueName", venueName: "Hijacked Arms" });
    const err = await phone.wait(m => m.t === "error" && m.code === "not_host");
    assert.ok(err);
    await settle();
    assert.equal(tv.state.venueName, capped.venueName);

    // Wrong room code is refused
    tv.send({ t: "setVenueName", code: "ZZZZ", venueName: "Other Pub" });
    await tv.wait(m => m.t === "error" && m.code === "wrong_room");
    await settle();
    assert.equal(tv.state.venueName, capped.venueName);

    // TV reconnect / reload re-hosts the same room and still sees the name
    const tv2 = client(port); await tv2.open;
    tv2.send({ t: "host", room: hosted.code });
    assert.equal((await tv2.untilState(() => true)).venueName, capped.venueName);

    // Clear
    tv.send({ t: "setVenueName", code: hosted.code, venueName: "" });
    assert.equal((await tv.untilState(s => s.venueName === "")).venueName, "");
    assert.equal((await phone.untilState(s => s.venueName === "")).venueName, "");
    assert.equal((await late.untilState(s => s.venueName === "")).venueName, "");
    for (const c of [tv, tv2, phone, late]) c.close();
  } finally { server.close(); }
});
