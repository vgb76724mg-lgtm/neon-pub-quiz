// Neon Pub Quiz — final champion celebration (26 Dec 2026, JS47): chasing coloured fairground marquee bulbs round the
// screen edges + flashing/spinning 🚨 sirens either side of the champion card. ONLY on the final Quiz Champion podium,
// never on individual question reveals. Lightweight CSS animations, pointer-events: none, respects
// prefers-reduced-motion and the in-game Reduce motion switch, with a "Win lights & sirens" ON/OFF toggle (default ON)
// in ⚙️ Settings.
const KEY = "npq.winLights.v1";
export function winLightsOn() { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } }
export function setWinLights(on) {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch {}
  if (!on) stopWinLights();
  document.querySelectorAll("[data-winlights-toggle]").forEach(paintToggle);
}
function paintToggle(b) {
  const on = winLightsOn();
  b.classList.toggle("on", on);
  b.setAttribute("aria-checked", on ? "true" : "false");
  const sw = b.querySelector(".sw"); if (sw) sw.textContent = on ? "ON" : "OFF";
}

let layer = null, watch = null, rafId = 0, cardSel = ".champ";
const COLOURS = ["#ffd23f", "#ff3fa4", "#22e0ff", "#7dff3f", "#ff8a3d"];

function buildBulbs(el) {
  const W = innerWidth, H = innerHeight;
  const size = Math.max(10, Math.min(26, Math.round(Math.min(W, H) * 0.028)));
  const inset = Math.round(size * 0.75);
  const step = size * 1.9;
  const nx = Math.max(4, Math.round((W - inset * 2) / step));
  const ny = Math.max(3, Math.round((H - inset * 2) / step));
  const pts = [];
  for (let i = 0; i < nx; i++) pts.push([inset + (W - inset * 2) * i / nx, inset]);
  for (let i = 0; i < ny; i++) pts.push([W - inset, inset + (H - inset * 2) * i / ny]);
  for (let i = 0; i < nx; i++) pts.push([W - inset - (W - inset * 2) * i / nx, H - inset]);
  for (let i = 0; i < ny; i++) pts.push([inset, H - inset - (H - inset * 2) * i / ny]);
  pts.forEach(([x, y], i) => {
    const b = document.createElement("i");
    b.className = "fgBulb";
    b.style.cssText = "left:" + (x - size / 2).toFixed(1) + "px;top:" + (y - size / 2).toFixed(1) + "px;width:" + size + "px;height:" + size + "px;--bc:" + COLOURS[i % COLOURS.length] + ";animation-delay:-" + ((i % 4) * 0.14).toFixed(2) + "s";
    el.appendChild(b);
  });
}

// Sirens sit either side of the champion card; if there isn't room (narrow phone), they park in the top corners.
function placeSirens() {
  if (!layer) return;
  const card = document.querySelector(cardSel);
  const sirens = layer.querySelectorAll(".fgSiren");
  if (!card || !card.getClientRects().length) { sirens.forEach(s => s.classList.add("fgEdge")); return; }
  const r = card.getBoundingClientRect();
  const sw = sirens[0] ? sirens[0].offsetWidth : 60;
  const narrow = r.left < sw + 8 || innerWidth - r.right < sw + 8;
  sirens.forEach((s, i) => {
    s.classList.toggle("fgEdge", narrow);
    if (narrow) { s.style.left = ""; s.style.top = ""; s.style.right = ""; return; }
    const cy = r.top + r.height / 2;
    s.style.top = Math.round(cy - s.offsetHeight / 2) + "px";
    s.style.left = Math.round(i === 0 ? r.left - sw - 10 : r.right + 10) + "px";
    s.style.right = "auto";
  });
}
function onResize() { if (!layer) return; layer.querySelectorAll(".fgBulb").forEach(b => b.remove()); buildBulbs(layer); placeSirens(); }

export function stopWinLights() {
  if (watch) { watch.disconnect(); watch = null; }
  cancelAnimationFrame(rafId);
  window.removeEventListener("resize", onResize);
  if (layer) { layer.remove(); layer = null; }
}

/** Start the final-podium celebration. card = selector of the champion card the sirens flank. Stays until stopWinLights(). */
export function celebrateChampion(card = ".champ") {
  stopWinLights();
  if (!winLightsOn() || typeof document === "undefined") return null;
  cardSel = card;
  layer = document.createElement("div");
  layer.className = "fgWinLights fgFull";
  layer.dataset.testid = "win-lights";
  layer.setAttribute("aria-hidden", "true");
  buildBulbs(layer);
  for (let i = 0; i < 2; i++) {
    const s = document.createElement("div");
    s.className = "fgSiren " + (i ? "fgSirenR" : "fgSirenL");
    s.dataset.testid = "win-siren";
    s.innerHTML = '<span class="fgHalo"></span><span class="fgLamp">🚨</span>';
    layer.appendChild(s);
  }
  document.body.appendChild(layer);
  placeSirens();
  [60, 250, 600].forEach(d => setTimeout(placeSirens, d));
  window.addEventListener("resize", onResize);
  // Follow layout changes (avatars loading, banter bubbles) so the sirens stay beside the card.
  watch = new MutationObserver(() => { cancelAnimationFrame(rafId); rafId = requestAnimationFrame(placeSirens); });
  watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] });
  return layer;
}

/** Add the ON/OFF toggle row into the ⚙️ Settings sheet, just above its Done button. */
export function mountWinLightsToggle(sheet) {
  if (!sheet || sheet.querySelector("[data-winlights-toggle]")) return null;
  const card = sheet.querySelector(".card") || sheet;
  const row = document.createElement("div");
  row.className = "row winLightsRow";
  row.innerHTML = '<label for="winLightsTog">🚨 Win lights &amp; sirens <small class="wlnote">(final champion podium)</small></label><button type="button" id="winLightsTog" class="wlbtn" data-winlights-toggle="1" data-testid="win-lights-toggle" role="switch"><span class="sw"></span></button>';
  const done = card.querySelector("[data-close]");
  const doneRow = done ? done.closest(".row") : null;
  if (doneRow && doneRow.parentNode === card) card.insertBefore(row, doneRow); else card.appendChild(row);
  row.querySelector("button").onclick = () => setWinLights(!winLightsOn());
  paintToggle(row.querySelector("button"));
  return row;
}
if (typeof window !== "undefined") window.__npqWinLights = { celebrateChampion, stopWinLights, winLightsOn, setWinLights };
