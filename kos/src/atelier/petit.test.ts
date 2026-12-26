import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { PETIT_IDEAS, cleanPetit, isPetitIdea, petitFilled, petitProblem, type Petit } from "./petit.ts";

const Q: Petit = { type: "captcha", text: "Que mange un virus ?", choices: ["Des cookies", "Tes fichiers", "Rien"], good: 1 };

test("cleanPetit : longueurs, type inconnu, captcha", () => {
  const len = (type: string) => cleanPetit({ ...Q, type, text: "x".repeat(99) })!.text.length;
  assert.deepEqual(["popup", "maj", "bleu", "captcha"].map(len), [60, 60, 70, 80]);
  assert.equal(cleanPetit({ ...Q, choices: ["x".repeat(50), "b", "c"] })!.choices![0].length, 30);
  assert.equal(cleanPetit({ type: "pirate", text: "a" }), null);
  assert.equal(cleanPetit({ type: "toString", text: "a" }), null);
  assert.equal(cleanPetit(null), null);
  assert.deepEqual(cleanPetit({ type: "popup", text: "a", choices: ["b"], good: 0 }), { type: "popup", text: "a" });
  assert.equal(cleanPetit({ type: "popup", text: "<b>{moi}" })!.text, "<b>{moi}");
  assert.deepEqual(cleanPetit({ ...Q, choices: { 0: "a", 2: "c" }, good: 3 }), { type: "captcha", text: Q.text, choices: ["a", "", "c"] });
});
test("cleanPetit : ce qui est facultatif", () => {
  assert.deepEqual(cleanPetit({ type: "bleu", text: "a", more: ["Patience", " ", "x".repeat(30), "c", "d", "e"], loads: ["non"], patch: 1 }), { type: "bleu", text: "a", more: ["Patience", "x".repeat(20), "c", "d"] });
  assert.deepEqual(cleanPetit({ type: "maj", text: "a", more: { 0: "b" }, loads: ["1", "2", "3", "4"], patch: 4 }), { type: "maj", text: "a", more: ["b"], loads: ["1", "2", "3"], patch: 4 });
  for (const patch of [5, -1, 1.5, "1", null]) assert.deepEqual(cleanPetit({ type: "maj", text: "a", patch, more: [] }), { type: "maj", text: "a" });
  assert.equal("more" in cleanPetit({ ...Q, more: ["a"] })!, false);
  assert.deepEqual(petitProblem({ type: "scan", text: "a", more: ["ok", "va sur truc.com"] })!.bit, "va sur truc.com");
  assert.equal(petitProblem({ type: "maj", text: "a", loads: ["suis @bob"] })!.field, "loads");
});
test("petitFilled : la question, ses trois réponses et la bonne", () => {
  assert.ok(petitFilled(Q));
  for (const bad of [{ ...Q, text: "" }, { ...Q, good: undefined }, { ...Q, choices: undefined }]) assert.equal(petitFilled(bad), false);
});
test("petitProblem : dit quoi corriger, et où", () => {
  assert.equal(petitProblem(Q), null);
  const field = (o: Partial<Petit>) => petitProblem({ ...Q, ...o })?.field;
  assert.equal(field({ text: "" }), "text");
  assert.equal(field({ choices: ["a", "", "c"] }), "choice1");
  assert.equal(field({ choices: ["a", "b", "A"] }), "choice2");
  assert.equal(field({ good: undefined }), "good");
  assert.equal(field({ choices: ["a", "va sur truc.com", "c"] }), "choice1");
  assert.equal(petitProblem({ type: "popup", text: "suis @bob" })!.field, "text");
});
test("idées : chaque type en a au moins deux, refusées telles quelles", () => {
  for (const list of Object.values(PETIT_IDEAS)) {
    assert.ok(list.length >= 2);
    for (const p of list) {
      assert.equal(petitProblem(p), null, p.text);
      assert.ok(isPetitIdea(p));
      assert.equal(isPetitIdea({ ...p, text: "La mienne" }), false);
    }
  }
});
test("les noms des champs échappent aux bloqueurs de pub", () => {
  // EasyList cache .ad-line, .ad-text… : le viewer ne verrait plus ses champs.
  for (const f of ["form.ts", "panel.ts", "atelier.css", "../pages/atelier.ts", "../../atelier.html"])
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /(?<![\w-])ad(s|vert)?-[a-z]|["`#]ad(\$|\d)/, f);
});
