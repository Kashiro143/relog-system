import type { ObsClient } from "../obs/obsClient";
import type { ObsFilterFields, ObsSceneFields, ObsSourceFields } from "./timeline";

// Actions OBS des protocoles (obs-websocket v5) et listes pour les menus.

export async function obsScenes(obs: ObsClient): Promise<string[]> {
  const r = await obs.request<{ scenes: { sceneName: string }[] }>("GetSceneList");
  return r.scenes.map((s) => s.sceneName).reverse();
}

export async function obsSceneSources(obs: ObsClient, scene: string): Promise<string[]> {
  if (!scene) return [];
  const r = await obs.request<{ sceneItems: { sourceName: string }[] }>("GetSceneItemList", { sceneName: scene });
  return r.sceneItems.map((i) => i.sourceName);
}

export async function obsFilters(obs: ObsClient, source: string): Promise<string[]> {
  if (!source) return [];
  const r = await obs.request<{ filters: { filterName: string }[] }>("GetSourceFilterList", { sourceName: source });
  return r.filters.map((f) => f.filterName);
}

/** Toutes les sources (entrées et scènes), pour les filtres. */
export async function obsAllSources(obs: ObsClient): Promise<string[]> {
  const [inputs, scenes] = await Promise.all([obs.request<{ inputs: { inputName: string }[] }>("GetInputList"), obsScenes(obs)]);
  return [...scenes, ...inputs.inputs.map((i) => i.inputName)];
}

export type ObsAction = ({ type: "obs-scene" } & ObsSceneFields) | ({ type: "obs-source" } & ObsSourceFields) | ({ type: "obs-filter" } & ObsFilterFields);

/** Exécute une action OBS ; rejette avec un message en français. */
export async function runObsAction(obs: ObsClient, a: ObsAction): Promise<string> {
  if (a.type === "obs-scene") {
    if (!a.scene) throw new Error("aucune scène choisie");
    await obs.request("SetCurrentProgramScene", { sceneName: a.scene });
    return `scène « ${a.scene} »`;
  }
  if (a.type === "obs-source") {
    if (!a.scene || !a.source) throw new Error("scène ou source non choisie");
    const { sceneItemId } = await obs.request<{ sceneItemId: number }>("GetSceneItemId", { sceneName: a.scene, sourceName: a.source });
    let on = a.mode === "show";
    if (a.mode === "toggle") {
      const cur = await obs.request<{ sceneItemEnabled: boolean }>("GetSceneItemEnabled", { sceneName: a.scene, sceneItemId });
      on = !cur.sceneItemEnabled;
    }
    await obs.request("SetSceneItemEnabled", { sceneName: a.scene, sceneItemId, sceneItemEnabled: on });
    return `« ${a.source} » ${on ? "affichée" : "masquée"}`;
  }
  if (!a.source || !a.filter) throw new Error("source ou filtre non choisi");
  let on = a.mode === "on";
  if (a.mode === "toggle") {
    const cur = await obs.request<{ filterEnabled: boolean }>("GetSourceFilter", { sourceName: a.source, filterName: a.filter });
    on = !cur.filterEnabled;
  }
  await obs.request("SetSourceFilterEnabled", { sourceName: a.source, filterName: a.filter, filterEnabled: on });
  return `filtre « ${a.filter} » ${on ? "activé" : "coupé"}`;
}
