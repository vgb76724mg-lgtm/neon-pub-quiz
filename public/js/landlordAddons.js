// Neon Pub Quiz — landlord post-quiz add-ons: Buzzer Bonus (5/10 Qs), Refreshment Break + ACID ARCADES TV promo,
// Snap Winner's Pic with 4 local canvas styles. All in-browser, room memory only. Credit: JS47.
import { SELFIE_MAX_CHARS, validSelfie } from "./finale.js?v=fin1";

export const HUB_URL = "https://arcades-on-acid-hub.onrender.com/";
export const SNAP_STYLES = [
  { id: "original", label: "Original" },
  { id: "ink", label: "Cartoon Ink" },
  { id: "pop", label: "Caricature Pop" },
  { id: "genius", label: "🧠 Pub Genius" },
];
export const SHOWCASE = [
  { name: "Neon Pub Quiz", tag: "TV + phones · pub teams", icon: "🧠", c1: "#ff3fd1", c2: "#5a0b4a" },
  { name: "Seaside 90-Ball Bingo", tag: "TV drum + phone tickets", icon: "🎱", c1: "#2df3ff", c2: "#063a4a" },
  { name: "Thrybergh Blackjack", tag: "Big phone card hands", icon: "🃏", c1: "#7dff6b", c2: "#0d4410" },
  { name: "Perp Boy", tag: "Street arcade dash", icon: "🐸", c1: "#ff8a3d", c2: "#5a2a05" },
  { name: "Acid Roulette", tag: "Spin the wheel", icon: "🎡", c1: "#b18cff", c2: "#2a1260" },
  { name: "Acid Pontoon", tag: "Beat the dealer to 21", icon: "🂡", c1: "#ffd23f", c2: "#5a3a05" },
];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function mmss(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

/** PLACID ARCADES neon sign: the P and L bulbs are unlit, so the lit bulbs read ACID ARCADES. */
export function neonSignHTML() {
  const word = (w, unlit) => [...w].map((ch, i) => '<span class="bulb' + (i < unlit ? " off" : "") + '" data-ch="' + ch + '">' + ch + "</span>").join("");
  return '<div class="acidsign" role="img" aria-label="Neon sign reading ACID ARCADES" data-testid="acid-sign">' +
    '<div class="acidsign-row"><span class="acidsign-word">' + word("PLACID", 2) + '</span><span class="acidsign-word">' + word("ARCADES", 0) + "</span></div>" +
    '<div class="acidsign-sub">FREE PLAY · PHONE &amp; TV · NO APP NEEDED</div></div>';
}

export function showcaseHTML() {
  return '<div class="showcase" data-testid="showcase">' + SHOWCASE.map((g, i) =>
    '<div class="showcard' + (i === 0 ? " on" : "") + '" style="--c1:' + g.c1 + ";--c2:" + g.c2 + '"><div class="showicon">' + g.icon + '</div><div class="showname">' + esc(g.name) + '</div><div class="showtag">' + esc(g.tag) + '</div><div class="showfree">FREE FUN PLAY</div></div>'
  ).join("") + '<div class="showdots">' + SHOWCASE.map((_, i) => '<i' + (i === 0 ? ' class="on"' : "") + "></i>").join("") + "</div></div>";
}

// ---------------- canvas styles ----------------
function loadImage(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("bad image")); im.src = src; });
}

function coverRect(im, aspect) {
  const sw = im.naturalWidth || im.width, sh = im.naturalHeight || im.height;
  let cw = sw, ch = sw / aspect;
  if (ch > sh) { ch = sh; cw = sh * aspect; }
  return { sx: (sw - cw) / 2, sy: Math.max(0, (sh - ch) * 0.35), sw: cw, sh: ch };
}

function drawCover(ctx, im, x, y, w, h) {
  const r = coverRect(im, w / h);
  ctx.drawImage(im, r.sx, r.sy, r.sw, r.sh, x, y, w, h);
}

function portraitPixels(im, w, h) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  drawCover(ctx, im, 0, 0, w, h);
  return { c, ctx, data: ctx.getImageData(0, 0, w, h) };
}

function posterise(data, levels) {
  const d = data.data, step = 255 / (levels - 1);
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = Math.round(Math.round(d[i + k] / step) * step);
}
function saturate(data, amt) {
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, g + (d[i + k] - g) * amt));
  }
}
function inkEdges(src, w, h, threshold) {
  const d = src.data, lum = new Float32Array(w * h);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) lum[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  const bl = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += lum[yy * w + xx]; n++; } }
    bl[y * w + x] = s / n;
  }
  const mask = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = -bl[i - w - 1] - 2 * bl[i - 1] - bl[i + w - 1] + bl[i - w + 1] + 2 * bl[i + 1] + bl[i + w + 1];
    const gy = -bl[i - w - 1] - 2 * bl[i - w] - bl[i - w + 1] + bl[i + w - 1] + 2 * bl[i + w] + bl[i + w + 1];
    if (Math.hypot(gx, gy) > threshold) mask[i] = 1;
  }
  return mask;
}
function applyInk(data, mask, strength = 0.85) {
  const d = data.data;
  for (let p = 0; p < mask.length; p++) if (mask[p]) { const i = p * 4; d[i] *= 1 - strength; d[i + 1] *= 1 - strength; d[i + 2] *= 1 - strength; }
}

