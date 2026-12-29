// Chaque page d'outil expose ses tests par window.kosTests ; « Tester » les réunit.

export type Groupe = "chat" | "bug" | "reaction";
export interface TestK {
  id: string;
  nom: string;
  /** Ce qui va se passer. */
  dit: string;
  groupe: Groupe;
  /** Fins au choix ; sans choix, au hasard. */
  fins?: string[];
}
export interface ResultatTest {
  ok: boolean;
  texte: string;
}
export interface Banc {
  liste(): TestK[];
  lancer(id: string, fin?: number): Promise<ResultatTest>;
}
declare global {
  interface Window {
    kosTests?: Banc;
  }
}

/** K-OS ne sait pas si OBS l'a affiché : il ne le prétend pas. */
export const ENVOYE = "Envoyé. Regarde ta scène OBS.";

export const GROUPES: { id: Groupe; titre: string; ou: string }[] = [
  { id: "chat", titre: "Un viewer s'abonne, envoie des bits, arrive en raid", ou: "Regarde ta scène OBS ou l'aperçu." },
  { id: "bug", titre: "Un viewer achète un bug", ou: "Regarde ta scène OBS ou l'aperçu." },
  { id: "reaction", titre: "Un viewer déclenche une réaction", ou: "Regarde ta scène OBS." },
];

export function avertissement(e: { stream: boolean | null; coupe: boolean }): string {
  if (e.coupe) return "Tout est coupé : rien ne s'affichera. Appuie d'abord sur Reprendre.";
  return e.stream ? "Tu es en live : tes viewers verront ces tests." : "";
}
