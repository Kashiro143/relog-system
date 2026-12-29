import type { Jeu } from "../twitch/channel.ts";

/** Recherche pendant la frappe : un appel par pause, dès 2 lettres, et seule la dernière demande s'affiche. */
export function creerRecherche(chercher: (q: string) => Promise<Jeu[] | null>, montrer: (q: string, l: Jeu[] | null) => void, pause = 300): (q: string) => void {
  let demande = 0;
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  return (texte) => {
    const q = texte.trim();
    const moi = ++demande;
    clearTimeout(minuterie);
    if (q.length < 2) return montrer(q, []);
    minuterie = setTimeout(async () => {
      const l = await chercher(q);
      if (moi === demande) montrer(q, l);
    }, pause);
  };
}