function centreBulge(srcCanvas, amount = 0.22) {
  const w = srcCanvas.width, h = srcCanvas.height;
  const sctx = srcCanvas.getContext("2d", { willReadFrequently: true });
  const src = sctx.getImageData(0, 0, w, h).data;
  const out = sctx.createImageData(w, h), o = out.data;
  const cx = w / 2, cy = h * 0.45, R = Math.min(w, h) * 0.62;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
    let sx = x, sy = y;
    if (r < R) { const t = r / R; const f = 1 - amount * (1 - t * t); sx = cx + dx * f; sy = cy + dy * f; }
    const x0 = Math.max(0, Math.min(w - 1, Math.round(sx))), y0 = Math.max(0, Math.min(h - 1, Math.round(sy)));
    const si = (y0 * w + x0) * 4, di = (y * w + x) * 4;
    o[di] = src[si]; o[di + 1] = src[si + 1]; o[di + 2] = src[si + 2]; o[di + 3] = 255;
  }
  sctx.putImageData(out, 0, 0);
}

function halftone(ctx, x, y, w, h, gap = 9) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = "rgba(20,0,40,.22)";
  for (let yy = y; yy < y + h; yy += gap) for (let xx = x + ((Math.round((yy - y) / gap) % 2) * gap) / 2; xx < x + w; xx += gap) {
    ctx.beginPath(); ctx.arc(xx, yy, gap * 0.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function goldFrame(ctx, W, H, inset = 10) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#fff3b0"); g.addColorStop(0.35, "#ffd23f"); g.addColorStop(0.6, "#b8860b"); g.addColorStop(1, "#ffe98a");
  ctx.lineWidth = 18; ctx.strokeStyle = g; ctx.strokeRect(inset + 9, inset + 9, W - 2 * inset - 18, H - 2 * inset - 18);
  ctx.lineWidth = 3; ctx.strokeStyle = "#5a3a05"; ctx.strokeRect(inset, inset, W - 2 * inset, H - 2 * inset);
  ctx.strokeStyle = "#fff6cc"; ctx.strokeRect(inset + 18, inset + 18, W - 2 * inset - 36, H - 2 * inset - 36);
  ctx.fillStyle = "#fff3b0";
  for (const [cx, cy] of [[inset + 18, inset + 18], [W - inset - 18, inset + 18], [inset + 18, H - inset - 18], [W - inset - 18, H - inset - 18]]) { ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill(); }
}

function ribbon(ctx, W, y, text, fill = "#c8102e") {
  ctx.save();
  ctx.fillStyle = fill; ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 4;
  const w = W * 0.78, x = (W - w) / 2, h = 54;
  ctx.beginPath(); ctx.moveTo(x - 22, y - 8); ctx.lineTo(x + w + 22, y - 8); ctx.lineTo(x + w + 6, y + h / 2 - 4); ctx.lineTo(x + w + 22, y + h); ctx.lineTo(x - 22, y + h); ctx.lineTo(x - 6, y + h / 2 - 4); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#fff"; ctx.font = "900 30px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, W / 2, y + h / 2 - 3, w - 10);
  ctx.restore();
}

function burst(ctx, cx, cy, r1, r2, points, fill, stroke) {
  ctx.save(); ctx.beginPath();
  for (let i = 0; i < points * 2; i++) { const r = i % 2 ? r2 : r1; const a = (Math.PI * i) / points - Math.PI / 2; ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = stroke; ctx.stroke(); ctx.restore();
}

function credit(ctx, W, H) {
  ctx.save(); ctx.font = "italic 600 18px Georgia, serif"; ctx.fillStyle = "rgba(255,244,214,.9)"; ctx.textAlign = "right"; ctx.textBaseline = "bottom";
  ctx.fillText("JS47", W - 24, H - 20); ctx.restore();
}

function drawTrophy(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  const g = ctx.createLinearGradient(-30, 0, 30, 0); g.addColorStop(0, "#b8860b"); g.addColorStop(0.45, "#fff3b0"); g.addColorStop(1, "#d4a017");
  ctx.fillStyle = g; ctx.strokeStyle = "#5a3a05"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-28, -50); ctx.lineTo(28, -50); ctx.quadraticCurveTo(26, -5, 0, 4); ctx.quadraticCurveTo(-26, -5, -28, -50); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(-32, -36, 12, Math.PI * 0.5, Math.PI * 1.5); ctx.stroke();
  ctx.beginPath(); ctx.arc(32, -36, 12, -Math.PI * 0.5, Math.PI * 0.5); ctx.stroke();
  ctx.fillRect(-5, 2, 10, 16); ctx.fillRect(-22, 18, 44, 10); ctx.strokeRect(-22, 18, 44, 10);
  ctx.fillStyle = "#c8102e"; ctx.fillRect(-14, 28, 28, 8);
  ctx.fillStyle = "#fff"; ctx.font = "900 16px system-ui"; ctx.textAlign = "center"; ctx.fillText("★", 0, -22);
  ctx.restore();
}
function drawPint(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = "#f2a51a"; ctx.beginPath(); ctx.moveTo(-16, -44); ctx.lineTo(16, -44); ctx.lineTo(13, 8); ctx.lineTo(-13, 8); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#fffaf0"; ctx.beginPath(); ctx.ellipse(0, -50, 19, 12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#222"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-18, -60); ctx.lineTo(18, -60); ctx.lineTo(14, 10); ctx.lineTo(-14, 10); ctx.closePath(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(18, -46); ctx.quadraticCurveTo(36, -40, 32, -22); ctx.quadraticCurveTo(28, -8, 15, -12); ctx.lineWidth = 5; ctx.stroke();
  ctx.restore();
}

function drawGeniusScene(ctx, W, H) {
  const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#3b1f5e"); bg.addColorStop(1, "#1a0f3a");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#6b4423"; ctx.fillRect(22, 70, W - 44, 330);
  ctx.fillStyle = "#1f4d36"; ctx.fillRect(36, 84, W - 72, 302);
  ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.fillStyle = "rgba(255,255,255,.92)"; ctx.lineWidth = 3;
  ctx.font = "700 26px 'Comic Sans MS', 'Segoe Print', cursive, sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  ctx.fillText("2 + 2 = 🍺", 56, 130);
  ctx.fillText("E = mc² … pints?", 56, 172);
  ctx.fillText("π ≈ 3.14 ≈ pie!", 56, 214);
  ctx.textAlign = "right";
  ctx.fillText("Quiz + Bonus = ★", W - 56, 130);
  ctx.fillText("7 × 6 = 42", W - 56, 172);
  ctx.save(); ctx.translate(W - 110, 250);
  for (let i = 0; i < 3; i++) { ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.ellipse(0, 0, 34, 12, 0, 0, Math.PI * 2); ctx.stroke(); }
  ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  ctx.font = "900 44px system-ui"; ctx.textAlign = "left"; ctx.fillText("?", 70, 290);
  ctx.font = "900 34px system-ui"; ctx.fillText("★", 120, 330);
  const cols = ["#ff3fd1", "#2df3ff", "#ffd23f", "#7dff6b"];
  ctx.strokeStyle = "rgba(255,255,255,.6)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 30); ctx.quadraticCurveTo(W / 2, 62, W, 30); ctx.stroke();
  for (let i = 0; i < 10; i++) { const x = 12 + i * (W - 24) / 9; const y = 30 + Math.sin((i / 9) * Math.PI) * 22; ctx.fillStyle = cols[i % 4]; ctx.beginPath(); ctx.moveTo(x - 12, y); ctx.lineTo(x + 12, y); ctx.lineTo(x, y + 26); ctx.closePath(); ctx.fill(); }
}

function drawGeniusBody(ctx, W, H, faceCx, faceCy) {
  ctx.fillStyle = "#f4f4f8"; ctx.strokeStyle = "#222"; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(faceCx - 150, H); ctx.quadraticCurveTo(faceCx - 140, faceCy + 120, faceCx - 60, faceCy + 105); ctx.lineTo(faceCx + 60, faceCy + 105); ctx.quadraticCurveTo(faceCx + 140, faceCy + 120, faceCx + 150, H); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#bfe9ff"; ctx.beginPath(); ctx.moveTo(faceCx - 34, faceCy + 108); ctx.lineTo(faceCx + 34, faceCy + 108); ctx.lineTo(faceCx, faceCy + 190); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#c8102e";
  ctx.beginPath(); ctx.moveTo(faceCx, faceCy + 128); ctx.lineTo(faceCx - 26, faceCy + 116); ctx.lineTo(faceCx - 26, faceCy + 142); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(faceCx, faceCy + 128); ctx.lineTo(faceCx + 26, faceCy + 116); ctx.lineTo(faceCx + 26, faceCy + 142); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "#999"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(faceCx - 60, faceCy + 106); ctx.lineTo(faceCx - 30, faceCy + 200); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(faceCx + 60, faceCy + 106); ctx.lineTo(faceCx + 30, faceCy + 200); ctx.stroke();
  ctx.strokeStyle = "#222"; ctx.lineWidth = 4; ctx.fillStyle = "#f4f4f8";
  ctx.beginPath(); ctx.ellipse(faceCx - 128, H - 70, 34, 60, 0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(faceCx + 128, H - 70, 34, 60, -0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  drawTrophy(ctx, faceCx - 150, H - 62, 1.25);
  drawPint(ctx, faceCx + 150, H - 50, 1.25);
  ctx.fillStyle = "#f1c7a0"; ctx.strokeStyle = "#222"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(faceCx - 118, H - 52, 17, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(faceCx + 122, H - 40, 17, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

function drawWildHair(ctx, cx, cy, rx, ry) {
  ctx.save();
  ctx.fillStyle = "#f2f2f2"; ctx.strokeStyle = "#8a8a8a"; ctx.lineWidth = 2.5;
  // halo of fluffy puffs around the top and sides of the head
  const puffs = [];
  for (let i = 0; i <= 16; i++) {
    const a = Math.PI * (0.95 + (i / 16) * 1.1);
    const rr = 1.22 + (i % 2) * 0.16;
    puffs.push([cx + Math.cos(a) * rx * rr, cy + Math.sin(a) * ry * rr, 26 + (i % 3) * 6]);
  }
  for (const s of [-1, 1]) { puffs.push([cx + s * rx * 1.28, cy + ry * 0.35, 30]); puffs.push([cx + s * rx * 1.2, cy + ry * 0.7, 24]); }
  for (const [x, y, r] of puffs) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  ctx.strokeStyle = "rgba(120,120,120,.55)";
  for (const [x, y, r] of puffs) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); }
  ctx.restore();
}

export async function renderSnapStyle(canvas, src, style, winnerName = "") {
  const im = typeof src === "string" ? await loadImage(src) : src;
  const W = 480, H = 600;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  const name = String(winnerName || "").slice(0, 18);
  if (style === "genius") {
    drawGeniusScene(ctx, W, H);
    const cx = W / 2, cy = 318, rx = 92, ry = 112;
    drawWildHair(ctx, cx, cy, rx, ry);
    drawGeniusBody(ctx, W, H, cx, cy);
    ctx.save(); ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.clip();
    const r = coverRect(im, (rx * 2) / (ry * 2));
    ctx.drawImage(im, r.sx, r.sy, r.sw, r.sh, cx - rx, cy - ry, rx * 2, ry * 2);
    ctx.restore();
    ctx.lineWidth = 7; ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 3; ctx.strokeStyle = "#222"; ctx.beginPath(); ctx.ellipse(cx, cy, rx + 5, ry + 5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "#ffd23f"; ctx.strokeStyle = "#5a3a05"; ctx.lineWidth = 4;
    ctx.fillRect(60, H - 72, W - 120, 48); ctx.strokeRect(60, H - 72, W - 120, 48);
    ctx.fillStyle = "#2a1260"; ctx.font = "900 28px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("🧠 PUB GENIUS" + (name ? " · " + name : ""), W / 2, H - 47, W - 140);
    goldFrame(ctx, W, H, 6);
    credit(ctx, W, H);
    return canvas;
  }
  const px = 26, py = 26, pw = W - 52, ph = H - 52 - 70;
  ctx.fillStyle = "#120a2e"; ctx.fillRect(0, 0, W, H);
  if (style === "ink") {
    const p = portraitPixels(im, pw, ph);
    const mask = inkEdges(p.data, pw, ph, 110);
    posterise(p.data, 5); saturate(p.data, 1.25);
    applyInk(p.data, mask, 0.88);
    p.ctx.putImageData(p.data, 0, 0);
    ctx.drawImage(p.c, px, py);
    ribbon(ctx, W, H - 86, "CARTOON INK" + (name ? " · " + name : ""), "#1d1d2b");
  } else if (style === "pop") {
    const p = portraitPixels(im, pw, ph);
    saturate(p.data, 1.7); posterise(p.data, 6);
    p.ctx.putImageData(p.data, 0, 0);
    centreBulge(p.c, 0.24);
    ctx.drawImage(p.c, px, py);
    ctx.save(); ctx.globalCompositeOperation = "overlay"; ctx.fillStyle = "rgba(255,63,209,.35)"; ctx.fillRect(px, py, pw, ph / 2); ctx.fillStyle = "rgba(45,243,255,.35)"; ctx.fillRect(px, py + ph / 2, pw, ph / 2); ctx.restore();
    halftone(ctx, px, py, pw, ph, 10);
    burst(ctx, W - 108, 112, 92, 62, 14, "#ffd23f", "#c8102e");
    ctx.save(); ctx.translate(W - 108, 112); ctx.rotate(-0.18); ctx.fillStyle = "#c8102e"; ctx.font = "900 30px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("PUB", 0, -16); ctx.fillText("CHAMP!", 0, 16); ctx.restore();
    ribbon(ctx, W, H - 86, "CARICATURE POP" + (name ? " · " + name : ""), "#7a1fa2");
  } else {
    drawCover(ctx, im, px, py, pw, ph);
    ribbon(ctx, W, H - 86, "🏆 WINNER" + (name ? " · " + name : ""), "#c8102e");
  }
  goldFrame(ctx, W, H);
  credit(ctx, W, H);
  return canvas;
}

export function canvasToCappedDataURL(canvas, max = SELFIE_MAX_CHARS) {
  for (const q of [0.82, 0.74, 0.66, 0.58, 0.5, 0.42, 0.34]) { const u = canvas.toDataURL("image/jpeg", q); if (u.length <= max) return u; }
  const c = document.createElement("canvas"); c.width = Math.round(canvas.width * 0.75); c.height = Math.round(canvas.height * 0.75);
  c.getContext("2d").drawImage(canvas, 0, 0, c.width, c.height);
  for (const q of [0.6, 0.5, 0.4, 0.3]) { const u = c.toDataURL("image/jpeg", q); if (u.length <= max) return u; }
  return null;
}

export function samplePortrait(winner) {
  if (winner && validSelfie(winner.selfie)) return winner.selfie;
  const c = document.createElement("canvas"); c.width = 480; c.height = 600;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 0, 600); g.addColorStop(0, "#2df3ff"); g.addColorStop(1, "#5a0b4a");
  ctx.fillStyle = g; ctx.fillRect(0, 0, 480, 600);
  ctx.fillStyle = "#2a1a4a"; ctx.beginPath(); ctx.ellipse(240, 560, 190, 130, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = "#f1c7a0"; ctx.fillRect(210, 360, 60, 90);
  ctx.beginPath(); ctx.ellipse(240, 270, 120, 145, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#4a2c17"; ctx.beginPath(); ctx.ellipse(240, 160, 122, 60, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = "#fff"; for (const x of [195, 285]) { ctx.beginPath(); ctx.ellipse(x, 260, 22, 15, 0, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = "#203050"; for (const x of [198, 288]) { ctx.beginPath(); ctx.arc(x, 262, 8, 0, Math.PI * 2); ctx.fill(); }
  ctx.strokeStyle = "#7a3b2e"; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(240, 310, 55, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
  ctx.fillStyle = "#e8a58c"; ctx.beginPath(); ctx.ellipse(240, 300, 16, 12, 0, 0, Math.PI * 2); ctx.fill();
  return c.toDataURL("image/jpeg", 0.85);
}

export function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type || "image/")) return reject(new Error("not an image"));
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error("read failed"));
    fr.readAsDataURL(file);
  });
}


// Cartoon white-gloved hand slamming a glossy red dome buzzer (Gavin, 26 Dec 2026: "Pic of a buzzer ? Finger !"). Inline SVG, unique gradient ids per copy.
const BUZZER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" class="buzzer-ico" viewBox="0 0 96 96" aria-hidden="true" focusable="false">
  <defs>
    <radialGradient id="bzDome" cx="38%" cy="28%" r="75%">
      <stop offset="0" stop-color="#ff9aa6"/><stop offset=".28" stop-color="#ff3b52"/><stop offset=".7" stop-color="#d3122f"/><stop offset="1" stop-color="#7a0618"/>
    </radialGradient>
    <linearGradient id="bzChrome" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f4f7fb"/><stop offset=".35" stop-color="#aeb8c6"/><stop offset=".6" stop-color="#5d6675"/><stop offset="1" stop-color="#232833"/>
    </linearGradient>
    <linearGradient id="bzRim" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#6b7382"/><stop offset=".3" stop-color="#ffffff"/><stop offset=".55" stop-color="#9aa3b1"/><stop offset=".8" stop-color="#e9edf3"/><stop offset="1" stop-color="#4d5563"/>
    </linearGradient>
    <linearGradient id="bzGlove" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#f1f3f8"/><stop offset="1" stop-color="#c9cfdd"/>
    </linearGradient>
    <radialGradient id="bzGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#ff3fd1" stop-opacity=".55"/><stop offset="1" stop-color="#ff3fd1" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <ellipse cx="44" cy="60" rx="42" ry="32" fill="url(#bzGlow)"/>
  <!-- chrome base -->
  <ellipse cx="42" cy="80" rx="36" ry="9" fill="#0d0f14"/>
  <path d="M6 66 L6 79 Q6 88 42 88 Q78 88 78 79 L78 66 Z" fill="url(#bzChrome)" stroke="#15181f" stroke-width="1.6"/>
  <ellipse cx="42" cy="66" rx="36" ry="9.5" fill="url(#bzRim)" stroke="#15181f" stroke-width="1.6"/>
  <ellipse cx="42" cy="66" rx="30" ry="7" fill="#2a2f3a"/>
  <!-- glossy red dome -->
  <path d="M13 64 C13 40 25 30 42 30 C59 30 71 40 71 64 C71 69 58 72 42 72 C26 72 13 69 13 64 Z" fill="url(#bzDome)" stroke="#4a0310" stroke-width="2"/>
  <ellipse cx="30" cy="43" rx="10" ry="5" transform="rotate(-26 30 43)" fill="#ffffff" opacity=".6"/>
  <path d="M18 60 C20 50 24 44 28 41" stroke="#ffb3bc" stroke-width="2.2" stroke-linecap="round" fill="none" opacity=".6"/>
  <!-- neon impact sparks -->
  <g stroke="#fff36b" stroke-width="3.2" stroke-linecap="round">
    <path d="M12 30 L5 22"/><path d="M21 20 L18 10"/><path d="M33 15 L32 5"/>
    <path d="M8 44 L1 44"/>
  </g>
  <g fill="#2df3ff"><path d="M26 7 l1.6 3.6 3.6 1.6 -3.6 1.6 -1.6 3.6 -1.6 -3.6 -3.6 -1.6 3.6 -1.6z"/></g>
  <g fill="#ff5cf0"><path d="M12 15 l1.4 3.1 3.1 1.4 -3.1 1.4 -1.4 3.1 -1.4 -3.1 -3.1 -1.4 3.1 -1.4z"/></g>
  <g stroke="#fff36b" stroke-width="2.6" stroke-linecap="round"><path d="M36 50 L31 55"/><path d="M52 51 L56 57"/></g>
  <!-- cartoon white-gloved hand slamming down: bold ink outline -->
  <g stroke="#14121c" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" fill="url(#bzGlove)">
    <!-- cuff -->
    <path d="M66 -2 L92 -2 L94 12 Q80 17 64 13 Z"/>
    <!-- back of hand / wrist -->
    <path d="M65 11 Q80 15 93 10 L95 24 Q95 36 86 40 L70 42 Q60 42 58 33 L60 20 Z"/>
    <!-- curled fingers on the outer side -->
    <path d="M84 22 Q95 21 95 29 Q95 36 85 36 Z"/>
    <path d="M82 34 Q93 34 91 41 Q89 46 80 44 Z"/>
    <!-- thumb folded across the front -->
    <path d="M62 30 Q72 26 82 31 Q84 37 76 39 Q66 40 61 36 Z"/>
    <!-- chunky index finger pointing straight down, pressing the dome -->
    <path d="M60 24 L52 44 Q49 51 42 48 Q36 45 39 38 L47 20 Q50 14 56 17 Q62 19 60 24 Z"/>
  </g>
  <!-- glove seam lines -->
  <g stroke="#9aa2b5" stroke-width="1.4" stroke-linecap="round" fill="none">
    <path d="M67 6 Q79 9 91 5"/>
    <path d="M86 29 L93 28"/><path d="M84 40 L90 39"/>
    <path d="M50 24 L44 38"/>
  </g>
  <!-- cuff band highlight -->
  <path d="M66 1 L91 1" stroke="#ff3fd1" stroke-width="2" stroke-linecap="round" opacity=".8"/>
</svg>`;
let buzzerSeq = 0;
export function buzzerIconSVG(cls = "") {
  const n = ++buzzerSeq;
  return BUZZER_SVG.replace(/class="buzzer-ico"/, 'class="buzzer-ico' + (cls ? " " + cls : "") + '"')
    .replace(/id="(bz[A-Za-z]+)"/g, 'id="$1_' + n + '"')
    .replace(/url\(#(bz[A-Za-z]+)\)/g, 'url(#$1_' + n + ')');
}

// ---------------- UI: landlord podium controls, break screens, winner spotlight ----------------
function el(html) { const d = document.createElement("div"); d.innerHTML = html.trim(); return d.firstElementChild; }

export function landlordControlsHTML(scope) {
  return '<div class="ll-addons" data-testid="landlord-addons" data-scope="' + scope + '">' +
    '<div class="ll-title">🍻 LANDLORD ADD-ONS</div>' +
    '<div class="ll-row"><button type="button" class="btn ll-btn ll-bonus" data-bonus="5" data-testid="bonus-5">' + buzzerIconSVG("ll-buzzer-ico") + '<span>Buzzer Bonus: 5 Qs</span></button>' +
    '<button type="button" class="btn ll-btn ll-bonus" data-bonus="10" data-testid="bonus-10">' + buzzerIconSVG("ll-buzzer-ico") + '<span>Buzzer Bonus: 10 Qs</span></button></div>' +
    '<div class="ll-row ll-breakrow"><span class="ll-lbl">🍺 Refreshment Break</span>' +
    [5, 10, 15].map(m => '<button type="button" class="btn ll-btn ll-brk" data-break="' + m + '" data-testid="break-' + m + '">' + m + ' min</button>').join("") +
    '<button type="button" class="btn ll-btn ll-next hidden" data-break-end data-testid="break-end">▶ Start Next Round Now</button></div>' +
    '<div class="ll-row ll-specials"><input type="password" inputmode="numeric" maxlength="4" class="pin ll-pin" placeholder="PIN" aria-label="Owner PIN for pub specials" data-testid="specials-pin">' +
    '<input type="text" maxlength="90" class="ll-special-in" placeholder="Pub specials line for the break screen" aria-label="Pub specials line" data-testid="specials-input">' +
    '<button type="button" class="btn ll-btn" data-specials-save data-testid="specials-save">Save specials</button><span class="ll-msg" data-specials-msg></span></div>' +
    '<div class="ll-row"><button type="button" class="btn ll-btn ll-snap" data-snap-open data-testid="snap-open">📸 Snap Winner\'s Pic</button>' +
    '<button type="button" class="btn ll-btn ll-hide hidden" data-spot-clear data-testid="spot-clear">✖ Hide pic on TV</button></div>' +
    '<div class="ll-snapbox hidden" data-snapbox data-testid="snapbox">' +
    '<input type="file" accept="image/*" capture="environment" class="hidden" data-snap-file aria-label="Snap winner\'s pic">' +
    '<div class="ll-row"><button type="button" class="btn ll-btn" data-snap-pick>📷 Take / choose photo</button><button type="button" class="btn ll-btn" data-snap-sample data-testid="snap-sample">🙂 Use winner selfie / sample</button></div>' +
    '<canvas class="ll-preview" width="480" height="600" data-snap-canvas data-testid="snap-preview"></canvas>' +
    '<div class="ll-row ll-styles">' + SNAP_STYLES.map(s => '<button type="button" class="btn ll-btn ll-style" data-style="' + s.id + '" data-testid="style-' + s.id + '">' + s.label + "</button>").join("") + "</div>" +
    '<div class="ll-row"><button type="button" class="btn ll-btn primary" data-snap-tv data-testid="snap-tv">📺 Show on TV</button>' +
    '<a class="btn ll-btn" download="pub-quiz-winner-JS47.jpg" data-snap-dl data-testid="snap-dl">⬇ Download / Save Pic</a>' +
    '<button type="button" class="btn ll-btn" data-snap-close>Close</button></div>' +
    '<div class="ll-msg" data-snap-msg></div></div>' +
    "</div>";
}

/**
 * Mount landlord add-on controls into a podium container.
 * opts: { send(msg), isLandlord() -> bool, getState() -> st, getOffset() -> ms, scope }
 */
export function mountLandlordAddons(container, opts) {
  if (!container) return { update() {} };
  container.innerHTML = landlordControlsHTML(opts.scope || "x");
  const root = container.firstElementChild;
  const q = (s) => root.querySelector(s);
  let photo = null, style = "original", rendering = 0;
  const snapMsg = (t) => { q("[data-snap-msg]").textContent = t || ""; };

  root.addEventListener("click", async (e) => {
    const b = e.target.closest("button, a"); if (!b || !root.contains(b)) return;
    if (b.dataset.bonus) opts.send({ t: "buzzerBonus", count: Number(b.dataset.bonus) });
    else if (b.dataset.break) opts.send({ t: "breakStart", minutes: Number(b.dataset.break) });
    else if (b.hasAttribute("data-break-end")) opts.send({ t: "breakEnd" });
    else if (b.hasAttribute("data-spot-clear")) opts.send({ t: "spotlightClear" });
    else if (b.hasAttribute("data-specials-save")) {
      const pin = q(".ll-pin").value.trim();
      opts.send({ t: "breakSpecials", text: q(".ll-special-in").value, pin });
      q("[data-specials-msg]").textContent = "Saving…";
    } else if (b.hasAttribute("data-snap-open")) {
      q("[data-snapbox]").classList.remove("hidden");
      if (!photo) await useSample();
    } else if (b.hasAttribute("data-snap-close")) q("[data-snapbox]").classList.add("hidden");
    else if (b.hasAttribute("data-snap-pick")) q("[data-snap-file]").click();
    else if (b.hasAttribute("data-snap-sample")) await useSample();
    else if (b.dataset.style) { style = b.dataset.style; await redraw(); }
    else if (b.hasAttribute("data-snap-tv")) {
      await redraw();
      const u = canvasToCappedDataURL(q("[data-snap-canvas]"));
      if (!u) return snapMsg("Picture too big to send — try another photo");
      opts.send({ t: "spotlight", image: u, style });
      snapMsg("📺 Sent to the TV Winner Spotlight");
    }
  });
  q("[data-snap-file]").addEventListener("change", async (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    try { photo = await fileToDataURL(f); await redraw(); snapMsg(""); } catch { snapMsg("Couldn't read that photo — try again"); }
    e.target.value = "";
  });
  async function useSample() {
    const st = opts.getState();
    photo = samplePortrait(st && st.winner);
    await redraw();
  }
  async function redraw() {
    if (!photo) return;
    const my = ++rendering;
    const st = opts.getState();
    const c = q("[data-snap-canvas]");
    await renderSnapStyle(c, photo, style, st && st.winner ? st.winner.name : "");
    if (my !== rendering) return;
    root.querySelectorAll("[data-style]").forEach(x => x.classList.toggle("on", x.dataset.style === style));
    const dl = q("[data-snap-dl]");
    dl.href = c.toDataURL("image/jpeg", 0.9);
    dl.download = "pub-quiz-winner-" + style + "-JS47.jpg";
    root.dataset.style = style;
  }
  function update(st, note) {
    if (!st) return;
    const onBreak = !!st.brk;
    q("[data-break-end]").classList.toggle("hidden", !onBreak);
    root.querySelectorAll("[data-break]").forEach(x => x.classList.toggle("on", onBreak && st.brk.minutes === Number(x.dataset.break)));
    q("[data-spot-clear]").classList.toggle("hidden", !st.spotlight);
    const inp = q(".ll-special-in");
    if (document.activeElement !== inp && !inp.dataset.touched) inp.value = st.breakSpecials || "";
    if (note) { q("[data-specials-msg]").textContent = note; }
  }
  q(".ll-special-in").addEventListener("input", (e) => { e.target.dataset.touched = "1"; });
  return { update, root, specialsMsg: (t) => { q("[data-specials-msg]").textContent = t; } };
}

/** TV Refreshment Break promo screen. */
export function ensureBreakTV(stage) {
  let s = document.getElementById("breakTV");
  if (s) return s;
  s = el('<section id="breakTV" class="screen breaktv hidden" data-testid="break-tv">' +
    '<div class="bt-head">🍺 REFRESHMENT BREAK 🍺</div>' +
    neonSignHTML() +
    '<div class="bt-mid">' +
    '<div class="bt-qr"><img alt="QR code for Arcades on Acid" src="/qr.svg?text=' + encodeURIComponent(HUB_URL) + '" data-testid="break-qr"><div class="bt-qrtxt">📱 Scan to play free<br>on your phone</div><div class="bt-url">arcades-on-acid-hub.onrender.com</div></div>' +
    showcaseHTML() +
    "</div>" +
    '<div class="bt-count" data-testid="break-count">Next round back in <b data-break-clock>--:--</b></div>' +
    '<div class="bt-ticker"><span data-break-specials data-testid="break-specials"></span></div>' +
    '<div class="bt-credit">JS47</div>' +
    "</section>");
  stage.appendChild(s);
  return s;
}

/** Phone Refreshment Break hold card. */
export function ensureBreakPhone(main, isLandlord) {
  let s = document.getElementById("breakPhone");
  if (s) return s;
  s = el('<section id="breakPhone" class="pscreen center breakphone hidden" data-testid="break-phone">' +
    '<div class="bp-title">🍺 Refreshment Break</div>' +
    '<div class="bp-back">back in <b data-break-clock>--:--</b></div>' +
    '<div class="bp-specials" data-break-specials></div>' +
    '<a class="btn primary wide bp-link" href="' + HUB_URL + '" target="_blank" rel="noopener" data-testid="break-hub-link">🕹️ Explore Arcades on Acid while you wait</a>' +
    '<div class="bp-games">' + SHOWCASE.map(g => '<span>' + g.icon + " " + esc(g.name) + "</span>").join("") + "</div>" +
    '<button type="button" class="btn amber wide hidden" data-break-end data-testid="break-end-phone">▶ Start Next Round Now</button>' +
    "</section>");
  main.appendChild(s);
  return s;
}

let rotateTimer = null, rotateIdx = 0;
export function startShowcaseRotation(root) {
  if (rotateTimer) return;
  rotateTimer = setInterval(() => {
    const cards = root.querySelectorAll(".showcard"), dots = root.querySelectorAll(".showdots i");
    if (!cards.length) return;
    rotateIdx = (rotateIdx + 1) % cards.length;
    cards.forEach((c, i) => c.classList.toggle("on", i === rotateIdx));
    dots.forEach((d, i) => d.classList.toggle("on", i === rotateIdx));
  }, 3500);
}
export function stopShowcaseRotation() { clearInterval(rotateTimer); rotateTimer = null; }

export function paintBreakClock(root, st, offset) {
  if (!st || !st.brk) return;
  const left = st.brk.endsAt - (Date.now() + (offset || 0));
  root.querySelectorAll("[data-break-clock]").forEach(c => { c.textContent = mmss(left); });
  root.querySelectorAll("[data-break-specials]").forEach(c => { c.textContent = st.breakSpecials ? "🍻 " + st.breakSpecials : ""; });
}

/** TV podium Winner Spotlight. */
export function paintSpotlightTV(winnerSection, st) {
  let box = document.getElementById("tvSpotlight");
  if (!st || !st.spotlight || !winnerSection) { if (box) box.classList.add("hidden"); return; }
  if (!box) {
    box = el('<div id="tvSpotlight" class="tvspot hidden" data-testid="tv-spotlight"><div class="tvspot-kicker">📸 WINNER SPOTLIGHT</div><img alt="Winner spotlight picture" data-spot-img><div class="tvspot-name" data-spot-name></div></div>');
    winnerSection.appendChild(box);
  }
  const img = box.querySelector("[data-spot-img]");
  if (img.getAttribute("src") !== st.spotlight.image) img.setAttribute("src", st.spotlight.image);
  const label = (SNAP_STYLES.find(s => s.id === st.spotlight.style) || {}).label || "";
  box.querySelector("[data-spot-name]").textContent = "🥇 " + (st.spotlight.name || "") + (label ? " · " + label : "");
  box.dataset.style = st.spotlight.style;
  box.classList.remove("hidden");
  winnerSection.classList.add("has-spotlight");
}
export function clearSpotlightClass(winnerSection) { if (winnerSection) winnerSection.classList.remove("has-spotlight"); }
