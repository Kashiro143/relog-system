import type { Proposal } from "../directives/model.ts";
import type { ChatEvent } from "../twitch/chat.ts";
import type { PostMap } from "../knet/knet.ts";
import type { EtatMoteur } from "./moteurLive.ts";
import { TEXTE_OBS, type EtatObs } from "./obsLien.ts";

// Ce que montre le tableau de bord. Logique pure (live.test.ts) ; l'affichage est dans vueLive.ts.

export interface Ligne {
  source: "directives" | "knet";
  id: string;
  at: number;
  qui: string;
  sorte: string;
  texte: string;
}

/** Ce qui attend une décision, le plus ancien d'abord. `membre` : seulement les messages de sa chaîne. */
export function aTraiter(inbox: Record<string, Proposal>, knet: PostMap, membre: string): Ligne[] {
  return [
    ...Object.entries(inbox).map(([id, p]): Ligne => ({ source: "directives", id, at: p.at, qui: p.by, sorte: p.kind === "defi" ? "propose un défi" : "propose une règle", texte: p.text })),
    ...Object.entries(knet)
      .filter(([, p]) => p.state === "pending" && p.ch === membre)
      .map(([id, p]): Ligne => ({ source: "knet", id, at: p.at, qui: p.user, sorte: "veut poster sur K-NET", texte: p.text })),
  ].sort((a, b) => a.at - b.at);
}

export interface Evenement {
  id: string;
  at: number;
  texte: string;
}

const pluriel = (n: number, mot: string) => `${n.toLocaleString("fr-FR")} ${mot}${n > 1 ? "s" : ""}`;

export function direChat(e: ChatEvent): string {
  if (e.kind === "sub") return e.months > 1 ? `${e.user} se réabonne (${e.months} mois)` : `${e.user} s'abonne`;
  if (e.kind === "gift") return e.recipient ? `${e.user} offre un sub à ${e.recipient}` : `${e.user} offre ${pluriel(e.count, "sub")}`;
  return `Raid de ${e.user} avec ${pluriel(e.viewers, "viewer")}`;
}
export const direBits = (qui: string, n: number) => `${qui} envoie ${pluriel(n, "bit")}`;

const MAX_EVENEMENTS = 20;

export function ajouter(journal: Evenement[], e: Evenement): Evenement[] {
  if (journal.some((x) => x.id === e.id)) return journal;
  return [...journal, e].sort((a, b) => b.at - a.at).slice(0, MAX_EVENEMENTS);
}

export interface Etats {
  internet: boolean;
  /** droits : un accord manque ; refus : Twitch refuse l'écoute. */
  twitch: "ok" | "absent" | "droits" | "refus";
  obs: EtatObs;
  /** null : inconnu, OBS n'est pas relié. */
  stream: boolean | null;
  moteur: EtatMoteur;
  /** null : pas encore lu. coupe : les autres n'y affichent plus rien. */
  overlay: "ouvert" | "ferme" | "coupe" | null;
}

export interface Voyant {
  id: "internet" | "moteur" | "twitch" | "obs" | "stream" | "overlay";
  ton: "ok" | "bad" | "info";
  texte: string;
  action?: { id: "twitch" | "obs" | "overlay"; texte: string };
}

export function voyants(e: Etats): Voyant[] {
  const v: Voyant[] = [];
  if (!e.internet) v.push({ id: "internet", ton: "bad", texte: "Internet ou K-OS ne répond pas" });
  if (e.moteur === "sans-regles") v.push({ id: "moteur", ton: "info", texte: "Les autres pages ne sont pas prévenues : ferme-les pendant le live" });

  const reconnecter = { id: "twitch", texte: "Reconnecter Twitch" } as const;
  if (e.twitch === "ok") v.push({ id: "twitch", ton: "ok", texte: "Twitch" });
  else v.push({ id: "twitch", ton: "bad", texte: e.twitch === "absent" ? "Twitch n'est pas connecté" : e.twitch === "droits" ? "Il manque un accord Twitch" : "Twitch refuse la connexion", action: reconnecter });

  const obs: Voyant = { id: "obs", ton: e.obs === "ok" ? "ok" : "bad", texte: TEXTE_OBS[e.obs] };
  if (e.obs === "absent" || e.obs === "refus") obs.action = { id: "obs", texte: "Relier OBS" };
  v.push(obs);

  v.push({ id: "stream", ton: e.stream ? "ok" : "info", texte: e.stream === null ? "Stream inconnu" : e.stream ? "Stream en cours" : "Stream arrêté" });

  if (e.overlay === "coupe") v.push({ id: "overlay", ton: "bad", texte: "Ton overlay est coupé : ni GIF, ni salons, ni signaux", action: { id: "overlay", texte: "Le rallumer" } });
  else if (e.overlay) v.push({ id: "overlay", ton: e.overlay === "ouvert" ? "ok" : "info", texte: e.overlay === "ouvert" ? "Overlay ouvert dans OBS" : "Overlay fermé dans OBS" });
  return v;
}
