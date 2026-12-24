import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { DEFAULT_SON, SAMPLES, audible, gainOf, normalizeSon } from "./sonModel.ts";

test("gainOf : coupé, volume général et volume du bug", () => {
  assert.equal(gainOf({ on: false, volume: 100, bugs: {} }, "scan"), 0);
  assert.equal(gainOf({ on: true, volume: 50, bugs: {} }, "scan"), 0.5);
  assert.equal(gainOf({ on: true, volume: 50, bugs: { scan: 50 } }, "scan"), 0.25);
  assert.equal(gainOf({ on: true, volume: 50, bugs: { scan: 0 } }, "scan"), 0);
});

test("normalizeSon : valeurs absentes ou fausses", () => {
  assert.deepEqual(normalizeSon(null), DEFAULT_SON);
  assert.deepEqual(normalizeSon({ on: false, volume: 300, bugs: { scan: -4, virus: 5 } }), { on: false, volume: 100, bugs: { scan: 0 } });
});

test("audible : OBS décide s'il a parlé, sinon la page visible", () => {
  assert.equal(audible({ active: false, visible: true }), false);
  assert.equal(audible({ active: true, visible: false }), true);
  assert.equal(audible({ active: null, visible: false }), false);
  assert.equal(audible({ active: null, visible: true }), true);
});

test("sons publiés : tous présents, aucun en trop, 2 Mo au plus", () => {
  const dir = new URL("../../public/barre/sons/", import.meta.url);
  const sizes = SAMPLES.map((f) => statSync(new URL(`${f}.ogg`, dir)).size);
  assert.ok(sizes.every((s) => s > 0) && sizes.reduce((a, b) => a + b, 0) <= 2 * 1024 * 1024);
  assert.deepEqual(readdirSync(dir).sort(), SAMPLES.map((f) => `${f}.ogg`).sort());
});
