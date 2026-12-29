// Un seul moteur à la fois : qui lit le chat, traite les achats et fait tourner les
// minuteries. Celui qui pilote tient un « bail » dans relog/moteur/{membre}/{rôle}.

/** live : tous les outils ; voix : Protocoles, qui lit la voix (dans le programme, ou dans une page). */
export type Role = "live" | "voix";

export interface Bail {
  id: string;
  type: "programme" | "page";
  /** Heure du serveur du dernier renouvellement. */
  at: number;
}

export const BATTEMENT_MS = 20_000;
export const PERIME_MS = 60_000;

export type Avis = "prendre" | "garder" | "attendre" | "ceder";

/** `ouvre` : premier essai après l'ouverture ; `joignable` : la base répond. */
export function avis(bail: Bail | null, moi: { id: string; type: Bail["type"]; pilote: boolean; ouvre: boolean }, now: number, joignable: boolean): Avis {
  if (!joignable) return moi.pilote ? "garder" : "attendre";
  if (!bail || now - bail.at > PERIME_MS) return "prendre";
  if (bail.id === moi.id) return "garder";
  if (moi.type === "programme" && (bail.type === "page" || moi.ouvre)) return "prendre";
  return moi.pilote ? "ceder" : "attendre";
}
