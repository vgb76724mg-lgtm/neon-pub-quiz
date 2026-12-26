// Neon Pub Quiz — Pub Atmosphere Pack checks (26 Dec 2026, JS47).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  FISH_LAPS, CHEEKY_LAP, THINKING_LAPS, MANU_TOAST, OWNER_PIN, ATMOS_DEFAULTS,
  manuPool, makeShuffleBag, cleanAtmosSettings, moodForPhase, manuTiming, lapSeconds,
} from "../public/js/pubAtmosphere.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const NAMES = ["mackerel_A.mp3", "mackerel_B.mp3", "mackerel_title.mp3", "er_smell_fish.mp3", "01_sakri_blur_mackerel.mp3", "mackerel_oh_merde.mp3"];

test("the 6 Manu fish-lap MP3s are copied into public/sfx/pub", () => {
  for (const n of NAMES) {
    const dst = path.join(ROOT, "public/sfx/pub", n);
    assert.ok(fs.existsSync(dst), n + " missing");
    assert.ok(fs.statSync(dst).size > 1000, n + " too small");
    const src = "/workspace/perp_pay_doors_wt/public/assets/audio/" + n;
    if (fs.existsSync(src)) assert.ok(fs.readFileSync(src).equals(fs.readFileSync(dst)), n + " differs from original");
  }
  assert.deepEqual(FISH_LAPS.map(l => l.url.split("/").pop()).sort(), NAMES.slice().sort());
});

test("clean-mode default excludes mackerel_oh_merde; Cheeky includes all 6", () => {
  assert.equal(ATMOS_DEFAULTS.cheeky, false);
  assert.equal(ATMOS_DEFAULTS.manuOn, true);
  const clean = manuPool(false);
  assert.equal(clean.length, 5);
  assert.ok(!clean.includes(CHEEKY_LAP));
  assert.equal(manuPool(true).length, 6);
  assert.ok(manuPool(true).includes(CHEEKY_LAP));
  assert.equal(cleanAtmosSettings({}).cheeky, false);
  assert.equal(cleanAtmosSettings({ manuRarity: 99 }).manuRarity, 5);
});

test("shuffle bags rotate through every item without back-to-back repeats", () => {
  for (const pool of [THINKING_LAPS.map(l => l.id), manuPool(false), manuPool(true)]) {
    const bag = makeShuffleBag(pool);
    const seq = Array.from({ length: pool.length * 6 }, () => bag.next());
    for (let i = 1; i < seq.length; i++) assert.notEqual(seq[i], seq[i - 1], "repeat in " + pool.join(","));
    for (let b = 0; b < 6; b++) assert.deepEqual(seq.slice(b * pool.length, (b + 1) * pool.length).slice().sort(), pool.slice().sort());
  }
  assert.equal(THINKING_LAPS.length, 4);
  for (const l of THINKING_LAPS) { const s = lapSeconds(l); assert.ok(s >= 15 && s <= 20, l.id + " is " + s + "s"); }
});

test("moods: breather in lobby/finished, thinking in questions, ducked on reveals; Manu never mid-question", () => {
  assert.equal(moodForPhase("lobby"), "breather");
  assert.equal(moodForPhase("finished"), "breather");
  assert.equal(moodForPhase("question"), "thinking");
  assert.equal(moodForPhase("reveal"), "duck");
  assert.equal(moodForPhase("tiebreak"), "duck");
  const src = rd("public/js/pubAtmosphere.js");
  assert.match(src, /if \(mood !== "breather" && !force\) return null;/);
  assert.ok(manuTiming(1).every > manuTiming(5).every);
  assert.equal(MANU_TOAST, "🐟 Manu the Mackerel Man wanders past...");
});

test("wired into /play and /tv, player Settings toggles + Owner PIN 4444 Manu dials", () => {
  assert.equal(OWNER_PIN, "4444");
  for (const f of ["public/js/play.js", "public/js/tv.js"]) {
    const s = rd(f);
    assert.match(s, /pubAtmosphere\.js/);
    assert.match(s, /createPubAtmosphere\(/);
    assert.match(s, /mountPlayerSettings\(/);
    assert.match(s, /mountOwnerDials\(/);
    assert.match(s, /MANU_TOAST/);
  }
  const src = rd("public/js/pubAtmosphere.js");
  for (const id of ["pa-atmos-on", "pa-atmos-vol", "pa-laps-on", "pa-laps-vol", "pa-pin", "pa-manu-on", "pa-manu-rarity", "pa-clean", "pa-cheeky"]) assert.ok(src.includes(id), id);
  assert.match(src, /v !== OWNER_PIN/);
  assert.match(src, /audioGraph\(\)/);
  assert.match(rd("public/js/audio.js"), /export function audioGraph/);
  assert.ok(!/Gavin Turner|gav1n444/.test(src));
});

test("fx-split trace measures layout size and is slim on phones", () => {
  const js = rd("public/js/qaFx.js");
  assert.match(js, /b\.offsetWidth/);
  assert.match(rd("public/css/qaFx.css"), /\.phone \.fx-split \.fxtrace rect \{ stroke-width: 2; \}/);
});
