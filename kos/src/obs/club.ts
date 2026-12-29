import type { ObsPort } from "../protocols/obsMotion.ts";
import { CLUB_SCENE } from "../protocols/timeline.ts";
import { siteUrl } from "../app/siteUrl.ts";

// Scène OBS « K-OS Club » : overlay du fond, vtuber, overlay de devant (de bas
// en haut). Créée seulement quand Kashiro clique ; rien n'est jamais supprimé.

export const CLUB_FOND = `${CLUB_SCENE} fond`;
export const CLUB_DEVANT = `${CLUB_SCENE} devant`;

export interface ClubCheck {
  scene: boolean;
  fond: boolean;
  vtuber: boolean;
  devant: boolean;
}

/** Adresse de l'overlay d'un plan du Club. base : adresse de overlay.html (pour les tests). */
export function clubUrl(actorId: string, plan: "fond" | "devant", base = siteUrl("overlay.html")): string {
  return `${base}?u=${encodeURIComponent(actorId)}&plan=${plan}`;
}

type Item = { sourceName: string; sceneItemId: number; sceneItemIndex: number };

async function clubItems(obs: ObsPort): Promise<Item[] | null> {
  const { scenes } = await obs.request<{ scenes: { sceneName: string }[] }>("GetSceneList");
  if (!scenes.some((s) => s.sceneName === CLUB_SCENE)) return null;
  const { sceneItems } = await obs.request<{ sceneItems: Item[] }>("GetSceneItemList", { sceneName: CLUB_SCENE });
  return sceneItems;
}

export async function checkClub(obs: ObsPort, _actorId: string, vtuber: string): Promise<ClubCheck> {
  const items = await clubItems(obs);
  if (!items) return { scene: false, fond: false, vtuber: false, devant: false };
  const has = (n: string) => items.some((i) => i.sourceName === n);
  return { scene: true, fond: has(CLUB_FOND), vtuber: !!vtuber && has(vtuber), devant: has(CLUB_DEVANT) };
}

/** Crée ce qui manque au Club ; renvoie les étapes faites, en français. */
export async function ensureClub(obs: ObsPort, actorId: string, vtuber: string, base?: string): Promise<string[]> {
  const steps: string[] = [];
  const have = await checkClub(obs, actorId, vtuber);
  if (!have.scene) {
    await obs.request("CreateScene", { sceneName: CLUB_SCENE });
    steps.push(`Scène « ${CLUB_SCENE} » créée.`);
  }
  const v = await obs.request<{ baseWidth: number; baseHeight: number }>("GetVideoSettings");
  // Overlay 1920 × 1080 étiré sur tout le canevas (comme les autres sources K-OS).
  const fill = (sceneItemId: number) =>
    obs.request("SetSceneItemTransform", {
      sceneName: CLUB_SCENE,
      sceneItemId,
      sceneItemTransform: { positionX: 0, positionY: 0, alignment: 5, boundsType: "OBS_BOUNDS_STRETCH", boundsAlignment: 0, boundsWidth: v.baseWidth, boundsHeight: v.baseHeight },
    });
  const overlay = async (name: string, plan: "fond" | "devant") => {
    let exists = true;
    try {
      await obs.request("GetInputSettings", { inputName: name });
    } catch {
      exists = false;
    }
    if (exists) {
      const { sceneItemId } = await obs.request<{ sceneItemId: number }>("CreateSceneItem", { sceneName: CLUB_SCENE, sourceName: name });
      await fill(sceneItemId);
      steps.push(`« ${name} » ajoutée au Club.`);
    } else {
      const { sceneItemId } = await obs.request<{ sceneItemId: number }>("CreateInput", {
        sceneName: CLUB_SCENE,
        inputName: name,
        inputKind: "browser_source",
        inputSettings: { url: clubUrl(actorId, plan, base), width: 1920, height: 1080 },
      });
      await fill(sceneItemId);
      steps.push(`Source « ${name} » créée.`);
    }
  };
  // Chaque ajout passe au-dessus du précédent : fond, vtuber, devant.
  if (!have.fond) await overlay(CLUB_FOND, "fond");
  if (vtuber && !have.vtuber) {
    await obs.request("CreateSceneItem", { sceneName: CLUB_SCENE, sourceName: vtuber });
    steps.push(`« ${vtuber} » ajouté au Club (le même, pas une copie : tes changements suivent).`);
  }
  if (!have.devant) await overlay(CLUB_DEVANT, "devant");

  // Ordre de bas en haut fond → vtuber → devant (le reste ne bouge pas, sauf si l'ordre est faux).
  const items = (await clubItems(obs)) ?? [];
  const at = (n: string) => items.find((i) => i.sourceName === n);
  const f = at(CLUB_FOND);
  const vt = vtuber ? at(vtuber) : undefined;
  const d = at(CLUB_DEVANT);
  const order = [f, vt, d].filter((x): x is Item => !!x);
  const sorted = order.every((x, i) => i === 0 || order[i - 1].sceneItemIndex < x.sceneItemIndex);
  if (!sorted) {
    const top = items.length - 1;
    // Du haut vers le bas : chaque déplacement laisse les précédents à leur place.
    for (let i = order.length - 1; i >= 0; i--)
      await obs.request("SetSceneItemIndex", { sceneName: CLUB_SCENE, sceneItemId: order[i].sceneItemId, sceneItemIndex: top - (order.length - 1 - i) });
    steps.push("Ordre remis : fond, vtuber, devant.");
  }
  return steps;
}

/** Choix du vtuber : une scène OBS (les cosmétiques ajoutés dedans suivent partout) ou une source. */
export function vtuberChoices(inputs: string[], scenes: string[]): { scenes: string[]; sources: string[] } {
  return {
    scenes: scenes.filter((n) => n !== CLUB_SCENE),
    sources: inputs.filter((n) => n !== CLUB_FOND && n !== CLUB_DEVANT),
  };
}
