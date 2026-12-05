import { test } from "node:test";
import assert from "node:assert/strict";
import { STYLES, cleanStyle, fontHref, isStyle } from "./styles.ts";

test("les 9 styles, dans l'ordre", () => {
  assert.deepEqual(
    STYLES.map((s) => s.id),
    ["cockpit", "terminal", "holo", "fantasy", "sobre", "cloudy", "minimal", "arcade", "cozy"],
  );
});

test("valeur inconnue ou absente = cockpit", () => {
  assert.equal(cleanStyle("rose"), "cockpit");
  assert.equal(cleanStyle(undefined), "cockpit");
  assert.equal(cleanStyle(null), "cockpit");
  assert.equal(cleanStyle("sobre"), "sobre");
  assert.equal(isStyle("cozy"), true);
  assert.equal(isStyle("bd"), false);
});

test("police Google chargée seulement si le style en a une", () => {
  assert.equal(fontHref("cockpit"), null);
  assert.equal(fontHref("holo"), null);
  assert.equal(fontHref("sobre"), "https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@500;700&display=swap");
});

test("styles clairs = cloudy, minimal, cozy", () => {
  assert.deepEqual(STYLES.filter((s) => s.light).map((s) => s.id), ["cloudy", "minimal", "cozy"]);
});

test("chaque style a un nom et une aide courte", () => {
  for (const s of STYLES) {
    assert.ok(s.label.length > 0, s.id);
    assert.ok(s.hint.length > 0 && s.hint.length < 80, s.id);
  }
});
