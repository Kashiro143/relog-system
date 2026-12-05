import { test } from "node:test";
import assert from "node:assert/strict";
import { crowdLayout } from "./crowd.ts";
import type { CrowdFields } from "./timeline.ts";

const c = (o: Partial<CrowdFields> = {}): CrowdFields => ({ avatars: ["a", "b"], count: 12, rows: 2, spread: 0.5, seed: 1, mirror: true, ...o });

test("nombre de membres = count borné", () => {
  assert.equal(crowdLayout(c({ count: 12 }), 1600).length, 12);
  assert.equal(crowdLayout(c({ count: 0 }), 1600).length, 1);
  assert.equal(crowdLayout(c({ count: 500 }), 1600).length, 40);
});

test("même graine = même foule, autre graine = autre foule", () => {
  assert.deepEqual(crowdLayout(c(), 1600), crowdLayout(c(), 1600));
  assert.notDeepEqual(crowdLayout(c(), 1600), crowdLayout(c({ seed: 2 }), 1600));
});

test("rangée de devant plus grande que celle de derrière", () => {
  const m = crowdLayout(c({ rows: 3, count: 30 }), 1600);
  const avg = (r: number) => {
    const s = m.filter((x) => x.row === r).map((x) => x.scale);
    return s.reduce((a, b) => a + b, 0) / s.length;
  };
  assert.ok(avg(0) > avg(2));
  const y = (r: number) => m.filter((x) => x.row === r)[0].y;
  assert.ok(y(2) < y(0));
  assert.ok(m.filter((x) => x.row === 2).every((x) => x.shade > 0 && x.shade <= 0.5));
  assert.ok(m.filter((x) => x.row === 0).every((x) => x.shade === 0));
});

test("tout le monde dans la largeur", () => {
  for (const seed of [1, 2, 3, 99]) assert.ok(crowdLayout(c({ seed, count: 40, rows: 3, spread: 1 }), 1600).every((x) => Math.abs(x.x) <= 800));
});

test("avatars pris dans la liste, cookie-sub si liste vide", () => {
  assert.ok(crowdLayout(c(), 1600).every((x) => x.avatar === "a" || x.avatar === "b"));
  assert.ok(crowdLayout(c({ avatars: [] }), 1600).every((x) => x.avatar === "cookie-sub"));
});

test("trié de l'arrière vers l'avant", () => {
  const rows = crowdLayout(c({ rows: 3, count: 20 }), 1600).map((x) => x.row);
  assert.deepEqual(rows, [...rows].sort((a, b) => b - a));
});

test("sans miroir : personne n'est retourné", () => {
  assert.ok(crowdLayout(c({ mirror: false, count: 40 }), 1600).every((x) => !x.flip));
});
