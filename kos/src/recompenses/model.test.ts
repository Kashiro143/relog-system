import assert from "node:assert/strict";
import { test } from "node:test";
import type { ApiReward } from "../twitch/rewardsModel.ts";
import { filterOf, groupRewards, matches, priceChanges, saleOf } from "./model.ts";

const r = (id: string, title: string, cost = 100, o: Partial<ApiReward> = {}) => ({ id, title, cost, is_enabled: true, is_paused: false, ...o }) as ApiReward;
const all = [r("m", "Mise à jour forcée", 750), r("p", "Créer une pub", 2000, { is_paused: true }), r("x", "Défi"), r("t", "Cookie TTS")];

test("groupes : tous les bugs dans l'ordre, créés ou non", () => {
  const g = groupRewards(all, new Set(["m", "p", "x"]), { bugs: { maj: "m" }, pub: "p" });
  assert.equal(g.bugs.length, 11);
  assert.deepEqual(g.bugs.filter((x) => x.reward).map((x) => [x.bug, x.title, x.cost]), [["maj", "Mise à jour forcée", 750]]);
  assert.deepEqual(g.bugs[0], { key: "bug:fakead", bug: "fakead", title: "Fausse pub", cost: 500 });
  assert.deepEqual(g.tools.map((x) => [x.key, x.kind ?? "libre"]), [["pub", "pub"], ["x", "libre"]]);
  assert.deepEqual(g.others.map((x) => x.id), ["t"]);
});
test("groupes : une récompense supprimée sur Twitch redevient à créer", () => {
  const g = groupRewards([], new Set(), { bugs: { maj: "m" }, pub: "p" });
  assert.equal(g.bugs.some((x) => x.reward), false);
  assert.deepEqual(g.tools, [{ key: "pub", kind: "pub", title: "Créer une pub", cost: 2000 }]);
});
test("prix : seulement ceux qui changent vraiment", () => {
  const m = new Map([["m", "900"], ["x", "100"], ["disparue", "5"]]);
  assert.deepEqual(priceChanges(m, all), { changes: [{ id: "m", title: "Mise à jour forcée", cost: 900 }], bad: [] });
});
test("prix : refuse vide, zéro, virgule et texte", () => {
  for (const v of ["", "0", "-5", "1.5", "1e3", "abc", "1000000001"]) assert.deepEqual(priceChanges(new Map([["m", v]]), all), { changes: [], bad: ["m"] }, v);
  assert.equal(priceChanges(new Map([["m", " 1 500 "]]), all).changes[0].cost, 1500);
});
test("état de vente", () => {
  assert.equal(saleOf(all[0]), "vente");
  assert.equal(saleOf(all[1]), "pause");
  assert.equal(saleOf(r("a", "A", 1, { is_enabled: false })), "masquee");
});
test("recherche : sans accents ni majuscules, mots dans tous les sens", () => {
  assert.equal(matches("Écran bleu du K-OS", "ecran"), true);
  assert.equal(matches("Écran bleu du K-OS", "BLEU écr"), true);
  assert.equal(matches("Mise à jour forcée", "k-os kos"), false);
  assert.equal(matches("Écran bleu du K-OS", "kos"), true);
  assert.equal(matches("Fausse pub", "  "), true);
  assert.equal(matches("Fausse pub", "pubs"), false);
});
test("filtres : chaque récompense a sa case", () => {
  assert.equal(filterOf(all[0], false), "vente");
  assert.equal(filterOf(all[1], false), "pause");
  assert.equal(filterOf(r("a", "A", 1, { is_enabled: false }), false), "pause");
  assert.equal(filterOf(undefined, false), "creer");
  assert.equal(filterOf(all[3], true), "ailleurs");
});
