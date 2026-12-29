import { test } from "node:test";
import assert from "node:assert/strict";
import { defenseStatus } from "./defenseStatus.ts";
import { normalizeBarre } from "./model.ts";

const NOW = 1_000_000;
const until = NOW + 8000;
const fault = (kind: string, over = {}) => ({ kind, attack: "b1", user: "Bob", at: NOW - 5000, n: 0, until, ...over });
const S = (raw: object) => normalizeBarre(raw);
const say = (prev: object | null, next: object, now = NOW) => {
  const r = defenseStatus(prev && S(prev), S(next), now);
  return r && [r.tone, r.title];
};

test("résultats : bureau propre, captcha réussi, raté, trop lent, débordement", () => {
  const two = { faults: { f00: fault("popup"), f01: fault("popup") } };
  assert.equal(say(two, { faults: { f01: fault("popup") } }), null);
  assert.deepEqual(say({ faults: { f01: fault("popup") } }, {}), ["ok", "Bureau propre"]);
  const cap = { faults: { f00: fault("captcha") } };
  assert.deepEqual(say(cap, {}), ["ok", "Accès autorisé"]);
  assert.deepEqual(say(cap, { faults: { f00: fault("captcha", { ko: true }) } }), ["bad", "Accès refusé"]);
  assert.deepEqual(say(cap, {}, until), ["bad", "Trop lent"]);
  const over = defenseStatus(S(two), S({ effets: { restes: { n: 2, user: "Bob", until: until + 30_000 } } }), until)!;
  assert.deepEqual([over.tone, over.title], ["bad", "Débordement"]);
  assert.match(over.text, /2 fenêtres/);
});

test("bug sans réparation : dit que ça passe tout seul, jusqu'à la fin de l'effet", () => {
  const ev = (at: number) => ({ event: { seq: 3, kind: "bug", text: "scan", user: "Bob", at } });
  const r = defenseStatus(null, S(ev(NOW - 1000)), NOW)!;
  assert.deepEqual([r.tone, r.until], ["info", NOW - 1000 + 9500]);
  assert.match(r.text, /Rien à réparer/);
  assert.equal(say(null, ev(NOW - 60_000)), null);
  // Une panne à réparer passe devant.
  assert.equal(say(null, { ...ev(NOW - 1000), faults: { f00: fault("popup") } }), null);
});

test("effets qui durent et arrêt général", () => {
  const span = { from: NOW - 1, until: NOW + 30_000 };
  assert.equal(defenseStatus(null, S({ effets: { patch: { n: 1, ...span } } }), NOW)!.until, NOW + 30_000);
  assert.equal(defenseStatus(null, S({ effets: { travers: span } }), NOW)!.tone, "info");
  assert.deepEqual(say({ faults: { f00: fault("popup") }, effets: { stop: 1 } }, { effets: { stop: 2 } }), ["ok", "Tout est arrêté"]);
  assert.equal(say({}, {}), null);
});

test("pannes d'intrusion : le bandeau de l'intrusion parle déjà", () => {
  assert.equal(say({ faults: { f00: fault("popup", { until: undefined }) } }, {}), null);
});

test("bouton : annoncé avant son heure, puis dit ce qu'il a réparé", () => {
  const b = fault("bouton", { n: 1, attack: "b3", from: NOW + 1000 });
  const event = { seq: 3, kind: "bug", text: "ecranbleu", user: "Bob", at: NOW - 1000 };
  const soon = defenseStatus(null, S({ event, faults: { f00: b } }), NOW)!;
  assert.match(soon.text, /bouton/);
  assert.equal(say(null, { event, faults: { f00: { ...b, from: NOW - 1 } } }), null);
  assert.deepEqual(say({ faults: { f00: b } }, {}), ["ok", "K-OS rallumé"]);
  assert.notDeepEqual(say({ faults: { f00: b } }, {}, until), ["ok", "K-OS rallumé"]);
});

test("épreuve : annoncée, puis son résultat, puis ce qui reste", () => {
  const e = { kind: "surcharge", seq: 4, user: "Bob", login: "bob", at: NOW - 1000, from: NOW + 2500, until: NOW + 10_500, crans: 0, last: 0 };
  assert.match(defenseStatus(null, S({ epreuve: e }), NOW)!.text, /bouton/);
  const done = (over: object) => ({ epreuve: { ...e, endedAt: NOW, ...over } });
  assert.deepEqual(say({ epreuve: e }, done({ result: "gagne" })), ["ok", "Énergie délestée"]);
  assert.deepEqual(say({ epreuve: e }, done({ result: "perdu" })), ["bad", "Fusible grillé"]);
  const c = { ...e, kind: "corruption" };
  assert.deepEqual(say({ epreuve: c }, done({ kind: "corruption", result: "gagne" })), ["ok", "Corruption chassée"]);
  assert.deepEqual(say({ epreuve: c }, done({ kind: "corruption", result: "perdu" })), ["bad", "La corruption s'installe"]);
  // Pendant le jeu, le bouton parle déjà.
  assert.equal(say(null, { epreuve: { ...e, from: NOW } }), null);
  const span = { from: NOW - 1, until: NOW + 30_000 };
  assert.equal(defenseStatus(null, S({ effets: { fusible: span } }), NOW)!.title, "Bugs doublés");
  assert.equal(defenseStatus(null, S({ effets: { bords: { ...span, user: "Bob" } } }), NOW)!.title, "Bords corrompus");
  assert.deepEqual(say({}, { event: { seq: 9, kind: "info", text: "bouclier", user: "Bob", at: NOW } }), ["ok", "Bug bloqué"]);
});

test("notification datée juste après l'heure du PC : rien à dire, et pas de plantage", () => {
  for (const text of ["gift", "occupee"]) assert.equal(say(null, { event: { seq: 3, kind: text === "gift" ? "test" : "info", text, at: NOW + 40 } }), null);
});
