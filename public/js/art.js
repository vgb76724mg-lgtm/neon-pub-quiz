// Neon Pub Quiz Mk 2 — 100% original inline SVG artwork for TV picture clues, Odd One Out icons and "Where's the Ball?". Credit: JS47.
const NEON = { cyan: "#2df3ff", mag: "#ff3fd1", amber: "#ffc23d", lime: "#7dff6b", ink: "#0b0618" };

function flag(kind) {
  let body = "";
  if (kind === "japan") body = '<rect width="300" height="200" fill="#fff"/><circle cx="150" cy="100" r="60" fill="#bc002d"/>';
  if (kind === "france") body = '<rect width="100" height="200" fill="#0055a4"/><rect x="100" width="100" height="200" fill="#fff"/><rect x="200" width="100" height="200" fill="#ef4135"/>';
  if (kind === "italy") body = '<rect width="100" height="200" fill="#009246"/><rect x="100" width="100" height="200" fill="#fff"/><rect x="200" width="100" height="200" fill="#ce2b37"/>';
  return '<svg viewBox="0 0 340 240" class="artsvg flag" role="img"><rect x="14" y="14" width="312" height="212" rx="10" fill="none" stroke="' + NEON.cyan + '" stroke-width="6" style="filter:drop-shadow(0 0 8px ' + NEON.cyan + ')"/><g transform="translate(20 20)">' + body + '</g><rect x="20" y="20" width="300" height="200" fill="none" stroke="#222" stroke-width="2"/></svg>';
}

function signNoEntry() {
  return '<svg viewBox="0 0 300 300" class="artsvg" role="img"><rect x="138" y="200" width="24" height="100" fill="#8a8f99"/><circle cx="150" cy="130" r="112" fill="#d71920" stroke="#fff" stroke-width="6"/><rect x="62" y="108" width="176" height="44" rx="4" fill="#fff"/></svg>';
}
function signGiveWay() {
  return '<svg viewBox="0 0 300 300" class="artsvg" role="img"><rect x="138" y="210" width="24" height="90" fill="#8a8f99"/><polygon points="150,262 14,30 286,30" fill="#d71920" transform="translate(0 -18)"/><polygon points="150,222 48,40 252,40" fill="#fff"/><text x="150" y="92" text-anchor="middle" font-family="Arial, sans-serif" font-weight="900" font-size="30" fill="#111">GIVE</text><text x="150" y="126" text-anchor="middle" font-family="Arial, sans-serif" font-weight="900" font-size="30" fill="#111">WAY</text></svg>';
}

function butter(x, y, s = 1) {
  return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')"><rect x="0" y="30" width="150" height="70" rx="8" fill="#ffe27a" stroke="#c9a227" stroke-width="5"/><polygon points="0,30 30,0 180,0 150,30" fill="#fff1b0" stroke="#c9a227" stroke-width="5"/><polygon points="150,30 180,0 180,70 150,100" fill="#f2cf55" stroke="#c9a227" stroke-width="5"/><rect x="55" y="48" width="40" height="30" rx="4" fill="#fff6cc" opacity=".8"/></g>';
}
function fly(x, y, s = 1) {
  return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')"><ellipse cx="40" cy="30" rx="34" ry="20" fill="#bfe9ff" opacity=".75" stroke="#6fb7d9" stroke-width="3" transform="rotate(-25 40 30)"/><ellipse cx="100" cy="30" rx="34" ry="20" fill="#bfe9ff" opacity=".75" stroke="#6fb7d9" stroke-width="3" transform="rotate(25 100 30)"/><ellipse cx="70" cy="70" rx="26" ry="36" fill="#2b2b33"/><circle cx="70" cy="30" r="18" fill="#1a1a22"/><circle cx="62" cy="27" r="6" fill="#ff4d4d"/><circle cx="78" cy="27" r="6" fill="#ff4d4d"/><path d="M60 16 Q50 2 42 6 M80 16 Q90 2 98 6" stroke="#1a1a22" stroke-width="3" fill="none"/><path d="M46 70 L20 90 M44 84 L18 112 M94 70 L120 90 M96 84 L122 112" stroke="#1a1a22" stroke-width="4"/></g>';
}
function star(x, y, s = 1) {
  return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')"><polygon points="70,0 88,48 140,50 99,82 113,132 70,103 27,132 41,82 0,50 52,48" fill="#ffc23d" stroke="#ff9f1c" stroke-width="5" stroke-linejoin="round"/></g>';
}
function fish(x, y, s = 1) {
  return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')"><ellipse cx="80" cy="50" rx="60" ry="34" fill="#ff8a3d" stroke="#c2541a" stroke-width="5"/><polygon points="135,50 180,15 180,85" fill="#ff8a3d" stroke="#c2541a" stroke-width="5" stroke-linejoin="round"/><circle cx="45" cy="42" r="7" fill="#fff"/><circle cx="44" cy="42" r="3.5" fill="#111"/><path d="M70 20 Q90 5 105 22" fill="#ffb27a" stroke="#c2541a" stroke-width="4"/><path d="M75 40 Q85 50 75 62" stroke="#c2541a" stroke-width="4" fill="none"/></g>';
}
function rebus(a, b) {
  return '<svg viewBox="0 0 520 220" class="artsvg rebus" role="img"><rect x="6" y="6" width="508" height="208" rx="22" fill="#120a24" stroke="' + NEON.mag + '" stroke-width="5" style="filter:drop-shadow(0 0 8px ' + NEON.mag + ')"/>' + a + '<text x="260" y="135" text-anchor="middle" font-size="90" font-weight="900" fill="' + NEON.cyan + '" font-family="Arial, sans-serif">+</text>' + b + '</svg>';
}

