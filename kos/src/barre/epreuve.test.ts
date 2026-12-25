import assert from "node:assert/strict";
import { test } from "node:test";
import { labelOf } from "./shellWindows.ts";
import { CRANS, CRAN_MS, GRACE_MS, SHOW_MS, STALE_MS, TOO_SOON_MS, epreuveBusy, epreuveFault, epreuvePhase, newEpreuve, normalizeEpreuve, push, resists, seqOf } from "./epreuve.ts";

const surcharge = newEpreuve("surcharge", "Bob", "Bob_", 7, 1000);
const corruption = newEpreuve("corruption", "Bob", "bob", 7, 0);

test("surcharge : un clic à temps gagne, rien avant ni après", () => {
  const e = surcharge;
  assert.deepEqual([e.from - 1000, e.until - 1000, e.login], [3_500, 11_500, "bob_"]);
  assert.equal(push(e, 7, e.from - 1), undefined);
  assert.equal(push(e, 7, e.until), undefined);
  assert.equal(push(e, 8, e.from), undefined);
  assert.equal(push(null, 7, e.from), undefined);
  assert.deepEqual(push(e, 7, e.from), { ...e, last: e.from, result: "gagne", endedAt: e.from });
  assert.equal(push({ ...e, result: "perdu" }, 7, e.from), undefined);
});

test("corruption : six crans espacés, un de moins si elle résiste", () => {
  const e = corruption;
  const un = push(e, 7, e.from)!;
  assert.equal(un.crans, 1);
  assert.equal(push(un, 7, e.from + CRAN_MS - 1), undefined);
  assert.equal(push(un, 7, e.from + CRAN_MS)!.crans, 2);
  const mid = e.from + 2_000 + TOO_SOON_MS;
  assert.equal(push({ ...e, crans: 3 }, 7, mid)!.crans, 2);
  assert.equal(push(e, 7, mid)!.crans, 0);
  // Le bouton vient de changer : ce clic-là ne compte pas.
  assert.equal(push({ ...e, crans: 3 }, 7, e.from + 2_000), undefined);
  assert.equal(push({ ...e, crans: CRANS - 1 }, 7, e.from + 8_000)!.result, "gagne");
});

test("corruption : gagnable sans cliquer pendant la résistance, avec 6 s de marge", () => {
  let e = corruption;
  let t = e.from;
  let waits = 0;
  while (!e.result) {
    if (resists(e, t)) waits++;
    else e = push(e, 7, t) ?? e;
    t += 50;
  }
  assert.ok(waits > 0);
  assert.ok(e.endedAt! < e.until - 6_000, String(e.endedAt));
});

test("phases : arrive, joue, attend le verdict, montre le résultat, puis plus rien", () => {
  const e = corruption;
  assert.equal(epreuvePhase(undefined, 0), "none");
  assert.equal(epreuvePhase(e, 0), "arrive");
  assert.equal(epreuvePhase(e, e.from), "joue");
  assert.equal(epreuvePhase(e, e.until), "attend");
  assert.equal(epreuvePhase(e, e.until + STALE_MS), "none");
  const done = { ...e, result: "perdu" as const, endedAt: 100 };
  assert.equal(epreuvePhase(done, 100), "resultat");
  assert.equal(epreuvePhase(done, 100 + SHOW_MS), "none");
  assert.deepEqual([epreuveBusy(e, e.until + GRACE_MS), epreuveBusy(done, 100 + SHOW_MS)], [true, false]);
});

test("panne virtuelle pour Défense : seulement pendant le jeu, même identité d'un cran à l'autre", () => {
  assert.equal(epreuveFault(corruption, corruption.from - 1), null);
  assert.equal(epreuveFault(corruption, corruption.until), null);
  assert.equal(epreuveFault({ ...corruption, result: "gagne", endedAt: 0 }, corruption.from), null);
  const f = epreuveFault(corruption, corruption.from)!;
  assert.deepEqual(f, { id: "epreuve", kind: "recharger", attack: "b7", user: "Bob", at: 0, n: 0, from: 4_000, until: 19_000 });
  assert.equal(epreuveFault({ ...corruption, crans: 4 }, corruption.from)!.n, 4);
  assert.equal(epreuveFault(corruption, corruption.from + 2_000)!.rouge, true);
  assert.equal(epreuveFault(surcharge, surcharge.from)!.kind, "delester");
  assert.equal(seqOf(f), 7);
  assert.equal(labelOf(epreuveFault({ ...corruption, crans: 4 }, corruption.from + 2_000)!), labelOf(f));
});

test("normalizeEpreuve : refuse ce qui est incomplet", () => {
  assert.deepEqual(normalizeEpreuve(JSON.parse(JSON.stringify(corruption))), corruption);
  for (const bad of [null, {}, { ...corruption, kind: "x" }, { ...corruption, until: "2" }, { ...corruption, user: 3 }]) assert.equal(normalizeEpreuve(bad), undefined);
  assert.equal(normalizeEpreuve({ ...corruption, crans: 99 })!.crans, CRANS);
  assert.equal(normalizeEpreuve({ ...corruption, result: "perdu" })!.result, undefined);
});
