import { bouton, el } from "../app/dom";
import type { Jeu } from "../twitch/channel";
import { memeJeu } from "./jeux";
import type { JeuPilote, Resultat } from "./pilote";
import { MAX_TITRE, aNumero, aTexte, composer, defaut, episodeAffiche, lancerEpisode, proposer, type Titre } from "./titres";

// « Titre du stream » : le titre sur Twitch, puis les titres enregistrés, avec leur numéro d'épisode.

export interface VueTitresCtx {
  pilote: Pick<JeuPilote, "titre">;
  titres(): Titre[];
  changer(l: Titre[]): void;
  /** Jeu en cours, pour le lier à un titre. */
  jeu(): Jeu | null;
  dire(r: Resultat): void;
}

/** Après un envoi, Twitch peut encore rendre l'ancien titre. */
const ATTENTE_MS = 60_000;
const DEFAUT = { vide: "Le titre est vide.", long: `Trop long pour Twitch : ${MAX_TITRE} caractères au plus.` };

export function monterTitres(box: HTMLElement, d: VueTitresCtx): { lu(titre: string | null): void; rafraichir(): void; choisi(j: Jeu): void } {
  /** null : Twitch pas connecté ou pas encore lu. */
  let actuel: string | null = null;
  let envoye: { titre: string; at: number } | null = null;
  /** Réglages pas encore lancés, gardés si la liste se redessine. */
  const brouillons = new Map<string, { numero: number; texte: string }>();

  const texteActuel = el("p", "titre-actuel");
  const rappel = el("p", "hint");
  rappel.setAttribute("role", "status");
  const edition = el("div", "titre-form");
  const liste = el("div", "titres");
  const formulaire = el("div", "titre-form");
  edition.hidden = formulaire.hidden = true;

  const parti = (r: Resultat, titre: string) => {
    if (r.ok) {
      envoye = { titre, at: Date.now() };
      montrer(titre);
    }
    d.dire(r);
  };
  function montrer(t: string | null) {
    if (t !== actuel) rappel.textContent = "";
    actuel = t;
    texteActuel.textContent = t === null ? "Connecte Twitch dans Mon compte pour voir et changer ton titre." : t || "Pas de titre pour l'instant.";
    modifier.hidden = t === null;
  }

  const champ = (nom: string, valeur: string, max = 200) => {
    const i = el("input");
    i.value = valeur;
    i.maxLength = max;
    return { i, bloc: el("label", "champ", "", el("span", "", nom), i) };
  };

  // ---------- Titre actuel ----------

  const modifier = bouton("Modifier", "btn btn-sm", () => {
    if (!edition.hidden) return void (edition.hidden = true);
    const c = champ("Titre du stream", actuel ?? "");
    const etat = el("p", "hint");
    const envoyer = bouton("Envoyer sur Twitch", "btn btn-sm primary", async () => {
      const t = c.i.value.trim();
      const r = await d.pilote.titre(t);
      if (r.ok) edition.hidden = true;
      parti(r, t);
    });
    const juger = () => {
      const f = defaut(c.i.value.trim());
      etat.textContent = f ? DEFAUT[f] : `${c.i.value.trim().length} / ${MAX_TITRE}`;
      envoyer.disabled = !!f;
    };
    c.i.addEventListener("input", juger);
    juger();
    edition.replaceChildren(c.bloc, etat, el("div", "btn-row", "", envoyer, bouton("Annuler", "btn btn-sm", () => void (edition.hidden = true))));
    edition.hidden = false;
    c.i.focus();
  });

  // ---------- Titres enregistrés ----------

  function ligne(t: Titre): HTMLElement {
    const serie = aNumero(t.modele);
    const b = brouillons.get(t.id) ?? { numero: t.numero + 1, texte: t.texte };
    const complet = el("p", "titre-complet");
    const etat = el("p", "hint");
    const nb = el("output", "", "");
    const garder = () => {
      brouillons.set(t.id, b);
      peindre();
    };
    const pas = (signe: string, nom: string, de: number) => {
      const x = bouton(signe, "btn btn-sm", () => {
        b.numero = Math.max(0, b.numero + de);
        garder();
      });
      x.setAttribute("aria-label", nom);
      return x;
    };
    const lancer = bouton("Lancer", "btn btn-sm primary", async () => {
      const { r, t: apres } = await lancerEpisode(d.pilote, t, b.numero, b.texte);
      if (r.ok) {
        brouillons.delete(t.id);
        d.changer(d.titres().map((x) => (x.id === t.id ? apres : x)));
        rafraichir();
      }
      parti(r, composer(t.modele, b.numero, b.texte));
    });
    function peindre() {
      const titre = composer(t.modele, b.numero, b.texte);
      const f = defaut(titre);
      complet.textContent = titre;
      nb.textContent = `Épisode ${b.numero}`;
      etat.textContent = f ? DEFAUT[f] : t.jeu ? `Change aussi le jeu : ${t.jeu.name}` : "";
      lancer.disabled = !!f;
    }
    const controles = el("div", "titre-controles");
    if (serie) controles.append(el("div", "pas", "", pas("−", "Épisode précédent", -1), nb, pas("+", "Épisode suivant", 1)));
    if (aTexte(t.modele)) {
      const texte = el("input");
      texte.value = b.texte;
      texte.maxLength = MAX_TITRE;
      texte.setAttribute("aria-label", "Texte de l'épisode");
      texte.addEventListener("input", () => {
        b.texte = texte.value;
        garder();
      });
      controles.append(texte);
    }
    controles.append(lancer, bouton("Régler", "btn btn-sm", () => ouvrir(t)));
    peindre();
    return el("div", "titre-ligne", "", complet, controles, etat);
  }

  // ---------- Enregistrer, régler, supprimer ----------

  function ouvrir(t: Titre | null) {
    const p = t ?? proposer(actuel ?? "");
    const modele = champ("Modèle du titre", p.modele);
    const numero = champ("Dernier épisode fait", String(p.numero), 5);
    numero.i.inputMode = "numeric";
    const texte = champ("Texte de l'épisode", p.texte);
    const jeu = t?.jeu ?? d.jeu();
    const lier = el("input");
    lier.type = "checkbox";
    lier.checked = !!t?.jeu;
    const apercu = el("p", "hint");
    const nombre = () => Math.max(0, Math.trunc(Number(numero.i.value)) || 0);
    const juger = () => {
      numero.bloc.hidden = !aNumero(modele.i.value);
      texte.bloc.hidden = !aTexte(modele.i.value);
      const titre = composer(modele.i.value, nombre() + 1, texte.i.value);
      const f = defaut(titre);
      apercu.textContent = f ? DEFAUT[f] : `Prochain titre : ${titre}`;
      enregistrer.disabled = !modele.i.value.trim();
    };
    const enregistrer = bouton("Enregistrer", "btn btn-sm primary", () => {
      const neuf: Titre = { id: t?.id ?? crypto.randomUUID(), modele: modele.i.value.trim(), numero: nombre(), texte: texte.i.value.trim(), ...(lier.checked && jeu ? { jeu } : {}) };
      brouillons.delete(neuf.id);
      d.changer(t ? d.titres().map((x) => (x.id === t.id ? neuf : x)) : [...d.titres(), neuf]);
      fermer();
    });
    const ajouter = (trou: string) =>
      bouton(`Ajouter ${trou}`, "btn btn-sm", () => {
        modele.i.setRangeText(trou, modele.i.selectionStart ?? modele.i.value.length, modele.i.selectionEnd ?? modele.i.value.length, "end");
        modele.i.focus();
        juger();
      });
    for (const c of [modele, numero, texte]) c.i.addEventListener("input", juger);
    const boutons = el("div", "btn-row", "", enregistrer, bouton("Annuler", "btn btn-sm", fermer));
    if (t) {
      let sur = false;
      const suppr = bouton("Supprimer", "btn btn-sm danger", () => {
        if (!sur) {
          sur = true;
          suppr.textContent = "Sûr ?";
          setTimeout(() => ((sur = false), (suppr.textContent = "Supprimer")), 2500);
          return;
        }
        brouillons.delete(t.id);
        d.changer(d.titres().filter((x) => x.id !== t.id));
        fermer();
      });
      boutons.append(suppr);
    }
    formulaire.replaceChildren(
      modele.bloc,
      el("p", "hint", "{numéro} et {texte} seront remplacés à chaque épisode."),
      el("div", "btn-row", "", ajouter("{numéro}"), ajouter("{texte}")),
      numero.bloc,
      texte.bloc,
      ...(jeu ? [el("label", "titre-lier", "", lier, el("span", "", `Changer aussi le jeu : ${jeu.name}`))] : []),
      apercu,
      boutons,
    );
    juger();
    formulaire.hidden = false;
    liste.hidden = nouveau.hidden = true;
    modele.i.focus();
  }
  function fermer() {
    formulaire.hidden = true;
    rafraichir();
  }
  const nouveau = bouton("Enregistrer un titre", "btn btn-sm", () => ouvrir(null));

  function rafraichir() {
    const l = d.titres();
    liste.replaceChildren(...l.map(ligne));
    liste.hidden = !l.length || !formulaire.hidden;
    nouveau.hidden = !formulaire.hidden;
  }

  box.replaceChildren(el("div", "titre-tete", "", texteActuel, modifier), rappel, edition, liste, formulaire, nouveau);
  montrer(null);
  rafraichir();
  return {
    lu(t) {
      if (envoye && t !== null && t !== envoye.titre && Date.now() - envoye.at < ATTENTE_MS) return;
      if (t !== actuel) montrer(t);
    },
    rafraichir,
    choisi(j) {
      const e = actuel === null ? null : episodeAffiche(d.titres(), actuel);
      rappel.textContent = e && !(e.titre.jeu && memeJeu(e.titre.jeu, j)) ? `Ton titre est encore celui de l'épisode ${e.numero}.` : "";
    },
  };
}
