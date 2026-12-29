import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_CONNUS, epingler, lireJeux, retenir, retirer, trouver, visibles, type JeuConnu } from "./jeux.ts";

const jeu = (name: string, id = name) => ({ id, name, image: "" });
const connu = (name: string, at: number, epingle = false): JeuConnu => ({ ...jeu(name), at, ...(epingle ? { epingle } : {}) });
const noms = (l: { name: string }[]) => l.map((j) => j.name);

test("retenir : une seule entrée par jeu, date neuve, épingle gardée", () => {
  const l = retenir([connu("Lost Ark", 1, true)], { ...jeu("Lost Ark"), image: "i" }, 5);
  assert.deepEqual(l, [{ id: "Lost Ark", name: "Lost Ark", image: "i", at: 5, epingle: true }]);
  assert.equal(retenir([{ ...connu("Dessin", 1), id: "" }], jeu("dessin", ""), 5).length, 1);
});

test("retenir : une image déjà connue n'est pas perdue", () => {
  assert.equal(retenir([{ ...connu("Lost Ark", 1), image: "i" }], jeu("Lost Ark"), 5)[0].image, "i");
});

test("retenir : liste pleine, le plus ancien sans épingle part", () => {
  const plein = Array.from({ length: MAX_CONNUS }, (_, i) => connu(`J${i}`, i, i === 0));
  const l = noms(retenir(plein, jeu("Neuf"), 999));
  assert.equal(l.length, MAX_CONNUS);
  assert.equal(l.includes("J0") && l.includes("Neuf"), true);
  assert.equal(l.includes("J1"), false);
});

test("visibles : épinglés, puis récents, 12 au plus", () => {
  assert.deepEqual(noms(visibles([connu("A", 1), connu("B", 3), connu("C", 2, true)])), ["C", "B", "A"]);
  assert.equal(visibles(Array.from({ length: 20 }, (_, i) => connu(`J${i}`, i))).length, 12);
});

test("épingler et retirer", () => {
  const l = epingler([connu("A", 1), connu("B", 2)], jeu("A"), true);
  assert.equal(l.find((j) => j.name === "A")?.epingle, true);
  assert.deepEqual(noms(retirer(l, jeu("A"))), ["B"]);
});

test("trouver : le nom identique gagne, puis un jeu connu, puis Twitch", () => {
  const connus = [connu("Lost Ark", 1)];
  assert.equal(trouver("lost", connus, [jeu("Lost")], false)?.name, "Lost");
  assert.equal(trouver("lost", connus, [jeu("Lost Judgment")], false)?.name, "Lost Ark");
  assert.equal(trouver("mine", connus, [jeu("Minecraft")], false)?.name, "Minecraft");
  assert.equal(trouver("rien", connus, [], false), null);
});

test("trouver exact : jamais un nom proche", () => {
  assert.equal(trouver("lost", [connu("Lost Ark", 1)], [jeu("Lost Ark")], true), null);
  assert.equal(trouver("LOST ARK", [], [jeu("Lost Ark")], true)?.name, "Lost Ark");
});

test("trouver exact : un nom coupé à 40 lettres par la barre, sauf si deux jeux y répondent", () => {
  const a = `${"a".repeat(40)} un`;
  const b = `${"a".repeat(40)} deux`;
  assert.equal(trouver("a".repeat(40), [], [jeu(a)], true)?.name, a);
  assert.equal(trouver("a".repeat(40), [], [jeu(a), jeu(b)], true), null);
  assert.equal(trouver(b, [], [jeu(a), jeu(b)], true)?.name, b);
});

test("lireJeux : lecture tolérante", () => {
  assert.deepEqual(lireJeux("cassé"), []);
  assert.deepEqual(noms(lireJeux([{ id: "1" }, null, { id: "2", name: "B", image: 4, at: "x" }])), ["B"]);
  assert.deepEqual(lireJeux([connu("A", 1, true)]), [connu("A", 1, true)]);
});
