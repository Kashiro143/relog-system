import { cleanName, sameName } from "../barre/model.ts";
import type { Profile, ProfileKind, SoonMsg } from "./model.ts";

// Logique de la page de gestion du Starting soon (soon.html) : l'état de chaque
// profil, les profils créés avec des exemples, les boutons de minutes. Pure (gestion.test.ts).

export interface EtatProfil { lit: boolean; why: string }

export function etatProfil(p: Profile, jeu: string, invite: string): EtatProfil {
  switch (p.kind) {
    case "general":
      return { lit: true, why: "toujours allumé" };
    case "jeu":
      return !!jeu && sameName(p.name, jeu) ? { lit: true, why: "allumé : c'est le jeu en cours" } : { lit: false, why: `s'allume quand tu joues à ${p.name}` };
    case "invite":
      return !!invite && sameName(p.name, invite) ? { lit: true, why: "allumé : c'est l'invité" } : { lit: false, why: `s'allume quand ${p.name} est invité` };
    default:
      return p.on ? { lit: true, why: "allumé à la main" } : { lit: false, why: "éteint" };
  }
}

const EXEMPLES: Record<Exclude<ProfileKind, "general">, (n: string) => string[]> = {
  jeu: (n) => [`[INFO] Aujourd'hui : ${n}`, `[CHARGEMENT] Préparation de ${n}...\n[STATUS] Presque prêt.`],
  invite: (n) => [`[INVITÉ] ${n} rejoint le live aujourd'hui.`, `[LOG] Connexion avec ${n}... OK`],
  event: (n) => [`[ALERTE] ${n} en cours !`, `[INFO] ${n} : bienvenue à tous.`],
};

/** Un profil Jeu, Invité ou Moment, déjà rempli d'exemples. Null si le nom est vide. */
export function nouveauProfil(kind: Exclude<ProfileKind, "general">, nom: string, newId: () => string): Profile | null {
  const name = cleanName(nom).slice(0, 40);
  if (!name) return null;
  const messages: SoonMsg[] = EXEMPLES[kind](name).map((text) => ({ id: newId(), text, active: true, raid: false }));
  return { id: newId(), name, kind, on: false, messages };
}

/** Le premier Général passe en tête ; s'il n'y en a pas, un Général vide est ajouté. */
export function avecGeneral(profiles: Profile[]): Profile[] {
  const i = profiles.findIndex((p) => p.kind === "general");
  if (i < 0) return [{ id: "general", name: "Général", kind: "general", on: false, messages: [] }, ...profiles];
  return [profiles[i], ...profiles.slice(0, i), ...profiles.slice(i + 1)];
}

/** Les jeux proposés pour un profil Jeu : en cours, ensuite, puis ceux de la Barre. */
export function choixJeux(enCours: string, ensuite: string, connus: string[]): string[] {
  const out: string[] = [];
  for (const n of [enCours, ensuite, ...connus]) {
    const c = cleanName(n);
    if (c && !out.some((o) => sameName(o, c))) out.push(c);
  }
  return out;
}

/** Un bouton « N min » : nouveau live qui démarre dans N minutes (1 à 180). */
export function minutesPatch(min: number, now: number, newLive: () => string): { startAt: number; liveId: string } {
  const m = Math.min(180, Math.max(1, Math.round(min) || 1));
  return { startAt: now + m * 60_000, liveId: newLive() };
}

/** « hh:mm » → l'heure locale d'aujourd'hui, ou de demain si elle est passée. */
export function heureVers(hhmm: string, now: number): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const d = new Date(now);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() < now) d.setDate(d.getDate() + 1);
  return d.getTime();
}
