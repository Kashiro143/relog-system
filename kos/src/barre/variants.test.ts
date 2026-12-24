import { test } from "node:test";
import assert from "node:assert/strict";
import type { BugId } from "./model.ts";
import { FULL_GAP_MS, VARIANTS, activeEffets, drawVariant, isFull, lasting, normalizeEffets } from "./variants.ts";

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
  assert.deepEqual(activeEffets(two, 50), { patch: null, travers: true, restes: { n: 3, user: "Bob" }, next: 70 });
  assert.deepEqual(activeEffets(two, 80), { patch: null, travers: true, restes: null, next: 90 });
});

test("normalizeEffets : ignore ce qui est incomplet ou hors bornes", () => {
  assert.deepEqual(normalizeEffets({ patch: { n: 9, from: 1, until: 2 }, travers: { from: 1 }, restes: { n: 0 } }), { stop: 0 });
  assert.deepEqual(normalizeEffets(null), { stop: 0 });
  assert.equal(normalizeEffets({ stop: 12 }).stop, 12);
});

test("plein écran : écran bleu et mise à jour seulement, 2 minutes entre deux", () => {
  assert.deepEqual((Object.keys(VARIANTS) as BugId[]).filter(isFull).sort(), ["ecranbleu", "maj"]);
  assert.equal(FULL_GAP_MS, 120_000);
});
