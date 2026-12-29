import { ObsError, type ObsClient } from "../obs/obsClient";
import type { Masque, SourceObs } from "./coupe";

// Les sources navigateur d'OBS, scène par scène. K-OS ne fait que les masquer et
// les remontrer : rien n'est créé, déplacé ni supprimé.

type Item = { sceneItemId: number; sourceName: string; inputKind: string | null; isGroup: boolean | null; sceneItemEnabled: boolean };

export async function listerSources(obs: ObsClient): Promise<SourceObs[]> {
  const { scenes } = await obs.request<{ scenes: { sceneName: string }[] }>("GetSceneList");
  const { groups } = await obs.request<{ groups: string[] }>("GetGroupList");
  // null : OBS n'a pas voulu donner l'adresse. Une source en panne ne cache pas les autres.
  const urls = new Map<string, string | null>();
  const out: SourceObs[] = [];
  const lire = async (requete: string, sceneName: string) => {
    let sceneItems: Item[];
    try {
      ({ sceneItems } = await obs.request<{ sceneItems: Item[] }>(requete, { sceneName }));
    } catch {
      out.push({ scene: sceneName, id: -1, nom: sceneName, url: "", visible: true, illisible: true });
      return;
    }
    for (const it of sceneItems) {
      if (it.inputKind !== "browser_source") continue;
      if (!urls.has(it.sourceName)) {
        const r = await obs.request<{ inputSettings: { url?: string } }>("GetInputSettings", { inputName: it.sourceName }).catch(() => null);
        urls.set(it.sourceName, r && (r.inputSettings.url ?? ""));
      }
      const url = urls.get(it.sourceName) ?? null;
      out.push({ scene: sceneName, id: it.sceneItemId, nom: it.sourceName, url: url ?? "", visible: it.sceneItemEnabled, ...(url === null && { illisible: true }) });
    }
  };
  for (const s of scenes) await lire("GetSceneItemList", s.sceneName);
  for (const g of groups) await lire("GetGroupSceneItemList", g);
  return out;
}

export const montrerSource = (obs: ObsClient, m: Masque, visible: boolean) =>
  obs.request("SetSceneItemEnabled", { sceneName: m.scene, sceneItemId: m.id, sceneItemEnabled: visible }).catch((e) => {
    // Source ou scène supprimée depuis dans OBS (code 600) : il n'y a plus rien à remontrer.
    if (!(visible && e instanceof ObsError && e.code === 600)) throw e;
  });
