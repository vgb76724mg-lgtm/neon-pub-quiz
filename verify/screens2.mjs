// Neon Pub Quiz — clean verification screenshots (3 humans + house players to 30). Credit: JS47.
import { chromium } from "playwright-core";
import WebSocket from "ws";
import fs from "node:fs";
import { PNG } from "pngjs";
import jsQR from "jsqr";
const BASE = "http://localhost:8137";
const OUT = "/workspace/neon_pub_quiz_test_2026-12-24";
const errors = [];
const log = [];
const say = (...a) => { const s = a.map(x => typeof x === "string" ? x : JSON.stringify(x)).join(" "); log.push(s); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
function watch(page, name) {
  page.on("console", m => { if (m.type() === "error") errors.push(name + " console: " + m.text()); });
  page.on("pageerror", e => errors.push(name + " pageerror: " + e.message));
}
const overflow = page => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
function ctl() {
  const ws = new WebSocket(BASE.replace("http", "ws") + "/ws");
  const c = { ws, state: null };
  ws.on("message", d => { const m = JSON.parse(d); if (m.t === "state") c.state = m; });
  c.send = o => ws.send(JSON.stringify(o));
  c.open = new Promise(r => ws.on("open", r));
  c.until = (pred, ms = 20000) => new Promise((res, rej) => { const iv = setInterval(() => { if (c.state && pred(c.state)) { clearInterval(iv); res(c.state); } }, 20); setTimeout(() => { clearInterval(iv); rej(new Error("ctl timeout " + (c.state && c.state.phase))); }, ms); });
  return c;
}

const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); watch(tv, "tv");
await tv.goto(BASE + "/tv");
await tv.waitForFunction(() => window.__npq && window.__npq.state);
const code = await tv.evaluate(() => window.__npq.state.code);
say("room", code);
const phones = [];
async function phone(name, avatar) {
  const p = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
  watch(p, "phone " + name);
  await p.goto(BASE + "/play?room=" + code);
  await p.fill("#nameIn", name);
  await p.click('[data-av="' + avatar + '"]').catch(() => {});
  await p.click("#joinBtn");
  await p.waitForFunction(() => window.__npq && window.__npq.you);
  phones.push({ p, name });
  return p;
}
await phone("Quizzy Lizzy", "karen");
await phone("Dave", "old_bo");
await phone("Nana Jo", "doris");
const c = ctl(); await c.open; c.send({ t: "host", room: code });
await c.until(s => true);
c.send({ t: "settings", questionCount: 10, seconds: 20, pin: "4444" });
c.send({ t: "bots", fill: true, pin: "4444" });
await c.until(s => s.playerCount === 30);
await sleep(900);
await tv.screenshot({ path: OUT + "/01_tv_lobby_qr_30_players.png" });
say("lobby tv overflow", await overflow(tv));
say("lobby names visible", await tv.evaluate(() => [...document.querySelectorAll(".pcard .pn")].filter(n => n.getBoundingClientRect().height > 8 && n.textContent.trim()).length));
// decode QR from screenshot
{
  const png = PNG.sync.read(fs.readFileSync(OUT + "/01_tv_lobby_qr_30_players.png"));
  const q = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  say("QR decodes to", q ? q.data : "FAILED");
}

// helper: answer current question on phones
async function answerPhones(plan) {
  console.log("answer", c.state.phase, c.state.q && c.state.q.index, c.state.q && c.state.q.text, "known:", !!(c.state.q && ANSWERS[c.state.q.text]));
  const s = c.state;
  // get correct answer from server via... not exposed. Use reveal after. Instead answer by letter chosen per plan using text match? We know answers by question text.
  const text = s.q.text;
  const correctText = ANSWERS[text];
  for (const { p, name } of phones) {
    const want = plan[name];
    const idx = await p.evaluate(({ correctText, want }) => {
      const btns = [...document.querySelectorAll("#pAnswers .ans")];
      const ci = btns.findIndex(b => b.querySelector(".txt").textContent.trim() === correctText);
      if (want === "correct") return ci;
      return (ci + 1) % 4;
    }, { correctText, want });
    if (idx >= 0) await p.evaluate((i) => { const b = document.querySelector('#pAnswers .ans[data-i="' + i + '"]'); if (b && !b.disabled) b.click(); }, idx);
  }
}
const pack = JSON.parse(fs.readFileSync("/workspace/aoa_live_deploy/neon_pub_quiz/packs/classic_pub_01.json", "utf8"));
const ANSWERS = {};
for (const q of [...pack.questions, ...pack.tiebreakers]) ANSWERS[q.q] = q.options[q.answer];

await tv.click("#startBtn");
await c.until(s => s.phase === "question");
await sleep(700);
await tv.screenshot({ path: OUT + "/02_tv_mid_question.png" });
await phones[0].p.screenshot({ path: OUT + "/03_phone_mid_question.png" });
say("phone q overflow", await overflow(phones[0].p));
say("speaker", await phones[0].p.evaluate(() => { const r = document.getElementById("spk").getBoundingClientRect(); const g = document.getElementById("gear").getBoundingClientRect(); return { spk: [r.x, r.y, r.width, r.height], gearRight: g.right, vw: innerWidth, vh: innerHeight }; }));

