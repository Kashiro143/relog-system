import { PART_INFO, partOfUrl } from "./installer.ts";

// Remettre au propre les sources K-OS de Kashiro : la liste validée le 25/12/2026.
// Les nouvelles sources reprennent les réglages des anciennes, clé des images comprise.
// Une ancienne n'est retirée qu'une fois toutes les nouvelles relues en place.

export type Sorte = "barre" | "notifs" | "overlay" | "module";

export interface Demandeur {
  request(type: string, data?: Record<string, unknown>): Promise<any>;
}

const NOMS: Record<Exclude<Sorte, "module">, string> = { barre: "K-OS · Barre", notifs: "K-OS · Notifications", overlay: "K-OS · Overlay" };
type Nouvelle = keyof typeof NOMS;

interface Cible {
  scene: string;
  sorte: Nouvelle;
  /** Juste sous le premier de ces éléments présent. Sans lui : tout en haut. */
  sous: string[];
}
const CIBLES: Cible[] = [
  { scene: "Footer", sorte: "barre", sous: [] },
  { scene: "Chat", sorte: "overlay", sous: ["Footer"] },
  { scene: "Gameplay full screen", sorte: "notifs", sous: [] },
  { scene: "Gameplay full screen", sorte: "overlay", sous: ["K-Studio", NOMS.notifs] },
  { scene: "Intermission", sorte: "notifs", sous: [] },
  { scene: "Intermission", sorte: "overlay", sous: [NOMS.notifs] },
  { scene: "Watch-party", sorte: "notifs", sous: [] },
  { scene: "Watch-party", sorte: "overlay", sous: [NOMS.notifs] },
];
/** Seulement ce que Kashiro a validé : une autre source K-OS trouvée ailleurs reste où elle est. */
const RETRAITS: [string, Sorte][] = [
  ["Footer", "barre"],
  ["Gameplay full screen", "notifs"],
  ["Gameplay full screen", "overlay"],
  ["Gameplay full screen", "module"],
  ["Watch-party", "overlay"],
];

interface Element {
  sceneItemId: number;
  sourceName: string;
  sceneItemIndex: number;
  sceneItemEnabled: boolean;
}
export interface EtatPropre {
  scenes: Map<string, Element[]>;
  sources: Map<string, { sorte: Sorte; reglages: Record<string, unknown> }>;
}

function sorteDe(url: string, membre: string): Sorte | null {
  const part = partOfUrl(url, membre);
  if (part) return part === "relog" ? "overlay" : "module";
  try {
    const u = new URL(url);
    if (u.searchParams.get("u") !== membre || !u.pathname.endsWith("/barre.html")) return null;
    return u.searchParams.get("jeu") === "1" ? "notifs" : "barre";
  } catch {
    return null;
  }
}

export async function lirePropre(obs: Demandeur, membre: string): Promise<EtatPropre> {
  const sources: EtatPropre["sources"] = new Map();
  const { inputs } = await obs.request("GetInputList", { inputKind: "browser_source" });
  for (const { inputName } of inputs as { inputName: string }[]) {
    const { inputSettings } = await obs.request("GetInputSettings", { inputName });
    const sorte = sorteDe(String(inputSettings?.url ?? ""), membre);
    if (sorte) sources.set(inputName, { sorte, reglages: inputSettings });
  }
  const scenes: EtatPropre["scenes"] = new Map();
  const liste = await obs.request("GetSceneList");
  for (const { sceneName } of liste.scenes as { sceneName: string }[]) scenes.set(sceneName, (await obs.request("GetSceneItemList", { sceneName })).sceneItems);
  return { scenes, sources };
}

export interface Reste {
  ajouts: { scene: string; nom: string; sous: string | null }[];
  retraits: { scene: string; source: string; visible: boolean }[];
}

const NOUVEAUX = new Set<string>(Object.values(NOMS));
const cibleSous = (e: EtatPropre, c: Cible) => c.sous.find((nom) => e.scenes.get(c.scene)?.some((i) => i.sourceName === nom) || (NOUVEAUX.has(nom) && CIBLES.some((x) => x.scene === c.scene && NOMS[x.sorte] === nom))) ?? null;
const manquantes = (e: EtatPropre) => CIBLES.filter((c) => !e.scenes.get(c.scene)!.some((i) => i.sourceName === NOMS[c.sorte] && e.sources.get(i.sourceName)?.sorte === c.sorte));
const anciennes = (e: EtatPropre) =>
  RETRAITS.flatMap(([scene, sorte]) => e.scenes.get(scene)!.filter((i) => !NOUVEAUX.has(i.sourceName) && i.sourceName !== PART_INFO.module.name && e.sources.get(i.sourceName)?.sorte === sorte).map((i) => ({ scene, ...i })));
