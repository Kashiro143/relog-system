import { test } from "node:test";
import assert from "node:assert/strict";
import { cameraToClubPose, poseOfObs, studioWidthOf, toObsTransform, type ObsXform } from "./camera.ts";

const near = (a: number, b: number, msg = "") => assert.ok(Math.abs(a - b) < 1e-6, `${msg} ${a} ≠ ${b}`);
const cam = (x: number, y: number, scale: number, rot: number) => ({ x, y, scale, rot, opacity: 1 });
const C = { cw: 1920, ch: 1080 };
const orig = (o: Partial<ObsXform> = {}): ObsXform => ({
  positionX: 0, positionY: 0, scaleX: 1, scaleY: 1, rotation: 0, alignment: 5,
  boundsType: "OBS_BOUNDS_NONE", boundsWidth: 0, boundsHeight: 0, boundsAlignment: 0,
  cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, sourceWidth: 1000, sourceHeight: 500, ...o,
});

/** Où arrive le point q du club à l'écran, avec la pose p du club. */
function apply(p: { x: number; y: number; scale: number; rot: number }, q: { x: number; y: number }) {
  const a = (p.rot * Math.PI) / 180;
  const dx = q.x - 960, dy = q.y - 540;
  return { x: p.x + p.scale * (dx * Math.cos(a) - dy * Math.sin(a)), y: p.y + p.scale * (dx * Math.sin(a) + dy * Math.cos(a)) };
}

test("caméra plein écran = club à sa place", () => {
  const p = cameraToClubPose(cam(960, 540, 1, 0));
  near(p.x, 960); near(p.y, 540); near(p.scale, 1); near(p.rot, 0);
});

test("gros plan en haut à gauche", () => {
  const p = cameraToClubPose(cam(480, 270, 0.5, 0));
  near(p.x, 1920); near(p.y, 1080); near(p.scale, 2); near(p.rot, 0);
});

test("caméra tournée de 90°", () => {
  const p = cameraToClubPose(cam(960, 270, 1, 90));
  near(p.rot, -90);
  const s = apply(p, { x: 960, y: 270 });
  near(s.x, 960, "x"); near(s.y, 540, "y");
});

test("caméra taille 0 : bornée", () => {
  const p = cameraToClubPose(cam(100, 100, 0, 0));
  near(p.scale, 20);
  assert.ok([p.x, p.y, p.scale, p.rot].every(Number.isFinite));
  assert.ok(Number.isFinite(cameraToClubPose(cam(100, 100, -3, 0)).scale));
});

test("toObsTransform sans cadre", () => {
  const t = toObsTransform(cam(700, 300, 2, 15), 500, orig(), C);
  assert.equal(t.scaleX, 1); assert.equal(t.scaleY, 1);
  assert.equal(t.alignment, 0);
  assert.equal(t.positionX, 700); assert.equal(t.positionY, 300);
  assert.equal(t.rotation, 15);
  assert.equal(t.boundsWidth, undefined);
});

test("toObsTransform canevas 2560×1440", () => {
  const t = toObsTransform(cam(960, 540, 1, 0), 1000, orig(), { cw: 2560, ch: 1440 });
  near(t.positionX!, 1280); near(t.positionY!, 720);
});

test("toObsTransform avec cadre", () => {
  const t = toObsTransform(cam(960, 540, 2, 0), 500, orig({ boundsType: "OBS_BOUNDS_SCALE_INNER", boundsWidth: 800, boundsHeight: 400 }), C);
  assert.equal(t.boundsWidth, 1000); assert.equal(t.boundsHeight, 500);
  assert.equal(t.scaleX, undefined);
});

test("toObsTransform : jamais de valeur non finie", () => {
  const t = toObsTransform(cam(960, 540, 1, 0), 500, orig({ sourceWidth: 0, scaleX: 0 }), C);
  assert.ok(Object.values(t).every((v) => typeof v !== "number" || Number.isFinite(v)), JSON.stringify(t));
});

test("poseOfObs alignement haut-gauche", () => {
  const p = poseOfObs(orig({ positionX: 100, positionY: 50, alignment: 5, sourceWidth: 400, sourceHeight: 200 }), C);
  near(p.x, 300); near(p.y, 150); near(p.scale, 1);
});

test("studioWidthOf : rognage et canevas", () => {
  near(studioWidthOf(orig({ sourceWidth: 1000, cropLeft: 100, cropRight: 100, scaleX: 0.5 }), { cw: 960, ch: 540 }), 800);
  near(studioWidthOf(orig({ boundsType: "OBS_BOUNDS_STRETCH", boundsWidth: 300 }), C), 300);
});
