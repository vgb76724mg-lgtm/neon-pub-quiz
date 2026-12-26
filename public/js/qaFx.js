// Neon Pub Quiz — Q&A presentation FX, room-aware TV layout, Safe Tumbler phone selector (26 Dec 2026, JS47).
// Zero dependencies. Credit: JS47.

export const FX_ALL = ["fx-cascade", "fx-flip", "fx-focus", "fx-split", "fx-holo"];
export const FX_MODES = ["mix", "holo", "cascade", "off"];
const FX_KEY = "npq.questionFx.v1";
const STYLE_KEY = "npq.answerStyle.v1";
const HINT_KEY = "npq.tumblerHintSeen.v1";
const LETTERS = ["A", "B", "C", "D"];
const SWIPE_STEP_PX = 48; // weighty swipe: px of thumb travel per detent
const WHEEL_COOLDOWN_MS = 160; // one wheel detent per ~160ms
const CLS = ["a", "b", "c", "d"];

const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function getFxMode() { const m = lsGet(FX_KEY, "mix"); return FX_MODES.includes(m) ? m : "mix"; }
export function setFxMode(m) { if (FX_MODES.includes(m)) lsSet(FX_KEY, m); }
export function getAnswerStyle() { return lsGet(STYLE_KEY, "buttons") === "tumbler" ? "tumbler" : "buttons"; }
export function setAnswerStyle(s) { lsSet(STYLE_KEY, s === "tumbler" ? "tumbler" : "buttons"); }