/** Réglages à reprendre : ceux de la nouvelle si elle existe déjà, sinon de l'ancienne. */
const modele = (e: EtatPropre, sorte: Nouvelle) => e.sources.get(NOMS[sorte]) ?? [...e.sources.values()].find((s) => s.sorte === sorte);

/** null : rien à faire, ou cette collection n'est pas celle de la liste. */
export function resteAFaire(e: EtatPropre): Reste | null {
  if (CIBLES.some((c) => !e.scenes.has(c.scene))) return null;
  if ((Object.keys(NOMS) as Nouvelle[]).some((s) => modele(e, s)?.sorte !== s)) return null;
  const ajouts = manquantes(e).map((c) => ({ scene: c.scene, nom: NOMS[c.sorte], sous: cibleSous(e, c) }));
  const retraits = anciennes(e).map((i) => ({ scene: i.scene, source: i.sourceName, visible: i.sceneItemEnabled }));
  return ajouts.length || retraits.length ? { ajouts, retraits } : null;
}

export async function appliquerPropre(obs: Demandeur, membre: string, dire: (texte: string) => void = () => {}): Promise<{ ajouts: number; retraits: number }> {
  const avant = await lirePropre(obs, membre);
  if (!resteAFaire(avant)) throw new Error("tes scènes ont changé, relis OBS");
  const video = await obs.request("GetVideoSettings");
  const poses: { sceneName: string; sceneItemId: number }[] = [];
  const existe = new Set([...avant.sources.keys()].filter((n) => NOUVEAUX.has(n)));
  try {
    for (const c of manquantes(avant)) {
      const nom = NOMS[c.sorte];
      dire(`Ajout de « ${nom} » dans ${c.scene}…`);
      const { sceneItemId } = existe.has(nom)
        ? await obs.request("CreateSceneItem", { sceneName: c.scene, sourceName: nom })
        : await obs.request("CreateInput", {
            sceneName: c.scene,
            inputName: nom,
            inputKind: "browser_source",
            // L'overlay reste ouvert entre deux scènes : sinon il se recharge à chaque passage.
            inputSettings: { ...modele(avant, c.sorte)!.reglages, ...(c.sorte === "overlay" ? { shutdown: false } : {}) },
            sceneItemEnabled: true,
          });
      existe.add(nom);
      poses.push({ sceneName: c.scene, sceneItemId });
      await obs.request("SetSceneItemTransform", {
        sceneName: c.scene,
        sceneItemId,
        sceneItemTransform: { positionX: 0, positionY: 0, alignment: 5, boundsType: "OBS_BOUNDS_STRETCH", boundsAlignment: 0, boundsWidth: video.baseWidth, boundsHeight: video.baseHeight },
      });
      // Un ajout arrive tout en haut ; prendre la place d'un élément le fait remonter d'un cran.
      const items: Element[] = (await obs.request("GetSceneItemList", { sceneName: c.scene })).sceneItems;
      const repere = c.sous.map((n) => items.find((i) => i.sourceName === n)).find(Boolean);
      if (repere) await obs.request("SetSceneItemIndex", { sceneName: c.scene, sceneItemId, sceneItemIndex: repere.sceneItemIndex });
    }
    dire("Vérification…");
    if (manquantes(await lirePropre(obs, membre)).length) throw new Error("une nouvelle source n'est pas en place");
  } catch (err) {
    // Les anciennes sont toujours là : enlever les nouvelles remet tout comme avant.
    let reste = 0;
    for (const p of poses.reverse()) await obs.request("RemoveSceneItem", p).catch(() => reste++);
    throw new Error(`${(err as Error).message}. ${reste ? "Les anciennes sources sont toujours là, mais des nouvelles n'ont pas pu être enlevées" : "Tes scènes sont revenues comme avant"}`);
  }
  const vieilles = anciennes(avant);
  for (const i of vieilles) {
    dire(`Retrait de « ${i.sourceName} » de ${i.scene}…`);
    await obs.request("RemoveSceneItem", { sceneName: i.scene, sceneItemId: i.sceneItemId }).catch((err) => {
      throw new Error(`${(err as Error).message}. Les nouvelles sources sont en place : reclique pour finir de retirer les anciennes`);
    });
  }
  return { ajouts: poses.length, retraits: vieilles.length };
}
