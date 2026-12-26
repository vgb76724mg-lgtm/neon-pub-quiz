// Neon Pub Quiz — 1-tap Pub Room House Bots controls, owner dials (PIN 4444) and banter bubbles. Credit: JS47.
import { esc, avatarHTML } from "./common.js";

export const PUB_BAR_HTML = (id) => `
  <div class="pubbar" id="${id}" data-testid="pub-bar">
    <button type="button" class="btn amber pubfill" data-pub="fill" data-testid="pub-fill">🍻 + Fill Room with Pub Bots</button>
    <button type="button" class="btn pubone" data-pub="add" data-testid="pub-add">+1 Bot</button>
    <button type="button" class="btn pubclear" data-pub="clear" data-testid="pub-clear">Clear Bots</button>
    <span class="pubcount note" data-testid="pub-count"></span>
  </div>`;

export const PUB_OWNER_HTML = (id) => `
  <div class="pubowner" id="${id}" data-testid="pub-owner">
    <div class="row pubowner-locked"><label>🍻 Pub Bots owner dials</label><input class="pin pubpin" type="password" inputmode="numeric" maxlength="4" placeholder="PIN" aria-label="Owner PIN for Pub Bots"><button type="button" class="btn small pubpin-go" data-testid="pub-pin-unlock">Unlock</button><span class="err pubpin-bad"></span></div>
    <div class="pubowner-open hidden" data-testid="pub-owner-open">
      <div class="row"><label>Pub Bot count</label><span class="seg" data-testid="pub-cap">${[1, 2, 3, 4, 5, 6].map(v => `<button type="button" data-pubcap="${v}">${v}</button>`).join("")}</span></div>
      <div class="row"><label>Difficulty</label><span class="seg" data-testid="pub-difficulty"><button type="button" data-pubdiff="easy">Easy</button><button type="button" data-pubdiff="regular">Pub Regular</button><button type="button" data-pubdiff="brainbox">Brainbox</button></span></div>
      <div class="row"><label>Pub banter bubbles</label><input type="checkbox" class="pubbanter-tog" data-testid="pub-banter" style="width:26px;height:26px"></div>
    </div>
  </div>`;

/** Wire a bar + owner panel. send(msg) goes to the server. */
export function wirePubBots({ bar, owner, send }) {
  let pin = "";
  if (bar) bar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pub]"); if (!b) return;
    const k = b.dataset.pub;
    send(k === "fill" ? { t: "pubBots", fill: true } : k === "clear" ? { t: "pubBots", clear: true } : { t: "pubBots", add: 1 });
  });
  if (owner) {
    const inp = owner.querySelector(".pubpin");
    const unlock = () => { pin = inp.value.trim(); send({ t: "pubSettings", pin, probe: true }); };
    owner.querySelector(".pubpin-go").onclick = unlock;
    inp.addEventListener("keydown", e => { if (e.key === "Enter") unlock(); });
    owner.addEventListener("click", (e) => {
      const c = e.target.closest("[data-pubcap]"); if (c) send({ t: "pubSettings", pin, cap: Number(c.dataset.pubcap) });
      const d = e.target.closest("[data-pubdiff]"); if (d) send({ t: "pubSettings", pin, difficulty: d.dataset.pubdiff });
    });
    owner.querySelector(".pubbanter-tog").onchange = (e) => send({ t: "pubSettings", pin, banter: e.target.checked });
  }
  return {
    unlocked() {
      if (!owner) return;
      owner.querySelector(".pubowner-locked").classList.add("hidden");
      owner.querySelector(".pubowner-open").classList.remove("hidden");
      owner.querySelector(".pubpin-bad").textContent = "";
    },
    pinBad() { if (owner) owner.querySelector(".pubpin-bad").textContent = "Wrong PIN"; },
    sync(st, { visible }) {
      if (bar) {
        bar.classList.toggle("hidden", !visible);
        const n = st.pubCount || 0, cap = (st.pub && st.pub.cap) || 6;
        bar.querySelector(".pubcount").textContent = n ? n + " Pub Bot" + (n === 1 ? "" : "s") + " in" : "";
        bar.querySelector('[data-pub="clear"]').disabled = !n;
        const full = n >= cap || st.playerCount >= st.maxPlayers;
        bar.querySelector('[data-pub="add"]').disabled = full;
        bar.querySelector('[data-pub="fill"]').disabled = full;
      }
      if (owner && st.pub) {
        owner.querySelectorAll("[data-pubcap]").forEach(b => b.classList.toggle("on", Number(b.dataset.pubcap) === st.pub.cap));
        owner.querySelectorAll("[data-pubdiff]").forEach(b => b.classList.toggle("on", b.dataset.pubdiff === st.pub.difficulty));
        owner.querySelector(".pubbanter-tog").checked = st.pub.banter !== false;
      }
    },
  };
}

/** Banter bubbles: show for ~2.8 s on reveal screens, never over question text or answers. */
export function makeBanterLayer(host, cls) {
  const el = document.createElement("div");
  el.className = "pubbanter " + cls;
  el.setAttribute("aria-live", "polite");
  host.appendChild(el);
  let shownSeq = 0, hideTimer = null;
  return {
    el,
    update(st, allowed) {
      const list = (allowed && st && st.pubBanter) || [];
      if (!list.length) { if (!allowed) { el.innerHTML = ""; el.classList.remove("on"); } return; }
      const seq = list[0].seq;
      if (seq === shownSeq) return;
      shownSeq = seq;
      el.innerHTML = (cls.includes("phone-banter") ? list.slice(0, 2) : list.slice(0, 3)).map(b => '<div class="pubbubble" data-pub-bot="' + esc(b.pubKey) + '">' + avatarHTML(b, 34) + '<span class="pb-txt"><b>' + esc(b.name) + ":</b> “" + esc(b.text) + "”</span></div>").join("");
      el.classList.add("on");
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => el.classList.remove("on"), 2800);
    },
    hide() { clearTimeout(hideTimer); el.classList.remove("on"); },
  };
}
