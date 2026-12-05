import { test } from "node:test";
import assert from "node:assert/strict";
import { termSkinClass } from "./skin.ts";

test("Style du compte : Cockpit = Classique, sinon le style du compte", () => {
  assert.equal(termSkinClass("auto", "cockpit"), "skin-classic");
  assert.equal(termSkinClass("auto", undefined), "skin-classic");
  assert.equal(termSkinClass("auto", "sobre"), "skin-ov");
});

test("Classique et Techwear restent tels quels", () => {
  assert.equal(termSkinClass("classic", "sobre"), "skin-classic");
  assert.equal(termSkinClass("techwear", "cockpit"), "skin-techwear");
});

test("ancien message sans skin ou skin inconnu = Classique", () => {
  assert.equal(termSkinClass(undefined, "arcade"), "skin-classic");
  assert.equal(termSkinClass("bidon", "arcade"), "skin-classic");
});
