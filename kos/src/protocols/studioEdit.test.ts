import { test } from "node:test";
import assert from "node:assert/strict";
import { angleDelta, dragScale, duplicateAction, duplicateLayer, handlePoints, tickStep } from "./studioEdit.ts";
import { normalizeTimeline } from "./timeline.ts";

const tl = () =>
  normalizeTimeline({
    length: 3000,
    layers: [
      { id: "a", name: "Cookie", kind: "avatar", src: "cookie-sub", width: 400, keys: [{ t: 0, x: 100, y: 200 }, { t: 1000, x: 500, y: 200 }] },
      { id: "o", name: "Vtuber", kind: "obs", width: 600, obs: { scene: "S", source: "VTUBER", keep: false }, keys: [{ t: 0, x: 0, y: 0 }] },
      { id: "c", name: "Caméra", kind: "camera", width: 1920, camera: { source: "K-OS Club" }, keys: [{ t: 0 }] },
    ],
    actions: [{ id: "s", t: 500, type: "terminal", text: "x" }],
  });

test("dupliquer un élément : toute l'animation, indépendante, juste devant", () => {
  const t = tl();
  const d = duplicateLayer(t, "a", "n")!;
  assert.deepEqual(t.layers.map((l) => l.id), ["a", "n", "o", "c"]);
  assert.equal(d.name, "Cookie 2");
  assert.deepEqual(d.keys.map((k) => [k.t, k.x, k.y]), [[0, 140, 240], [1000, 540, 240]]);
  d.keys[0].x = 0;
  assert.equal(t.layers[0].keys[0].x, 100);
  assert.equal(duplicateLayer(t, "a", "n2")!.name, "Cookie 3");
});

test("dupliquer : caméra refusée, source OBS vidée sans toucher l'original", () => {
  const t = tl();
  assert.equal(duplicateLayer(t, "c", "n"), null);
  assert.equal(duplicateLayer(t, "absent", "n"), null);
  assert.equal(duplicateLayer(t, "o", "n")!.obs!.source, "");
  assert.equal(t.layers.find((l) => l.id === "o")!.obs!.source, "VTUBER");
});

test("dupliquer une action", () => {
  const t = tl();
  assert.equal(duplicateAction(t, "s", "n")!.t, 750);
  assert.equal(t.actions.length, 2);
  assert.equal(duplicateAction(t, "absent", "n"), null);
});

test("graduations : plus serrées en zoomant", () => {
  assert.equal(tickStep(5000, 1400), 500);
  assert.equal(tickStep(121000, 1400), 10000);
  assert.ok(tickStep(5000, 14000) < tickStep(5000, 1400));
});

const screen = { w: 1000, h: 600 };
const near = (p: { x: number; y: number }, x: number, y: number) => assert.ok(Math.hypot(p.x - x, p.y - y) < 0.01, `${p.x},${p.y}`);

test("poignées : coins, rotation, ancrage en haut, bord", () => {
  const b = { x: 500, y: 300, w: 200, h: 100, rot: 0, anchorY: 0.5 };
  near(handlePoints(b, screen).br, 600, 350);
  near(handlePoints({ ...b, rot: 90 }, screen).br, 450, 400);
  near(handlePoints({ ...b, anchorY: 0 }, screen).tl, 400, 300);
  near(handlePoints({ ...b, w: 5000, h: 5000 }, screen).tl, 8, 8);
});

test("taille et rotation à la poignée", () => {
  assert.equal(dragScale(1, 100, 150), 1.5);
  assert.equal(dragScale(1, 100, 0), 0.05);
  assert.equal(dragScale(1, 0, 5), 5);
  assert.equal(angleDelta(170, -170), 20);
  assert.equal(angleDelta(-170, 170), -20);
});
