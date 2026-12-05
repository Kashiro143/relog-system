import type { Pose } from "./timeline.ts";

// Calculs de la caméra et des positions OBS. Logique pure.
// Studio : écran 1920 × 1080, pose = centre. OBS : canevas cw × ch,
// rotation en degrés dans le sens des aiguilles (y vers le bas), comme le CSS.

export interface ObsXform {
  positionX: number;
  positionY: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  alignment: number;
  boundsType: string;
  boundsWidth: number;
  boundsHeight: number;
  boundsAlignment: number;
  cropLeft: number;
  cropRight: number;
  cropTop: number;
  cropBottom: number;
  sourceWidth: number;
  sourceHeight: number;
}

export interface Canvas {
  cw: number;
  ch: number;
}

/** Taille la plus petite du cadre caméra (évite un zoom infini). */
export const MIN_CAMERA = 0.05;

const W = 1920;
const H = 1080;
const rad = (d: number) => (d * Math.PI) / 180;
const fin = (v: number, d: number) => (Number.isFinite(v) ? v : d);

function rotate(x: number, y: number, deg: number) {
  const a = rad(deg);
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
}

/** Pose à donner au Club pour que le cadre caméra remplisse l'écran. */
export function cameraToClubPose(cam: Pose): Pose {
  const s = Math.max(MIN_CAMERA, fin(cam.scale, 1));
  const k = 1 / s;
  const rot = -fin(cam.rot, 0);
  const v = rotate(fin(cam.x, W / 2) - W / 2, fin(cam.y, H / 2) - H / 2, rot);
  return { x: W / 2 - k * v.x, y: H / 2 - k * v.y, scale: k, rot, opacity: 1 };
}

const hasBounds = (o: ObsXform) => !!o.boundsType && o.boundsType !== "OBS_BOUNDS_NONE";

/** Largeur affichée de l'élément OBS, en pixels du studio. */
export function studioWidthOf(orig: ObsXform, c: Canvas): number {
  const w = hasBounds(orig) ? orig.boundsWidth : (orig.sourceWidth - orig.cropLeft - orig.cropRight) * orig.scaleX;
  return fin((Math.abs(w) * W) / c.cw, 0);
}

/** Hauteur affichée de l'élément OBS, en pixels du studio. */
export function studioHeightOf(orig: ObsXform, c: Canvas): number {
  const h = hasBounds(orig) ? orig.boundsHeight : (orig.sourceHeight - orig.cropTop - orig.cropBottom) * orig.scaleY;
  return fin((Math.abs(h) * H) / c.ch, 0);
}

/** Transform OBS (alignement au centre) pour la pose p d'un élément de largeur studioWidth. */
export function toObsTransform(p: Pose, studioWidth: number, orig: ObsXform, c: Canvas): Partial<ObsXform> {
  const sx = c.cw / W;
  const out: Partial<ObsXform> = {
    positionX: fin(p.x * sx, orig.positionX),
    positionY: fin((p.y * c.ch) / H, orig.positionY),
    rotation: fin(p.rot, 0),
    alignment: 0,
  };
  const scale = Math.max(0.001, fin(p.scale, 1));
  const w = studioWidth * scale * sx;
  if (hasBounds(orig)) {
    if (w > 0 && Number.isFinite(w)) {
      out.boundsWidth = w;
      const ratio = orig.boundsWidth > 0 ? orig.boundsHeight / orig.boundsWidth : 0;
      out.boundsHeight = ratio > 0 ? w * ratio : w;
    }
    return out;
  }
  const srcW = orig.sourceWidth - orig.cropLeft - orig.cropRight;
  if (srcW > 0) {
    const sign = orig.scaleX < 0 ? -1 : 1;
    const scaleX = (w / srcW) * sign;
    const ratio = orig.scaleX !== 0 ? orig.scaleY / orig.scaleX : 1;
    if (Number.isFinite(scaleX) && scaleX !== 0) {
      out.scaleX = scaleX;
      out.scaleY = fin(scaleX * ratio, scaleX);
    }
  }
  return out;
}

/** Pose studio (centre réel) d'un élément OBS, quel que soit son alignement. */
export function poseOfObs(orig: ObsXform, c: Canvas): Pose {
  const w = (studioWidthOf(orig, c) * c.cw) / W;
  const h = (studioHeightOf(orig, c) * c.ch) / H;
  const a = orig.alignment;
  const ox = a & 1 ? w / 2 : a & 2 ? -w / 2 : 0;
  const oy = a & 4 ? h / 2 : a & 8 ? -h / 2 : 0;
  const v = rotate(ox, oy, orig.rotation);
  return {
    x: fin(((orig.positionX + v.x) * W) / c.cw, W / 2),
    y: fin(((orig.positionY + v.y) * H) / c.ch, H / 2),
    scale: 1,
    rot: fin(orig.rotation, 0),
    opacity: 1,
  };
}