const ICONS = {
  shape_triangle: '<polygon points="50,8 94,88 6,88" fill="#2df3ff" stroke="#bffcff" stroke-width="4"/>',
  shape_square: '<rect x="12" y="12" width="76" height="76" rx="4" fill="#ff3fd1" stroke="#ffd0f5" stroke-width="4"/>',
  shape_circle: '<circle cx="50" cy="50" r="42" fill="#ffc23d" stroke="#fff0c2" stroke-width="4"/>',
  shape_pentagon: '<polygon points="50,6 95,39 78,92 22,92 5,39" fill="#7dff6b" stroke="#d8ffd2" stroke-width="4"/>',
  icon_clock: '<circle cx="50" cy="50" r="42" fill="#f4f7ff" stroke="#2df3ff" stroke-width="6"/><path d="M50 50 V22 M50 50 L70 60" stroke="#111" stroke-width="6" stroke-linecap="round"/><circle cx="50" cy="50" r="4" fill="#111"/>',
  icon_watch: '<rect x="36" y="2" width="28" height="22" rx="4" fill="#8a5a2b"/><rect x="36" y="76" width="28" height="22" rx="4" fill="#8a5a2b"/><circle cx="50" cy="50" r="30" fill="#f4f7ff" stroke="#ffc23d" stroke-width="6"/><rect x="80" y="44" width="8" height="12" fill="#ffc23d"/><path d="M50 50 V34 M50 50 L62 56" stroke="#111" stroke-width="5" stroke-linecap="round"/>',
  icon_hourglass: '<path d="M20 6 H80 M20 94 H80" stroke="#ffc23d" stroke-width="8" stroke-linecap="round"/><path d="M26 10 C26 40 46 44 50 50 C54 44 74 40 74 10 Z" fill="#bffcff" opacity=".8"/><path d="M26 90 C26 60 46 56 50 50 C54 56 74 60 74 90 Z" fill="#bffcff" opacity=".8"/><path d="M34 86 H66 L50 64 Z" fill="#ffc23d"/><path d="M40 12 H60 L50 26 Z" fill="#ffc23d"/>',
  icon_compass: '<circle cx="50" cy="50" r="42" fill="#1a2340" stroke="#ff3fd1" stroke-width="6"/><polygon points="50,14 60,50 50,46 40,50" fill="#ff4d4d"/><polygon points="50,86 60,50 50,54 40,50" fill="#e8e8f0"/><text x="50" y="14" text-anchor="middle" font-size="10" fill="#fff"></text>',
};
export function iconSVG(key) {
  return '<svg viewBox="0 0 100 100" class="ooicon" aria-hidden="true">' + (ICONS[key] || "") + '</svg>';
}

