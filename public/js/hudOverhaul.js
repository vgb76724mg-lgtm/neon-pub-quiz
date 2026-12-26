// Neon Pub Quiz — futuristic holographic HUD overhaul (26 Dec 2026, JS47).
// Stage Lighting dimmer, category-reactive neon, reactor-ring laser countdown, WANTED: PUB CHAMPION board.
import { avatarHTML, esc } from "./common.js";

const PRESETS = { off: 0, dim: 0.35, normal: 0.7, full: 1 };
const PRESET_LABEL = { off: "OFF", dim: "DIM", normal: "NORMAL", full: "FULL ON", custom: "CUSTOM" };
const ORDER = ["off", "dim", "normal", "full"];
const LKEY = "npq.stageLights.local";

export const CHARGES = [
  "FASTEST FINGER IN THE ROOM",
  "SUSPECTED OF GOOGLING UNDER THE TABLE",
  "ROBBERY IN THE MUSIC ROUND",
  "TOO JAMMY FOR THEIR OWN GOOD",
  "ARMED WITH USELESS TRIVIA",
  "KNOWN TO SHOUT THE ANSWER FIRST",
];

// Category-reactive palettes: [primary, secondary, accent]
const PALETTES = {
  lobby:   ["#2df3ff", "#ff3fd1", "#ffc23d"],
  music:   ["#ff3fd1", "#2df3ff", "#ff8af0"],
  film:    ["#ffc23d", "#9b6bff", "#ffe08a"],
  sport:   ["#2dff9a", "#2df3ff", "#b6ff5a"],
  science: ["#2dc8ff", "#3d6bff", "#9ff9ff"],
  pub:     ["#ffb020", "#ffc23d", "#ff8a3d"],
  history: ["#d8a25a", "#2df3ff", "#ffc23d"],
  gk:      ["#2df3ff", "#ff3fd1", "#ffc23d"],
  local:   ["#ffc23d", "#2dff9a", "#ffe08a"],
  tie:     ["#ff5a6e", "#ffc23d", "#2df3ff"],
};
const LOCAL_IDS = new Set(["dalton", "town", "wentworth", "legends"]);

export function categoryKey(st) {
  if (!st) return "lobby";
  if (String(st.phase).startsWith("tiebreak")) return "tie";
  if (!(st.phase === "question" || st.phase === "reveal") || !st.q) return "lobby";
  const id = String(st.q.round || "");
  const txt = (String(st.q.roundName || "") + " " + String(st.q.topic || "")).toLowerCase();
  if (LOCAL_IDS.has(id) || /rotherham|yorkshire|dalton|wentworth|thrybergh/.test(txt)) return "local";
  if (PALETTES[id]) return id;
  if (/music|jukebox|song/.test(txt)) return "music";
  if (/film|telly|tv/.test(txt)) return "film";
  if (/sport/.test(txt)) return "sport";
  if (/science|nature/.test(txt)) return "science";
  if (/pub|food|drink|grub/.test(txt)) return "pub";
  if (/history|royal/.test(txt)) return "history";
  return "gk";
}

function presetFor(intensity) {
  const k = Object.keys(PRESETS).find(p => Math.abs(PRESETS[p] - intensity) < 0.001);
  return k || "custom";
}

function readLocal() {
  try { const j = JSON.parse(localStorage.getItem(LKEY) || "null"); if (j && Number.isFinite(j.intensity)) return j; } catch {}
  return null;
}

/**
 * scope: "tv" | "play"
 * getSend(): returns the socket send function
 * getPin(): returns the owner PIN typed on this screen (may be "")
 */
