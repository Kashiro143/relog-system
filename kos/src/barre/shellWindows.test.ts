import assert from "node:assert/strict";
import { test } from "node:test";
import type { Fault } from "./faults.ts";
import { SIZE, labelOf, logicalArea, overlap, placeWindow, planWindows, type Area } from "./shellWindows.ts";

const fault = (id: string, attack = "b1", kind: Fault["kind"] = "popup"): Fault => ({ id, attack, kind, user: "Bob", at: 0, n: 0 });
const seeded = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const inside = (a: Area, z: Area) => a.x >= z.x && a.y >= z.y && a.x + a.w <= z.x + z.w && a.y + a.h <= z.y + z.h;

test("labelOf : un nom accepté par Tauri, différent si la place ressert", () => {
  assert.equal(labelOf(fault("f03", "b17")), "fault-f03-b17");
  assert.notEqual(labelOf(fault("f03", "b17")), labelOf(fault("f03", "b18")));
  assert.match(labelOf(fault("f03", "b<1>/é")), /^[a-zA-Z0-9-]+$/);
});

test("planWindows : ouvre les nouvelles, garde les ouvertes, ferme les réparées", () => {
  const [a, b, c] = [fault("f00"), fault("f01"), fault("f02")];
  const p = planWindows(new Set([labelOf(a), labelOf(c)]), new Set(), [a, b]);
  assert.deepEqual(p.open, [b]);
  assert.deepEqual(p.close, [labelOf(c)]);
  assert.deepEqual(p.inPage, []);
});

test("planWindows : une fenêtre qui n'a pas pu s'ouvrir passe dans la page", () => {
  const a = fault("f00");
  const p = planWindows(new Set(), new Set([labelOf(a)]), [a]);
  assert.deepEqual(p, { open: [], close: [], inPage: [a] });
});

test("placeWindow : entière dans l'écran, même à gauche ou petit", () => {
  for (const area of [{ x: 0, y: 0, w: 1920, h: 1040 }, { x: -1920, y: 0, w: 1920, h: 1040 }, { x: 0, y: 0, w: 1280, h: 680 }])
    for (const r of [0, 0.5, 0.999])
      for (const kind of ["popup", "captcha", "bouton"] as const) assert.ok(inside(placeWindow(kind, area, [], () => r), area), `${kind} ${r}`);
});

test("placeWindow : 10 pop-ups ne se cachent jamais à plus de la moitié", () => {
  for (let s = 1; s <= 200; s++) {
    const rng = seeded(s);
    const placed: Area[] = [];
    for (let i = 0; i < 10; i++) {
      const at = placeWindow("popup", { x: 0, y: 0, w: 1920, h: 1040 }, placed, rng);
      for (const t of placed) assert.ok(overlap(at, t) <= 0.5, `graine ${s}`);
      placed.push(at);
    }
  }
});

test("logicalArea : écran à 150 %", () => {
  assert.deepEqual(logicalArea({ position: { x: 0, y: 0 }, size: { width: 2880, height: 1620 }, scaleFactor: 1.5 }), { x: 0, y: 0, w: 1920, h: 1080 });
  assert.deepEqual(SIZE.captcha, { w: 440, h: 520 });
});
