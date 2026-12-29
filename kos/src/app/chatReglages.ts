import { loginDe, lireReglages, raccourciDe, raccourciEnClair, type ReglagesChat } from "../chat/reglages";
import type { ChatFenetre } from "./chatFenetre";
import { bouton, el } from "./dom";

// La partie « Chat » des Réglages du programme : une ligne par réglage, comme les autres.

export function monterChat(chat: ChatFenetre): HTMLElement {
  const dit = el("span", "feedback err");
  dit.setAttribute("role", "status");
  const changer = (p: Partial<ReglagesChat>) =>
    chat.regler({ ...lireReglages(), ...p }).then(
      () => void (dit.textContent = ""),
      (e) => void (dit.textContent = `Le chat n'a pas pu s'ouvrir : ${e instanceof Error ? e.message : e}`),
    );

  const ligne = (nom: string, aide: string, controle: HTMLElement, ...plus: Node[]) => {
    const titre = el("h3");
    if (controle.id) {
      const l = el("label", "", nom);
      l.htmlFor = controle.id;
      titre.append(l);
    } else titre.textContent = nom;
    return el("div", "rg-ligne", "", el("div", "rg-texte", "", titre, el("p", "rg-aide", aide)), el("div", "btn-row", "", controle, ...plus));
  };
  const choix = <K extends "taille" | "effacer" | "son">(cle: K, options: [ReglagesChat[K], string][]) => {
    const s = el("select");
    s.id = `chat-${cle}`;
    options.forEach(([v, texte]) => s.append(new Option(texte, String(v))));
    s.addEventListener("change", () => void changer({ [cle]: options[s.selectedIndex][0] }));
    return { s, montrer: (r: ReglagesChat) => (s.selectedIndex = options.findIndex(([v]) => v === r[cle])) };
  };

  // ---------- Allumer, changer de mode ----------
  const etat = el("p", "rg-etat");
  const allumer = bouton("", "btn-sm", () => changer({ on: !lireReglages().on }));
  const mode = bouton("", "btn-sm", () => chat.basculer());
  const tete = el("div", "rg-ligne", "", el("div", "rg-texte", "", el("h3", "", "Chat par-dessus le jeu"), etat, el("p", "rg-aide", "Ton jeu doit être en « fenêtré sans bordure ».")), el("div", "btn-row", "", mode, allumer), dit);

  // ---------- Raccourci : les touches ne sont lues que sur ce bouton, pendant le choix ----------
  const touche = el("code");
  const refus = el("span", "feedback err");
  refus.setAttribute("role", "status");
  let choisit = false;
  const changerTouche = el("button", "btn-sm", "Changer");
  changerTouche.type = "button";
  const finir = () => {
    choisit = false;
    changerTouche.textContent = "Changer";
  };
  changerTouche.addEventListener("click", () => {
    choisit = true;
    refus.textContent = "";
    changerTouche.textContent = "Appuie sur les touches…";
  });
  changerTouche.addEventListener("blur", finir);
  changerTouche.addEventListener("keydown", (e) => {
    if (!choisit || e.key === "Tab") return;
    e.preventDefault();
    if (e.key === "Escape") return finir();
    if (/^(Control|Alt|Shift|Meta|AltGraph)/.test(e.key)) return;
    const r = raccourciDe(e);
    if (!r) return void (refus.textContent = "Prends Ctrl ou Alt avec une touche F1 à F24 ou du pavé numérique. Les autres servent à écrire.");
    refus.textContent = "";
    finir();
    void changer({ raccourci: r });
  });
  const raccourci = ligne("Raccourci", "Passe du mode Jeu au mode Souris. Verr Num doit être allumé pour le pavé numérique.", changerTouche);
  raccourci.querySelector(".rg-texte")!.append(touche);
  raccourci.append(refus);

  // ---------- Le reste ----------
  const taille = choix("taille", [["petite", "Petite"], ["moyenne", "Moyenne"], ["grande", "Grande"]]);
  const effacer = choix("effacer", [[30, "Après 30 secondes"], [0, "Jamais"]]);
  const son = choix("son", [["tous", "À chaque message"], ["mentions", "Quand on te cite"], ["aucun", "Aucun"]]);
  const volume = el("input");
  volume.type = "range";
  volume.min = "0";
  volume.max = "100";
  volume.setAttribute("aria-label", "Volume du son du chat");
  volume.addEventListener("change", () => void changer({ volume: Number(volume.value) }));
  const bots = el("textarea");
  bots.id = "chat-bots";
  bots.rows = 3;
  bots.spellcheck = false;
  bots.addEventListener("change", () => void changer({ bots: [...new Set(bots.value.split(/[\s,;]+/).map(loginDe).filter(Boolean))] }).then(montrer));

  function montrer() {
    const r = lireReglages();
    touche.textContent = raccourciEnClair(r.raccourci);
    for (const c of [taille, effacer, son]) c.montrer(r);
    volume.value = String(r.volume);
    volume.hidden = r.son === "aucun";
    // Pas pendant que Kashiro écrit dedans.
    if (document.activeElement !== bots) bots.value = r.bots.join(", ");
  }
  son.s.addEventListener("change", montrer);
  chat.onEtat((e) => {
    montrer();
    const pris = e.ouvert && !e.raccourci_ok;
    etat.textContent = !e.ouvert ? "Éteint" : pris ? "Raccourci déjà pris par un autre programme. Choisis-en un autre." : e.mode === "jeu" ? "Allumé, mode Jeu : les clics passent au jeu" : "Allumé, mode Souris";
    etat.dataset.ton = pris ? "bad" : e.ouvert ? "ok" : "";
    allumer.textContent = e.ouvert ? "Éteindre" : "Allumer";
    allumer.classList.toggle("primary", !e.ouvert);
    mode.hidden = !e.ouvert;
    mode.textContent = e.mode === "jeu" ? "Mode Souris" : "Mode Jeu";
  });

  return el(
    "section",
    "rg-part",
    "",
    el("h2", "", "Chat"),
    el(
      "div",
      "rg-liste",
      "",
      tete,
      raccourci,
      ligne("Taille du texte", "Dans la fenêtre du chat", taille.s),
      ligne("Effacer les messages", "En mode Jeu. Ils restent visibles en mode Souris.", effacer.s),
      ligne("Son", "Quand un message arrive", son.s, volume),
      ligne("Bots masqués", "Leurs pseudos Twitch, séparés par une virgule", bots),
    ),
  );
}
