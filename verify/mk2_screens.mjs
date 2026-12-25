// Neon Pub Quiz Mk 2 — one clean verification pass. Credit: JS47.
import { chromium } from "playwright-core";
import WebSocket from "ws";
import fs from "node:fs";
import { createQuizServer } from "../server/index.js";

const OUT = "/workspace/neon_pub_quiz_mk2_test_2026-12-24";
fs.mkdirSync(OUT, { recursive: true });
const { server } = createQuizServer();
await new Promise(r => server.listen(0, "127.0.0.1", r));
const BASE = "http://127.0.0.1:" + server.address().port;
const errors = [];
const say = (...a) => console.log(...a.map(x => typeof x === "string" ? x : JSON.stringify(x)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
function watch(page, name) {
  page.on("console", m => { if (m.type() === "error") errors.push(name + " console: " + m.text()); });
  page.on("pageerror", e => errors.push(name + " pageerror: " + e.message));
}
const overflow = page => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight }));

try {
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); watch(tv, "tv");
  await tv.goto(BASE + "/tv");
  await tv.waitForFunction(() => window.__npq && window.__npq.state);
  const code = await tv.evaluate(() => window.__npq.state.code);
  const room = () => server.__quizRooms.get(code);

  // brand-new phone: profile gate
  const fresh = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage(); watch(fresh, "fresh phone");
  await fresh.goto(BASE + "/play?room=" + code);
  await sleep(1200);
  const gateVisible = await fresh.evaluate(() => !document.getElementById("join").classList.contains("hidden"));
  say("new phone sees profile gate:", gateVisible, await fresh.evaluate(() => document.querySelector("#join h1").textContent));
  await fresh.screenshot({ path: OUT + "/05_phone_profile_gate.png" });
  await fresh.fill("#nameIn", "Quizzy Lizzy");
  await fresh.click('[data-av="karen"]').catch(() => {});
  await fresh.click("#joinBtn");
  await fresh.waitForFunction(() => window.__npq && window.__npq.you);
  say("new phone joined as", await fresh.evaluate(() => window.__npq.you.name));

  // returning phone with saved profile: instant pickup
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const ret = await ctx2.newPage(); watch(ret, "returning phone");
  await ret.goto(BASE + "/play");
  await ret.evaluate(() => localStorage.setItem("npq.profile.v1", JSON.stringify({ name: "Dave", avatar: "old_bo" })));
  await ret.goto(BASE + "/play?room=" + code);
  await ret.waitForFunction(() => window.__npq && window.__npq.you, null, { timeout: 8000 });
  say("returning phone auto-picked up as", await ret.evaluate(() => window.__npq.you.name), "gate hidden:", await ret.evaluate(() => document.getElementById("join").classList.contains("hidden")), "switch link:", await ret.evaluate(() => !!document.getElementById("switchBtn")));

  // wallet-only phone
  const wal = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage(); watch(wal, "wallet phone");
  await wal.goto(BASE + "/play");
  await wal.evaluate(() => localStorage.setItem("aoa_wallet_profile_v1", JSON.stringify({ playerName: "Nana Jo" })));
  await wal.goto(BASE + "/play?room=" + code);
  await wal.waitForFunction(() => window.__npq && window.__npq.you, null, { timeout: 8000 }).catch(() => {});
  say("wallet phone auto-picked up as", await wal.evaluate(() => window.__npq.you && window.__npq.you.name));

  const phone = fresh;
  const ctl = (() => { const ws = new WebSocket(BASE.replace("http", "ws") + "/ws"); const c = { ws, state: null }; ws.on("message", d => { const m = JSON.parse(d); if (m.t === "state") c.state = m; }); c.send = o => ws.send(JSON.stringify(o)); c.open = new Promise(r => ws.on("open", r)); return c; })();
  await ctl.open; ctl.send({ t: "host", room: code });
  await sleep(300);
  ctl.send({ t: "settings", questionCount: 30, seconds: 30, revealSeconds: 12, pin: "4444" });
  ctl.send({ t: "bots", fill: true, pin: "4444" });
  await sleep(400);
  say("players", room().players.size);
  ctl.send({ t: "start" });

  const done = new Set();
  const want = ["tv_picture", "wheres_ball", "closest_guess", "put_in_order", "odd_one_out", "mcq"];
  for (let guard = 0; guard < 40 && want.some(t => !done.has(t)); guard++) {
    await tv.waitForFunction(() => window.__npq.state.phase === "question" || window.__npq.state.phase === "finished" || window.__npq.state.phase.startsWith("tiebreak"), null, { timeout: 20000 });
    const st = await tv.evaluate(() => window.__npq.state);
    if (st.phase !== "question") { say("ended at", st.phase); break; }
    const qi = st.q.index; const type = st.q.type;
    const Q = room().questions[qi];
    await phone.waitForFunction(i => window.__npq.state.phase === "question" && window.__npq.state.q.index === i, qi);
    await sleep(500);
    if (!done.has(type)) {
      if (type === "tv_picture") {
        await tv.screenshot({ path: OUT + "/01_tv_picture_clue.png" });
        await phone.screenshot({ path: OUT + "/01b_phone_eyes_on_tv.png" });
        say("tv_picture art on phone?", await phone.evaluate(() => !!document.querySelector("#pq .artsvg")), "eyes text:", await phone.evaluate(() => document.getElementById("eyesTv").innerText.replace(/\n/g, " | ")));
      } else if (type === "wheres_ball") {
        const box = await phone.locator("#ballStage").boundingBox();
        await phone.touchscreen.tap(box.x + box.width * 0.35, box.y + box.height * 0.55);
        await sleep(300);
        await phone.touchscreen.tap(box.x + box.width * (Q.ball.x + 4) / 100, box.y + box.height * (Q.ball.y + 5) / 100);
        await sleep(400);
        say("pin after re-tap", await phone.evaluate(() => JSON.stringify(window.__npq.you.response)), "locked", await phone.evaluate(() => window.__npq.you.locked));
        await phone.screenshot({ path: OUT + "/02_phone_wheres_ball.png" });
        await phone.click("#lockBtn");
      } else if (type === "closest_guess") {
        await phone.click("#guessPlus"); await phone.click("#guessPlus");
        await sleep(300);
        await phone.screenshot({ path: OUT + "/03_phone_closest_guess.png" });
      } else if (type === "put_in_order") {
        const cards = phone.locator("#orderCards .ocard");
        await cards.nth(2).click(); await cards.nth(0).click(); await cards.nth(3).click();
        await sleep(300);
        await phone.screenshot({ path: OUT + "/04_phone_put_in_order.png" });
      } else if (type === "odd_one_out") {
        await phone.screenshot({ path: OUT + "/05_phone_odd_one_out.png" });
        await tv.screenshot({ path: OUT + "/05b_tv_odd_one_out.png" });
      } else if (type === "mcq") {
        await tv.screenshot({ path: OUT + "/06_tv_mcq.png" });
      }
      if (type !== "wheres_ball") done.add(type + "_shot");
      say("shot", type, "phone overflow", await overflow(phone), "tv overflow", await overflow(tv));
    }
    // let bots answer, then reveal
    if (type === "wheres_ball") { for (let k = 0; k < 60; k++) { const rr = room(); if (rr.phase !== "question" || [...rr.players.values()].filter(p => p.answer && p.answer.q === rr.qIndex).length >= rr.players.size - 1) break; await sleep(500); } } else await sleep(2500);
    if (room().phase === "question") ctl.send({ t: "skip" });
    await tv.waitForFunction(i => window.__npq.state.phase !== "question" || window.__npq.state.q.index !== i, qi, { timeout: 20000 });
    await sleep(700);
    const rv = await tv.evaluate(() => window.__npq.state);
    if (!done.has(type) && rv.phase === "reveal") {
      if (type === "wheres_ball") {
        await tv.screenshot({ path: OUT + "/02b_tv_wheres_ball_reveal.png" });
        say("pins on TV reveal", rv.q.pins && rv.q.pins.length, "ball", rv.q.ball, "phone result", await phone.evaluate(() => JSON.stringify(window.__npq.you.last)));
        done.add(type);
      } else if (type === "mcq" || type === "tv_picture") {
        await tv.screenshot({ path: OUT + (type === "mcq" ? "/06b_tv_mcq_reveal_correct_badge.png" : "/01c_tv_picture_reveal.png") });
        done.add(type);
      } else if (type === "odd_one_out") {
        await tv.screenshot({ path: OUT + "/05c_tv_odd_one_out_reveal.png" });
        done.add(type);
      } else done.add(type);
      say("reveal", type, "tv overflow", await overflow(tv));
    }
    if (room().phase === "reveal") ctl.send({ t: "skip" });
    await sleep(300);
  }
  say("done types", [...done]);
} catch (e) {
  say("SCRIPT ERROR", e.stack);
} finally {
  say("errors:", errors.length, errors);
  await browser.close();
  for (const ws of server.__wss.clients) ws.terminate();
  server.closeAllConnections?.();
  await new Promise(r => server.close(r));
  say("server stopped");
}
