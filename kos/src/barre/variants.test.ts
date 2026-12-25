import { test } from "node:test";
import assert from "node:assert/strict";
import type { BugId } from "./model.ts";
import { FULL_GAP_MS, SHIELD_MS, VARIANTS, activeEffets, addShield, isDouble, shieldOf, drawVariant, isFull, lasting, normalizeEffets } from "./variants.ts";

test("drawVariant : toujours dans les bornes, l'écran bleu complet sort une fois sur cinq", () => {
  for (const [bug, n] of Object.entries(VARIANTS))
    for (const r of [0, 0.5, 0.9999, 1]) {
      const v = drawVariant(bug as BugId, () => r);
      assert.ok(Number.isInteger(v) && v >= 0 && v < n, `${bug} ${r}`);
    }
  assert.equal(drawVariant("ecranbleu", () => 0.19), 0);
  assert.equal(drawVariant("ecranbleu", () => 0.21), 1);
});

test("lasting : le patch commence après l'animation et dure 60 s ; la barre reste de travers 30 s", () => {
  assert.deepEqual(lasting("maj", 3, 1000), { "effets/patch": { n: 3, from: 13_500, until: 73_500 } });
  assert.deepEqual(lasting("projectile", 1, 1000), { "effets/travers": { from: 5_500, until: 35_500 } });
  assert.deepEqual(lasting("projectile", 0, 1000), {});
  assert.deepEqual(lasting("scan", 0, 1000), {});
});

test("activeEffets : avant, pendant, après, et prochaine heure à regarder", () => {
  const e = normalizeEffets({ patch: { n: 1, from: 100, until: 200 } });
  assert.deepEqual([activeEffets(e, 50).patch, activeEffets(e, 50).next], [null, 100]);
  assert.deepEqual([activeEffets(e, 150).patch, activeEffets(e, 150).next], [1, 200]);
  assert.deepEqual([activeEffets(e, 200).patch, activeEffets(e, 200).next], [null, null]);
  const two = normalizeEffets({ travers: { from: 0, until: 90 }, restes: { n: 3, user: "Bob", until: 70 } });
  assert.deepEqual(activeEffets(two, 50), { patch: null, travers: true, restes: { n: 3, user: "Bob" }, fusible: false, bords: null, next: 70 });
  assert.deepEqual(activeEffets(two, 80), { patch: null, travers: true, restes: null, fusible: false, bords: null, next: 90 });
});

test("normalizeEffets : ignore ce qui est incomplet ou hors bornes", () => {
  assert.deepEqual(normalizeEffets({ patch: { n: 9, from: 1, until: 2 }, travers: { from: 1 }, restes: { n: 0 } }), { stop: 0 });
  assert.deepEqual(normalizeEffets(null), { stop: 0 });
  assert.equal(normalizeEffets({ stop: 12 }).stop, 12);
});

test("plein écran : écran bleu et mise à jour seulement, 2 minutes entre deux", () => {
  assert.deepEqual((Object.keys(VARIANTS) as BugId[]).filter(isFull).sort(), ["ecranbleu", "maj", "surcharge"]);
  assert.equal(FULL_GAP_MS, 120_000);
});

test("fusible grillé : le patch dure 120 s, la barre de travers 60 s", () => {
  assert.deepEqual(lasting("maj", 3, 1000, true), { "effets/patch": { n: 3, from: 13_500, until: 133_500 } });
  assert.deepEqual(lasting("projectile", 1, 1000, true), { "effets/travers": { from: 5_500, until: 65_500 } });
  const e = normalizeEffets({ fusible: { from: 10, until: 40 }, bords: { from: 20, until: 30, user: "Bob" } });
  assert.deepEqual([9, 10, 39, 40].map((t) => isDouble(e, t)), [false, true, true, false]);
  assert.deepEqual([activeEffets(e, 5).next, activeEffets(e, 25).bords, activeEffets(e, 25).next, activeEffets(e, 30).bords], [10, { user: "Bob" }, 30, null]);
});

test("boucliers : un par viewer, cinq au plus, le plus ancien laisse sa place", () => {
  const five = normalizeEffets({ boucliers: Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`b${i}`, { user: `V${i}`, login: `v${i}`, until: 1000 + ((i + 3) % 5) }])) });
  assert.equal(shieldOf(five, "V3", 0)!.id, "b3");
  assert.equal(shieldOf(five, "v3", 5000), undefined);
  assert.deepEqual(Object.keys(addShield(five, "V3", "V3", 0)), ["effets/boucliers/b3"]);
  assert.deepEqual(addShield(five, "Zoé", "Zoe", 0), { "effets/boucliers/b2": { user: "Zoé", login: "zoe", until: SHIELD_MS } });
  assert.deepEqual(Object.keys(addShield({ stop: 0 }, "Zoé", "zoe", 0)), ["effets/boucliers/b0"]);
  assert.deepEqual(Object.keys(addShield(five, "Zoé", "zoe", 5000)), ["effets/boucliers/b0"]);
});
