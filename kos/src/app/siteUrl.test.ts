import { test } from "node:test";
import assert from "node:assert/strict";
import { adressePublique } from "./siteUrl.ts";

const SITE = "https://kashiro143.github.io/relog-system/";

test("adressePublique : ce qui sort du programme pointe vers le site public", () => {
  assert.equal(adressePublique("agent.html", SITE, "http://localhost:5273/"), `${SITE}agent.html`);
  assert.equal(adressePublique("/voir.html?wp=K", SITE, "http://localhost:5273/"), `${SITE}voir.html?wp=K`);
});

test("adressePublique : sur le site, l'adresse reste celle du site", () => {
  assert.equal(adressePublique("agent.html", undefined, "http://localhost:5173/"), "http://localhost:5173/agent.html");
});

test("adressePublique : une adresse complète reste intacte", () => {
  assert.equal(adressePublique("https://exemple.fr/x", SITE, "http://localhost:5273/"), "https://exemple.fr/x");
});
