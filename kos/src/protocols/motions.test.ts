import { test } from "node:test";
import assert from "node:assert/strict";
import { beatPhase, grooveOffset, insertKeys, layerPose, motionKeys } from "./motions.ts";
import type { Layer } from "./timeline.ts";

const base = { x: 960, y: 540, scale: 1, rot: 0, opacity: 1 };
const size = { w: 400, h: 400 };
const pose = (k: { x: number; y: number; scale: number; rot: number; opacity: number }) => ({ x: k.x, y: k.y, scale: k.scale, rot: k.rot, opacity: k.opacity });

test("entrer par la gauche : part hors écran, finit sur la pose", () => {
  const keys = motionKeys("enter-left", base, 1000, { dur: 800, amount: 1, repeat: 1 }, size);
  assert.equal(keys[0].t, 1000);
  assert.ok(keys[0].x + 200 < 0, `x=${keys[0].x}`);
  const last = keys[keys.length - 1];
  assert.equal(last.t, 1800);
  assert.deepEqual(pose(last), base);
});

test("sortir par le haut : finit hors écran", () => {
  const keys = motionKeys("exit-top", base, 0, { dur: 600, amount: 1, repeat: 1 }, size);
  assert.deepEqual(pose(keys[0]), base);
  assert.ok(keys[keys.length - 1].y + 200 < 0);
});

test("sauter ×3 : reste dans l'intervalle et retombe", () => {
  const keys = motionKeys("jump", base, 100, { dur: 500, amount: 1, repeat: 3 }, size);
  assert.ok(keys.every((k) => k.t >= 100 && k.t <= 1600));
  assert.deepEqual(pose(keys[keys.length - 1]), base);
  assert.equal(Math.min(...keys.map((k) => k.y)), 540 - 120);
});

test("tourner ×2 : +720°", () => {
  const keys = motionKeys("spin", base, 0, { dur: 500, amount: 1, repeat: 2 }, size);
  assert.equal(keys[keys.length - 1].rot, 720);
});

test("battre : taille max 1.25 avec force 1", () => {
  const keys = motionKeys("pulse", base, 0, { dur: 500, amount: 1, repeat: 2 }, size);
  assert.equal(Math.max(...keys.map((k) => k.scale)), 1.25);
});

test("durée et répétitions bornées", () => {
  const keys = motionKeys("jump", base, 0, { dur: 1, amount: 1, repeat: 99 }, size);
  assert.equal(keys[keys.length - 1].t, 100 * 20);
});

test("insertKeys remplace l'intervalle", () => {
  const k = (t: number) => ({ ...base, t, ease: "ease" as const });
  const l: Layer = { id: "a", name: "A", kind: "avatar", width: 100, keys: [k(0), k(1200), k(3000)] };
  insertKeys(l, [k(2000), k(1000)]);
  assert.deepEqual(l.keys.map((q) => q.t), [0, 1000, 2000, 3000]);
});

test("groove sauter : au sol sur le battement, en l'air entre deux", () => {
  const g = { kind: "jump" as const, amount: 1, mult: 1 as const };
  assert.equal(grooveOffset(g, 2).dy, 0);
  assert.equal(grooveOffset(g, 2.5).dy, -40);
  for (let i = 0; i < 20; i++) assert.ok(grooveOffset(g, i * 0.37).dy <= 0);
});

test("groove : un membre décalé n'est pas en phase", () => {
  const g = { kind: "jump" as const, amount: 1, mult: 1 as const };
  assert.notEqual(grooveOffset(g, 2.5, { phase: 0.25, amp: 1 }).dy, -40);
  assert.equal(grooveOffset(g, 2.5, { phase: 0, amp: 0.5 }).dy, -20);
});

test("beatPhase", () => {
  assert.equal(beatPhase(1000, 120, 1), 2);
  assert.equal(beatPhase(1000, 120, 0.5), 1);
});

test("layerPose sans groove = sample", () => {
  const l: Layer = { id: "a", name: "A", kind: "avatar", width: 100, keys: [{ ...base, t: 0, ease: "linear" }, { ...base, x: 1960, t: 1000, ease: "linear" }] };
  assert.equal(layerPose(l, 500, 1234, 120)!.x, 1460);
  assert.equal(layerPose(l, -1, 0, 120), null);
});

test("layerPose avec groove décale y", () => {
  const l: Layer = { id: "a", name: "A", kind: "avatar", width: 100, keys: [{ ...base, t: 0, ease: "linear" }], groove: { kind: "jump", amount: 1, mult: 1 } };
  assert.equal(layerPose(l, 0, 250, 120)!.y, 500);
});
