import type { Envoi, Jeu } from "../twitch/channel.ts";
import { trouver, type JeuConnu } from "./jeux.ts";
import { categoryChange, setCurrent, type Program } from "./model.ts";
import { Suivi } from "./suivi.ts";

// Le seul chemin pour changer le jeu en cours : clic, « suivant », !jeu d'un modo,
// épisode, ou changement fait sur Twitch. Un ordre à la fois, dans l'ordre d'arrivée.

export interface PiloteCtx {
  programme(): Program;
  ecrire(p: Program): Promise<void>;
  connus(): JeuConnu[];
  retenir(j: Jeu): void;
  /** null : Twitch ne répond pas. */
  chercher(q: string): Promise<Jeu[] | null>;
  envoyer(c: { game_id?: string; title?: string }): Promise<Envoi>;
  now(): number;
}

export interface Resultat {
  ok: boolean;
  texte: string;
  envoi: Envoi | "hors";
  /** Renvoyer `jeu` a une chance de marcher. */
  reessayer: boolean;
  jeu?: Jeu;
}

/** Hors ligne, la base garde l'écriture sans jamais répondre : on n'attend pas plus. */
const ECRITURE_MS = 4000;

const SUITE: Record<Exclude<Envoi, "ok">, string> = {
  droit: " : reconnecte Twitch dans Mon compte.",
  absent: " : Twitch n'est pas connecté.",
  refus: ".",
};
const non = (texte: string): Resultat => ({ ok: false, texte, envoi: "hors", reessayer: false });

export class JeuPilote {
  private ctx: PiloteCtx;
  private suivi = new Suivi();
  private file: Promise<unknown> = Promise.resolve();

  constructor(ctx: PiloteCtx) {
    this.ctx = ctx;
  }

  /** Clic sur un jeu. Ne touche jamais au titre. */
  choisir(j: Jeu): Promise<Resultat> {
    return this.ordre(async () => {
      await this.barre(j.name);
      this.ctx.retenir(j);
      return this.categorie(j);
    });
  }

  /** « Passer au suivant » et !passer. */
  passer(): Promise<Resultat> {
    return this.ordre(async () => {
      const nom = this.ctx.programme().next[0]?.name;
      if (!nom) return non("Rien ensuite.");
      await this.barre(nom);
      let j = trouver(nom, this.ctx.connus(), [], true);
      if (!j) {
        const l = await this.ctx.chercher(nom);
        if (!l) return { ...non(`La barre a changé, pas Twitch${SUITE.refus}`), envoi: "refus" };
        j = trouver(nom, [], l, true);
      }
      j ??= { id: "", name: nom, image: "" };
      this.ctx.retenir(j);
      return this.categorie(j);
    });
  }

  /** !jeu, avec un nom même incomplet. */
  commander(q: string): Promise<Resultat> {
    return this.ordre(async () => {
      const l = await this.ctx.chercher(q);
      const j = trouver(q, this.ctx.connus(), l ?? [], false);
      if (!j) return non(l ? `Aucun jeu trouvé pour « ${q} ».` : "Twitch ne répond pas.");
      await this.barre(j.name);
      this.ctx.retenir(j);
      return this.categorie(j);
    });
  }

  /** Le titre seul, ou un épisode avec son jeu, en un seul envoi. */
  titre(titre: string, j?: Jeu): Promise<Resultat> {
    return this.ordre(async () => {
      if (j) {
        await this.barre(j.name);
        this.ctx.retenir(j);
      }
      const envoi = await this.envoyer({ ...(j?.id ? { game_id: j.id } : {}), title: titre }, j);
      if (envoi === "ok") return { ok: true, texte: j ? "C'est parti : titre et jeu changés." : "Titre changé.", envoi, reessayer: false };
      return { ok: false, texte: `${j ? "La barre a changé, pas Twitch" : "Le titre n'a pas changé"}${SUITE[envoi]}`, envoi, reessayer: false };
    });
  }

  /** Catégorie relue sur Twitch ; `partieA` : heure de la demande. true si la barre a suivi. */
  lue(j: Jeu, partieA: number): Promise<boolean> {
    return this.suivre(async () => {
      if (!j.name) return false;
      const l = this.suivi.lecture(j.name, partieA, this.ctx.now());
      if (!l) return false;
      if (l.avant !== j.name) this.ctx.retenir(j);
      const p = categoryChange(this.ctx.programme(), l.avant, j.name);
      if (p) await this.ecrire(p);
      return !!p;
    });
  }

  private suivre<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.file.then(fn);
    this.file = r.catch(() => {});
    return r;
  }

  private ordre(fn: () => Promise<Resultat>): Promise<Resultat> {
    return this.suivre(fn).catch((e) => non(`Enregistrement impossible : ${(e as Error).message}`));
  }

  private barre(nom: string): Promise<void> {
    return this.ecrire(setCurrent(this.ctx.programme(), nom, "dock"));
  }

  private async ecrire(p: Program): Promise<void> {
    let t: ReturnType<typeof setTimeout> | undefined;
    const fin = new Promise<void>((r) => (t = setTimeout(r, ECRITURE_MS)));
    try {
      await Promise.race([this.ctx.ecrire(p), fin]);
    } finally {
      clearTimeout(t);
    }
  }

  private async envoyer(c: { game_id?: string; title?: string }, j?: Jeu): Promise<Envoi> {
    if (j?.id) this.suivi.envoi(j.name, this.ctx.now());
    const r = await this.ctx.envoyer(c);
    if (r !== "ok" && j?.id) this.suivi.annuler();
    return r;
  }

  private async categorie(j: Jeu): Promise<Resultat> {
    if (!j.id) return { ok: true, texte: `${j.name} est dans la barre seulement.`, envoi: "hors", reessayer: false, jeu: j };
    const envoi = await this.envoyer({ game_id: j.id }, j);
    if (envoi === "ok") return { ok: true, texte: `${j.name} est en cours.`, envoi, reessayer: false, jeu: j };
    return { ok: false, texte: `La barre a changé, pas Twitch${SUITE[envoi]}`, envoi, reessayer: envoi === "refus", jeu: j };
  }
}
