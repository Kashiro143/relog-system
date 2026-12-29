import type { Jeu } from "../twitch/channel.ts";
import { cleanName, sameName } from "./model.ts";

// Les jeux déjà utilisés dans la barre : ils se retiennent tout seuls. Logique pure (jeux.test.ts).

export interface JeuConnu extends Jeu {
  /** Dernière utilisation. */
  at: number;
  epingle?: boolean;
}

export const MAX_VISIBLES = 12;
export const MAX_CONNUS = 60;

export const memeJeu = (a: Jeu, b: Jeu) => (a.id && b.id ? a.id === b.id : sameName(a.name, b.name));

export function lireJeux(raw: unknown): JeuConnu[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((j) => j && typeof j.name === "string" && j.name.trim())
    .slice(0, MAX_CONNUS)
    .map((j) => ({ id: typeof j.id === "string" ? j.id : "", name: j.name, image: typeof j.image === "string" ? j.image : "", at: Number(j.at) || 0, ...(j.epingle === true ? { epingle: true } : {}) }));
}

export function retenir(l: JeuConnu[], j: Jeu, now: number): JeuConnu[] {
  const avant = l.find((x) => memeJeu(x, j));
  const suite = [{ id: j.id, name: j.name, image: j.image || avant?.image || "", at: now, ...(avant?.epingle ? { epingle: true } : {}) }, ...l.filter((x) => x !== avant)];
  while (suite.length > MAX_CONNUS) {
    const libres = suite.slice(1).filter((x) => !x.epingle);
    const part = (libres.length ? libres : suite.slice(1)).reduce((a, b) => (b.at < a.at ? b : a));
    suite.splice(suite.indexOf(part), 1);
  }
  return suite;
}

export function epingler(l: JeuConnu[], j: Jeu, on: boolean): JeuConnu[] {
  return l.map((x) => {
    if (!memeJeu(x, j)) return x;
    const { epingle: _, ...reste } = x;
    return on ? { ...reste, epingle: true } : reste;
  });
}

export const retirer = (l: JeuConnu[], j: Jeu): JeuConnu[] => l.filter((x) => !memeJeu(x, j));

export function visibles(l: JeuConnu[]): JeuConnu[] {
  return [...l].sort((a, b) => Number(!!b.epingle) - Number(!!a.epingle) || b.at - a.at).slice(0, MAX_VISIBLES);
}

/** Le jeu qui répond à un nom écrit. `exact` : seulement un nom identique (la barre coupe à 40 lettres). */
export function trouver(q: string, connus: JeuConnu[], trouves: Jeu[], exact: boolean): Jeu | null {
  const tous: Jeu[] = [...recents(connus), ...trouves];
  const pareil = tous.find((j) => sameName(j.name, q));
  if (pareil) return pareil;
  const coupes = tous.filter((j) => sameName(cleanName(j.name), q));
  if (coupes.length && coupes.every((j) => memeJeu(j, coupes[0]))) return coupes[0];
  if (exact) return null;
  return recents(connus).find((j) => commence(j.name, q)) ?? trouves[0] ?? null;
}

const recents = (l: JeuConnu[]) => [...l].sort((a, b) => b.at - a.at);
const commence = (nom: string, q: string) => sameName([...nom.normalize("NFC")].slice(0, [...q.normalize("NFC").trim()].length).join(""), q);
