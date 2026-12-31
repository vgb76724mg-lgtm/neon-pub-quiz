
// Owner dials: question categories on/off + difficulty mix (behind PIN 4444). Credit: JS47.
export function mountQuizDialControls(sendSettings, getSettings) {
  const boxes = [...document.querySelectorAll("[data-qcat]")];
  const btns = [...document.querySelectorAll("[data-dmix]")];
  for (const b of boxes) b.onchange = () => {
    const off = boxes.filter(x => x.dataset.qcat === b.dataset.qcat ? !x.checked : false).map(x => x.dataset.qcat);
    const all = [...new Set(boxes.filter(x => !x.checked).map(x => x.dataset.qcat))];
    sendSettings({ t: "settings", quizCategoriesOff: all });
  };
  for (const b of btns) b.onclick = () => sendSettings({ t: "settings", difficultyMix: b.dataset.dmix });
  return function sync(settings) {
    if (!settings) return;
    const off = new Set(settings.quizCategoriesOff || []);
    for (const b of boxes) b.checked = !off.has(b.dataset.qcat);
    for (const b of btns) b.classList.toggle("on", (settings.difficultyMix || "balanced") === b.dataset.dmix);
  };
}
