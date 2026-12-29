import type { Actor } from "../types";
import type { PartyMeta } from "../relog/watch";
import type { RoomMeta } from "../relog/room";

// Les activités du groupe vues par la régie : ce qui tourne, chez qui, et ce que
// lancer ou arrêter écrit. Aucun import Firebase (testé avec node --test).

export type TypeActivite = "pokemmo" | "watch" | "salon";
/** Outils dont dépend l'affichage chez une personne (tools.ts). */
export type OutilRegie = "watch" | "room" | "gif" | "terminal";

export interface Donnees {
  actors: Record<string, Actor>;
  overlays: Record<string, { party?: string; room?: string; muted?: boolean }>;
  parties: Record<string, PartyMeta>;
  rooms: Record<string, RoomMeta>;
  /** L'outil est-il allumé chez cette personne ? */
  actif(id: string, outil: OutilRegie): boolean;
}

export interface EnCours {
  type: TypeActivite;
  cle: string;
  /** Watch-party ou salon concerné ; vide pour PokeMMO. */
  cible: string;
  nom: string;
  qui: string[];
}

/** Nom des watch-parties créées par la régie : les seules qu'elle supprime en s'arrêtant. */
export const NOM_PARTY = "Watch-party";
export const TITRES: Record<TypeActivite, string> = { pokemmo: "PokeMMO", watch: "Watch-party", salon: "Salon" };
const OUTILS: Partial<Record<TypeActivite, OutilRegie>> = { watch: "watch", salon: "room" };
const NOMS_OUTILS: Record<OutilRegie, string> = { watch: "Watch-party", room: "Salons", gif: "GIF", terminal: "Terminal" };

/** Une présence sans nom n'est pas un membre. */
export const membres = (d: Pick<Donnees, "actors">): Actor[] => Object.values(d.actors).filter((a) => a?.id && a.name);

export function enCours(d: Donnees): EnCours[] {
  const ids = membres(d).map((a) => a.id);
  const groupe = (type: TypeActivite, liste: Record<string, { name: string }>, champ: "party" | "room"): EnCours[] =>
    Object.entries(liste).map(([cible, { name }]) => ({
      type,
      cle: `${type}:${cible}`,
      cible,
      nom: name === TITRES[type] ? name : `${TITRES[type]} : ${name}`,
      qui: ids.filter((id) => d.overlays[id]?.[champ] === cible),
    }));
  return [
    { type: "pokemmo" as const, cle: "pokemmo", cible: "", nom: TITRES.pokemmo, qui: ids.filter((id) => d.actors[id].currentMode === "pokemmo") },
    ...groupe("watch", d.parties, "party"),
    ...groupe("salon", d.rooms, "room"),
  ].filter((a) => a.qui.length);
}

export function etatDe(d: Donnees, id: string, type: TypeActivite): { verra: boolean; texte: string } {
  const outil = OUTILS[type];
  if (outil && d.overlays[id]?.muted) return { verra: false, texte: "A coupé l'affichage chez soi" };
  if (outil && !d.actif(id, outil)) return { verra: false, texte: `${NOMS_OUTILS[outil]} est éteint chez soi : rien ne s'affichera` };
  if (d.actors[id]?.status !== "online") return { verra: true, texte: "OBS fermé : ça s'affichera à son ouverture" };
  return { verra: true, texte: "Prêt à recevoir" };
}

export function etatGroupe(d: Donnees, id: string): string {
  const fait = enCours(d).filter((a) => a.qui.includes(id)).map((a) => a.nom);
  const souci = d.overlays[id]?.muted ? ["A coupé l'affichage chez soi"] : d.actors[id]?.status !== "online" ? ["OBS fermé"] : [];
  return [...souci, ...fait].join(", ") || "Prêt";
}

/** Écritures pour mettre ces personnes sur l'activité (cible), ou les en retirer (null). */
export function ecritures(type: TypeActivite, ids: string[], cible: string | null): Record<string, string | null> {
  const w: Record<string, string | null> = {};
  for (const id of ids) {
    if (type === "pokemmo") w[`registry/users/${id}/currentMode`] = w[`users/${id}/currentMode`] = cible === null ? "idle" : "pokemmo";
    else w[`relog/overlay/${id}/${type === "watch" ? "party" : "room"}`] = cible;
  }
  return w;
}

export const supprimerApres = (d: Donnees, party: string, moi: string): boolean => d.parties[party]?.by === moi && d.parties[party].name === NOM_PARTY;

const enPhrase = (l: string[]) => l.join(", ").replace(/, ([^,]*)$/, " et $1");
export function noms(ids: string[], moi: string, actors: Donnees["actors"]): string {
  const autres = ids.filter((id) => id !== moi).map((id) => actors[id]?.name ?? id);
  return enPhrase(ids.includes(moi) ? ["toi", ...autres] : autres);
}

export function depuis(debut: number | undefined, maintenant: number): string {
  if (debut === undefined) return "";
  const min = Math.floor((maintenant - debut) / 60_000);
  if (min < 1) return "depuis un instant";
  return min < 60 ? `depuis ${min} min` : `depuis ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}

/** 0 en forme, 1 blessé 15 min, 2 blessé 30 min, 3 mort. `history` : déjà blessé une fois. */
export function changerEtat(status: 0 | 1 | 2 | 3, maintenant: number) {
  if (status === 0) return { status, timestamp: null };
  return status === 1 ? { status, timestamp: maintenant } : { status, timestamp: maintenant, history: 1 as const };
}

/** À qui envoyer, et la phrase qui dit chez qui ça s'est vraiment affiché. */
export function resumeEnvoi(d: Donnees, ids: string[], outil: "gif" | "terminal", quoi: string, moi: string): { vers: string[]; texte: string } {
  const vers: string[] = [], vus: string[] = [], rates: string[] = [];
  for (const id of ids) {
    const muet = d.overlays[id]?.muted ? "affichage coupé" : !d.actif(id, outil) ? `outil ${NOMS_OUTILS[outil]} éteint` : "";
    const raison = muet || (d.actors[id]?.status !== "online" ? "OBS fermé" : "");
    if (!muet) vers.push(id);
    if (raison) rates.push(`Rien chez ${noms([id], moi, d.actors)} : ${raison}.`);
    else vus.push(id);
  }
  return { vers, texte: [vus.length ? `${quoi} envoyé chez ${noms(vus, moi, d.actors)}.` : "", ...rates].filter(Boolean).join(" ") };
}
