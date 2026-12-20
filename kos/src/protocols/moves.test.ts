import assert from "node:assert/strict";
import test from "node:test";
import { newElement } from "./elements.ts";
import { MOVES, moveTimeline, type MoveId } from "./moves.ts";
import { normalizeTimeline, sample, type Timeline } from "./timeline.ts";

const idle = newElement("e", "Cookie").states[0].timeline;
const all = Object.keys(MOVES) as MoveId[];
const two = (gap = 200): Timeline =>
  normalizeTimeline({
    length: 4000,
    layers: [
      { id: "a", kind: "image", src: "i1", width: 300, keys: [{ t: 0, x: 900, y: 500 }] },
      { id: "b", kind: "text", text: "Coucou", width: 300, keys: [{ t: 0, x: 900 + gap, y: 500 }] },
    ],
  });
const dist = (tl: Timeline, t: number) => {
  const [a, b] = tl.layers.map((l) => sample(l, t)!);
  return Math.hypot(a.x - b.x, a.y - b.y);
};

test("huit mouvements", () => {
  assert.deepEqual(Object.values(MOVES), ["Saute", "Tourne", "Tremble", "Grossit", "Salue", "Tombe et se relève", "Disparaît et revient", "Danse"]);
});

test("chaque mouvement part de la place de l'élément et y revient", () => {
  for (const m of all) {
    const tl = moveTimeline(idle, m);
    const home = sample(idle.layers[0], 0)!;
    for (const t of [0, tl.length]) {
      const p = sample(tl.layers[0], t)!;
      assert.deepEqual([p.x, p.y, p.rot % 360, p.scale, p.opacity], [home.x, home.y, home.rot, home.scale, home.opacity], m);
    }
    assert.equal(tl.layers[0].groove, undefined);
    assert.deepEqual(tl.actions, []);
    assert.ok(tl.layers[0].keys.length > 2 || m === "tourne", m);
    assert.deepEqual(normalizeTimeline(tl), tl, `${m} : enregistrable tel quel`);
  }
});

test("saute monte de 0,7 fois la largeur, sans quitter l'écran pour une très grande image", () => {
  const tl = moveTimeline(idle, "saute");
  assert.equal(Math.round(sample(tl.layers[0], 450)!.y), 850 - 252);
  const big = structuredClone(idle);
  big.layers[0].width = 5000;
  assert.equal(Math.round(sample(moveTimeline(big, "saute").layers[0], 450)!.y), 850 - 420);
});

test("plusieurs calques bougent ensemble", () => {
  assert.equal(Math.round(dist(moveTimeline(two(), "grossit"), 800)), 300);
  const turn = moveTimeline(two(), "tourne");
  for (let t = 0; t <= 1000; t += 100) assert.ok(Math.abs(dist(turn, t) - 200) <= 2, `${t} ms : ${dist(turn, t)}`);
  const mid = turn.layers.map((l) => sample(l, 500)!);
  assert.ok(mid[1].x < mid[0].x, "à mi-tour, le texte est passé de l'autre côté");
});

test("un calque absent au début ne surgit pas", () => {
  const tl = two();
  tl.layers[1].keys[0].t = 1000;
  assert.deepEqual(moveTimeline(tl, "saute").layers.map((l) => l.id), ["a"]);
  tl.layers[0].keys[0].t = 500;
  assert.deepEqual(moveTimeline(tl, "saute").layers.map((l) => l.id), ["a", "b"]);
});

test("un repos sans calque donne un mouvement vide mais valable", () => {
  assert.deepEqual(moveTimeline(normalizeTimeline({ length: 1000 }), "danse").layers, []);
});
