import { REGLAGES_DEPART, TAILLES, type Liste, type Reglages } from "./model";

// La liste du Visualiseur reste sur ce PC : les chemins des fichiers ne
// partent jamais dans la base. La page et le programme partagent ce stockage.

const CLE_LISTE = "kos.visu.liste";
const CLE_COURANTE = "kos.visu.courante";
const CLE_REGLAGES = "kos.visu.reglages";

function lire(cle: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(cle) ?? "null");
  } catch {
    return null;
  }
}
function ecrire(cle: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(cle);
    else localStorage.setItem(cle, JSON.stringify(v));
    // L'événement « storage » ne revient pas à la page qui écrit.
    dispatchEvent(new StorageEvent("storage", { key: cle }));
  } catch {
    /* stockage plein ou indisponible */
  }
}

export function lireListe(): Liste {
  const v = lire(CLE_LISTE) as Partial<Liste> | null;
  const lignes = Array.isArray(v?.lignes)
    ? v.lignes.filter((x) => x && typeof x.chemin === "string" && typeof x.nom === "string" && (x.genre === "video" || x.genre === "image"))
    : [];
  return { lignes, enchainer: v?.enchainer === true };
}
export const garderListe = (l: Liste) => ecrire(CLE_LISTE, l);

export function lireCourante(): number | null {
  const v = lire(CLE_COURANTE);
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}
export const garderCourante = (i: number | null) => ecrire(CLE_COURANTE, i);

export function lireReglages(): Reglages {
  const v = (lire(CLE_REGLAGES) ?? {}) as Partial<Reglages>;
  const r = { ...REGLAGES_DEPART };
  if (Number.isInteger(v.cell) && v.cell! >= 0 && v.cell! <= 8) r.cell = v.cell!;
  if ((TAILLES as readonly unknown[]).includes(v.width)) r.width = v.width!;
  if (v.cadre === "fenetre" || v.cadre === "coins") r.cadre = v.cadre;
  if (typeof v.volume === "number" && v.volume >= 0 && v.volume <= 100) r.volume = Math.round(v.volume);
  return r;
}
export const garderReglages = (r: Reglages) => ecrire(CLE_REGLAGES, r);

/** Appelle `cb` quand une autre page change la liste, la ligne courante ou les réglages. */
export function suivreLocal(cb: () => void): () => void {
  const l = (e: StorageEvent) => (e.key === CLE_LISTE || e.key === CLE_COURANTE || e.key === CLE_REGLAGES) && cb();
  addEventListener("storage", l);
  return () => removeEventListener("storage", l);
}
