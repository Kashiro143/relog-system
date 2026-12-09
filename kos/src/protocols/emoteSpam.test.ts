import { test } from "node:test";
import assert from "node:assert/strict";
import { EmoteSpamCounter, emotesOf, normalizeSpamRule } from "./emoteSpam.ts";

const KAPPA = (text = "Kappa") => [{ id: "25", start: 0, end: 4 }].map((e) => ({ ...e, end: e.start + [...text].length - 1 }));
const rule = { emote: "", people: 5, seconds: 10 };

function spam(c: EmoteSpamCounter, logins: string[], start = 0, step = 1000) {
  logins.forEach((l, i) => c.see(l, "Kappa", KAPPA(), start + i * step));
}

test("5 personnes en 10 s → déclenché, 4 → rien", () => {
  const c = new EmoteSpamCounter();
  spam(c, ["a", "b", "c", "d"]);
  assert.equal(c.check(rule, 4000), null);
  c.see("e", "Kappa", KAPPA(), 4500);
  assert.deepEqual(c.check(rule, 4500), { id: "25", name: "Kappa" });
});

test("1 personne × 20 messages → rien", () => {
  const c = new EmoteSpamCounter();
  spam(c, Array(20).fill("a"), 0, 100);
  assert.equal(c.check(rule, 2000), null);
});

test("même emote 3 fois dans un message = 1 personne", () => {
  const c = new EmoteSpamCounter();
  const text = "Kappa Kappa Kappa";
  const e = [0, 6, 12].map((s) => ({ id: "25", start: s, end: s + 4 }));
  c.see("a", text, e, 0);
  assert.equal(c.check({ ...rule, people: 2 }, 0), null);
});

test("fenêtre dépassée : 5 personnes sur 12 s → rien", () => {
  const c = new EmoteSpamCounter();
  spam(c, ["a", "b", "c", "d", "e"], 0, 3000);
  assert.equal(c.check(rule, 12000), null);
});

test("reset : il faut 5 nouvelles personnes", () => {
  const c = new EmoteSpamCounter();
  spam(c, ["a", "b", "c", "d", "e"]);
  assert.ok(c.check(rule, 4000));
  c.reset("25");
  assert.equal(c.check(rule, 4000), null);
  c.see("f", "Kappa", KAPPA(), 4100);
  assert.equal(c.check(rule, 4100), null);
});

test("emote précise : « kashirLove » ignore Kappa ; vide = n'importe laquelle", () => {
  const c = new EmoteSpamCounter();
  spam(c, ["a", "b", "c", "d", "e"]);
  assert.equal(c.check({ ...rule, emote: "kashirLove" }, 4000), null);
  assert.ok(c.check({ ...rule, emote: "Kappa" }, 4000));
});

test("positions Unicode : « 😀 Kappa » → Kappa", () => {
  assert.deepEqual(emotesOf("😀 Kappa", [{ id: "25", start: 2, end: 6 }]), [{ id: "25", name: "Kappa" }]);
  assert.deepEqual(emotesOf("x", undefined), []);
});

test("idOf : dernier id vu pour ce nom, inconnu → null", () => {
  const c = new EmoteSpamCounter();
  c.see("a", "Kappa", [{ id: "25", start: 0, end: 4 }], 0);
  c.see("b", "Kappa", [{ id: "26", start: 0, end: 4 }], 10);
  assert.equal(c.idOf("Kappa"), "26");
  assert.equal(c.idOf("Nope"), null);
});

test("normalizeSpamRule : bornes et défauts", () => {
  assert.deepEqual(normalizeSpamRule({ people: 1, seconds: 999 }), { emote: "", people: 2, seconds: 60 });
  assert.deepEqual(normalizeSpamRule(null), { emote: "", people: 5, seconds: 10 });
});