// play the game: Lizzy mostly correct, Dave mixed, Nana fewer
for (let qi = 0; qi < 10; qi++) {
  await c.until(s => s.phase === "question" && s.q.index === qi);
  await answerPhones({ "Quizzy Lizzy": "correct", "Dave": qi % 3 === 0 ? "wrong" : "correct", "Nana Jo": qi % 2 ? "correct" : "wrong" });
  if (qi === 0) { await sleep(300); await phones[0].p.screenshot({ path: OUT + "/03b_phone_locked_in.png" }); }
  await c.until(s => (s.phase === "reveal" && s.q.index === qi) || s.phase === "finished" || s.phase.startsWith("tiebreak") || (s.phase === "question" && s.q.index > qi), 30000);
  if (c.state.phase !== "reveal") { console.log("left reveal at", qi, c.state.phase); break; }
  if (qi === 0) { await sleep(300); await phones[0].p.screenshot({ path: OUT + "/03c_phone_reveal_rank.png" }); await tv.screenshot({ path: OUT + "/02b_tv_reveal.png" }); }
  c.send({ t: "skip" });
  await sleep(100);
}
await c.until(s => s.phase === "finished" || s.phase === "tiebreak", 20000);
say("after last question", c.state.phase, c.state.board && c.state.board.slice(0, 4).map(b => b.name + ":" + b.score));

// If finished already, trigger test tie-breaker for the screenshot, then resolve it.
if (c.state.phase === "finished") {
  await sleep(800);
  await tv.screenshot({ path: OUT + "/05_tv_winner.png" });
  await phones[0].p.screenshot({ path: OUT + "/05_phone_winner.png" });
}
// tie-breaker screenshot with humans: go lobby, clear house, test tie
c.send({ t: "lobby" });
await c.until(s => s.phase === "lobby");
c.send({ t: "bots", clear: true, pin: "4444" });
await c.until(s => s.playerCount === 3);
c.send({ t: "testTie", pin: "4444" });
await c.until(s => s.phase === "tiebreak");
await sleep(500);
await tv.screenshot({ path: OUT + "/04_tv_tiebreak.png" });
await phones[0].p.screenshot({ path: OUT + "/04_phone_tiebreak_buzz.png" });
say("tie contenders", c.state.tie.contenders.map(x => x.name));
say("buzz visible", await phones[0].p.evaluate(() => { const b = document.getElementById("buzzBtn"); const r = b.getBoundingClientRect(); return { hidden: b.classList.contains("hidden"), w: r.width, h: r.height, bottom: r.bottom, vh: innerHeight }; }));
// Lizzy buzzes and answers correctly
await phones[0].p.evaluate(() => document.getElementById("buzzBtn").click());
await c.until(s => s.tie && s.tie.buzzedPid);
await sleep(300);
await phones[0].p.screenshot({ path: OUT + "/04c_phone_tiebreak_answer.png" });
await tv.screenshot({ path: OUT + "/04d_tv_tiebreak_buzzed.png" });
{
  const text = c.state.q.text;
  const correctText = ANSWERS[text];
  const idx = await phones[0].p.evaluate((ct) => [...document.querySelectorAll("#tAnswers .ans")].findIndex(b => b.querySelector(".txt").textContent.trim() === ct), correctText);
  await phones[0].p.evaluate((i) => document.querySelector('#tAnswers .ans[data-i="' + i + '"]').click(), idx);
}
await c.until(s => s.phase === "tiebreakReveal");
c.send({ t: "skip" });
await c.until(s => s.phase === "finished");
await sleep(1500);
await tv.screenshot({ path: OUT + "/06_tv_winner_after_tiebreak.png" });
await phones[1].p.screenshot({ path: OUT + "/06_phone_winner_dave.png" });
say("winner", c.state.winner.name, c.state.winner.score, "byTie", c.state.winner.byTiebreak);
say("dave view rank text", await phones[1].p.evaluate(() => document.getElementById("wMine").textContent));

// host panel screenshot
await tv.click("#hostBtn");
await tv.fill("#pinIn", "4444");
await tv.click("#pinGo");
await sleep(400);
await tv.screenshot({ path: OUT + "/07_tv_host_owner_controls.png" });
say("host panel has reset", await tv.evaluate(() => !!document.getElementById("hpResetAsked") && !document.getElementById("ownerBox").classList.contains("hidden")));

// asked-question tracking across games via host localStorage
say("tv localStorage used", await tv.evaluate(() => localStorage.getItem("npq.usedQuestionIds")));

for (const [n, p] of [["tv", tv], ["phone", phones[0].p]]) say(n, "overflow", await overflow(p));
say("ERRORS", errors.length ? errors : "none");
fs.writeFileSync(OUT + "/screen_check.json", JSON.stringify({ log, errors }, null, 2));
await browser.close();
c.ws.close();
process.exit(0);
