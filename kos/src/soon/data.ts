import { ref, onValue, update, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";
import { normalizeSoon, profilesToDb, type SoonConfig } from "./model";

// Starting soon dans Firebase : relog/startingsoon/{membre}. Lecture publique
// (l'écran OBS est anonyme), écriture par le membre seul (la page de réglage).

export { profilesToDb };
export const soonPath = (actorId: string) => `relog/startingsoon/${actorId}`;

export function watchSoon(actorId: string, cb: (c: SoonConfig) => void): Unsubscribe {
  return onValue(ref(db, soonPath(actorId)), (snap) => cb(normalizeSoon(snap.val())));
}

/** Écrit des champs (chemins relatifs, ex. { guest: "Saitho" }). */
export function saveSoon(actorId: string, patch: Record<string, unknown>): Promise<void> {
  return update(ref(db, soonPath(actorId)), patch);
}

/** « ▶ » : l'écran tape ce message tout de suite. */
export function sendNow(actorId: string, prevSeq: number, text: string, raid: boolean): Promise<void> {
  return saveSoon(actorId, { cmd: { seq: prevSeq + 1, text: text.slice(0, 500), raid } });
}
