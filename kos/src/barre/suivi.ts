import { sameName } from "./model.ts";

/** Temps laissé à Twitch pour rendre la nouvelle catégorie. */
export const ATTENTE_MS = 60_000;

/** Quelle lecture de la catégorie croire, quand K-OS vient lui-même de la changer. */
export class Suivi {
  private avant: string | null = null;
  private attente: { nom: string; anciennes: string[]; depuis: number; retour: string | null } | null = null;

  /** Juste avant d'envoyer `nom` à Twitch. */
  envoi(nom: string, now: number): void {
    const anciennes = [...(this.attente?.anciennes ?? []), ...(this.avant === null ? [] : [this.avant])].filter((a) => !sameName(a, nom));
    this.attente = { nom, anciennes, depuis: now, retour: this.avant };
    this.avant = nom;
  }

  /** Twitch a refusé : rien n'a changé là-bas. */
  annuler(): void {
    if (!this.attente) return;
    this.avant = this.attente.retour;
    this.attente = null;
  }

  /** null : lecture à ignorer. Sinon, le relevé d'avant, à donner à categoryChange. */
  lecture(nom: string, partieA: number, now: number): { avant: string | null } | null {
    const a = this.attente;
    if (a) {
      if (partieA < a.depuis) return null;
      if (now - a.depuis < ATTENTE_MS && a.anciennes.some((x) => sameName(x, nom))) return null;
      this.attente = null;
    }
    const avant = this.avant;
    this.avant = nom;
    return { avant };
  }
}
