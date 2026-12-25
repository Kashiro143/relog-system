import { test } from "node:test";
import assert from "node:assert/strict";
import { creerMinuteries } from "./minuteries.ts";

/** Faux ouvrier : garde les demandes, sonne à la main. */
function faux() {
  const envois: { id: number; ms?: number }[] = [];
  const m = creerMinuteries((d) => void envois.push(d));
  return { envois, m };
}

test("sonne une seule fois, avec ses arguments", () => {
  const { envois, m } = faux();
  const vu: unknown[] = [];
  const id = m.poser((...a: unknown[]) => vu.push(a), 250, "a", 2);
  assert.deepEqual(envois, [{ id, ms: 250 }]);
  m.sonner(id);
  m.sonner(id);
  assert.deepEqual(vu, [["a", 2]]);
});

test("annulée : ne sonne pas, même si l'ouvrier avait déjà répondu", () => {
  const { envois, m } = faux();
  let n = 0;
  const id = m.poser(() => n++, 10);
  assert.equal(m.annuler(id), true);
  assert.deepEqual(envois.at(-1), { id });
  m.sonner(id);
  assert.equal(n, 0);
});

test("un numéro du navigateur n'est pas à nous", () => {
  const { envois, m } = faux();
  assert.equal(m.annuler(12), false);
  assert.equal(m.annuler(undefined), false);
  assert.equal(envois.length, 0);
});

test("durée absente, négative ou illisible : tout de suite", () => {
  const { envois, m } = faux();
  m.poser(() => {});
  m.poser(() => {}, -5);
  m.poser(() => {}, NaN);
  assert.deepEqual(envois.map((e) => e.ms), [0, 0, 0]);
});
