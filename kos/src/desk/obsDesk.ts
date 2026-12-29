import type { ObsClient } from "../obs/obsClient";
import { siteUrl } from "../app/siteUrl";
import { canonicalUrl, partOfUrl } from "../obs/installer";
import { H, LAYOUT_MS, SLIDE_TOTAL, W, easeInOut, holeOf, layoutRects, lerpRect, slideOffset, type LayoutId, type Rect } from "./model";

// Synchro OBS du Bureau K-OS : la scène « K-OS · Bureau » et le placement des
// vraies sources (jeu, cam) dans les trous de desk.html.

export const DESK_SCENE = "K-OS · Bureau";
export const DESK_INPUT = "K-OS · Bureau (fond)";

export const deskUrl = (actorId: string) => `${siteUrl("desk.html")}?u=${encodeURIComponent(actorId)}`;

export interface InputInfo {
  name: string;
  kind: string;
}

/** Sources qui peuvent servir de jeu ou de cam (pas les sources audio ni les K-OS). */
export async function listVideoInputs(obs: ObsClient): Promise<InputInfo[]> {
  const { inputs } = await obs.request<{ inputs: { inputName: string; inputKind: string; unversionedInputKind?: string }[] }>("GetInputList");
  return inputs
    .filter((i) => !/wasapi|pulse|coreaudio|alsa|jack|audio_/.test(i.inputKind))
    .map((i) => ({ name: i.inputName, kind: i.unversionedInputKind ?? i.inputKind }));
}

async function findBrowserInput(obs: ObsClient, match: (url: string) => boolean): Promise<string | null> {
  const { inputs } = await obs.request<{ inputs: { inputName: string }[] }>("GetInputList", { inputKind: "browser_source" });
  for (const i of inputs) {
    const { inputSettings } = await obs.request("GetInputSettings", { inputName: i.inputName });
    if (match(String(inputSettings?.url ?? ""))) return i.inputName;
  }
  return null;
}

export function isDeskUrl(url: string, actorId: string): boolean {
  try {
    const u = new URL(url);
    return u.pathname.split("/").pop() === "desk.html" && u.searchParams.get("u") === actorId;
  } catch {
    return false;
  }
}

async function canvasScale(obs: ObsClient): Promise<{ sx: number; sy: number; cw: number; ch: number }> {
  const v = await obs.request("GetVideoSettings");
  return { sx: v.baseWidth / W, sy: v.baseHeight / H, cw: v.baseWidth, ch: v.baseHeight };
}

export async function sceneExists(obs: ObsClient, name = DESK_SCENE): Promise<boolean> {
  const { scenes } = await obs.request<{ scenes: { sceneName: string }[] }>("GetSceneList");
  return scenes.some((s) => s.sceneName === name);
}

async function itemId(obs: ObsClient, sceneName: string, sourceName: string): Promise<number | null> {
  try {
    const { sceneItemId } = await obs.request<{ sceneItemId: number }>("GetSceneItemId", { sceneName, sourceName });
    return sceneItemId;
  } catch {
    return null;
  }
}

/**
 * Crée la scène « K-OS · Bureau » : jeu et cam (sources existantes), desk.html
 * par-dessus, overlay Re:log tout en haut. Rien n'est supprimé ailleurs.
 */
export async function createDeskScene(
  obs: ObsClient,
  actorId: string,
  opts: { game: string; cam: string; layout: LayoutId; onStep?: (t: string) => void },
): Promise<void> {
  const step = opts.onStep ?? (() => {});
  if (await sceneExists(obs)) throw new Error(`La scène « ${DESK_SCENE} » existe déjà : utilise « Placer les sources ».`);
  const { cw, ch } = await canvasScale(obs);
  const full = async (sceneItemId: number) =>
    obs.request("SetSceneItemTransform", {
      sceneName: DESK_SCENE,
      sceneItemId,
      sceneItemTransform: { positionX: 0, positionY: 0, alignment: 5, boundsType: "OBS_BOUNDS_STRETCH", boundsAlignment: 0, boundsWidth: cw, boundsHeight: ch },
    });

  step(`Création de la scène « ${DESK_SCENE} »…`);
  await obs.request("CreateScene", { sceneName: DESK_SCENE });
  // Chaque ajout passe au-dessus du précédent : jeu, cam, bureau, Re:log.
  step(`Ajout du jeu « ${opts.game} »…`);
  await obs.request("CreateSceneItem", { sceneName: DESK_SCENE, sourceName: opts.game });
  step(`Ajout de la cam « ${opts.cam} »…`);
  await obs.request("CreateSceneItem", { sceneName: DESK_SCENE, sourceName: opts.cam });

  step("Ajout du fond du bureau…");
  const existingDesk = await findBrowserInput(obs, (u) => isDeskUrl(u, actorId));
  let deskId: number;
  if (existingDesk) ({ sceneItemId: deskId } = await obs.request("CreateSceneItem", { sceneName: DESK_SCENE, sourceName: existingDesk }));
  else
    ({ sceneItemId: deskId } = await obs.request("CreateInput", {
      sceneName: DESK_SCENE,
      inputName: DESK_INPUT,
      inputKind: "browser_source",
      inputSettings: { url: deskUrl(actorId), width: W, height: H },
      sceneItemEnabled: true,
    }));
  await full(deskId);

  step("Ajout de l'overlay Re:log…");
  const relog = await findBrowserInput(obs, (u) => partOfUrl(u, actorId) === "relog");
  let relogId: number;
  if (relog) ({ sceneItemId: relogId } = await obs.request("CreateSceneItem", { sceneName: DESK_SCENE, sourceName: relog }));
  else
    ({ sceneItemId: relogId } = await obs.request("CreateInput", {
      sceneName: DESK_SCENE,
      inputName: "K-OS · Re:log",
      inputKind: "browser_source",
      inputSettings: { url: canonicalUrl("relog", actorId, false), width: W, height: H, reroute_audio: true },
      sceneItemEnabled: true,
    }));
  await full(relogId);

  step("Placement du jeu et de la cam…");
  await placeSources(obs, { game: opts.game, cam: opts.cam }, layoutRects(opts.layout));
}

