import assert from "node:assert/strict";
import { test } from "node:test";
import { barreUrl, keyOf, pickKey, readImages } from "./visages.ts";

const K = "a1B2".repeat(8);
const IMG = "data:image/webp;base64,UklGRg==";

test("barreUrl : la clé est après le #, jamais envoyée au serveur", () => {
  assert.equal(barreUrl("https://x/barre.html", "Kashiro", K), `https://x/barre.html?u=Kashiro#k=${K}`);
  assert.equal(barreUrl("https://x/barre.html", "Kashiro", K, true), `https://x/barre.html?u=Kashiro&jeu=1#k=${K}`);
  assert.equal(new URL(barreUrl("https://x/barre.html", "Kashiro", K)).search.includes(K), false);
});
test("barreUrl : sans clé, l'adresse d'avant", () => assert.equal(barreUrl("https://x/barre.html", "A b", null, true), "https://x/barre.html?u=A%20b&jeu=1"));
test("keyOf : lit la clé, refuse tout le reste", () => {
  assert.equal(keyOf(`#k=${K}`), K);
  for (const h of ["", "#", "#k=court", `#k=${K}/x`, `#k=${K}x`]) assert.equal(keyOf(h), null, h);
});
test("pickKey : la première clé valide du membre", () => {
  assert.equal(pickKey({ mauvaise: {}, [K]: { coeur: IMG } }), K);
  assert.equal(pickKey(null), null);
});
test("readImages : garde seulement de vraies images webp", () => {
  assert.deepEqual(readImages({ coeur: IMG, salut: 'data:image/webp;base64,AA==);x:url(', boit: "https://x/a.webp", autre: IMG }), { coeur: IMG });
  assert.deepEqual(readImages(null), {});
});
