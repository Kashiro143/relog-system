import { test } from "node:test";
import assert from "node:assert/strict";
import { agentNumber, bestClues, buildBoard, cleanName, feedbackString, isCode, parseQuiz, quizPoints, scoreGuess } from "./model.ts";

test("scoreGuess : bien placés et mal placés", () => {
  assert.deepEqual(scoreGuess("0123", "0123"), { b: 4, w: 0 });
  assert.deepEqual(scoreGuess("0123", "3210"), { b: 0, w: 4 });
  assert.deepEqual(scoreGuess("0011", "1100"), { b: 0, w: 4 });
  assert.deepEqual(scoreGuess("0011", "0001"), { b: 3, w: 0 });
  assert.deepEqual(scoreGuess("0123", "4455"), { b: 0, w: 0 });
  // Un symbole en double dans l'essai ne compte pas deux fois.
  assert.deepEqual(scoreGuess("0123", "1145"), { b: 1, w: 0 });
  assert.deepEqual(scoreGuess("0123", "4411"), { b: 0, w: 1 });
});

test("feedbackString : un retour par essai", () => {
  assert.equal(feedbackString("0123", "01234455"), "40,00");
  assert.equal(feedbackString("0123", ""), "");
});

test("isCode : 4 symboles parmi 6", () => {
  assert.ok(isCode("0525"));
  assert.ok(!isCode("0126"));
  assert.ok(!isCode("012"));
});

test("bestClues : sans doublon, triés", () => {
  const out = bestClues([
    { g: "0000", b: 1, w: 0 },
    { g: "1111", b: 2, w: 1 },
    { g: "0000", b: 1, w: 0 },
    { g: "2222", b: 2, w: 2 },
  ]);
  assert.deepEqual(out.map((c) => c.g), ["2222", "1111", "0000"]);
});

test("quizPoints : plus rapide = plus de points", () => {
  assert.equal(quizPoints(0, 0, 20000), 100);
  assert.equal(quizPoints(20000, 0, 20000), 50);
  assert.ok(quizPoints(5000, 0, 20000) > quizPoints(15000, 0, 20000));
});

test("buildBoard : somme, tri, agents écartés retirés", () => {
  const b = buildBoard({ a: { m1: 50, m2: 30 }, b: { m1: 100 }, c: { m1: 200 } }, { a: { name: "Ana", num: 1, at: 0 } }, { c: true });
  assert.deepEqual(b.map((r) => r.pts), [100, 80]);
  assert.equal(b[1].name, "Ana");
});

test("agentNumber : stable, sur 4 chiffres", () => {
  assert.equal(agentNumber("abc"), agentNumber("abc"));
  assert.ok(agentNumber("xyz") < 10000);
});

test("cleanName : coupe et nettoie", () => {
  assert.equal(cleanName("  <b>Zoé   la  Pirate</b> "), "bZoé la Pirate/b");
  assert.equal(cleanName("x".repeat(40)).length, 20);
});

test("parseQuiz : astérisque = bonne réponse", () => {
  const q = parseQuiz("Capitale ? | Lyon | *Paris | Nice\nligne vide\nType de Pikachu ? | *Électrik | Eau");
  assert.equal(q.length, 2);
  assert.equal(q[0].correct, 1);
  assert.deepEqual(q[0].options, ["Lyon", "Paris", "Nice"]);
  assert.equal(q[1].correct, 0);
});
