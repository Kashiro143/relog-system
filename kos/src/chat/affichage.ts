// Dessine le journal. Le texte des viewers est toujours posé comme texte (dom.ts).

import { bouton, el } from "../app/dom";
import type { Morceau } from "./decoupe";
import { annonce, type Ligne } from "./journal";
import { couleurLisible } from "./reglages";

export type Mode = "jeu" | "souris";
const BADGES = [
  ["broadcaster", "◆", "Streamer", "#ff8ad1"],
  ["moderator", "⚔", "Modérateur", "#7fd4ff"],
  ["vip", "★", "VIP", "#ffd166"],
  ["subscriber", "●", "Abonné", "#8dffbf"],
] as const;

export interface Affichage {
  ajouter(l: Ligne): void;
  /** Contenu changé : redessine ces lignes. */
  maj(l: readonly Ligne[]): void;
  /** Supprimées par Twitch : sans rien redessiner. */
  barrer(l: readonly Ligne[]): void;
  retirer(cle: number): void;
  vider(): void;
  mode(m: Mode): void;
  /** Temps écoulé : la ligne ne se montre plus en mode Jeu. */
  passer(cle: number, passe: boolean): void;
  personne(nom: string, lignes: Ligne[]): void;
  /** true si une fiche était ouverte. */
  fermerPersonne(): boolean;
}

export function creerAffichage(liste: HTMLElement, on: { morceaux(l: Ligne): Morceau[]; personne(l: Ligne): void }): Affichage {
  const $ = (id: string) => document.getElementById(id)!;
  const bas = $("bas");
  const fiche = $("personne");
  const dedans = $("personne-liste");
  const lignes = new Map<number, HTMLElement>();
  /** On suit les nouveaux messages tant que Kashiro n'est pas remonté. */
  let suit = true;

  let haut = 0;

  /** Descend, sauf si Kashiro vient de remonter : l'événement « scroll » arrive trop tard quand le chat va vite. */
  function aller() {
    const auBas = liste.scrollHeight - liste.scrollTop - liste.clientHeight < 30;
    if (liste.scrollTop < haut - 2 && !auBas) suit = false;
    if (!suit) return;
    liste.scrollTop = liste.scrollHeight;
    haut = liste.scrollTop;
  }
  const suivre = () => {
    aller();
    bas.hidden = suit;
  };
  const descendre = () => {
    suit = true;
    haut = 0;
    suivre();
  };
  liste.addEventListener("scroll", () => {
    if (liste.scrollHeight - liste.scrollTop - liste.clientHeight < 30) bas.hidden = suit = true;
    else if (liste.scrollTop < haut - 2) suit = false;
  });
  bas.addEventListener("click", descendre);
  // La fenêtre change de taille, ou une emote pousse le texte à la ligne.
  new ResizeObserver(aller).observe(liste);

  const corps = (l: Ligne) =>
    el("span", "corps", "", ...on.morceaux(l).map((m) => {
      if (m.t === "texte") return m.v;
      if (m.t === "lien") {
        const a = el("a", "", m.v);
        a.href = a.title = m.url;
        a.target = "_blank";
        a.rel = "noreferrer";
        return a;
      }
      const i = el("img");
      i.alt = i.title = m.nom;
      i.addEventListener("error", () => i.replaceWith(m.nom));
      i.addEventListener("load", aller);
      i.src = m.url;
      return i;
    }));

  function remplir(e: HTMLElement, l: Ligne) {
    const dit = annonce(l);
    const m = l.message;
    e.classList.toggle("speciale", !!dit);
    e.classList.toggle("cite", l.cite);
    e.classList.toggle("supprime", l.supprime);
    const pseudo = bouton(dit || l.user, "pseudo", () => on.personne(l));
    if (!dit) pseudo.style.color = couleurLisible(m?.color, l.login);
    const badges = BADGES.filter(([k]) => m?.[k] && !(k === "subscriber" && m.broadcaster)).map(([, signe, nom, couleur]) => {
      const b = el("span", "badge", signe);
      b.style.color = couleur;
      b.title = nom;
      b.setAttribute("role", "img");
      b.setAttribute("aria-label", nom);
      return b;
    });
    e.replaceChildren(
      ...(m?.reponseA ? [el("span", "rep", `↪ ${m.reponseA.user} : ${m.reponseA.text}`)] : []),
      ...(dit ? ["★ "] : badges),
      pseudo,
      ...(l.texte ? [" : ", corps(l)] : []),
    );
  }

  return {
    ajouter(l) {
      const e = el("div", "l");
      remplir(e, l);
      lignes.set(l.cle, e);
      liste.append(e);
      suivre();
    },
    maj(l) {
      for (const x of l) {
        const e = lignes.get(x.cle);
        if (e) remplir(e, x);
      }
      aller();
    },
    barrer(l) {
      for (const x of l) {
        const e = lignes.get(x.cle);
        e?.classList.toggle("supprime", x.supprime);
        if (!x.message?.reponseA) e?.querySelector(".rep")?.remove();
      }
      aller();
    },
    retirer(cle) {
      lignes.get(cle)?.remove();
      lignes.delete(cle);
      // Tout est monté d'une ligne : ce n'est pas Kashiro qui a bougé.
      haut = Math.min(haut, liste.scrollTop);
    },
    vider() {
      liste.replaceChildren();
      lignes.clear();
      descendre();
    },
    mode(m) {
      const jeu = m === "jeu";
      // Un réglage changé redit le mode : la liste ne doit pas bouger.
      if (jeu === document.body.inert) return;
      document.body.classList.toggle("souris", !jeu);
      // Tant qu'on n'a pas recliqué dans le jeu, une touche ne doit rien activer ici.
      document.body.inert = jeu;
      descendre();
    },
    passer: (cle, passe) => void lignes.get(cle)?.classList.toggle("passe", passe),
    personne(nom, l) {
      $("personne-nom").textContent = `${nom} : ${l.length} message${l.length > 1 ? "s" : ""} depuis l'ouverture du chat`;
      dedans.replaceChildren(
        ...l.map((x) => {
          const e = el("div", x.supprime ? "l supprime" : "l", new Date(x.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) + "  ");
          const dit = annonce(x);
          e.append(...(dit ? [dit + (x.texte ? " : " : "")] : []), corps(x));
          return e;
        }),
      );
      fiche.hidden = false;
      dedans.scrollTop = dedans.scrollHeight;
      $("personne-fermer").focus();
    },
    fermerPersonne() {
      const ouverte = !fiche.hidden;
      fiche.hidden = true;
      return ouverte;
    },
  };
}