// ---------- Where's the Ball? scenes (ball removed; ball position stored in the question pack) ----------
function sky(top, bottom) {
  return '<defs><linearGradient id="sky' + top.slice(1) + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + top + '"/><stop offset="1" stop-color="' + bottom + '"/></linearGradient></defs>';
}
function crowd(y, cols) {
  let s = "";
  for (let i = 0; i < 40; i++) { const x = 8 + i * 20 + (i % 3) * 2; s += '<circle cx="' + x + '" cy="' + (y + (i % 2) * 6) + '" r="7" fill="' + cols[i % cols.length] + '" opacity=".85"/>'; }
  return s;
}
function player({ x, y, shirt, shorts, skin = "#f1c27d", pose = "stand", flip = false }) {
  // simple original cartoon sportsperson built from shapes
  const f = flip ? -1 : 1;
  let limbs = "";
  if (pose === "header") limbs = '<path d="M-16 10 L-40 -10" stroke="' + skin + '" stroke-width="9" stroke-linecap="round"/><path d="M16 10 L42 -6" stroke="' + skin + '" stroke-width="9" stroke-linecap="round"/><path d="M-8 60 L-16 100" stroke="' + skin + '" stroke-width="10" stroke-linecap="round"/><path d="M8 60 L22 96" stroke="' + skin + '" stroke-width="10" stroke-linecap="round"/>';
  if (pose === "catch") limbs = '<path d="M-14 6 L-30 -40" stroke="' + skin + '" stroke-width="9" stroke-linecap="round"/><path d="M14 6 L40 -44" stroke="' + skin + '" stroke-width="9" stroke-linecap="round"/><circle cx="-32" cy="-44" r="8" fill="#fff" stroke="#999" stroke-width="2"/><circle cx="43" cy="-48" r="8" fill="#fff" stroke="#999" stroke-width="2"/><path d="M-8 60 L-26 104" stroke="#f4f4f4" stroke-width="11" stroke-linecap="round"/><path d="M8 60 L18 104" stroke="#f4f4f4" stroke-width="11" stroke-linecap="round"/>';
  if (pose === "smash") limbs = '<path d="M-14 6 L-36 -20" stroke="' + skin + '" stroke-width="9" stroke-linecap="round"/><path d="M14 4 L30 -34" stroke="' + skin + '" stroke-width="9" stroke-linecap="round"/><g transform="translate(32 -40) rotate(20)"><ellipse cx="0" cy="-22" rx="14" ry="19" fill="none" stroke="#ffc23d" stroke-width="4"/><path d="M-10 -22 H10 M0 -40 V-4 M-6 -32 H6 M-6 -12 H6" stroke="#ffc23d" stroke-width="1.5"/><rect x="-3" y="-4" width="6" height="22" fill="#6b3e1e"/></g><path d="M-8 60 L-20 100" stroke="' + skin + '" stroke-width="10" stroke-linecap="round"/><path d="M8 60 L24 92" stroke="' + skin + '" stroke-width="10" stroke-linecap="round"/>';
  if (pose === "volley") limbs = '<path d="M-14 8 L-44 20" stroke="' + skin + '" stroke-width="9" stroke-linecap="round"/><path d="M14 8 L40 26" stroke="' + skin + '" stroke-width="9" stroke-linecap="round"/><path d="M-8 60 L-30 80" stroke="' + skin + '" stroke-width="10" stroke-linecap="round"/><path d="M8 60 L50 40" stroke="' + skin + '" stroke-width="10" stroke-linecap="round"/><ellipse cx="56" cy="38" rx="10" ry="6" fill="#111" transform="rotate(-20 56 38)"/>';
  return '<g transform="translate(' + x + ' ' + y + ') scale(' + f + ' 1)">' + limbs +
    '<rect x="-18" y="0" width="36" height="44" rx="8" fill="' + shirt + '" stroke="#0b0618" stroke-width="3"/>' +
    '<rect x="-16" y="42" width="32" height="22" rx="5" fill="' + shorts + '" stroke="#0b0618" stroke-width="3"/>' +
    '<circle cx="0" cy="-18" r="16" fill="' + skin + '" stroke="#0b0618" stroke-width="3"/>' +
    '<path d="M-16 -22 Q0 -40 16 -22 Q8 -30 0 -28 Q-8 -30 -16 -22" fill="#3b2414"/>' +
    '<circle cx="-5" cy="-18" r="2" fill="#111"/><circle cx="6" cy="-18" r="2" fill="#111"/><path d="M-4 -10 Q1 -6 6 -10" stroke="#111" stroke-width="2" fill="none"/></g>';
}

