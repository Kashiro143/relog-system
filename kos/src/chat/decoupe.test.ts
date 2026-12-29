import test from "node:test";
import assert from "node:assert/strict";
import { decouper } from "./decoupe.ts";
import { emoteUrl } from "../twitch/chat.ts";

const tierces = new Map([["PartyParrot", "https://x/p.webp"]]);

test("emote Twitch après un emoji", () => {
  assert.deepEqual(decouper("😀 Kappa !", [{ id: "25", start: 2, end: 6 }], tierces), [
    { t: "texte", v: "😀 " }, { t: "emote", nom: "Kappa", url: emoteUrl("25") }, { t: "texte", v: " !" }]);
});

test("emote tierce : mot entier seulement", () => {
  assert.deepEqual(decouper("PartyParrot PartyParrots", undefined, tierces), [
    { t: "emote", nom: "PartyParrot", url: "https://x/p.webp" }, { t: "texte", v: " PartyParrots" }]);
});

test("liens : https et http seulement", () => {
  assert.deepEqual(decouper("va sur https://exemple.fr/a?b=1 vite", undefined, tierces)[1], { t: "lien", v: "https://exemple.fr/a?b=1", url: "https://exemple.fr/a?b=1" });
  assert.equal(decouper("javascript:alert(1)", undefined, tierces)[0].t, "texte");
  assert.equal(decouper("https://", undefined, tierces)[0].t, "texte");
});

test("le HTML reste du texte", () => {
  assert.deepEqual(decouper("<img src=x>", undefined, tierces), [{ t: "texte", v: "<img src=x>" }]);
});

test("positions absurdes ou qui se croisent : aucun texte perdu", () => {
  const texte = (m: ReturnType<typeof decouper>) => m.map((x) => (x.t === "emote" ? x.nom : x.v)).join("");
  assert.equal(texte(decouper("salut", [{ id: "1", start: 2, end: 99 }], tierces)), "salut");
  assert.equal(texte(decouper("salut", [{ id: "1", start: 0, end: 2 }, { id: "2", start: 1, end: 3 }], tierces)), "salut");
});
