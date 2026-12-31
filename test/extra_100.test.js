// Neon Pub Quiz — British Pub Extra 100 pack checks (pooled bank 260 -> 360). Credit: JS47.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadPack, loadGamePack, validatePack, validateQuestion } from "../shared/quiz.js";

const norm = (s) => String(s || "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const extra = loadPack(new URL("../packs/british_pub_extra_100.json", import.meta.url).pathname);

test("extra pack: 100 original multiple-choice questions, all valid, credit JS47", () => {
  assert.equal(extra.questions.length, 100);
  assert.equal(extra.credit, "JS47");
  const rounds = new Set(extra.rounds.map(r => r.id));
  const ids = new Set();
  for (const q of extra.questions) {
    assert.equal(q.type, "mcq", q.id);
    assert.deepEqual(validateQuestion(q), [], q.id);
    assert.ok(rounds.has(q.round), q.id + " round " + q.round);
    assert.ok(["easy", "medium", "hard"].includes(q.difficulty), q.id);
    assert.ok(typeof q.fact === "string" && q.fact.trim().length > 10, q.id + " needs a reveal fact");
    assert.ok(!ids.has(q.id), "duplicate id " + q.id);
    ids.add(q.id);
  }
  const text = fs.readFileSync(new URL("../packs/british_pub_extra_100.json", import.meta.url), "utf8");
  assert.ok(!/Gavin Turner|gav1n444/i.test(text), "no personal name or handle");
  const curve = extra.questions.filter(q => /originally (recorded|sang)/i.test(q.q));
  assert.ok(curve.length >= 6 && curve.length <= 8, "6-8 'who originally recorded/sang' curveballs, got " + curve.length);
});

test("pooled bank: 830 unique valid questions (798 game questions + 32 tie-breakers), no duplicate stems", () => {
  const pooled = loadGamePack();
  assert.deepEqual(validatePack(pooled), []);
  assert.equal(pooled.questions.length, 798);
  assert.equal(pooled.tiebreakers.length, 32);
  const all = [...pooled.questions, ...pooled.tiebreakers];
  assert.equal(all.length, 830);
  assert.equal(new Set(all.map(q => q.id)).size, 830, "unique ids");
  for (const q of all) assert.deepEqual(validateQuestion(q), [], q.id);
  // Stems must be unique across the bank. Pre-existing exceptions (before this pack): picture clues that share a
  // prompt but show different pictures, and the bones question asked once as MCQ and once as Closest Guess.
  const stems = new Map();
  for (const q of all) {
    const n = norm(q.q);
    if (stems.has(n)) {
      const prev = stems.get(n);
      const bothOldPics = q.type === "tv_picture" && prev.type === "tv_picture";
      const bonesPair = [q.id, prev.id].sort().join() === "cg3,sc5";
      assert.ok((bothOldPics || bonesPair) && !q.id.startsWith("x100_") && !prev.id.startsWith("x100_"), "duplicate stem: " + q.id + " = " + prev.id);
    }
    stems.set(n, q);
  }
  const oldStems = new Set(all.filter(q => !q.id.startsWith("x100_")).map(q => norm(q.q)));
  const newQs = all.filter(q => q.id.startsWith("x100_"));
  assert.equal(newQs.length, 100);
  assert.equal(new Set(newQs.map(q => norm(q.q))).size, 100, "new stems unique");
  for (const q of newQs) assert.ok(!oldStems.has(norm(q.q)), "new stem repeats an existing one: " + q.id);
});

// Neon Pub Quiz — Batch 300 pack checks (pooled bank 360 -> 660). Credit: JS47.
const batch = loadPack(new URL("../packs/batch_300_questions.json", import.meta.url).pathname);

test("batch 300 pack: 285 questions + 15 tie-breakers, all valid, with Did-you-know facts, credit JS47", () => {
  assert.equal(batch.questions.length, 285);
  assert.equal(batch.tiebreakers.length, 15);
  assert.equal(batch.credit, "JS47");
  const rounds = new Set(batch.rounds.map(r => r.id));
  for (const q of [...batch.questions, ...batch.tiebreakers]) {
    assert.equal(q.type, "mcq", q.id);
    assert.deepEqual(validateQuestion(q), [], q.id);
    assert.ok(rounds.has(q.round), q.id + " round " + q.round);
    assert.ok(typeof q.fact === "string" && q.fact.trim().length > 10, q.id + " needs a reveal fact");
    assert.ok(typeof q.nugget === "string" && q.nugget.trim().length > 10, q.id + " needs a Did you know? nugget");
  }
  const text = fs.readFileSync(new URL("../packs/batch_300_questions.json", import.meta.url), "utf8");
  assert.ok(!/Gavin Turner|gav1n444/i.test(text), "no personal name or handle");
});

test("pooled bank includes every Batch 300 question and tie-breaker, themes present", () => {
  const pooled = loadGamePack();
  assert.ok(pooled.pooledFrom.includes("neon_pub_batch_300"));
  const mainIds = new Set(pooled.questions.map(q => q.id));
  const tbIds = new Set(pooled.tiebreakers.map(q => q.id));
  for (const q of batch.questions) assert.ok(mainIds.has(q.id), "missing " + q.id);
  for (const q of batch.tiebreakers) assert.ok(tbIds.has(q.id), "missing tie-breaker " + q.id);
  const themes = new Set([...pooled.questions, ...pooled.tiebreakers].map(q => q.theme));
  for (const t of ["remedy", "sheffield", "canals", "locals"]) assert.ok(themes.has(t), "theme " + t);
});