function reducedMotion() {
  if (document.body.classList.contains("reduce")) return true;
  try { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

// ---------- shuffle bag: every effect once per bag, never the same twice in a row ----------
export function makeShuffleBag(items = FX_ALL, rnd = Math.random) {
  let bag = [], last = null;
  function refill() {
    bag = items.slice();
    for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    if (bag.length > 1 && bag[0] === last) { const k = 1 + Math.floor(rnd() * (bag.length - 1)); [bag[0], bag[k]] = [bag[k], bag[0]]; }
  }
  return {
    next() { if (!bag.length) refill(); const v = bag.shift(); last = v; return v; },
    /** Take a specific item out of the bag (used when holo is favoured) so it isn't repeated straight after. */
    take(v) { if (!bag.length) refill(); bag = bag.filter(x => x !== v); last = v; return v; },
    get last() { return last; },
  };
}
const bags = {};
function bagFor(scope) { return bags[scope] || (bags[scope] = makeShuffleBag()); }

export function isSpecialQuestion(st, tie) {
  if (!st) return false;
  if (tie || String(st.phase || "").startsWith("tiebreak")) return true;
  const q = st.q; if (!q) return false;
  const total = Number(q.total) || 0, num = Number(q.number) || 0;
  return total > 0 && num > 0 && num > total - 5;
}

export function pickFx(scope, st, tie) {
  const mode = getFxMode();
  if (mode === "off" || reducedMotion()) return "";
  if (mode === "holo") return "fx-holo";
  if (mode === "cascade") return "fx-cascade";
  const bag = bagFor(scope);
  if (isSpecialQuestion(st, tie) && bag.last !== "fx-holo") return bag.take("fx-holo");
  return bag.next();
}

// ---------- room-aware layout ----------
export function needsStacked(options) {
  const a = (options || []).map(o => String(o ?? ""));
  if (a.length < 2) return false;
  return Math.max(...a.map(s => s.length)) > 24 || a.reduce((n, s) => n + s.length, 0) > 72;
}

// ---------- entrance FX ----------
const FX_CLASSES = FX_ALL;
const played = new WeakMap(); // screen -> last key played

function clearFx(screen) {
  screen.classList.remove(...FX_CLASSES);
  screen.querySelectorAll(".qafx-layer").forEach(e => e.remove());
  screen.querySelectorAll(".fxback, .fxglint, .fxtrace, .fxunder").forEach(e => e.remove());
}

function layerFor(screen, fx) {
  const layer = document.createElement("div");
  layer.className = "qafx-layer";
  layer.setAttribute("aria-hidden", "true");
  if (fx === "fx-cascade") layer.innerHTML = '<div class="qafx-dim"></div><div class="qafx-flare"></div>';
  else if (fx === "fx-focus") layer.innerHTML = '<div class="qafx-beam"></div>';
  else if (fx === "fx-split") layer.innerHTML = '<div class="qafx-half top"></div><div class="qafx-half bot"></div><div class="qafx-bar"></div>';
  else if (fx === "fx-holo") layer.innerHTML = '<div class="qafx-cone"></div><div class="qafx-scan"></div><div class="qafx-emitter"><i></i></div>';
  screen.appendChild(layer);
}

function decorateAnswers(answers, fx) {
  if (!answers) return;
  const btns = [...answers.querySelectorAll(":scope > .ans")];
  btns.forEach((b, i) => {
    if (fx === "fx-flip") {
      const back = document.createElement("span"); back.className = "fxback"; back.setAttribute("aria-hidden", "true"); back.innerHTML = "<b>?</b>";
      const gl = document.createElement("span"); gl.className = "fxglint"; gl.setAttribute("aria-hidden", "true");
      b.appendChild(back); b.appendChild(gl);
    } else if (fx === "fx-focus") {
      const u = document.createElement("span"); u.className = "fxunder"; u.setAttribute("aria-hidden", "true"); b.appendChild(u);
    } else if (fx === "fx-split") {
      const col = { a: "#ff5ad8", b: "#5cf6ff", c: "#ffd166", d: "#c084fc" }[CLS[i]] || "#fff";
      // Layout size (offsetWidth/Height), NOT getBoundingClientRect: the qaSnap entrance starts at scaleX(.2),
      // which squashed the measured box and drew the trace as a thick circle over the A/B/C/D letter badge.
      const lw = b.offsetWidth || b.getBoundingClientRect().width, lh = b.offsetHeight || b.getBoundingClientRect().height;
      const w = Math.max(10, lw + 6), h = Math.max(10, lh + 6);
      let rad = h / 2;
      try { const br = parseFloat(getComputedStyle(b).borderTopLeftRadius); if (Number.isFinite(br) && br > 0) rad = Math.min(h / 2, br + 3); } catch {}
      rad = Math.max(4, Math.min(rad, w / 2));
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "fxtrace"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("viewBox", "0 0 " + w + " " + h); svg.setAttribute("preserveAspectRatio", "none");
      svg.innerHTML = '<rect class="glow" pathLength="1" x="3" y="3" width="' + (w - 6) + '" height="' + (h - 6) + '" rx="' + (rad - 3) + '" ry="' + (rad - 3) + '" stroke="' + col + '"></rect>' +
        '<rect pathLength="1" x="3" y="3" width="' + (w - 6) + '" height="' + (h - 6) + '" rx="' + (rad - 3) + '" ry="' + (rad - 3) + '" stroke="' + col + '"></rect>';
      b.appendChild(svg);
    }
  });
}

/**
 * Call on every render. Plays an entrance once per question key while the question is live.
 * opts: { screen, answers, key, live, reveal, st, tie, scope, phone }
 */
export function applyQaFx(opts) {
  const { screen, answers, key, live, reveal, st, tie, scope } = opts;
  if (!screen) return;
  if (answers && answers.classList.contains("tvans") && !opts.phone) {
    const q = st && st.q;
    const stacked = !!(q && q.options && needsStacked(q.options) && !answers.classList.contains("hidden"));
    answers.classList.toggle("answers-stacked", stacked);
  }
  if (reveal || !live) {
    // keep the holo look through the reveal? No — clear decorations so reveal styling is clean.
    if (played.get(screen) !== "done:" + key) { clearFx(screen); played.set(screen, "done:" + key); }
    return;
  }
  if (played.get(screen) === key) return;
  played.set(screen, key);
  clearFx(screen);
  const fx = pickFx(scope || "tv", st, tie);
  screen.dataset.qafx = fx || "off";
  if (!fx) return;
  // restart animations even if the same class is re-applied
  void screen.offsetWidth;
  screen.classList.add(fx);
  layerFor(screen, fx);
  decorateAnswers(answers, fx);
  clearTimeout(screen._qaFxT);
  screen._qaFxT = setTimeout(() => {
    screen.querySelectorAll(".fxback, .fxglint, .fxtrace").forEach(e => e.remove());
    if (fx === "fx-split" || fx === "fx-focus" || fx === "fx-cascade") screen.querySelectorAll(".qafx-layer").forEach(e => e.remove());
  }, 4200);
}

// ---------- settings UI ----------
export function mountFxSetting(sheet, onChange) {
  if (!sheet || sheet.querySelector(".qafx-row")) return;
  const row = document.createElement("div");
  row.className = "row qafx-row";
  row.innerHTML = '<label>Question FX</label><span class="seg" data-testid="qa-fx">' +
    '<button type="button" data-qafx="mix">Mix All</button><button type="button" data-qafx="holo">Hologram</button>' +
    '<button type="button" data-qafx="cascade">Cascade</button><button type="button" data-qafx="off">Off</button></span>';
  const anchor = sheet.querySelector(".row [data-fit]") ? sheet.querySelector(".row [data-fit]").closest(".row") : null;
  if (anchor) anchor.after(row); else sheet.querySelector(".card").appendChild(row);
  const sync = () => row.querySelectorAll("[data-qafx]").forEach(b => b.classList.toggle("on", b.dataset.qafx === getFxMode()));
  row.querySelectorAll("[data-qafx]").forEach(b => b.onclick = () => { setFxMode(b.dataset.qafx); sync(); onChange && onChange(); });
  sync();
}

export function mountAnswerStyleSetting(sheet, onChange) {
  if (!sheet || sheet.querySelector(".ansstyle-row")) return;
  const row = document.createElement("div");
  row.className = "row ansstyle-row";
  row.innerHTML = '<label>Answer Style</label><span class="seg" data-testid="answer-style">' +
    '<button type="button" data-ansstyle="buttons">4 Buttons (Default)</button><button type="button" data-ansstyle="tumbler">Safe Tumbler Scroll</button></span>';
  const fxRow = sheet.querySelector(".qafx-row");
  if (fxRow) fxRow.after(row); else sheet.querySelector(".card").appendChild(row);
  const sync = () => row.querySelectorAll("[data-ansstyle]").forEach(b => b.classList.toggle("on", b.dataset.ansstyle === getAnswerStyle()));
  row.querySelectorAll("[data-ansstyle]").forEach(b => b.onclick = () => {
    const v = b.dataset.ansstyle;
    setAnswerStyle(v);
    if (v === "tumbler") lsSet(HINT_KEY + ".pending", true);
    sync(); onChange && onChange();
  });
  sync();
}

// ---------- Safe Tumbler (all 4 answers visible; sliding gold bolt highlights the pick) ----------
export function createTumbler({ host, after, id, knock, onSubmit }) {
  const el = document.createElement("div");
  el.className = "stdrum hidden";
  el.id = id;
  el.tabIndex = 0;
  el.setAttribute("role", "listbox");
  el.setAttribute("aria-label", "Safe tumbler answer selector");
  el.innerHTML =
    '<span class="st-rivet tl"></span><span class="st-rivet tr"></span><span class="st-rivet bl"></span><span class="st-rivet br"></span>' +
    '<div class="st-plate">ANSWER TUMBLER</div>' +
    '<div class="st-body">' +
      '<div class="st-bezel" aria-hidden="true"><span class="st-notch"></span></div>' +
      '<div class="st-win"><div class="st-reel"></div>' +
        '<div class="st-bolt" role="button" aria-label="Tick the highlighted answer"><span class="st-pin l"></span><span class="st-pin r"></span><span class="st-tick">✓ TICK</span></div></div>' +
      '<div class="st-bezel st-bezel-r" aria-hidden="true"><span class="st-notch"></span></div>' +
      '<div class="st-nav"><button type="button" class="st-arrow st-up" aria-label="Scroll up">▲</button>' +
        '<span class="st-tickhint">SCROLL<br>▲▼</span>' +
        '<button type="button" class="st-arrow st-down" aria-label="Scroll down">▼</button></div>' +
    '</div>';
  after.after(el);
  const reel = el.querySelector(".st-reel");
  const win = el.querySelector(".st-win");
  const bolt = el.querySelector(".st-bolt");
  const notches = [...el.querySelectorAll(".st-notch")];
  let opts = [], sel = 0, key = "", locked = false, drag = null, submitType = "answer", placed = false;

  function build(options) {
    opts = (options || []).slice(0, 4);
    reel.innerHTML = opts.map((o, i) => '<div class="st-item" data-i="' + i + '" role="option"><button type="button" class="ans ' + CLS[i] + '" data-i="' + i + '" tabindex="-1"><span class="ltr">' + LETTERS[i] + '</span><span class="txt">' + esc(o) + '</span></button></div>').join("");
    placed = false;
  }
  function items() { return [...reel.querySelectorAll(".st-item")]; }
  function itemH() { const it = reel.querySelector(".st-item"); return (it ? it.offsetHeight : 56) + 8; }
  // Slide the glowing gold bolt (and the rail detent notches) onto the selected slot.
  function place(animate) {
    const it = items()[sel];
    if (!it || el.classList.contains("hidden")) return;
    const wr = win.getBoundingClientRect(), r = it.getBoundingClientRect();
    if (!r.height) return;
    const pill = it.querySelector(".ans").getBoundingClientRect();
    const top = pill.top - wr.top - win.clientTop, h = pill.height;
    const glide = animate && placed && !reducedMotion();
    bolt.style.transition = glide ? "" : "none";
    bolt.style.top = (top - 4).toFixed(1) + "px";
    bolt.style.height = (h + 8).toFixed(1) + "px";
    bolt.style.opacity = "1";
    const cy = top + h / 2;
    notches.forEach(n => { n.style.transition = glide ? "" : "none"; n.style.top = cy.toFixed(1) + "px"; n.style.opacity = "1"; });
    if (!glide) { void bolt.offsetHeight; bolt.style.transition = ""; notches.forEach(n => n.style.transition = ""); }
    placed = true;
    fitTick();
  }
  // Keep the answer text clear of the ✓ TICK badge on the highlighted row (shrink slightly, wrap if needed).
  function fitTick() {
    const its = items();
    its.forEach(it => { const tx = it.querySelector(".txt"); if (tx) tx.style.fontSize = ""; });
    if (locked || !its[sel]) return;
    const tx = its[sel].querySelector(".txt");
    const tickEl = bolt.querySelector(".st-tick");
    if (!tx || !tickEl || getComputedStyle(tickEl).display === "none") return;
    const base = parseFloat(getComputedStyle(tx).fontSize) || 18;
    for (let size = base; size >= 12; size -= 1) {
      tx.style.fontSize = size === base ? "" : size + "px";
      const limit = tickEl.getBoundingClientRect().left - 8;
      const range = document.createRange(); range.selectNodeContents(tx);
      const rects = [...range.getClientRects()];
      const right = rects.length ? Math.max(...rects.map(r => r.right)) : tx.getBoundingClientRect().right;
      if (right <= limit) break;
    }
  }
  function paint() {
    items().forEach((it, i) => {
      it.classList.toggle("centre", i === sel);
      it.setAttribute("aria-selected", i === sel ? "true" : "false");
    });
    el.dataset.sel = String(sel);
    place(true);
  }
  let lastDetent = 0;
  function detent() { const n = performance.now(); if (n - lastDetent < 70) return; lastDetent = n; try { knock && knock(); } catch {} }
  function select(i, withKnock = true) {
    const n = opts.length || 4;
    const next = ((i % n) + n) % n;
    if (next === sel) return;
    sel = next;
    if (withKnock) detent();
    paint();
  }
  function nudge(dir) { if (locked) return; select(sel + dir); }
  el.querySelector(".st-up").onclick = (e) => { e.stopPropagation(); nudge(-1); };
  el.querySelector(".st-down").onclick = (e) => { e.stopPropagation(); nudge(1); };
  function tick() {
    if (locked || !opts.length) return;
    try { knock && knock(); } catch {}
    onSubmit && onSubmit(submitType, sel);
  }
  bolt.addEventListener("click", (e) => { e.stopPropagation(); tick(); });
  el.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp") { e.preventDefault(); nudge(-1); }
    else if (e.key === "ArrowDown") { e.preventDefault(); nudge(1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tick(); }
  });
  function slotAt(y) {
    let best = -1, bd = Infinity;
    items().forEach((it, i) => { const r = it.getBoundingClientRect(); const d = Math.abs(y - (r.top + r.height / 2)); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  win.addEventListener("pointerdown", (e) => {
    if (locked) return;
    drag = { id: e.pointerId, y: e.clientY, moved: false, steps: 0, onBolt: !!e.target.closest(".st-bolt") };
    try { win.setPointerCapture(e.pointerId); } catch {}
  });
  win.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dy = e.clientY - drag.y;
    if (Math.abs(dy) > 8) drag.moved = true;
    if (!drag.moved) return;
    // Weighty safe-tumbler swipe (Gavin, 26 Dec 2026): ~48px per detent, and the origin resets after every
    // detent; only ONE detent per swipe gesture, so one casual thumb swipe can't skip two slots.
    if (drag.steps > 0) return; // one detent per swipe: lift and swipe again for the next slot
    if (Math.abs(dy) >= SWIPE_STEP_PX) {
      select(sel + (dy > 0 ? 1 : -1));
      drag.steps++;
      drag.y = e.clientY; // clean per-step reset
    }
  });
  const endDrag = (e) => {
    if (!drag || (e && drag.id !== e.pointerId)) return;
    const d = drag; drag = null;
    if (d.moved) return;
    if (d.onBolt) { tick(); return; } // tap on the highlighted slot / ✓ TICK badge locks it in
    const i = slotAt(e.clientY);
    if (i < 0) return;
    if (i === sel) tick();
    else select(i); // tap another slot: glide the gold bolt onto it
  };
  win.addEventListener("pointerup", endDrag);
  win.addEventListener("pointercancel", () => { drag = null; });
  let lastWheel = -1e9;
  el.addEventListener("wheel", (e) => { if (locked) return; e.preventDefault(); if (Math.abs(e.deltaY) < 2) return; const n = performance.now(); if (n - lastWheel < WHEEL_COOLDOWN_MS) return; lastWheel = n; nudge(e.deltaY > 0 ? 1 : -1); }, { passive: false });
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => place(false)).observe(win);

  function flashHint() {
    if (lsGet(HINT_KEY, false)) return;
    lsSet(HINT_KEY, true);
    const f = document.createElement("div");
    f.className = "st-flash";
    f.textContent = "Scroll ▲▼ or swipe — tap highlighted answer to ✓ tick";
    el.appendChild(f);
    setTimeout(() => f.remove(), 2000);
  }

  return {
    el,
    /** state: { active, q, key, locked, picked, reveal, correct, wrongPick, type } */
    update(s) {
      const on = !!s.active && getAnswerStyle() === "tumbler";
      el.classList.toggle("hidden", !on);
      if (s.answersEl) s.answersEl.classList.toggle("tumbler-hidden", on);
      if (s.answersEl && on) s.answersEl.style.display = "none";
      else if (s.answersEl) s.answersEl.style.display = "";
      if (!on) return;
      submitType = s.type || "answer";
      if (s.key !== key) { key = s.key; build(s.q.options); sel = 0; }
      locked = !!s.locked || !!s.reveal;
      el.classList.toggle("locked", locked);
      if (locked && s.picked != null && s.picked >= 0) sel = Math.min(s.picked, Math.max(0, opts.length - 1));
      items().forEach((it, i) => {
        const b = it.querySelector(".ans");
        b.classList.remove("picked", "dim", "right", "wrongpick");
        if (s.reveal) {
          if (i === s.q.answer) b.classList.add("right"); else b.classList.add("dim");
          if (s.wrongPick != null && s.wrongPick === i && i !== s.q.answer) { b.classList.remove("dim"); b.classList.add("wrongpick"); }
        } else if (s.locked && s.picked != null) {
          if (i === s.picked) b.classList.add("picked"); else b.classList.add("dim");
        }
      });
      el.classList.remove("right-lock", "wrong-lock");
      if (s.reveal && s.picked != null) el.classList.add(s.picked === s.q.answer ? "right-lock" : "wrong-lock");
      paint();
      requestAnimationFrame(() => place(false));
      if (!locked && lsGet(HINT_KEY + ".pending", false)) { lsSet(HINT_KEY + ".pending", false); flashHint(); }
      else if (!locked && !lsGet(HINT_KEY, false)) flashHint();
    },
    get selected() { return sel; },
  };
}
