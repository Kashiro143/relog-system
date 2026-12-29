import { bouton, el } from "../app/dom";
import type { Jeu } from "../twitch/channel";
import { epingler, retirer, visibles, type JeuConnu } from "./jeux";
import { cleanName } from "./model";
import type { JeuPilote, Resultat } from "./pilote";
import { creerRecherche } from "./recherche";

// « Choisir un jeu » : la recherche Twitch, puis les jeux déjà utilisés.

export interface VueJeuxCtx {
  pilote: Pick<JeuPilote, "choisir">;
  connus(): JeuConnu[];
  changer(l: JeuConnu[]): void;
  /** Ajoute à la fin de la suite. */
  ajouter(j: Jeu): void;
  chercher(q: string): Promise<Jeu[] | null>;
  dire(r: Resultat): void;
  /** Un jeu vient d'être choisi d'un clic. */
  choisi(j: Jeu): void;
}

export function vignette(j: Pick<Jeu, "name" | "image">): HTMLElement {
  const lettre = () => el("span", "jeu-img", j.name.slice(0, 1).toUpperCase());
  if (!j.image) return lettre();
  const img = el("img", "jeu-img");
  img.alt = "";
  img.addEventListener("error", () => img.replaceWith(lettre()), { once: true });
  img.src = j.image;
  return img;
}

export function monterJeux(box: HTMLElement, d: VueJeuxCtx): { rafraichir(): void } {
  const champ = el("input");
  champ.id = "jeu-q";
  champ.type = "search";
  champ.maxLength = 100;
  champ.placeholder = "Chercher un jeu…";
  champ.autocomplete = "off";
  champ.setAttribute("aria-label", "Chercher un jeu");
  const etat = el("p", "hint");
  etat.setAttribute("role", "status");
  const resultats = el("div", "jeux");
  const connus = el("div", "jeux");
  const vide = el("p", "hint", "Tes jeux s'ajouteront ici tout seuls.");
  let edition = false;
  const modifier = bouton("Modifier la liste", "btn btn-sm", () => {
    edition = !edition;
    modifier.textContent = edition ? "Terminé" : "Modifier la liste";
    modifier.setAttribute("aria-pressed", String(edition));
    rafraichir();
  });

  async function choisir(j: Jeu) {
    const r = await d.pilote.choisir(j);
    champ.value = "";
    chercher("");
    d.dire(r);
    d.choisi(j);
  }

  function ligne(j: Jeu, actions: HTMLElement[]) {
    const b = bouton("", "jeu-b", () => choisir(j));
    b.title = `Mettre ${j.name} en cours`;
    b.append(vignette(j), el("span", "", j.name));
    return el("div", "jeu", "", b, ...actions);
  }
  function plus(j: Jeu) {
    const b = bouton("+", "btn btn-sm", () => d.ajouter(j));
    b.title = "Ajouter ensuite";
    b.setAttribute("aria-label", `Ajouter ${j.name} ensuite`);
    return b;
  }
  function reglages(j: JeuConnu) {
    const e = bouton(j.epingle ? "Détacher" : "Épingler", "btn btn-sm", () => d.changer(epingler(d.connus(), j, !j.epingle)));
    e.setAttribute("aria-label", `${j.epingle ? "Détacher" : "Épingler"} ${j.name}`);
    const r = bouton("✕", "btn btn-sm", () => d.changer(retirer(d.connus(), j)));
    r.title = "Retirer de la liste";
    r.setAttribute("aria-label", `Retirer ${j.name} de la liste`);
    return [e, r];
  }

  const chercher = creerRecherche(d.chercher, (q, l) => {
    // Pendant une recherche, seuls ses résultats comptent.
    connus.hidden = q.length >= 2;
    if (q.length < 2) {
      etat.textContent = "";
      return resultats.replaceChildren();
    }
    etat.textContent = !l ? "Twitch ne répond pas. Vérifie ta connexion Twitch dans Mon compte." : l.length ? "" : "Aucun jeu trouvé sur Twitch.";
    const nom = cleanName(q);
    const libre: Jeu = { id: "", name: nom, image: "" };
    const seule = bouton(`Mettre « ${nom} » dans la barre seulement`, "btn btn-sm", () => choisir(libre));
    resultats.replaceChildren(...(l ?? []).map((j) => ligne(j, [plus(j)])), el("div", "jeu-libre", "", seule, plus(libre)));
  });
  champ.addEventListener("input", () => chercher(champ.value));
  champ.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") resultats.querySelector("button")?.focus();
    if (e.key === "Escape") {
      champ.value = "";
      chercher("");
    }
  });

  function rafraichir() {
    const l = visibles(d.connus());
    connus.replaceChildren(...l.map((j) => ligne(j, edition ? reglages(j) : [plus(j)])));
    vide.hidden = l.length > 0;
    modifier.hidden = !l.length && !edition;
  }
  box.replaceChildren(champ, etat, resultats, connus, vide, modifier);
  rafraichir();
  return { rafraichir };
}
