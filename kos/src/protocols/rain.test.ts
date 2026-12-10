import { test } from "node:test";
import assert from "node:assert/strict";
import { dropPose, normalizeRain, rainDrops, RAIN_DEFAULTS } from "./rain.ts";

const f = { ...RAIN_DEFAULTS, emote: "25" };

test("même graine → mêmes gouttes, et count gouttes", () => {
  assert.deepEqual(rainDrops(42, f), rainDrops(42, f));
  assert.equal(rainDrops(42, f).length, 30);
  assert.notDeepEqual(rainDrops(1, f), rainDrops(2, f));
});

test("toutes les gouttes finissent avant durationMs, x dans l'écran", () => {
  for (const d of rainDrops(7, { ...f, count: 150 })) {
    assert.ok(d.delay >= 0 && d.delay + d.fall <= f.durationMs, `${d.delay}+${d.fall}`);
    assert.ok(d.x >= 0 && d.x <= 1920);
  }
});

test("dropPose : null avant et après, y croissant pendant", () => {
  const d = rainDrops(3, f)[0];
  assert.equal(dropPose(d, d.delay - 1, 1), null);
  assert.equal(dropPose(d, d.delay + d.fall + 1, 1), null);
  const a = dropPose(d, d.delay + d.fall * 0.25, 1)!;
  const b = dropPose(d, d.delay + d.fall * 0.75, 1)!;
  assert.ok(b.y > a.y);
  assert.ok(dropPose(d, d.delay, 1)!.y < 0);
});

test("normalizeRain : bornes", () => {
  const r = normalizeRain({ count: 500, size: 0.1, durationMs: 99999, emote: 5 });
  assert.deepEqual(r, { emote: "", count: 150, durationMs: 15000, size: 0.5 });
  assert.deepEqual(normalizeRain(undefined), RAIN_DEFAULTS);
});

test("normalizeRain garde un identifiant emotesv2_ entier (41 caractères)", () => {
  const id = "emotesv2_dc24652ada1e4c84a5e3ceebae4de709";
  assert.equal(normalizeRain({ emote: id }).emote, id);
});
