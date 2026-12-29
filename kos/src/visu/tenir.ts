import { serverNow } from "../relog/serverTime";
import { montrerVisu, retirerVisu, watchVisu } from "./data";
import { garderCourante, garderListe, lireCourante, lireListe, lireReglages } from "./local";
import { apresFin, attenteSonde, finDans, genreDe, type EtatVisu } from "./model";
import { VISU_HOTE } from "./visuDisplay";

// Le Visualiseur tenu par le programme, quelle que soit la page ouverte : il
// montre un fichier, voit la fin d'une vidéo et passe à la suivante ou retire.

export interface KosVisu {
  /** Dialogue Windows : plusieurs fichiers, seulement les formats acceptés. */
  choisir(): Promise<string[]>;
  /** i = ligne de la liste ; chemin seul = montré tout de suite. Renvoie le message d'erreur ou null. */
  montrer(i: number | null, chemin?: string): Promise<string | null>;
  /** Fichiers glissés sur la fenêtre du programme. */
  surDepot(cb: (chemins: string[]) => void): () => void;
}

/** Marge après la fin prévue, pour laisser la dernière image s'afficher. */
const APRES_MS = 300;

export function tenirVisu(moi: string, inscrire: (chemin: string) => Promise<string>): { montrer: KosVisu["montrer"]; stop(): void } {
  // L'identifiant d'une autre session ne vaut plus rien : la source OBS ne doit pas rester bloquée dessus.
  void retirerVisu(moi).catch(() => {});
  garderCourante(null);

  let etat: EtatVisu | null = null;
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  let sonde: HTMLVideoElement | null = null;
  let dureeDe: string | null = null;
  let duree = NaN;
  let echecs = 0;
  let relance: ReturnType<typeof setTimeout> | undefined;
  let arrete = false;

  function marquer(i: number, absent: boolean) {
    const l = lireListe();
    const ligne = l.lignes[i];
    if (!ligne || !!ligne.absent === absent) return;
    l.lignes[i] = absent ? { ...ligne, absent: true } : { chemin: ligne.chemin, nom: ligne.nom, genre: ligne.genre };
    garderListe(l);
  }

  async function montrer(i: number | null, chemin?: string): Promise<string | null> {
    const ligne = i !== null ? lireListe().lignes[i] : undefined;
    const ch = ligne?.chemin ?? chemin;
    if (!ch) return "Rien à montrer.";
    const genre = genreDe(ch);
    if (!genre) return "Format non accepté.";
    let id: string;
    try {
      id = await inscrire(ch);
    } catch (e) {
      if (i !== null) marquer(i, true);
      return typeof e === "string" ? e : (e as Error).message || "Fichier introuvable";
    }
    if (i !== null) marquer(i, false);
    try {
      await montrerVisu(moi, { id, genre, state: "playing", position: 0, ...lireReglages() });
    } catch (e) {
      return `Pas montré : ${(e as Error).message}`;
    }
    garderCourante(ligne ? i : null);
    return null;
  }

  function lireDuree(id: string) {
    if (dureeDe !== id) echecs = 0;
    dureeDe = id;
    duree = NaN;
    sonde?.removeAttribute("src");
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    sonde = v;
    v.addEventListener("loadedmetadata", () => {
      if (sonde !== v) return;
      duree = v.duration;
      v.removeAttribute("src");
      v.load();
      programmer();
    });
    v.addEventListener("error", () => {
      if (sonde !== v) return;
      // Sans durée, la fin ne serait jamais vue : on réessaie, puis on fait comme si elle était finie.
      echecs++;
      const attente = attenteSonde(echecs);
      clearTimeout(relance);
      if (attente === null) {
        duree = Number.EPSILON; // « déjà finie » : fin() enchaîne ou retire
        return void fin();
      }
      relance = setTimeout(() => {
        if (sonde === v && etat?.id === id) lireDuree(id);
      }, attente);
    });
    v.src = `${VISU_HOTE}/visu/${id}`;
  }

  function programmer() {
    clearTimeout(minuteur);
    if (arrete || !etat || etat.genre !== "video" || etat.state !== "playing") return;
    if (dureeDe !== etat.id) return lireDuree(etat.id);
    const ms = finDans(etat, duree, serverNow());
    if (ms === null) return;
    minuteur = setTimeout(() => void fin(), ms + APRES_MS);
  }

  async function fin() {
    const e = etat;
    if (arrete || !e) return;
    // L'état a pu changer entre-temps (pause, avance) : on revérifie.
    const reste = finDans(e, duree, serverNow());
    if (reste === null) return;
    if (reste > APRES_MS) return programmer();
    let courante = lireCourante();
    for (let essais = lireListe().lignes.length; essais > 0; essais--) {
      const suivante = apresFin(lireListe(), courante);
      if (suivante === null) break;
      if ((await montrer(suivante)) === null) return;
      courante = suivante; // introuvable : marquée absente, on tente la suivante
    }
    garderCourante(null);
    await retirerVisu(moi).catch(() => {});
  }

  const offEtat = watchVisu(moi, (e) => {
    etat = e;
    if (!e) garderCourante(null);
    programmer();
  });

  return {
    montrer,
    stop() {
      arrete = true;
      clearTimeout(minuteur);
      clearTimeout(relance);
      offEtat();
      sonde?.removeAttribute("src");
      sonde = null;
    },
  };
}