/** Transformations OBS (en px du canevas) qui font entrer une source dans un trou. */
function holeTransform(hole: Rect, sx: number, sy: number) {
  return {
    positionX: Math.round(hole.x * sx),
    positionY: Math.round(hole.y * sy),
    alignment: 5,
    rotation: 0,
    boundsType: "OBS_BOUNDS_SCALE_INNER",
    boundsAlignment: 0,
    boundsWidth: Math.round(hole.w * sx),
    boundsHeight: Math.round(hole.h * sy),
  };
}

/** Place le jeu et la cam dans les trous donnés (fenêtres complètes). */
export async function placeSources(obs: ObsClient, src: { game: string; cam: string }, rects: { game: Rect; cam: Rect }, ctx?: Awaited<ReturnType<typeof resolveCtx>>) {
  const c = ctx ?? (await resolveCtx(obs, src));
  const jobs: Promise<unknown>[] = [];
  for (const k of ["game", "cam"] as const) {
    const id = c.ids[k];
    if (id == null) continue;
    jobs.push(obs.request("SetSceneItemTransform", { sceneName: DESK_SCENE, sceneItemId: id, sceneItemTransform: holeTransform(holeOf(rects[k]), c.sx, c.sy) }));
  }
  await Promise.all(jobs);
}

async function resolveCtx(obs: ObsClient, src: { game: string; cam: string }) {
  const { sx, sy } = await canvasScale(obs);
  const ids = { game: src.game ? await itemId(obs, DESK_SCENE, src.game) : null, cam: src.cam ? await itemId(obs, DESK_SCENE, src.cam) : null };
  if (ids.game == null && ids.cam == null) throw new Error(`Jeu et cam introuvables dans la scène « ${DESK_SCENE} ».`);
  return { sx, sy, ids };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Passe d'une disposition à l'autre en quelques étapes, au rythme de l'overlay. */
export async function animateLayout(obs: ObsClient, src: { game: string; cam: string }, from: LayoutId, to: LayoutId, steps = 7) {
  const ctx = await resolveCtx(obs, src);
  const a = layoutRects(from);
  const b = layoutRects(to);
  const t0 = performance.now();
  for (let i = 1; i <= steps; i++) {
    const e = easeInOut(i / steps);
    await placeSources(obs, src, { game: lerpRect(a.game, b.game, e), cam: lerpRect(a.cam, b.cam, e) }, ctx);
    const due = (LAYOUT_MS * i) / steps - (performance.now() - t0);
    if (due > 0) await wait(due);
  }
}

/** Glissement d'une fenêtre (événement virus) côté OBS, en même temps que l'overlay. */
export async function animateSlide(obs: ObsClient, src: { game: string; cam: string }, layout: LayoutId, win: "game" | "cam", seq: number) {
  const ctx = await resolveCtx(obs, src);
  const base = layoutRects(layout);
  const t0 = performance.now();
  for (;;) {
    const t = performance.now() - t0;
    const o = slideOffset(seq, Math.min(t, SLIDE_TOTAL));
    const r = { ...base[win], x: base[win].x + o.dx, y: base[win].y + o.dy };
    await placeSources(obs, src, { ...base, [win]: r }, ctx);
    if (t >= SLIDE_TOTAL) break;
    await wait(90);
  }
}

/** Positions à reproduire à la main dans OBS (sans connexion WebSocket). */
export function manualPositions(layout: LayoutId, canvas = { w: W, h: H }) {
  const sx = canvas.w / W;
  const sy = canvas.h / H;
  const r = layoutRects(layout);
  return (["game", "cam"] as const).map((k) => {
    const t = holeTransform(holeOf(r[k]), sx, sy);
    return { win: k, x: t.positionX, y: t.positionY, w: t.boundsWidth, h: t.boundsHeight };
  });
}