const SCENES = {
  wb_football_header() {
    return sky("#1b2a6b", "#5b3fa8") + '<rect width="800" height="600" fill="url(#sky1b2a6b)"/>' +
      '<rect y="120" width="800" height="150" fill="#2a1f4d"/>' + crowd(150, ["#ff3fd1", "#2df3ff", "#ffc23d", "#fff", "#7dff6b"]) + crowd(200, ["#fff", "#ffc23d", "#2df3ff", "#ff3fd1"]) +
      '<rect y="270" width="800" height="330" fill="#1f8a3c"/><path d="M0 330 H800 M0 420 H800 M0 520 H800" stroke="#25a047" stroke-width="40" opacity=".5"/>' +
      '<rect x="560" y="250" width="240" height="150" fill="none" stroke="#fff" stroke-width="5" opacity=".8"/><rect x="690" y="150" width="110" height="120" fill="none" stroke="#fff" stroke-width="6"/><path d="M690 150 L800 150 M700 170 H800 M700 190 H800 M700 210 H800 M700 230 H800 M700 250 H800 M715 150 V270 M740 150 V270 M765 150 V270 M790 150 V270" stroke="#fff" stroke-width="1" opacity=".55"/>' +
      player({ x: 470, y: 300, shirt: "#e8e8f0", shorts: "#1d2b6b", pose: "header" }) +
      player({ x: 360, y: 330, shirt: "#d7263d", shorts: "#fff", pose: "header", skin: "#c68642" }) +
      '<ellipse cx="420" cy="470" rx="120" ry="16" fill="#000" opacity=".18"/>';
  },
  wb_cricket_catch() {
    return sky("#3aa0ff", "#bfe6ff") + '<rect width="800" height="600" fill="url(#sky3aa0ff)"/>' +
      '<circle cx="700" cy="80" r="40" fill="#fff4b0"/>' +
      '<rect y="250" width="800" height="60" fill="#2f6b3a"/>' + crowd(262, ["#fff", "#ff3fd1", "#ffc23d", "#2df3ff"]) +
      '<rect y="310" width="800" height="290" fill="#3fa34d"/><ellipse cx="400" cy="470" rx="150" ry="60" fill="#c9a86a"/><rect x="380" y="420" width="40" height="4" fill="#fff"/><rect x="380" y="520" width="40" height="4" fill="#fff"/>' +
      player({ x: 520, y: 330, shirt: "#f7f7f7", shorts: "#f7f7f7", pose: "catch", skin: "#8d5524" }) +
      player({ x: 300, y: 420, shirt: "#f7f7f7", shorts: "#f7f7f7", pose: "header" }) +
      '<rect x="392" y="440" width="4" height="40" fill="#8b5a2b"/><rect x="404" y="440" width="4" height="40" fill="#8b5a2b"/>';
  },
  wb_tennis_smash() {
    return sky("#0e3b2e", "#1d6b4f") + '<rect width="800" height="600" fill="url(#sky0e3b2e)"/>' +
      '<rect y="90" width="800" height="120" fill="#153d31"/>' + crowd(130, ["#ffc23d", "#fff", "#ff3fd1", "#2df3ff"]) +
      '<rect y="210" width="800" height="390" fill="#3b7a57"/><polygon points="120,230 680,230 760,580 40,580" fill="#b5562f" stroke="#fff" stroke-width="5"/>' +
      '<line x1="200" y1="230" x2="160" y2="580" stroke="#fff" stroke-width="4"/><line x1="600" y1="230" x2="640" y2="580" stroke="#fff" stroke-width="4"/>' +
      '<line x1="90" y1="400" x2="710" y2="400" stroke="#fff" stroke-width="4"/><line x1="400" y1="300" x2="400" y2="400" stroke="#fff" stroke-width="4"/>' +
      '<rect x="60" y="290" width="680" height="6" fill="#eee"/><path d="M60 296 V330 M740 296 V330" stroke="#333" stroke-width="6"/><path d="M64 300 H736 M64 312 H736 M64 324 H736" stroke="#ddd" stroke-width="1" opacity=".6"/>' +
      player({ x: 440, y: 330, shirt: "#ff3fd1", shorts: "#fff", pose: "smash" });
  },
  wb_football_volley() {
    return sky("#24124d", "#6a2c91") + '<rect width="800" height="600" fill="url(#sky24124d)"/>' +
      '<rect y="110" width="800" height="140" fill="#2a1f4d"/>' + crowd(150, ["#2df3ff", "#fff", "#ffc23d", "#ff3fd1"]) + crowd(205, ["#ffc23d", "#7dff6b", "#fff", "#2df3ff"]) +
      '<rect y="250" width="800" height="350" fill="#1f8a3c"/><circle cx="400" cy="560" r="90" fill="none" stroke="#fff" stroke-width="4" opacity=".6"/>' +
      '<g transform="rotate(-18 400 380)">' + player({ x: 400, y: 360, shirt: "#ffc23d", shorts: "#111", pose: "volley", skin: "#c68642" }) + '</g>' +
      player({ x: 600, y: 330, shirt: "#2d6cdf", shorts: "#fff", pose: "header" });
  },
};

