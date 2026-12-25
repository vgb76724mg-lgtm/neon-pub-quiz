// Neon Pub Quiz — real-photo Where's the Ball? verification screenshots. Credit: JS47.
import { chromium } from "playwright-core";
import WebSocket from "ws";
import fs from "node:fs";
import { createQuizServer } from "../server/index.js";

const OUT = process.argv[2] || "/workspace/neon_pub_quiz_real_ball_2026-12-25";
const BASE_ARG = process.argv[3] || null; // live URL for smoke test
fs.mkdirSync(OUT, { recursive: true });
let server = null, BASE = BASE_ARG;
if (!BASE) {
  ({ server } = createQuizServer());
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  BASE = "http://127.0.0.1:" + server.address().port;
}
const errors = [], report = {};
const say = (...a) => console.log(...a.map(x => typeof x === "string" ? x : JSON.stringify(x)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
function watch(page, name) {
  page.on("console", m => { if (m.type() === "error") errors.push(name + " console: " + m.text()); });
  page.on("pageerror", e => errors.push(name + " pageerror: " + e.message));
  page.on("response", r => { if (r.status() >= 400) errors.push(name + " HTTP " + r.status() + " " + r.url()); });
}
const overflow = page => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
try {
  for (const p of ["/", "/tv", "/play"]) { const r = await fetch(BASE + p); say("HTTP", p, r.status); report["http" + p] = r.status; }
  const info = await (await fetch(BASE + "/api/info")).json(); say("info", info); report.credit = info.credit;
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); watch(tv, "tv");
  await tv.goto(BASE + "/tv");
  await tv.waitForFunction(() => window.__npq && window.__npq.state);
  const code = await tv.evaluate(() => window.__npq.state.code);
  const room = () => server ? server.__quizRooms.get(code) : null;

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage(); watch(phone, "phone");
  await phone.goto(BASE + "/play?room=" + code);
  await sleep(800);
  // owner-name lock check
  await phone.fill("#nameIn", "Gavin");
  await phone.click("#joinBtn");
  await sleep(900);
  report.gavinLock = await phone.evaluate(() => ({ joined: !!(window.__npq && window.__npq.you), text: document.body.innerText.includes("reserved for the owner") }));
  say("Gavin lock", report.gavinLock);
  await phone.fill("#nameIn", "Quizzy Lizzy");
  await phone.click('[data-av="karen"]').catch(() => {});
  await phone.click("#joinBtn");
  await phone.waitForFunction(() => window.__npq && window.__npq.you, null, { timeout: 8000 });
  say("phone joined as", await phone.evaluate(() => window.__npq.you.name));

  const ctl = (() => { const ws = new WebSocket(BASE.replace("http", "ws") + "/ws"); const c = { ws, state: null }; ws.on("message", d => { const m = JSON.parse(d); if (m.t === "state") c.state = m; }); c.send = o => ws.send(JSON.stringify(o)); c.open = new Promise(r => ws.on("open", r)); return c; })();
  await ctl.open; ctl.send({ t: "host", room: code });
  await sleep(400);
  ctl.send({ t: "settings", questionCount: 30, seconds: 30, revealSeconds: 12, pin: "4444" });
  ctl.send({ t: "bots", fill: true, pin: "4444" });
  await sleep(600);
  ctl.send({ t: "start" });

  let wbShot = false, phoneShot = false, revealShot = false;
  const wbScenes = new Set();
  for (let guard = 0; guard < 40 && !(wbShot && phoneShot && revealShot); guard++) {
    await tv.waitForFunction(() => ["question", "finished"].includes(window.__npq.state.phase) || window.__npq.state.phase.startsWith("tiebreak"), null, { timeout: 30000 });
    const st = await tv.evaluate(() => window.__npq.state);
    if (st.phase !== "question") { say("ended at", st.phase); break; }
    const qi = st.q.index, type = st.q.type;
    await phone.waitForFunction(i => window.__npq.state.phase === "question" && window.__npq.state.q.index === i, qi, { timeout: 15000 });
    await sleep(900);
    const cat = await tv.evaluate(() => { const el = document.getElementById("question"); return { cat: el && el.dataset.category, accent: el && getComputedStyle(el).getPropertyValue("--cat-accent").trim(), round: document.getElementById("qRound") && document.getElementById("qRound").innerText }; });
    say("q", qi, type, st.q.guessImg || "", cat);
    if (type === "wheres_ball") {
      wbScenes.add(st.q.guessImg);
      const imgOk = await tv.evaluate(async () => { const im = document.querySelector("#question img.shot, .scenebox img, img.shot"); if (!im) return null; const r = im.getBoundingClientRect(); return { src: im.getAttribute("src"), w: Math.round(r.width), h: Math.round(r.height), loaded: im.complete && im.naturalWidth > 0, nat: im.naturalWidth + "x" + im.naturalHeight }; });
      say("tv photo", imgOk);
      if (!wbShot) {
        await tv.screenshot({ path: OUT + "/01_tv_wheres_ball.png" }); wbShot = true;
        report.tvPhoto = imgOk; report.tvCat = cat; report.tvOverflow = await overflow(tv);
      }
      const box = await phone.locator("#ballStage").boundingBox().catch(() => null);
      if (box) { await phone.touchscreen.tap(box.x + box.width * 0.45, box.y + box.height * 0.3); await sleep(500); }
      if (!phoneShot) { await phone.screenshot({ path: OUT + "/02_phone_play.png" }); phoneShot = true; report.phoneOverflow = await overflow(phone); report.phoneStage = box && { w: Math.round(box.width), h: Math.round(box.height) }; }
      await phone.click("#lockBtn").catch(() => {});
    } else if (!phoneShot && guard > 0) {
      // fallback phone shot on any question
    }
    for (let k = 0; k < 60; k++) { const s2 = await tv.evaluate(() => window.__npq.state); if (s2.phase !== "question" || (s2.q && s2.q.responded >= s2.playerCount - 1)) break; await sleep(400); }
    ctl.send({ t: "skip" });
    await tv.waitForFunction(i => window.__npq.state.phase !== "question" || window.__npq.state.q.index !== i, qi, { timeout: 20000 });
    await sleep(1200);
    const rv = await tv.evaluate(() => window.__npq.state);
    if (type === "wheres_ball" && rv.phase === "reveal" && !revealShot) {
      await tv.screenshot({ path: OUT + "/03_tv_reveal_or_categories.png" }); revealShot = true;
      report.reveal = { revealImg: rv.q.revealImg, ball: rv.q.ball, pins: rv.q.pins && rv.q.pins.length, cat: await tv.evaluate(() => document.getElementById("question").dataset.category) };
      report.revealOverflow = await overflow(tv);
      say("reveal", report.reveal);
    }
    if (rv.phase === "reveal") ctl.send({ t: "skip" });
    await sleep(300);
  }
  // scan page text for forbidden credits
  report.forbidden = await tv.evaluate(() => /Gavin Turner|gav1n444/i.test(document.documentElement.outerHTML)) || await phone.evaluate(() => /Gavin Turner|gav1n444/i.test(document.documentElement.outerHTML));
  report.js47 = await tv.evaluate(() => document.body.innerText.includes("JS47"));
  report.shots = { wbShot, phoneShot, revealShot };
  ctl.ws.close();
} catch (e) {
  say("SCRIPT ERROR", e.stack);
} finally {
  say("REPORT", report);
  say("errors:", errors.length, errors);
  await browser.close();
  if (server) {
    for (const ws of server.__wss.clients) ws.terminate();
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
  }
}
