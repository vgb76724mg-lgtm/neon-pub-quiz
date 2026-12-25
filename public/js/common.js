// Neon Pub Quiz — shared browser helpers: socket, avatars, wallet profile, settings sheet, speaker toggle. Credit: JS47.
import { sound, setSound, unlock } from "./audio.js";

export const $ = (id) => document.getElementById(id);
export const LETTERS = ["A", "B", "C", "D"];
export const CLS = ["a", "b", "c", "d"];
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
export const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

export function connect(onMsg, onOpen) {
  let ws, closed = false, tries = 0;
  const queue = [];
  function open() {
    ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws");
    ws.onopen = () => { tries = 0; while (queue.length) ws.send(queue.shift()); onOpen && onOpen(); };
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
    ws.onclose = () => { if (closed) return; tries++; setTimeout(open, Math.min(4000, 400 * tries)); };
  }
  open();
  return {
    send(obj) { const s = JSON.stringify(obj); if (ws && ws.readyState === 1) ws.send(s); else queue.push(s); },
    close() { closed = true; ws && ws.close(); },
  };
}

export function avatarHTML(p, size = 40) {
  const st = 'width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size * 0.55) + 'px';
  if (p && p.selfie) return '<img class="av" style="' + st + '" src="' + esc(p.selfie) + '" alt="">';
  const a = (p && p.avatar) || "🎯";
  if (/^[a-z0-9_]+$/.test(a)) return '<img class="av" style="' + st + '" src="/avatars/' + a + '.svg" alt="">';
  return '<span class="av emoji" style="' + st + '">' + esc(a) + '</span>';
}

/** Acid Wallet profile (local, same origin): aoa_wallet_profile_v1 {playerName, selfie, useSelfie}; fallback aoa_wallet_mock_v1.playerName and older game name keys. */
export function walletProfile() {
  const prof = lsGet("aoa_wallet_profile_v1", {}) || {};
  const wallet = lsGet("aoa_wallet_mock_v1", {}) || {};
  const bingo = lsGet("bingo90.me", {}) || {};
  let name = prof.playerName || prof.displayName || wallet.playerName || wallet.displayName || "";
  if (!name) { try { name = localStorage.getItem("ar_name") || localStorage.getItem("pf_name") || localStorage.getItem("ap_name_v1") || bingo.name || ""; } catch {} }
  name = String(name || "").trim().slice(0, 16);
  const selfie = prof.useSelfie !== false && typeof prof.selfie === "string" && prof.selfie.startsWith("data:image/") ? prof.selfie : null;
  return { name, selfie, fromWallet: !!(prof.playerName || wallet.playerName) };
}

// ---------- player display settings ----------
const DKEY = "npq.display.v1";
export const display = Object.assign({ reduceMotion: false, fit: "normal" }, lsGet(DKEY, {}));
export function applyDisplay() {
  document.body.classList.toggle("reduce", !!display.reduceMotion);
  document.body.classList.remove("fit-compact", "fit-large");
  if (display.fit === "compact") document.body.classList.add("fit-compact");
  if (display.fit === "large") document.body.classList.add("fit-large");
  try { localStorage.setItem(DKEY, JSON.stringify(display)); } catch {}
}

export function toast(msg, ms = 2200) {
  let t = document.querySelector(".toast");
  if (!t) { t = document.createElement("div"); t.className = "toast"; document.body.appendChild(t); }
  t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.add("hidden"), ms);
}

/** Wires the always-visible speaker button and the player Settings sheet (volume, tick volume, reduce motion, screen fit). */
export function wireChrome() {
  applyDisplay();
  const spk = $("spk");
  const paint = () => { if (!spk) return; spk.textContent = sound.muted ? "🔇" : "🔊"; spk.classList.toggle("off", sound.muted); spk.setAttribute("aria-label", sound.muted ? "Sound off — tap to unmute" : "Sound on — tap to mute"); spk.setAttribute("aria-pressed", String(!sound.muted)); };
  if (spk) spk.onclick = () => { unlock(); setSound({ muted: !sound.muted }); paint(); const mv = $("volMaster"); if (mv && sound.muted) {} };
  paint();
  const gear = $("gear");
  const sheet = $("settings");
  if (gear && sheet) gear.onclick = () => { unlock(); sheet.classList.remove("hidden"); sync(); };
  if (sheet) sheet.addEventListener("click", (e) => { if (e.target === sheet || e.target.matches("[data-close]")) sheet.classList.add("hidden"); });
  const vm = $("volMaster"), vt = $("volTick"), rm = $("reduceMotion");
  function sync() {
    if (vm) vm.value = Math.round(sound.master * 100);
    if (vt) vt.value = Math.round(sound.tick * 100);
    if (rm) rm.checked = !!display.reduceMotion;
    document.querySelectorAll("[data-fit]").forEach(b => b.classList.toggle("on", b.dataset.fit === display.fit));
  }
  if (vm) vm.oninput = () => { unlock(); setSound({ master: vm.value / 100, muted: false }); paint(); };
  if (vt) vt.oninput = () => { unlock(); setSound({ tick: vt.value / 100 }); };
  if (rm) rm.onchange = () => { display.reduceMotion = rm.checked; applyDisplay(); };
  document.querySelectorAll("[data-fit]").forEach(b => b.onclick = () => { display.fit = b.dataset.fit; applyDisplay(); sync(); });
  sync();
}

export function settingsSheetHTML() {
  return '<div id="settings" class="sheet hidden" role="dialog" aria-label="Settings"><div class="card">' +
    '<h2 class="neon-cyan">Settings</h2>' +
    '<div class="row"><label for="volMaster">Sound volume</label><input id="volMaster" type="range" min="0" max="100"></div>' +
    '<div class="row"><label for="volTick">Tick volume</label><input id="volTick" type="range" min="0" max="100"></div>' +
    '<div class="row"><label for="reduceMotion">Reduce motion</label><input id="reduceMotion" type="checkbox" style="width:28px;height:28px"></div>' +
    '<div class="row"><label>Screen fit</label><span class="seg"><button data-fit="compact">Compact</button><button data-fit="normal">Normal</button><button data-fit="large">Large</button></span></div>' +
    '<div id="settingsExtra"></div>' +
    '<div class="row" style="justify-content:flex-end"><button class="btn" data-close>Done</button></div>' +
    '</div></div>';
}

export function answersHTML(q, opts = {}) {
  return q.options.map((o, i) => '<button class="ans ' + CLS[i] + '" data-i="' + i + '"' + (opts.disabled ? " disabled" : "") + '><span class="ltr">' + LETTERS[i] + '</span><span class="txt">' + esc(o) + '</span></button>').join("");
}

export function paintAnswers(container, q, { picked = null, reveal = false, wrongPick = null } = {}) {
  container.querySelectorAll(".ans").forEach((b) => {
    const i = Number(b.dataset.i);
    b.classList.remove("picked", "dim", "right", "wrongpick");
    if (reveal) {
      if (i === q.answer) b.classList.add("right");
      else b.classList.add("dim");
      if (wrongPick != null && wrongPick === i && i !== q.answer) { b.classList.remove("dim"); b.classList.add("wrongpick"); }
    } else if (picked != null) {
      if (i === picked) b.classList.add("picked"); else b.classList.add("dim");
    }
  });
}

/** Countdown driver: returns remaining ms using server clock offset. */
export function remaining(st, offset) {
  if (!st) return 0;
  if (st.paused) return st.pausedLeft || 0;
  if (!st.endsAt) return 0;
  return Math.max(0, st.endsAt - (Date.now() + offset));
}
