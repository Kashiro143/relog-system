import { test } from "node:test";
import assert from "node:assert/strict";
import { QUESTIONS } from "./bugContent.ts";
import { answerFault, closeFault, defensePresent, diffFaults, hasFaultsOf, nextQuestion, normalizeFaults, planFaults, type Fault } from "./faults.ts";

const f = (id: string, at: number, over: Partial<Fault> = {}): Fault => ({ id, kind: "popup", attack: "b1", user: "Bob", at, n: 0, ...over });

test("planFaults : 8 pop-ups, 1 captcha, rien sans Défense ni pour un autre bug", () => {
  const s = { faults: [], defenseSeen: 100_000 };
  const p = planFaults("popups", "Bob", 7, s, 120_000);
  assert.deepEqual(Object.keys(p), ["f00", "f01", "f02", "f03", "f04", "f05", "f06", "f07"]);
  assert.equal(new Set(Object.values(p).map((x) => x.n)).size, 8);
  assert.ok(Object.values(p).every((x) => x.attack === "b7" && x.user === "Bob" && x.kind === "popup"));
  assert.deepEqual(Object.values(planFaults("captcha", "Bob", 7, s, 120_000)).map((x) => x.kind), ["captcha"]);
  assert.deepEqual(planFaults("popups", "Bob", 7, s, 145_001), {});
  assert.deepEqual(planFaults("scan", "Bob", 7, s, 120_000), {});
  assert.equal(planFaults("captcha", "x".repeat(60), 7, s, 120_000).f00.user.length, 40);
});

test("planFaults : prend les places libres, une panne expirée libère la sienne", () => {
  const now = 120_000;
  const full = (n: number, at: number) => Array.from({ length: n }, (_, i) => f(`f${String(i).padStart(2, "0")}`, at));
  const count = (faults: Fault[]) => Object.keys(planFaults("popups", "Bob", 7, { faults, defenseSeen: now }, now)).length;
  assert.equal(count(full(16, now)), 4);
  assert.equal(count(full(20, now)), 0);
  assert.equal(count(full(20, now - 60_000)), 8);
});

test("diffFaults : ajout, réparation, expiration, question changée, place réutilisée", () => {
  const a = f("f00", 1000);
  const b = f("f01", 1000);
  assert.deepEqual(diffFaults([], [a], 5000).added, [a]);
  assert.deepEqual(diffFaults([], [a], 61_000).added, []);
  assert.deepEqual(diffFaults([a, b], [b], 5000).repaired, [a]);
  const late = diffFaults([a], [a], 61_000);
  assert.deepEqual([late.expired, late.repaired], [[a], []]);
  assert.deepEqual(diffFaults([a], [], 61_000).expired, [a]);
  const q = { ...a, n: 3 };
  assert.deepEqual(diffFaults([a], [q], 5000).changed, [q]);
  const again = f("f00", 4000, { attack: "b2" });
  const r = diffFaults([a], [again], 5000);
  assert.deepEqual([r.repaired, r.added, r.changed], [[a], [again], []]);
});

test("diffFaults : l'heure estimée puis corrigée par le serveur n'est pas une réparation", () => {
  const d = diffFaults([f("f00", 1000)], [f("f00", 1040)], 5000);
  assert.deepEqual(d, { added: [], changed: [], repaired: [], expired: [] });
});

test("closeFault et answerFault : jamais une autre panne, jamais une panne disparue", () => {
  const c = f("f00", 1000, { kind: "captcha" });
  const { id: _, ...cur } = c;
  assert.equal(closeFault(cur, c), null);
  assert.equal(closeFault(null, c), undefined);
  assert.equal(closeFault({ ...cur, attack: "b2" }, c), undefined);
  const good = QUESTIONS[0].good;
  assert.equal(answerFault(cur, c, good), null);
  const wrong = answerFault(cur, c, (good + 1) % 3)!;
  assert.notEqual(wrong.n, 0);
  assert.equal(wrong.at, 1000);
  assert.equal(answerFault(null, c, good), undefined);
  assert.equal(answerFault({ ...cur, n: 5 }, c, good), undefined);
});

test("normalizeFaults : ignore tout ce qui n'est pas une panne complète", () => {
  const { id: _, ...ok } = f("f03", 1000);
  assert.deepEqual(normalizeFaults(null), []);
  assert.deepEqual(normalizeFaults({ f12: ok, f03: ok, f20: ok, pirate: ok, f04: null, f05: { n: 2 }, f06: { ...ok, kind: "virus" }, f07: { ...ok, at: undefined } }).map((x) => x.id), ["f03", "f12"]);
});

test("présence de Défense, attaque et question suivante", () => {
  assert.equal(defensePresent(1000, 46_000), true);
  assert.equal(defensePresent(1000, 46_001), false);
  assert.equal(defensePresent(0, 10), false);
  assert.equal(hasFaultsOf([f("f00", 1, { attack: "b12" })], 12), true);
  assert.equal(hasFaultsOf([f("f00", 1, { attack: "b12" })], 1), false);
  for (let i = 0; i < 200; i++) assert.notEqual(nextQuestion(i % QUESTIONS.length), i % QUESTIONS.length);
  for (const rng of [() => 0, () => 0.9999]) for (let i = 0; i < QUESTIONS.length; i++) assert.notEqual(nextQuestion(i, rng), i);
});