export function ballSVG(kind, x, y) {
  // x,y in 0..100 of the picture
  const cx = x * 8, cy = y * 6;
  let inner = "";
  if (kind === "cricket") inner = '<circle r="16" fill="#b3122a" stroke="#6e0a1a" stroke-width="2"/><path d="M-15 -3 Q0 3 15 -3" stroke="#fff" stroke-width="2" fill="none" stroke-dasharray="3 2"/>';
  else if (kind === "tennis") inner = '<circle r="15" fill="#d4f542" stroke="#9fbf1f" stroke-width="2"/><path d="M-14 -6 Q-2 0 -14 6 M14 -6 Q2 0 14 6" stroke="#fff" stroke-width="2.5" fill="none"/>';
  else inner = '<circle r="18" fill="#fff" stroke="#111" stroke-width="2.5"/><polygon points="0,-8 7.6,-2.5 4.7,6.5 -4.7,6.5 -7.6,-2.5" fill="#111"/><path d="M0 -8 V-18 M7.6 -2.5 L17 -6 M4.7 6.5 L11 16 M-4.7 6.5 L-11 16 M-7.6 -2.5 L-17 -6" stroke="#111" stroke-width="2"/>';
  return '<g class="realball" transform="translate(' + cx + ' ' + cy + ')"><circle r="34" fill="none" stroke="#7dff6b" stroke-width="5" style="filter:drop-shadow(0 0 10px #7dff6b)"/><circle r="44" fill="none" stroke="#7dff6b" stroke-width="2" opacity=".6" stroke-dasharray="6 6"/>' + inner + '</g>';
}

/** Returns an SVG string for an art key. opts.ball = {x,y} draws the real ball back in (reveal). */
// Bonnie cartoon visual-pun cards (25 Dec 2026, JS47): original Arcades on Acid mascot scenes, no text in the art.
export const PUN_CARDS = {
  pun_bonnie_butterfly: "tp6_butterfly",
  pun_bonnie_starfish: "tp7_starfish",
  pun_bonnie_break_the_ice: "tp8_break_the_ice",
  pun_bonnie_walking_on_eggshells: "tp9_walking_on_eggshells",
  pun_bonnie_sitting_on_the_fence: "tp10_sitting_on_the_fence",
  pun_bonnie_under_the_weather: "tp11_under_the_weather",
};
function punCard(key) {
  const f = "/art/puns/" + PUN_CARDS[key];
  return '<picture class="puncard"><source srcset="' + f + '.webp" type="image/webp"><img class="punimg" src="' + f + '.jpg" width="800" height="600" alt="Bonnie cartoon picture clue" decoding="async" draggable="false"></picture>';
}

export function artSVG(key, opts = {}) {
  if (!key) return "";
  if (PUN_CARDS[key]) return punCard(key);
  if (key.startsWith("flag_")) return flag(key.slice(5));
  if (key === "sign_no_entry") return signNoEntry();
  if (key === "sign_give_way") return signGiveWay();
  if (key === "rebus_butter_fly") return rebus(butter(40, 50), fly(330, 50, 1.1));
  if (key === "rebus_star_fish") return rebus(star(50, 45), fish(320, 60));
  if (SCENES[key]) {
    const ball = opts.ball ? ballSVG(opts.ballKind || "football", opts.ball.x, opts.ball.y) : "";
    const pins = opts.pins || "";
    return '<svg viewBox="0 0 800 600" class="artsvg scene" preserveAspectRatio="xMidYMid meet" role="img">' + SCENES[key]() + pins + ball + '</svg>';
  }
  return "";
}

const PIN_COLS = ["#ff3fd1", "#2df3ff", "#ffc23d", "#7dff6b", "#ff8a3d", "#b388ff", "#ff5a6e", "#ffffff"];
export function pinsSVG(pins) {
  return (pins || []).map((p, i) => {
    const cx = p.x * 8, cy = p.y * 6;
    const col = p.closest ? "#7dff6b" : PIN_COLS[i % PIN_COLS.length];
    const r = p.closest ? 15 : 10;
    return '<g class="pin' + (p.closest ? " closest" : "") + '" transform="translate(' + cx + ' ' + cy + ')"><circle r="' + (r + 5) + '" fill="' + col + '" opacity=".25"/><circle r="' + r + '" fill="' + col + '" fill-opacity=".55" stroke="#fff" stroke-width="2.5"/><circle r="3" fill="#fff"/><path d="M-' + (r + 8) + ' 0 H' + (r + 8) + ' M0 -' + (r + 8) + ' V' + (r + 8) + '" stroke="' + col + '" stroke-width="2"/></g>';
  }).join("");
}
