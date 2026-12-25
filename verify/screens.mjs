// Neon Pub Quiz — player-perspective screenshots. Credit: JS47.
import { chromium } from "playwright-core";
import WebSocket from "ws";
import fs from "node:fs";
const BASE = process.env.BASE || "http://localhost:8137";
const OUT = "/workspace/neon_pub_quiz_test_2026-12-24";
fs.mkdirSync(OUT, { recursive: true });
const errors = [];
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });

function watch(page, name) {
  page.on("console", m => { if (m.type() === "error") errors.push(name + " console: " + m.text()); });
  page.on("pageerror", e => errors.push(name + " pageerror: " + e.message));
}
async function overflow(page) {
  return page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bw: document.body.scrollWidth }));
}
function hostCtl() {
  const ws = new WebSocket(BASE.replace("http", "ws") + "/ws");
  const c = { ws, state: null, code: null };
  ws.on("message", d => { const m = JSON.parse(d); if (m.t === "hosted") c.code = m.code; if (m.t === "state") c.state = m; });
  c.send = o => ws.send(JSON.stringify(o));
  c.open = new Promise(r => ws.on("open", r));
  c.until = (pred, ms = 15000) => new Promise((res, rej) => { const iv = setInterval(() => { if (c.state && pred(c.state)) { clearInterval(iv); res(c.state); } }, 20); setTimeout(() => { clearInterval(iv); rej(new Error("ctl timeout " + (c.state && c.state.phase))); }, ms); });
  return c;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const tv = await tvCtx.newPage(); watch(tv, "tv");
await tv.goto(BASE + "/tv");
await tv.waitForFunction(() => window.__npq && window.__npq.state);
const code = await tv.evaluate(() => window.__npq.state.code);
console.log("room", code);

// phones
const phones = [];
async function phone(name, avatar) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage(); watch(p, "phone " + name);
  await p.goto(BASE + "/play?room=" + code);
  await p.fill("#nameIn", name);
  if (avatar) await p.click('[data-av="' + avatar + '"]').catch(() => {});
  await p.click("#joinBtn");
  await p.waitForFunction(() => window.__npq && window.__npq.you);
  phones.push(p);
  return p;
}
const names = ["Quizzy Lizzy", "Dave", "Nana Jo"];
const p1 = await phone(names[0], "karen");
const p2 = await phone(names[1], "old_bo");
const p3 = await phone(names[2], "🐸");

const ctl = hostCtl(); await ctl.open; ctl.send({ t: "host", room: code });
await ctl.until(s => true);
ctl.send({ t: "bots", fill: true, pin: "4444" });
await ctl.until(s => s.playerCount === 30);
await sleep(800);
await tv.screenshot({ path: OUT + "/01_tv_lobby_qr_30_players.png" });
console.log("lobby overflow tv", await overflow(tv));
const qrOk = await tv.evaluate(() => { const i = document.getElementById("qr"); const r = i.getBoundingClientRect(); return { w: r.width, h: r.height, complete: i.complete && i.naturalWidth > 0, src: i.src }; });
console.log("qr", qrOk);

// start 10 questions
ctl.send({ t: "settings", questionCount: 10, seconds: 20, pin: "4444" });
await tv.click("#startBtn");
await ctl.until(s => s.phase === "question");
await sleep(600);
await tv.screenshot({ path: OUT + "/02_tv_mid_question.png" });
await p1.screenshot({ path: OUT + "/03_phone_mid_question.png" });
console.log("phone q overflow", await overflow(p1));
const spk = await p1.evaluate(() => { const r = document.getElementById("spk").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, vw: innerWidth }; });
console.log("speaker", spk);
// phone answers one
await p1.click('.ans[data-i="0"]').catch(() => {});
await sleep(300);
await p1.screenshot({ path: OUT + "/03b_phone_locked_in.png" });

// tie-breaker via host test button
ctl.send({ t: "testTie", pin: "4444" });
await ctl.until(s => s.phase === "tiebreak");
await sleep(500);
await tv.screenshot({ path: OUT + "/04_tv_tiebreak.png" });
const contenders = ctl.state.tie.contenders.map(c => c.name);
console.log("contenders", contenders);
let buzzPhone = null;
for (const p of phones) { const n = await p.evaluate(() => window.__npq.you && window.__npq.you.name); if (contenders.includes(n)) { buzzPhone = p; break; } }
if (!buzzPhone) {
  // contenders are house players; still capture a watching phone
  buzzPhone = p1;
  await p1.screenshot({ path: OUT + "/04_phone_tiebreak_watcher.png" });
} else {
  await buzzPhone.screenshot({ path: OUT + "/04_phone_tiebreak_buzz.png" });
}
// If no human contender, add? We'll force by checking. If watcher, screenshot anyway as tie screen.
if (!contenders.some(n => names.includes(n))) {
  console.log("no human contender; phone shows watcher view");
}

// Drive to winner: skip through
async function finishGame() {
  for (let i = 0; i < 80; i++) {
    const s = ctl.state;
    if (s.phase === "finished") return;
    if (s.phase === "tiebreak" && !s.tie.buzzedPid) {
      // let house buzz or wait
      await sleep(200);
      continue;
    }
    if (s.phase === "question" || s.phase === "reveal" || s.phase === "tiebreakReveal") ctl.send({ t: "skip" });
    await sleep(150);
  }
}
// If tiebreak is running with house players, wait for resolution then continue? test tie ends the game.
await finishGame();
await ctl.until(s => s.phase === "finished", 30000);
await sleep(1200);
await tv.screenshot({ path: OUT + "/05_tv_winner.png" });
await p1.screenshot({ path: OUT + "/05_phone_winner.png" });
console.log("winner", ctl.state.winner && ctl.state.winner.name, "byTie", ctl.state.winner && ctl.state.winner.byTiebreak);
console.log("phone winner overflow", await overflow(p1));

// second game: human tie-break buzzer screen. Back to lobby, clear house, keep 3 humans, force tie after making them level? 
ctl.send({ t: "lobby" });
await ctl.until(s => s.phase === "lobby");
ctl.send({ t: "bots", clear: true, pin: "4444" });
await ctl.until(s => s.houseCount === 0);
ctl.send({ t: "testTie", pin: "4444" });
await ctl.until(s => s.phase === "tiebreak");
await sleep(400);
// find eligible phone
let bp = null;
for (const p of phones) { const el = await p.evaluate(() => window.__npq.you && window.__npq.you.tieEligible); if (el) { bp = p; break; } }
if (bp) await bp.screenshot({ path: OUT + "/04_phone_tiebreak_buzz.png" });
await tv.screenshot({ path: OUT + "/04b_tv_tiebreak_humans.png" });
console.log("human buzz screen", !!bp, "contenders", ctl.state.tie.contenders.map(c => c.name));

// overflow checks
for (const [n, p] of [["tv", tv], ["p1", p1]]) console.log(n, await overflow(p));
console.log("ERRORS", errors.length ? errors : "none");
fs.writeFileSync(OUT + "/screen_errors.json", JSON.stringify({ errors, code }, null, 2));
await browser.close();
ctl.ws.close();
process.exit(0);