export function mountHud({ scope, getSend, getPin }) {
  const body = document.body;
  const isTv = scope === "tv";

  // ---- lighting rig ----
  const rig = document.createElement("div");
  rig.id = "hudRig"; rig.setAttribute("aria-hidden", "true");
  rig.innerHTML = '<div class="spot s1"></div><div class="spot s2"></div><div class="spot s3"></div>' +
    '<div class="spot-lamp l1"></div><div class="spot-lamp l2"></div><div class="spot-lamp l3"></div>' +
    '<div class="neon-strip top"></div><div class="neon-strip bottom"></div><div class="neon-strip left"></div><div class="neon-strip right"></div>';
  body.prepend(rig);

  let lights = { preset: "full", intensity: 1 };
  let localOverride = readLocal(); // phone players may dim their own handset
  function applyLights() {
    const l = (!isTv && localOverride) ? localOverride : lights;
    const inten = Math.max(0, Math.min(1.4, Number(l.intensity) || 0));
    const preset = inten === 0 ? "off" : (l.preset && l.preset !== "custom" ? l.preset : presetFor(inten));
    body.dataset.lights = preset === "custom" ? (inten < 0.5 ? "dim" : inten < 0.9 ? "normal" : "full") : preset;
    body.style.setProperty("--neon-intensity", String(inten));
    syncControls();
  }
  function setLights(next, { local = false } = {}) {
    const inten = next.intensity !== undefined ? Math.max(0, Math.min(1.4, Number(next.intensity))) : PRESETS[next.preset] ?? 1;
    const val = { intensity: Math.round(inten * 100) / 100, preset: next.intensity !== undefined ? presetFor(inten) : next.preset };
    if (local && !isTv) {
      localOverride = val;
      try { localStorage.setItem(LKEY, JSON.stringify(val)); } catch {}
      applyLights();
      return;
    }
    lights = val;
    try { getSend()({ t: "stageLights", preset: val.preset, intensity: val.intensity }); } catch {}
    applyLights();
  }

  // ---- settings UI ----
  function controlsHTML(idPrefix, title) {
    return '<div class="row sl-row" data-sl="' + idPrefix + '"><label>💡 ' + title + '</label><span class="seg sl-seg">' +
      ORDER.map(p => '<button type="button" data-slp="' + p + '">' + ({ off: "Off", dim: "Dim", normal: "Normal", full: "Full On" })[p] + "</button>").join("") +
      '</span></div><div class="row sl-row"><label>Brightness <b class="sl-val">100%</b></label><input class="sl-range" type="range" min="0" max="140" step="5" value="100" aria-label="Stage lighting brightness"></div>';
  }
  const settingsCard = document.querySelector("#settings .card");
  if (settingsCard) {
    const wrap = document.createElement("div");
    wrap.className = "sl-block";
    wrap.innerHTML = controlsHTML("settings", "Stage Lighting") +
      (isTv ? "" : '<div class="row"><button type="button" class="btn small sl-follow">↩ Follow the TV lighting</button></div>');
    const anchor = settingsCard.querySelector(".row");
    settingsCard.insertBefore(wrap, anchor);
    wireControls(wrap, { local: !isTv });
    const follow = wrap.querySelector(".sl-follow");
    if (follow) follow.onclick = () => { localOverride = null; try { localStorage.removeItem(LKEY); } catch {} applyLights(); };
    // Benchmark settings extras on the phone: Arcade Hub link + JS47 footer.
    if (!isTv) {
      const extra = document.createElement("div");
      extra.innerHTML = '<div class="row" style="justify-content:center"><a class="hud-link" href="https://arcades-on-acid-hub.onrender.com/">← Arcade Hub</a></div><div class="hud-foot">JS47 · FREE PLAY · FUN POINTS ONLY</div>';
      const done = settingsCard.querySelector("[data-close]");
      settingsCard.insertBefore(extra, done ? done.parentElement : null);
    }
  }

  // Owner controls behind PIN 4444
  // Phone: own PIN gate so any landlord phone can reach these, not only the host phone.
  let phoneOwnerHost = null;
  if (!isTv && settingsCard) {
    phoneOwnerHost = document.createElement("div");
    phoneOwnerHost.className = "owner-hud-gate";
    phoneOwnerHost.innerHTML = '<hr style="border-color:rgba(255,255,255,.15)"><div class="row"><label for="hudOwnerPin">🔒 Owner controls</label><input id="hudOwnerPin" class="pin" type="password" inputmode="numeric" maxlength="4" placeholder="PIN" style="width:100px"><button type="button" class="btn small" id="hudOwnerGo">Unlock</button><span class="err" id="hudOwnerBad"></span></div><div id="hudOwnerBody" class="hidden"></div>';
    const done = settingsCard.querySelector("[data-close]");
    settingsCard.insertBefore(phoneOwnerHost, done ? done.parentElement : null);
  }
  const ownerHost = isTv ? document.getElementById("ownerBox") : (phoneOwnerHost && phoneOwnerHost.querySelector("#hudOwnerBody"));
  let ownerBox = null;
  if (ownerHost) {
    ownerBox = document.createElement("div");
    ownerBox.className = "owner-hud";
    ownerBox.dataset.testid = "hud-owner";
    ownerBox.innerHTML = '<h3 class="neon-amber">🏆 Pub Champion Board & Stage</h3>' +
      controlsHTML("owner", "Stage Lighting default") +
      '<div class="row"><label for="' + scope + 'SpoonTog">🥄 Wooden Spoon badge</label><input id="' + scope + 'SpoonTog" class="spoon-tog" type="checkbox" style="width:26px;height:26px" checked></div>' +
      '<div class="row"><button type="button" class="btn small amber champ-reset">↺ Landlord Reset Leaderboard</button><span class="note champ-reset-note"></span></div>';
    ownerHost.appendChild(ownerBox);
    wireControls(ownerBox, { local: false });
    ownerBox.querySelector(".spoon-tog").onchange = (e) => { try { getSend()({ t: "woodenSpoon", on: e.target.checked, pin: getPin() }); } catch {} };
    ownerBox.querySelector(".champ-reset").onclick = () => {
      if (!confirm("Reset this week's Pub Champion leaderboard?")) return;
      try { getSend()({ t: "championReset", pin: getPin() }); } catch {}
      const n = ownerBox.querySelector(".champ-reset-note"); n.textContent = "Leaderboard reset";
      setTimeout(() => { n.textContent = ""; }, 2500);
    };
  }

  if (phoneOwnerHost) {
    const go = () => {
      const v = phoneOwnerHost.querySelector("#hudOwnerPin").value.trim();
      const ok = v === "4444";
      phoneOwnerHost.querySelector("#hudOwnerBody").classList.toggle("hidden", !ok);
      phoneOwnerHost.querySelector("#hudOwnerBad").textContent = ok ? "" : "Wrong PIN";
      if (ok) { try { getSend()({ t: "unlock", pin: v }); } catch {} }
    };
    phoneOwnerHost.querySelector("#hudOwnerGo").onclick = go;
    phoneOwnerHost.querySelector("#hudOwnerPin").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  }

  function wireControls(root, { local }) {
    root.querySelectorAll("[data-slp]").forEach(b => b.onclick = () => setLights({ preset: b.dataset.slp }, { local }));
    const r = root.querySelector(".sl-range");
    r.oninput = () => setLights({ intensity: Number(r.value) / 100 }, { local });
  }
  function syncControls() {
    const shown = (!isTv && localOverride) ? localOverride : lights;
    document.querySelectorAll(".sl-block, .owner-hud").forEach(root => {
      const forOwner = root.classList.contains("owner-hud");
      const l = forOwner ? lights : shown;
      root.querySelectorAll("[data-slp]").forEach(b => b.classList.toggle("on", b.dataset.slp === l.preset));
      const r = root.querySelector(".sl-range");
      if (r && document.activeElement !== r) r.value = Math.round(l.intensity * 100);
      const v = root.querySelector(".sl-val"); if (v) v.textContent = Math.round(l.intensity * 100) + "%";
    });
  }

  // TV corner lighting toggle: cycles Off → Dim → Normal → Full On
  let pillTimer = null;
  if (isTv) {
    const btn = document.createElement("button");
    btn.id = "tvLightBtn"; btn.type = "button"; btn.textContent = "💡"; btn.setAttribute("aria-label", "Stage lighting: tap to cycle Off, Dim, Normal, Full On");
    const pill = document.createElement("div"); pill.id = "tvLightPill";
    body.appendChild(btn); body.appendChild(pill);
    btn.onclick = () => {
      const cur = lights.intensity;
      let idx = ORDER.findIndex(p => Math.abs(PRESETS[p] - cur) < 0.001);
      if (idx < 0) idx = ORDER.findIndex(p => PRESETS[p] > cur) - 1;
      const next = ORDER[(idx + 1 + ORDER.length) % ORDER.length];
      setLights({ preset: next });
      pill.textContent = "💡 LIGHTS: " + PRESET_LABEL[next];
      pill.classList.add("show");
      clearTimeout(pillTimer); pillTimer = setTimeout(() => pill.classList.remove("show"), 1800);
    };
  }

  // ---- reactor ring around the TV timer ----
  let reactor = null;
  if (isTv) {
    const tw = document.getElementById("qTimer");
    const tn = document.getElementById("qSecs");
    if (tw && tn) {
      reactor = document.createElement("div");
      reactor.className = "hud-reactor";
      const R = 40, C = 2 * Math.PI * R;
      let ticks = "";
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2, r1 = i % 3 === 0 ? 44 : 46;
        ticks += '<line x1="' + (50 + r1 * Math.cos(a)).toFixed(2) + '" y1="' + (50 + r1 * Math.sin(a)).toFixed(2) + '" x2="' + (50 + 48.5 * Math.cos(a)).toFixed(2) + '" y2="' + (50 + 48.5 * Math.sin(a)).toFixed(2) + '"/>';
      }
      reactor.innerHTML = '<svg class="hud-rings" viewBox="0 0 100 100" aria-hidden="true">' +
        '<circle class="outer spin" cx="50" cy="50" r="49"/>' +
        '<g class="ticks">' + ticks + "</g>" +
        '<circle class="inner spinr" cx="50" cy="50" r="33"/>' +
        '<circle class="track" cx="50" cy="50" r="' + R + '"/>' +
        '<circle class="prog" cx="50" cy="50" r="' + R + '" stroke-dasharray="' + C.toFixed(2) + '" stroke-dashoffset="0" transform="rotate(-90 50 50)"/>' +
        "</svg>";
      tn.replaceWith(reactor);
      reactor.appendChild(tn);
      reactor._C = C;
    }
    ["lobby-left", "qText"].forEach(id => { const el = id === "qText" ? document.getElementById("qText") : document.querySelector(".lobby-left"); if (el) el.classList.add("hud-brackets"); });
  }

  // ---- WANTED board ----
  function wantedHTML(kind) {
    return '<div class="wanted hud-brackets" data-kind="' + kind + '">' +
      '<div class="wanted-head">WANTED · PUB CHAMPION<small>THIS WEEK\'S TOP BRAINS · FUN TOKENS ONLY</small></div>' +
      '<div class="wanted-card"><div class="wanted-frame"><img alt="Pub Champion mugshot" src="/img/quiz_winner_electro_brunel.png"><div class="slate"></div></div></div>' +
      '<div class="bounty">BOUNTY: DETHRONE FOR +250 FUN TOKENS</div>' +
      '<div class="wanted-top"></div>' +
      '<div class="spoon hidden"></div>' +
      "</div>";
  }
  let lobbyWanted = null, winWanted = null, chip = null;
  if (isTv) {
    const lobby = document.getElementById("lobby");
    if (lobby) { lobby.insertAdjacentHTML("beforeend", wantedHTML("lobby")); lobbyWanted = lobby.querySelector('.wanted[data-kind="lobby"]'); }
    const win = document.getElementById("winner");
    if (win) { win.insertAdjacentHTML("beforeend", wantedHTML("winner")); winWanted = win.querySelector('.wanted[data-kind="winner"]'); }
    const qh = document.querySelector("#question .qhead");
    if (qh) { chip = document.createElement("span"); chip.className = "champchip hidden"; qh.insertBefore(chip, qh.querySelector(".spacer")); }
  }

  function chargeFor(seed) {
    const n = Math.floor(Date.now() / 12000) + (seed || 0);
    return CHARGES[((n % CHARGES.length) + CHARGES.length) % CHARGES.length];
  }

  function paintWanted(el, st, kind) {
    if (!el) return;
    const ch = st.champion || {};
    let who = null, live = false, celebrate = false;
    const weekly = ch.champion || null;
    if (kind === "lobby") {
      who = weekly;
    } else if (kind === "winner") {
      const w = st.winner;
      if (w) { who = { name: w.name, score: w.score, streak: (st.board || []).find(b => b.pid === w.pid)?.streak || 0 }; live = true; }
      celebrate = !!(weekly && w && weekly.name === w.name) || !!ch.newRecord;
      if (!who) who = weekly;
    } else {
      const top = (st.board || [])[0];
      if (top) { who = top; live = true; }
    }
    const frame = el.querySelector(".wanted-frame");
    const img = frame.querySelector("img");
    const useBoffin = kind === "winner" && celebrate;
    const src = useBoffin ? "/img/quiz_winner_lightbulb_boffin.png" : "/img/quiz_winner_electro_brunel.png";
    if (!img.getAttribute("src").endsWith(src)) img.setAttribute("src", src);
    frame.classList.toggle("boffin", useBoffin);
    const slate = frame.querySelector(".slate");
    slate.style.display = useBoffin ? "none" : "";
    const head = el.querySelector(".wanted-head");
    head.firstChild.nodeValue = kind === "winner" ? (celebrate ? "NEW PUB CHAMPION · " : "TONIGHT'S WINNER · ") : live ? "LIVE LEADER · " : "WANTED · ";
    if (kind === "winner" && !celebrate) head.firstChild.nodeValue = "TONIGHT'S WINNER · ";
    const tag = kind === "winner" ? (celebrate ? "RECORD BREAKER" : "WINNER") : live ? "CURRENT LEADER" : "PUB CHAMPION";
    if (who) {
      slate.classList.remove("empty");
      slate.innerHTML = '<div class="s-tag">' + tag + '</div><div class="s-name">' + esc(who.name) + '</div>' +
        '<div class="s-stats">' + (who.score | 0) + ' PTS · STREAK ' + (who.streak | 0) + (who.wins ? " · " + who.wins + " WIN" + (who.wins === 1 ? "" : "S") : "") + "</div>" +
        '<div class="s-charge">' + esc(chargeFor((who.score | 0) + String(who.name).length)) + "</div>";
    } else {
      slate.classList.add("empty");
      slate.innerHTML = '<div class="s-tag">PUB CHAMPION</div><div class="s-name">THIS SEAT IS YOURS</div><div class="s-charge">SCAN THE QR & TAKE THE CROWN</div>';
    }
    const top = el.querySelector(".wanted-top");
    const rows = (ch.top || []).slice(0, kind === "lobby" ? 5 : 3);
    top.innerHTML = '<div class="wt-h">WEEKLY TOP 5 · ' + esc(ch.week || "") + "</div>" + (rows.length ? rows.map(r =>
      '<div class="wt-row"><span>' + r.rank + ".</span>" + avatarHTML(r, 20) + "<span>" + esc(r.name) + "</span><b>" + r.score + "</b></div>").join("")
      : '<div class="wt-empty">No champions yet this week — be the first!</div>');
    const sp = el.querySelector(".spoon");
    const showSpoon = ch.woodenSpoonOn !== false && ch.woodenSpoon;
    sp.classList.toggle("hidden", !showSpoon);
    sp.textContent = showSpoon ? "🥄 WOODEN SPOON: " + ch.woodenSpoon.name + " · " + ch.woodenSpoon.score + " pts" : "";
    if (ownerBox) { const t = ownerBox.querySelector(".spoon-tog"); if (t) t.checked = ch.woodenSpoonOn !== false; }
  }

  // phone rank pill
  let rankPill = null;
  if (!isTv) {
    const head = document.querySelector("#pq .phead");
    if (head) { rankPill = document.createElement("span"); rankPill.id = "hudRankPill"; const sc = document.getElementById("pScore"); head.insertBefore(rankPill, sc); }
  }

  let lastSt = null, lastYou = null;
  function update(st, you) {
    if (st) lastSt = st;
    if (you) lastYou = you;
    st = lastSt; if (!st) return;
    if (st.champion && st.champion.lights) {
      const sl = st.champion.lights;
      if (sl.intensity !== lights.intensity || sl.preset !== lights.preset) { lights = { preset: sl.preset, intensity: sl.intensity }; applyLights(); }
    }
    const cat = categoryKey(st);
    const pal = PALETTES[cat] || PALETTES.lobby;
    body.dataset.cat = cat;
    body.style.setProperty("--hud-a", pal[0]);
    body.style.setProperty("--hud-b", pal[1]);
    body.style.setProperty("--hud-c", pal[2]);
    if (isTv) {
      paintWanted(lobbyWanted, st, "lobby");
      paintWanted(winWanted, st, "winner");
      if (chip) {
        const wk = st.champion && st.champion.champion;
        const show = st.phase === "reveal" && wk;
        chip.classList.toggle("hidden", !show);
        if (show) chip.innerHTML = '<img src="/img/quiz_winner_electro_brunel.png" alt="">WANTED: ' + esc(wk.name) + " · " + wk.score;
      }
      const qt = document.getElementById("qText");
      if (qt && st.q) qt.dataset.tele = String(st.q.roundName || "").toUpperCase().slice(0, 28);
    } else if (rankPill) {
      const y = lastYou;
      rankPill.innerHTML = y ? "<b>" + (y.score | 0) + "</b> PTS · 🔥" + (y.streak | 0) + (y.rank ? " · #" + y.rank + "/" + y.of : "") : "";
      const sc = document.getElementById("pScore"); if (sc && y) sc.textContent = "";
    }
    tick();
  }

  function tick() {
    const st = lastSt; if (!st) return;
    const live = st.phase === "question" || st.phase === "tiebreak";
    const pairs = isTv ? [["qTimer", "qSecs"], ["tieTimer", "tieSecs"]] : [["pTimer", "pSecs"], ["tTimer", "tSecs"]];
    for (const [wid, sid] of pairs) {
      const w = document.getElementById(wid); if (!w) continue;
      let frac = 1, secs = 99;
      if (live && st.q) {
        const total = (st.q.seconds || 20) * 1000 * (st.timeScale || 1);
        const left = st.paused ? st.pausedLeft : Math.max(0, st.endsAt - (Date.now() + (window.__hudOffset || 0)));
        frac = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
        secs = left / 1000 / (st.timeScale || 1);
      }
      const warn = live && frac <= 0.4 && secs > 5;
      const crit = live && secs <= 5;
      w.classList.toggle("laser-warn", warn);
      w.classList.toggle("laser-crit", crit);
      if (reactor && wid === "qTimer") {
        const prog = reactor.querySelector(".prog");
        prog.style.strokeDashoffset = (reactor._C * (1 - frac)).toFixed(2);
        reactor.style.setProperty("--laser", crit ? "#ff2a4a" : warn ? "#ffc23d" : "#2df3ff");
        reactor.classList.toggle("crit", crit);
      }
    }
  }
  setInterval(tick, 200);
  applyLights();

  return { update, setLights, get lights() { return lights; } };
}

// Keep owner dial blocks (e.g. Manu dials mounted onto the sheet) inside the Settings card on phones.
if (document.body.classList.contains("phone")) {
  const sheet = document.getElementById("settings");
  const card = sheet && sheet.querySelector(":scope > .card");
  if (sheet && card) {
    const tidy = () => { [...sheet.children].forEach(k => { if (k !== card) card.appendChild(k); }); };
    tidy();
    new MutationObserver(tidy).observe(sheet, { childList: true });
  }
}
