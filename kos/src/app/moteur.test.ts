import { test } from "node:test";
import assert from "node:assert/strict";
import { avis, type Bail } from "./moteur.ts";

const t = 1_000_000;
const frais = (type: Bail["type"], id = "x"): Bail => ({ id, type, at: t - 1000 });
const vieux: Bail = { id: "x", type: "programme", at: t - 60_001 };
const page = { id: "p", type: "page" as const, pilote: false, ouvre: true };
const prog = { id: "k", type: "programme" as const, pilote: false, ouvre: true };

test("avis : la main est libre ou abandonnée", () => {
  assert.equal(avis(null, page, t, true), "prendre");
  assert.equal(avis(vieux, page, t, true), "prendre");
});

test("avis : une page attend celui qui pilote", () => {
  assert.equal(avis(frais("programme"), page, t, true), "attendre");
  assert.equal(avis(frais("page"), page, t, true), "attendre");
  assert.equal(avis(frais("programme"), { ...page, pilote: true }, t, true), "ceder");
});

test("avis : le programme passe devant les pages, le dernier ouvert devant l'autre", () => {
  assert.equal(avis(frais("page"), prog, t, true), "prendre");
  assert.equal(avis(frais("page"), { ...prog, pilote: true, ouvre: false }, t, true), "prendre");
  assert.equal(avis(frais("programme"), prog, t, true), "prendre");
  assert.equal(avis(frais("programme"), { ...prog, ouvre: false }, t, true), "attendre");
  assert.equal(avis(frais("programme"), { ...prog, pilote: true, ouvre: false }, t, true), "ceder");
});

test("avis : celui qui a la main la garde, deux onglets du même navigateur aussi", () => {
  assert.equal(avis(frais("programme", "k"), { ...prog, pilote: true }, t, true), "garder");
  assert.equal(avis(frais("page", "p"), page, t, true), "garder");
});

test("avis : base injoignable, rien ne change de main", () => {
  assert.equal(avis(null, page, t, false), "attendre");
  assert.equal(avis(null, prog, t, false), "attendre");
  assert.equal(avis(vieux, { ...prog, pilote: true }, t, false), "garder");
});
