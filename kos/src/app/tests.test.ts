import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUPES, avertissement } from "./tests.ts";

test("avertissement : en live, et tout coupé passe avant", () => {
  assert.equal(avertissement({ stream: true, coupe: false }), "Tu es en live : tes viewers verront ces tests.");
  assert.equal(avertissement({ stream: true, coupe: true }), "Tout est coupé : rien ne s'affichera. Appuie d'abord sur Reprendre.");
  assert.equal(avertissement({ stream: false, coupe: false }), "");
  assert.equal(avertissement({ stream: null, coupe: false }), "");
});

test("GROUPES : rangés par ce que fait le viewer, avec où regarder", () => {
  assert.deepEqual(GROUPES.map((g) => g.id), ["chat", "bug", "reaction"]);
  assert.equal(GROUPES[0].titre, "Un viewer s'abonne, envoie des bits, arrive en raid");
  assert.deepEqual(GROUPES.map((g) => /aperçu/.test(g.ou)), [true, true, false]);
});
