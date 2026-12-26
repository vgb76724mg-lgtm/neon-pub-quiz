// Neon Pub Quiz — finale helpers: optional quick selfie, illustrated avatar card, pixelated winner reveal. Credit: JS47.
export const SELFIE_KEY = "npq.selfie.v1";
export const SELFIE_MAX_CHARS = 45 * 1024;
export const SELFIE_SIZE = 240;

export function validSelfie(s) {
  return typeof s === "string" && s.length <= SELFIE_MAX_CHARS && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s);
}

/** Centre-crop + resize any picked photo to a 240x240 JPEG, stepping quality down until the data URL is under ~45 KB. */
export function shrinkSelfie(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type || "image/")) return reject(new Error("not an image"));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = SELFIE_SIZE; c.height = SELFIE_SIZE;
        const ctx = c.getContext("2d");
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = (img.naturalWidth - side) / 2, sy = (img.naturalHeight - side) / 2;
        ctx.fillStyle = "#1a0f3a"; ctx.fillRect(0, 0, SELFIE_SIZE, SELFIE_SIZE);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, SELFIE_SIZE, SELFIE_SIZE);
        let out = "";
        for (const q of [0.72, 0.64, 0.56, 0.48, 0.4, 0.32]) { out = c.toDataURL("image/jpeg", q); if (out.length <= SELFIE_MAX_CHARS) break; }
        URL.revokeObjectURL(url);
        if (!validSelfie(out)) return reject(new Error("too big"));
        resolve(out);
      } catch (e) { URL.revokeObjectURL(url); reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
    img.src = url;
  });
}

const PALETTE = [["#ff3fd1", "#5a0b4a"], ["#2df3ff", "#063a4a"], ["#ffc23d", "#5a3a05"], ["#7dff6b", "#0d4410"], ["#b18cff", "#2a1260"]];
function hash(s) { let h = 0; for (const ch of String(s || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }
export function initialsOf(name) {
  const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
  const s = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] || "?").slice(0, 2);
  return s.toUpperCase();
}

const avatarImgCache = new Map();
function loadImg(src) {
  if (avatarImgCache.has(src)) return avatarImgCache.get(src);
  const pr = new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  avatarImgCache.set(src, pr);
  return pr;
}

/**
 * Draw a player's portrait onto a square canvas: their selfie if they added one, otherwise a crisp,
 * bold, high-contrast illustrated avatar card (cast sprite or emoji badge + initials, neon pub frame).
 */
export async function drawPortrait(canvas, p, size = 480) {
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext("2d");
  const [neon, deep] = PALETTE[hash(p && (p.pid || p.name)) % PALETTE.length];
  if (p && validSelfie(p.selfie)) {
    const im = await loadImg(p.selfie);
    if (im) {
      ctx.drawImage(im, 0, 0, size, size);
      ctx.lineWidth = size * 0.035; ctx.strokeStyle = neon; ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, size - ctx.lineWidth, size - ctx.lineWidth);
      return "selfie";
    }
  }
  const g = ctx.createRadialGradient(size / 2, size * 0.42, size * 0.05, size / 2, size / 2, size * 0.72);
  g.addColorStop(0, neon); g.addColorStop(0.55, deep); g.addColorStop(1, "#07041a");
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  // neon pub frame
  ctx.lineWidth = size * 0.045; ctx.strokeStyle = "#ffd23f"; ctx.strokeRect(size * 0.035, size * 0.035, size * 0.93, size * 0.93);
  ctx.lineWidth = size * 0.014; ctx.strokeStyle = neon; ctx.strokeRect(size * 0.085, size * 0.085, size * 0.83, size * 0.83);
  const a = (p && p.avatar) || "";
  let drew = false;
  if (/^[a-z0-9_]+$/.test(a)) {
    const im = await loadImg("/avatars/" + a + ".svg");
    if (im) { ctx.drawImage(im, size * 0.17, size * 0.12, size * 0.66, size * 0.66); drew = true; }
  }
  if (!drew) {
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = Math.round(size * 0.46) + "px 'Segoe UI Emoji','Apple Color Emoji',sans-serif";
    ctx.fillText(a && !/^[a-z0-9_]+$/.test(a) ? a : "🍺", size / 2, size * 0.44);
  }
  // initials badge
  const bw = size * 0.46, bh = size * 0.2, bx = (size - bw) / 2, by = size * 0.73;
  ctx.fillStyle = "#0b0620"; ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = size * 0.014;
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, bh / 2) : ctx.rect(bx, by, bw, bh); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "900 " + Math.round(size * 0.13) + "px system-ui, sans-serif";
  ctx.fillText(initialsOf(p && p.name), size / 2, by + bh / 2 + size * 0.005);
  return "avatar";
}

/** Chunky pixelation: shrink to blocks x blocks then blow back up with smoothing off. */
export function pixelateTo(dest, src, blocks) {
  const ctx = dest.getContext("2d");
  const size = dest.width;
  if (blocks >= size) { ctx.imageSmoothingEnabled = true; ctx.clearRect(0, 0, size, size); ctx.drawImage(src, 0, 0, size, size); return; }
  const small = document.createElement("canvas");
  small.width = blocks; small.height = blocks;
  const sctx = small.getContext("2d");
  sctx.imageSmoothingEnabled = true;
  sctx.drawImage(src, 0, 0, blocks, blocks);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(small, 0, 0, blocks, blocks, 0, 0, size, size);
}

