import { onValue, ref, remove, serverTimestamp, set, update } from "firebase/database";
import { db } from "../firebase";
import { etatValide, type EtatVisu, type Reglages } from "./model";

// Ce que la source OBS doit montrer : relog/visu/{membre}. Jamais de nom ni de
// chemin de fichier, seulement l'identifiant tiré au hasard par le programme.

const chemin = (membre: string) => ref(db, `relog/visu/${membre}`);

/** Appelle `cb` à chaque changement ; un état mal formé compte comme rien. */
export function watchVisu(membre: string, cb: (e: EtatVisu | null) => void): () => void {
  return onValue(
    chemin(membre),
    (s) => {
      const v = s.val();
      cb(etatValide(v) ? v : null);
    },
    () => cb(null),
  );
}

export function montrerVisu(membre: string, e: Omit<EtatVisu, "updatedAt">): Promise<void> {
  const { id, genre, state, position, cell, width, cadre, volume } = e;
  return set(chemin(membre), { id, genre, state, position, cell, width, cadre, volume, updatedAt: serverTimestamp() });
}

export function piloterVisu(membre: string, state: EtatVisu["state"], position: number): Promise<void> {
  return update(chemin(membre), { state, position: Math.max(0, position), updatedAt: serverTimestamp() });
}

export function reglerVisu(membre: string, patch: Partial<Reglages>): Promise<void> {
  const propre: Partial<Reglages> = {};
  if (patch.cell !== undefined) propre.cell = patch.cell;
  if (patch.width !== undefined) propre.width = patch.width;
  if (patch.cadre !== undefined) propre.cadre = patch.cadre;
  if (patch.volume !== undefined) propre.volume = patch.volume;
  return update(chemin(membre), propre);
}

export function retirerVisu(membre: string): Promise<void> {
  return remove(chemin(membre));
}
