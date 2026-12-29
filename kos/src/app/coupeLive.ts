import { get, onValue, ref, serverTimestamp, set } from "firebase/database";
import { db } from "../firebase";
import { serverNow } from "../relog/serverTime";
import { aRenvoyer, plusRecent, type Avant, type Signal } from "./coupe";

// Le signal « Tout couper » : relog/coupe/{membre} pour OBS et Edge, et le stockage
// de ce PC pour que les pages du programme agissent même sans internet.

const cleSignal = (membre: string) => `kos.coupe.${membre}`;
const cleAvant = (membre: string) => `kos.coupe.avant.${membre}`;
const cleManuel = (membre: string) => `kos.coupe.manuel.${membre}`;

function lire<T>(cle: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(cle) ?? "null") as T | null;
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
    /* stockage indisponible : la base suffit */
  }
}
function suivre(cle: string, cb: () => void): () => void {
  const l = (e: StorageEvent) => e.key === cle && cb();
  addEventListener("storage", l);
  return () => removeEventListener("storage", l);
}

/** Appelle `cb` tout de suite, puis à chaque changement. */
export function watchCoupe(membre: string, cb: (on: boolean) => void): () => void {
  let base: Signal | null = null;
  let dit: boolean | null = null;
  const dire = () => {
    const on = plusRecent(base, lire<Signal>(cleSignal(membre)));
    if (on === dit) return;
    dit = on;
    cb(on);
  };
  dire();
  const offBase = onValue(
    ref(db, `relog/coupe/${membre}`),
    (s) => {
      base = s.val() as Signal | null;
      dire();
    },
    () => {},
  );
  const offIci = suivre(cleSignal(membre), dire);
  return () => {
    offBase();
    offIci();
  };
}

export function signaler(membre: string, on: boolean): Promise<void> {
  ecrire(cleSignal(membre), { on, at: serverNow() } satisfies Signal);
  return set(ref(db, `relog/coupe/${membre}`), { on, at: serverTimestamp() });
}

/** Au retour d'internet : la base n'a peut-être jamais reçu le dernier signal donné ici. */
export async function renvoyerSignal(membre: string): Promise<void> {
  const chemin = ref(db, `relog/coupe/${membre}`);
  const base = (await get(chemin)).val() as Signal | null;
  const ici = lire<Signal>(cleSignal(membre));
  if (aRenvoyer(base, ici)) await set(chemin, { on: ici!.on, at: serverTimestamp() });
}

export const lireAvant = (membre: string) => lire<Avant>(cleAvant(membre));
export const garderAvant = (membre: string, a: Avant | null) => ecrire(cleAvant(membre), a);

// ---------- Remboursements à faire à la main ----------

export interface AMain {
  at: number;
  pseudo: string;
  recompense: string;
}

export const lireManuels = (membre: string) => lire<AMain[]>(cleManuel(membre)) ?? [];
export function noterManuel(membre: string, pseudo: string, recompense: string) {
  ecrire(cleManuel(membre), [...lireManuels(membre), { at: Date.now(), pseudo, recompense }].slice(-50));
}
export const viderManuels = (membre: string) => ecrire(cleManuel(membre), null);
export function watchManuels(membre: string, cb: (l: AMain[]) => void) {
  cb(lireManuels(membre));
  return suivre(cleManuel(membre), () => cb(lireManuels(membre)));
}
