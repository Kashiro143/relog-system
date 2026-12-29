// Les lignes du chat et leurs règles : bots, récompenses en un seul morceau,
// suppressions, 500 lignes au plus. Logique pure (journal.test.ts), rien sur le disque.

import { GiftBombFilter } from "../barre/model.ts";
import type { ChatEvent, ChatMessage } from "../twitch/chat.ts";
import type { Redemption } from "../twitch/eventsubModel.ts";
import { cite } from "./reglages.ts";

export interface Ligne {
  cle: number;
  at: number;
  genre: "message" | "recompense" | "abonnement" | "cadeau" | "raid";
  user: string;
  login: string;
  texte: string;
  /** Pour les badges, la couleur et les emotes. */
  message?: ChatMessage;
  /** Nom de la récompense, quand Twitch est relié. */
  titre?: string;
  /** Mois, cadeaux ou viewers. */
  nombre?: number;
  cite: boolean;
  supprime: boolean;
}

/** Twitch envoie le message et l'achat séparément, dans un ordre quelconque. */
const MEME_ACHAT_MS = 60_000;

/** En mode Jeu. */
export const visible = (l: Ligne, effacer: 0 | 30, now: number) => !l.supprime && (!effacer || now - l.at < effacer * 1000);

/** Ce qui s'est passé, en clair ; vide pour un message ordinaire. Le texte du viewer s'écrit après. */
export function annonce(l: Ligne): string {
  const n = l.nombre ?? 1;
  switch (l.genre) {
    case "recompense":
      return `${l.user} a pris ${l.titre ? `« ${l.titre} »` : "une récompense"}`;
    case "abonnement":
      return `${l.user} s'abonne${n > 1 ? ` (${n} mois)` : ""}`;
    case "cadeau":
      return `${l.user} offre ${n > 1 ? `${n} abonnements` : "un abonnement"}`;
    case "raid":
      return `Raid de ${l.user} : ${n} viewer${n > 1 ? "s" : ""}`;
    default:
      return "";
  }
}

export class Journal {
  private liste: Ligne[] = [];
  private suite = 0;
  /** Lignes de récompense qui attendent leur autre moitié. */
  private demi: { ligne: Ligne; cle: string; manque: "message" | "achat" }[] = [];
  private bombes = new GiftBombFilter();
  private o: { max?: number; bots(): string[]; noms(): string[] };
  constructor(o: { max?: number; bots(): string[]; noms(): string[] }) {
    this.o = o;
  }

  get lignes(): readonly Ligne[] {
    return this.liste;
  }

  private ajouter(l: Omit<Ligne, "cle" | "cite" | "supprime">): Ligne {
    const ligne: Ligne = { ...l, cle: ++this.suite, cite: cite(l.texte, this.o.noms()), supprime: false };
    this.liste.push(ligne);
    if (this.liste.length > (this.o.max ?? 500)) this.liste.shift();
    return ligne;
  }

  private moitie(cle: string, manque: "message" | "achat", now: number): Ligne | null {
    this.demi = this.demi.filter((d) => now - d.ligne.at <= MEME_ACHAT_MS);
    const i = this.demi.findIndex((d) => d.cle === cle && d.manque === manque);
    return i < 0 ? null : this.demi.splice(i, 1)[0].ligne;
  }

  /** La ligne changée est rendue par `changee` quand le message complète un achat déjà affiché. */
  changee: Ligne | null = null;

  message(m: ChatMessage, now: number): Ligne | null {
    this.changee = null;
    if (this.o.bots().includes(m.login)) return null;
    const cle = `${m.login}|${m.rewardId}`;
    const deja = m.rewardId ? this.moitie(cle, "message", now) : null;
    if (deja) {
      Object.assign(deja, { message: m, texte: m.text, cite: cite(m.text, this.o.noms()) });
      this.changee = deja;
      return null;
    }
    const l = this.ajouter({ at: now, genre: m.rewardId ? "recompense" : "message", user: m.user, login: m.login, texte: m.text, message: m });
    if (m.rewardId) this.demi.push({ ligne: l, cle, manque: "achat" });
    return l;
  }

  achat(r: Redemption, now: number): Ligne | null {
    this.changee = null;
    const cle = `${r.login}|${r.rewardId}`;
    const deja = this.moitie(cle, "achat", now);
    if (deja) {
      deja.titre = r.rewardTitle;
      this.changee = deja;
      return null;
    }
    const l = this.ajouter({ at: now, genre: "recompense", user: r.user, login: r.login, texte: r.input, titre: r.rewardTitle });
    // Sans texte, Twitch n'envoie aucun message.
    if (r.input) this.demi.push({ ligne: l, cle, manque: "message" });
    return l;
  }

  evenement(e: ChatEvent, now: number): Ligne | null {
    if (!this.bombes.keep(e)) return null;
    const base = { at: now, user: e.user, login: e.user.toLowerCase() };
    if (e.kind === "sub") return this.ajouter({ ...base, genre: "abonnement", texte: e.text, nombre: e.months });
    if (e.kind === "gift") return this.ajouter({ ...base, genre: "cadeau", texte: "", nombre: e.count });
    return this.ajouter({ ...base, genre: "raid", texte: "", nombre: e.viewers });
  }

  // Chacun rend les lignes changées : une exclusion ne fait pas tout redessiner.
  private barrer(ligne: (l: Ligne) => boolean, reponse: (r: NonNullable<ChatMessage["reponseA"]>) => boolean): Ligne[] {
    return this.liste.filter((l) => {
      const barre = !l.supprime && ligne(l);
      const r = l.message?.reponseA;
      const citation = !!r && reponse(r);
      if (barre) l.supprime = true;
      if (citation) l.message = { ...l.message!, reponseA: undefined };
      return barre || citation;
    });
  }
  supprimer(id: string): Ligne[] {
    return this.barrer((l) => l.message?.id === id, (r) => r.id === id);
  }
  exclure(login: string): Ligne[] {
    return this.barrer((l) => l.login === login, (r) => r.login === login);
  }
  vider(): Ligne[] {
    return this.barrer(() => true, () => true);
  }
  de(login: string): Ligne[] {
    return this.liste.filter((l) => l.login === login);
  }
}
