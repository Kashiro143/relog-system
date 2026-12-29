import { appUrl } from "../appUrl";
import type { Member } from "../auth";
import { forgetObsLogin, saveObsLogin } from "../obs/obsRemember";
import { NATURELLES, choisirVoix, essayerVoix, garderVoix, voixFrancaises, voixPreferee, type Voix } from "../protocols/voix";
import { bouton, el } from "./dom";
import type { Voyant } from "./live";
import { TEXTE_OBS, type EtatObs } from "./obsLien";

// Réglages du programme : une ligne par réglage, son nom et son explication à gauche,
// ce qu'on peut faire à droite. L'essai dans une scène OBS à part est replié en bas.

export type ChoixObs = "auto" | "main" | null;
const CHOIX = "kos.app.obs";
export const choixObs = (): ChoixObs => localStorage.getItem(CHOIX) as ChoixObs;

export interface Reglages {
  /** Amène sur la liaison avec OBS. */
  versObs(): void;
  etats(v: Voyant[], obs: EtatObs): void;
}

export function monterReglages(vue: HTMLElement, membre: Member & { actorId: string }, on: { ouvrir(href: string): void; obsChange(): void; natif: boolean; chat?: HTMLElement }): Reglages {
  const partie = (titre: string, ...n: Node[]) => el("section", "rg-part", "", el("h2", "", titre), el("div", "rg-liste", "", ...n));
  const textes = (nom: string, ...aide: Node[]) => el("div", "rg-texte", "", el("h3", "", nom), ...aide);
  const aide = (texte: string) => el("p", "rg-aide", texte);
  /** Toute la ligne s'ouvre au clic. */
  const lien = (nom: string, explication: string, href: string) => {
    const b = bouton("", "rg-ligne rg-lien", () => on.ouvrir(href));
    b.append(el("span", "rg-texte", "", el("span", "rg-nom", nom), el("span", "rg-aide", explication)));
    return b;
  };

  // ---------- Twitch ----------
  const etatTwitch = el("p", "rg-etat");
  etatTwitch.setAttribute("role", "status");
  const gererTwitch = bouton("Gérer", "btn-sm", () => on.ouvrir("compte.html"));
  const twitch = el("div", "rg-ligne", "", textes("Twitch", etatTwitch), el("div", "btn-row", "", gererTwitch));

  // ---------- OBS ----------
  const etat = el("p", "rg-etat");
  etat.setAttribute("role", "status");
  const choisir = (c: ChoixObs) => {
    if (c) localStorage.setItem(CHOIX, c);
    else localStorage.removeItem(CHOIX);
    on.obsChange();
  };
  const port = el("input");
  port.type = "number";
  port.min = "1";
  port.max = "65535";
  port.value = "4455";
  port.id = "obs-port";
  const mdp = el("input");
  mdp.type = "password";
  mdp.autocomplete = "off";
  mdp.id = "obs-mdp";
  const champ = (texte: string, i: HTMLInputElement) => {
    const l = el("label", "", texte);
    l.htmlFor = i.id;
    return el("div", "field", "", l, i);
  };
  const form = el("form", "rg-obs", "", champ("Port", port), champ("Mot de passe", mdp), el("button", "btn-sm", "Relier"));
  form.hidden = true;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    saveObsLogin(localStorage, Number(port.value), mdp.value);
    mdp.value = "";
    form.hidden = true;
    choisir("main");
  });
  const auto = bouton("Autoriser la lecture", "primary btn-sm", () => choisir("auto"));
  auto.hidden = !on.natif;
  const oublier = bouton("Oublier OBS", "btn-sm", () => {
    forgetObsLogin(localStorage);
    choisir(null);
  });
  const saisir = bouton("Saisir à la main", "btn-sm", () => {
    form.hidden = !form.hidden;
    if (!form.hidden) mdp.focus();
  });
  const promesse = aide("K-OS lit le port et le mot de passe du serveur d'OBS sur ce PC. Il ne les modifie pas, ne les affiche pas et ne les envoie nulle part.");
  const obs = el("div", "rg-ligne", "", textes("OBS", etat, promesse), el("div", "btn-row", "", auto, saisir, oublier), form);

  // ---------- Voix ----------
  const voix = el("select");
  voix.id = "voix";
  const voixLabel = el("label", "", "Voix qui lit le chat");
  voixLabel.htmlFor = "voix";
  const groupe = (titre: string, l: Voix[]) => {
    const g = el("optgroup");
    g.label = titre;
    g.append(...l.map((v) => new Option(v.name.replace(/^Microsoft |^K-OS | \(naturelle\)$/g, ""), v.name)));
    return g;
  };
  const remplirVoix = () => {
    const l = voixFrancaises();
    const choix = choisirVoix(l, voixPreferee() ?? "", null)?.name ?? "";
    const naturelle = (v: Voix) => NATURELLES.some((n) => n.name === v.name);
    const groupes: [string, Voix[]][] = [["Voix naturelles", l.filter(naturelle)], ["Voix de Windows", l.filter((v) => !naturelle(v))]];
    voix.replaceChildren(...groupes.filter(([, g]) => g.length).map(([titre, g]) => groupe(titre, g)));
    if (!l.length) voix.append(new Option("Aucune voix française sur ce PC", ""));
    else voix.value = choix;
    voix.disabled = !l.length;
  };
  voix.addEventListener("change", () => garderVoix(voix.value));
  speechSynthesis.addEventListener("voiceschanged", remplirVoix);
  remplirVoix();
  const voixDit = el("span", "feedback err");

  // ---------- Adresses d'essai ----------
  const adresses = ([["Overlay", "overlay.html"], ["Barre", "barre.html"]] as const).map(([nom, page]) => {
    const url = `${appUrl(page)}?u=${encodeURIComponent(membre.actorId)}`;
    const dit = el("span", "feedback ok");
    const copier = bouton("Copier", "btn-sm", () =>
      navigator.clipboard.writeText(url).then(
        () => ((dit.textContent = "Copié"), void setTimeout(() => (dit.textContent = ""), 2000)),
        () => void (dit.textContent = "Copie impossible : sélectionne l'adresse"),
      ),
    );
    copier.setAttribute("aria-label", `Copier l'adresse : ${nom}`);
    return el("div", "rg-ligne", "", el("div", "rg-texte", "", el("h3", "", nom), el("code", "", url)), el("div", "btn-row", "", dit, copier));
  });

  vue.replaceChildren(
    el("h1", "rg-titre", "Réglages"),
    partie("Connexions", twitch, obs),
    ...(on.chat ? [on.chat] : []),
    partie(
      "Voix",
      el(
        "div",
        "rg-ligne",
        "",
        el("div", "rg-texte", "", el("h3", "", "", voixLabel), aide("Elle remplace aussi une voix de protocole absente de ce PC. Les voix naturelles sont créées par une intelligence artificielle.")),
        el("div", "btn-row", "", voix, bouton("Écouter", "btn-sm", () => ((voixDit.textContent = ""), essayerVoix(voix.value, (t) => (voixDit.textContent = t))))),
        voixDit,
      ),
    ),
    partie(
      "À l'écran",
      lien("Installer K-OS dans OBS", "Ajouter les pages du K-OS à tes scènes", "obs.html"),
      lien("Disposition", "Placer chaque élément sur ton stream", "disposition.html"),
      lien("Outils", "Choisir ceux que tu utilises : les autres disparaissent du menu", "index.html"),
    ),
    partie(
      "Compte",
      lien("Profil et style", "Ton nom, ta couleur et l'apparence du K-OS", "compte.html"),
      ...(membre.isOwner ? [lien("Membres", "Inviter des amis et gérer leurs accès", "forge.html")] : []),
    ),
    el(
      "details",
      "rg-part rg-essai",
      "",
      el("summary", "", "Essayer cette version dans une scène à part"),
      el("ol", "rg-aide", "", el("li", "", "Ferme l'ancien Cockpit, l'ancienne page Protocoles et K-OS Défense."), el("li", "", "Dans OBS, crée une scène de test : tes vraies scènes ne bougent pas."), el("li", "", "Ajoute ces adresses en sources navigateur, en 1920 × 1080.")),
      el("div", "rg-liste", "", ...adresses),
    ),
  );

  return {
    versObs() {
      obs.scrollIntoView({ block: "center" });
      if (!auto.hidden) return auto.focus();
      form.hidden = false;
      mdp.focus();
    },
    etats(v, o) {
      const t = v.find((x) => x.id === "twitch");
      const twitchOk = t?.ton === "ok";
      etatTwitch.textContent = twitchOk ? "Connecté" : (t?.texte ?? "");
      etatTwitch.dataset.ton = t?.ton ?? "";
      gererTwitch.textContent = twitchOk ? "Gérer" : "Connecter Twitch";
      gererTwitch.classList.toggle("primary", !twitchOk);
      etat.textContent = o === "ok" ? "Relié" : TEXTE_OBS[o];
      // OBS fermé n'est pas une erreur de réglage.
      etat.dataset.ton = o === "ok" ? "ok" : o === "ferme" ? "" : "bad";
      const choix = choixObs();
      auto.hidden = !on.natif || choix === "auto";
      promesse.hidden = auto.hidden;
      // Déjà réglé : on ne propose la saisie que si la liaison ne marche pas.
      saisir.hidden = !!choix && (o === "ok" || o === "ferme" || o === "eteint");
      oublier.hidden = !choix;
    },
  };
}