export const REVEAL_STEPS = [
  { at: 0, blocks: 8, caption: "❓ WHAT'S THIS?!" },
  { at: 1300, blocks: 14, caption: "Wait a second..." },
  { at: 2600, blocks: 24, caption: "Hang on, we know that face..." },
  { at: 3900, blocks: 42, caption: "Hang on, we know that face..." },
  { at: 5200, blocks: 80, caption: "No way..." },
  { at: 6500, blocks: 9999, caption: "IT'S THE WINNER!! 🥇" },
];

export function revealStepAt(elapsedMs) {
  let s = REVEAL_STEPS[0];
  for (const st of REVEAL_STEPS) if (elapsedMs >= st.at) s = st;
  return s;
}

/**
 * Wire the optional selfie controls (join screen + Settings) for a phone.
 * opts: { sock, isJoined: () => bool, onChange: (selfie|null) => void }
 */
export function mountSelfieControls(opts) {
  const inputs = [...document.querySelectorAll("input.selfieFile")];
  const readSaved = () => { try { const v = JSON.parse(localStorage.getItem(SELFIE_KEY)); return validSelfie(v) ? v : null; } catch { return null; } };
  let current = readSaved();
  const paint = () => {
    document.querySelectorAll(".selfiePrev").forEach(el => {
      el.innerHTML = current ? '<img src="' + current + '" alt="Your selfie">' : "";
      el.classList.toggle("hidden", !current);
    });
    document.querySelectorAll(".selfieAdd").forEach(b => { b.textContent = current ? "📸 Change selfie" : "📸 Add quick selfie (optional)"; });
    document.querySelectorAll(".selfieClear").forEach(b => b.classList.toggle("hidden", !current));
  };
  const save = (v) => {
    current = v;
    try { if (v) localStorage.setItem(SELFIE_KEY, JSON.stringify(v)); else localStorage.removeItem(SELFIE_KEY); } catch {}
    paint();
    if (opts.isJoined()) opts.sock.send({ t: "selfie", selfie: v });
    opts.onChange && opts.onChange(v);
  };
  document.querySelectorAll(".selfieAdd").forEach(b => b.onclick = () => { const inp = b.parentElement.querySelector("input.selfieFile") || inputs[0]; if (inp) inp.click(); });
  document.querySelectorAll(".selfieClear").forEach(b => b.onclick = () => save(null));
  inputs.forEach(inp => inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    inp.value = "";
    if (!f) return;
    try { save(await shrinkSelfie(f)); } catch { document.querySelectorAll(".selfieMsg").forEach(m => { m.textContent = "Couldn't read that photo — try another"; }); }
  });
  paint();
  return { get: () => current, set: (v) => { current = validSelfie(v) ? v : null; paint(); }, refresh: paint };
}

/**
 * Pixelated winner reveal painter shared by /tv and /play.
 * ids: { root, canvas, caption, kicker, win, name, score, confetti }
 */
export function createWinnerRevealPainter(ids) {
  let portrait = null, portraitKey = "", raf = 0, lastBlocks = -1, confettiDone = false;
  const src = document.createElement("canvas");
  function confetti(el) {
    if (!el || confettiDone) return;
    confettiDone = true;
    const cols = ["#ffd23f", "#ff3fd1", "#2df3ff", "#7dff6b", "#ff8a3d"];
    el.innerHTML = Array.from({ length: 36 }, (_, i) => '<i style="left:' + ((i * 29) % 100) + '%;background:' + cols[i % cols.length] + ';animation-delay:' + ((i % 9) * 0.22).toFixed(2) + 's"></i>').join("");
  }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; lastBlocks = -1; confettiDone = false; portraitKey = ""; }
  function paint(st, offset) {
    const w = st.revealWinner; if (!w) return;
    const key = w.pid + "|" + (w.selfie ? w.selfie.length : 0) + "|" + (w.avatar || "");
    if (key !== portraitKey) {
      portraitKey = key; lastBlocks = -1;
      portrait = null;
      drawPortrait(src, w, 480).then(() => { portrait = src; lastBlocks = -1; });
    }
    const tick = () => {
      raf = 0;
      if (!document.getElementById(ids.root) || document.getElementById(ids.root).classList.contains("hidden")) return;
      const elapsed = (Date.now() + offset - st.startedAt) / (st.timeScale || 1);
      const step = revealStepAt(elapsed);
      const revealed = step.blocks >= 9999;
      const cv = document.getElementById(ids.canvas);
      if (portrait && step.blocks !== lastBlocks) { pixelateTo(cv, portrait, step.blocks); lastBlocks = step.blocks; }
      document.getElementById(ids.caption).textContent = step.caption;
      document.getElementById(ids.kicker).textContent = revealed ? "🥇 IT'S THE WINNER!!" : "❓ BONUS PICTURE ROUND — WHAT'S THIS?!";
      document.getElementById(ids.root).classList.toggle("revealed", revealed);
      const win = document.getElementById(ids.win);
      win.classList.toggle("hidden", !revealed);
      if (revealed) {
        document.getElementById(ids.name).textContent = w.name;
        document.getElementById(ids.score).textContent = w.score + " points" + (w.byTiebreak ? " · won the buzzer tie-breaker" : "");
        const cf = document.getElementById(ids.confetti);
        if (cf) { cf.classList.remove("hidden"); confetti(cf); }
      } else { const cf = document.getElementById(ids.confetti); if (cf) cf.classList.add("hidden"); }
      if (!revealed || !portrait) raf = requestAnimationFrame(tick);
    };
    if (!raf) raf = requestAnimationFrame(tick);
  }
  return { paint, stop };
}
