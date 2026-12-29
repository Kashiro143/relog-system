import type { Jeu } from "../twitch/channel.ts";
import type { JeuPilote, Resultat } from "./pilote.ts";

// Titres du stream enregistrés. Avec {numéro}, c'est une série d'épisodes. Logique pure (titres.test.ts).

/** Limite de Twitch. */
export const MAX_TITRE = 140;

export interface Titre {
  id: string;
  /** « [Epi {numéro}] {texte} || Shinsei RP V1 » */
  modele: string;
  /** Dernier épisode lancé. */
  numero: number;
  /** Texte du dernier épisode. */
  texte: string;
  /** Jeu changé en même temps que le titre. */
  jeu?: Jeu;
}

const NUMERO = /\{num[ée]ro\}/i;
const TROUS = /\{num[ée]ro\}|\{texte\}/gi;
const propre = (t: string) => t.normalize("NFC").replace(/\s+/g, " ").trim();

export const aNumero = (modele: string) => NUMERO.test(modele);
export const aTexte = (modele: string) => /\{texte\}/i.test(modele);

export function composer(modele: string, numero: number, texte: string): string {
  return propre(modele.normalize("NFC").replace(TROUS, (t) => (NUMERO.test(t) ? String(numero) : texte)));
}

export const defaut = (titre: string): "" | "vide" | "long" => (!titre.trim() ? "vide" : titre.length > MAX_TITRE ? "long" : "");

export const lance = (t: Titre, numero: number, texte: string): Titre => ({ ...t, numero, texte });

/** Le numéro n'avance que si Twitch a accepté. */
export async function lancerEpisode(pilote: Pick<JeuPilote, "titre">, t: Titre, numero: number, texte: string): Promise<{ r: Resultat; t: Titre }> {
  const r = await pilote.titre(composer(t.modele, numero, texte), t.jeu);
  return { r, t: r.ok ? lance(t, numero, texte) : t };
}

const EPISODE = /(?<!\p{L})(?:[ée]pisode|[ée]pi|[ée]p|#)\s*\.?\s*(\d+)/iu;

/** Devine le modèle d'un titre déjà écrit. Seul un nombre annoncé comme épisode compte. */
export function proposer(titre: string): { modele: string; numero: number; texte: string } {
  const t = propre(titre);
  const m = EPISODE.exec(t);
  if (!m) return { modele: t, numero: 0, texte: "" };
  const fin = m.index + m[0].length;
  const avant = t.slice(0, fin - m[1].length);
  const apres = t.slice(fin);
  // Le texte suit le numéro ; sinon, c'est le début du titre.
  const suite = /^([\s\])}:.,|–—-]*)([^|\s\])}:.,–—-](?:[^|]*[^|\s])?)/.exec(apres);
  if (suite) return { modele: `${avant}{numéro}${suite[1]}{texte}${apres.slice(suite[0].length)}`, numero: Number(m[1]), texte: suite[2] };
  const debut = /^[^|]*[^|\s[({:–—-]/.exec(t.slice(0, m.index))?.[0] ?? "";
  return { modele: `${debut ? "{texte}" : ""}${avant.slice(debut.length)}{numéro}${apres}`, numero: Number(m[1]), texte: debut };
}

/** L'épisode que montre le titre du stream, s'il vient d'un titre enregistré. */
export function episodeAffiche(titres: Titre[], titre: string): { titre: Titre; numero: number } | null {
  for (const t of titres) {
    if (!aNumero(t.modele)) continue;
    const motif = propre(t.modele)
      .split(/(\{num[ée]ro\}|\{texte\})/i)
      .map((x) => (NUMERO.test(x) ? "(\\d+)" : /^\{texte\}$/i.test(x) ? ".*" : x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
      .join("");
    const m = new RegExp(`^${motif}$`, "i").exec(propre(titre));
    if (m) return { titre: t, numero: Number(m[1]) };
  }
  return null;
}

const lireJeu = (j: any): j is Jeu => !!j && typeof j.id === "string" && typeof j.name === "string" && !!j.name;

export function lireTitres(raw: unknown): Titre[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t) => t && typeof t.id === "string" && typeof t.modele === "string" && t.modele.trim())
    .map((t) => ({
      id: t.id,
      modele: t.modele,
      numero: Number.isInteger(t.numero) && t.numero >= 0 ? t.numero : 0,
      texte: typeof t.texte === "string" ? t.texte : "",
      ...(lireJeu(t.jeu) ? { jeu: { id: t.jeu.id, name: t.jeu.name, image: typeof t.jeu.image === "string" ? t.jeu.image : "" } } : {}),
    }));
}
