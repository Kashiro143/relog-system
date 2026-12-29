import { startHeartbeat } from "../barre/heartbeat.ts";
import type { ObsClient, ObsError } from "../obs/obsClient.ts";

// La liaison du programme avec OBS. Le mot de passe est relu à chaque connexion et
// n'est gardé nulle part ici ; il ne va qu'à OBS, sur ce PC.

export interface Reglages {
  trouve: boolean;
  actif: boolean;
  port: number;
  mot_de_passe: string | null;
}

/** absent : pas encore réglé ; eteint : serveur d'OBS éteint ; ferme : OBS fermé ; refus : mot de passe refusé. */
export type EtatObs = "absent" | "eteint" | "ferme" | "refus" | "ok";

export const TEXTE_OBS: Record<EtatObs, string> = {
  absent: "OBS n'est pas encore relié",
  eteint: "Serveur OBS éteint : dans OBS, Outils → Paramètres du serveur WebSocket → Activer",
  ferme: "OBS est fermé",
  refus: "Mot de passe refusé",
  ok: "OBS",
};

const ESSAI_MS = 5_000;

export class ObsLien {
  etat: EtatObs = "absent";
  readonly client: ObsClient;
  private lire: () => Promise<Reglages | null>;
  private abonnes = new Set<(e: EtatObs) => void>();
  private enCours = false;
  /** Réglages déjà refusés par OBS : les renvoyer ne changerait rien. */
  private refuses = "";

  /** `lire` rend les réglages d'OBS, ou null tant que rien n'est autorisé ni saisi. */
  constructor(client: ObsClient, lire: () => Promise<Reglages | null>) {
    this.client = client;
    this.lire = lire;
    client.onClose = () => this.mettre("ferme");
  }

  onEtat(cb: (e: EtatObs) => void): void {
    this.abonnes.add(cb);
    cb(this.etat);
  }

  demarrer(): void {
    startHeartbeat(() => void this.essayer(), ESSAI_MS);
  }

  async essayer(): Promise<void> {
    if (this.enCours || this.client.connected) return;
    this.enCours = true;
    try {
      this.mettre(await this.relier());
    } finally {
      this.enCours = false;
    }
  }

  async streamEnCours(): Promise<boolean> {
    if (!this.client.connected) return false;
    try {
      return (await this.client.request<{ outputActive: boolean }>("GetStreamStatus")).outputActive;
    } catch {
      return false;
    }
  }

  private async relier(): Promise<EtatObs> {
    const r = await this.lire().catch(() => null);
    if (!r?.trouve) return "absent";
    if (!r.actif) return "eteint";
    const cle = `${r.port}/${r.mot_de_passe ?? ""}`;
    if (cle === this.refuses) return "refus";
    try {
      await this.client.connect(r.port, r.mot_de_passe ?? "");
      return "ok";
    } catch (e) {
      const refus = (e as ObsError).code === 4009 || /demande un mot de passe/.test((e as Error).message);
      if (refus) this.refuses = cle;
      return refus ? "refus" : "ferme";
    }
  }

  private mettre(e: EtatObs) {
    if (e === this.etat) return;
    this.etat = e;
    for (const cb of this.abonnes) cb(e);
  }
}
