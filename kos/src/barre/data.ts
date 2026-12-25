import { ref, onValue, update, serverTimestamp, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";
import type { NewFaults } from "./faults";
import { normalizeBarre, type BarreState, type ProgramItem } from "./model";

// Barre K-OS dans Firebase : relog/barre/{membre}. Lecture publique (la source
// OBS est anonyme), écriture par le membre seul (le dock).

export const barrePath = (actorId: string) => `relog/barre/${actorId}`;

export function watchBarre(actorId: string, cb: (s: BarreState) => void): Unsubscribe {
  return onValue(ref(db, barrePath(actorId)), (snap) => cb(normalizeBarre(snap.val())));
}

/** Écrit des champs (chemins relatifs, ex. { intensity: "reduced" }). */
export function saveBarre(actorId: string, patch: Record<string, unknown>): Promise<void> {
  return update(ref(db, barrePath(actorId)), patch);
}

/** Liste « ensuite » au format stocké : clés n00, n01… pour garder l'ordre. */
export function nextToDb(next: ProgramItem[]): Record<string, { name: string }> | null {
  if (!next.length) return null;
  return Object.fromEntries(next.map((i, k) => [`n${String(k).padStart(2, "0")}`, { name: i.name }]));
}

/** Enregistre tout le programme (en cours + ensuite). */
export function saveProgram(actorId: string, p: Pick<BarreState, "current" | "next">): Promise<void> {
  return saveBarre(actorId, { current: p.current, next: nextToDb(p.next) });
}

/** Envoie un événement, ses pannes et ses effets (`extra`) d'un seul coup : la source reçoit toujours tout ensemble. */
export function fireBarreEvent(actorId: string, prevSeq: number, kind: "bug" | "test", text: string, user?: string, faults: NewFaults = {}, variant = 0, extra: Record<string, unknown> = {}, creation?: string, double = false): Promise<void> {
  const event: Record<string, unknown> = { seq: prevSeq + 1, kind, text: text.slice(0, 40), at: serverTimestamp(), variant };
  if (user) event.user = user.slice(0, 40);
  if (creation) event.creation = creation;
  if (double) event.double = true;
  const rows = Object.entries(faults).map(([id, f]) => [`faults/${id}`, { ...f, at: serverTimestamp() }]);
  return saveBarre(actorId, { event, ...extra, ...Object.fromEntries(rows) });
}
