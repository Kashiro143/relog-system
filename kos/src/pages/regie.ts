import "../theme.css";
import { onValue, ref } from "firebase/database";
import { db } from "../firebase";
import { blockPage, requireMember } from "../auth";
import { watchAccess, type AccessMap } from "../access";
import { bouton, el } from "../app/dom";
import { dispatchLive, resetLive, watchArchives, type Archive, type LiveState } from "../modules/terminal/data";
import { watchActors, watchModes } from "../registry";
import { mountGifPicker } from "../relog/gifPicker";
import { pruneMySends, pushRecent, sendGif, type GifMedia } from "../relog/gifs";
import { watchRooms } from "../relog/room";
import { watchParties } from "../relog/watch";
import { watchActorTools, watchMyTools, type MyTools } from "../toolsLive";
import type { ToolId } from "../tools";
import type { ModuleDefinition } from "../types";
import { blocAcces } from "../regie/acces";
import { ajouter, lancer, retirer, type Lancement } from "../regie/actions";
import { TITRES, depuis, enCours, etatDe, etatGroupe, membres, noms, resumeEnvoi, type Donnees, type EnCours, type TypeActivite } from "../regie/activites";
import { ecranPokemmo, ecranSalon, type Bloc } from "../regie/ecran";
import { blocEquipe } from "../regie/equipe";
import { piloterVideo, preparerVideo, type PrepVideo } from "../regie/video";

// La régie du groupe : à gauche les activités (lancer, piloter, arrêter), à droite
// le groupe et ce qu'on lui envoie. Le propriétaire agit chez tout le monde, un membre chez soi.

const membre = await requireMember();
if (!membre.actorId) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}
const moi: string = membre.actorId;
const chef = membre.isOwner;
const peut = (id: string) => chef || id === moi;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const LIGNES: Record<TypeActivite, string> = {
  pokemmo: "Chacun affiche son équipe, avec ses blessés et ses morts.",
  watch: "Tout le monde regarde la même vidéo, au même moment.",
  salon: "Vous posez images et GIF ensemble, sur le même écran.",
};
const TYPES: TypeActivite[] = ["pokemmo", "watch", "salon"];

let d: Donnees = { actors: {}, overlays: {}, parties: {}, rooms: {}, actif: (id, o) => actifs.get(id)?.active(o) ?? true };
const actifs = new Map<string, { active: (o: ToolId) => boolean; stop: () => void }>();
let modes: Record<string, ModuleDefinition> = {};
let acces: AccessMap = {};
let outils: MyTools | null = null;
let affiches: Record<string, LiveState> = {};
let archives: Record<string, Archive> = {};

type Vue = { ecran: "accueil" | "gif" | "acces" } | { ecran: "prep"; type: TypeActivite };
let vue: Vue = { ecran: "accueil" };
/** Activité pilotée, et personne dont on voit l'équipe. */
let choisie = "";
let personne = moi;

// ---------- Mémoire de cette page ----------

function lireLocal<T>(cle: string, defaut: T): T {
  try {
    return (JSON.parse(localStorage.getItem(cle) || "null") as T | null) ?? defaut;
  } catch {
    return defaut;
  }
}
function garder(cle: string, v: unknown) {
  try {
    localStorage.setItem(cle, JSON.stringify(v));
  } catch {
    /* stockage indisponible */
  }
}
const DEBUTS = "kos.regie.debuts", QUI = "kos.regie.qui";
const debuts = lireLocal<Record<string, number>>(DEBUTS, {});
const cochees = new Set(lireLocal<string[]>(QUI, [moi]));

let effacerDit: ReturnType<typeof setTimeout> | undefined;
function dire(texte: string, ton?: "err") {
  $("dit").textContent = texte;
  $("dit").className = `dit ${ton ?? ""}`.trim();
  clearTimeout(effacerDit);
  effacerDit = setTimeout(() => ($("dit").textContent = ""), 9000);
}
const nom = (id: string) => d.actors[id]?.name ?? id;
const appele = (id: string) => (id === moi ? "Toi" : nom(id));
const gens = () => membres(d).sort((a, b) => (a.id === moi ? -1 : b.id === moi ? 1 : a.name.localeCompare(b.name)));
const courante = (): EnCours | undefined => {
  const l = enCours(d);
  return l.find((a) => a.cle === choisie) ?? l.find((a) => a.qui.includes(moi)) ?? l[0];
};
const possibles = () => {
  const pris = new Set(enCours(d).map((a) => a.type));
  const la: Record<TypeActivite, boolean> = { pokemmo: !!modes.pokemmo, watch: !!outils?.active("watch"), salon: !!outils?.active("room") };
  return TYPES.filter((t) => la[t] && !pris.has(t));
};

/** Une page plus complète, avec un retour ici. */
function ouvrir(href: string) {
  if (window.parent !== window) window.parent.postMessage({ kos: "cockpit-open", href: new URL(href, location.href).href }, location.origin);
  else location.href = href;
}
function aller(v: Vue) {
  finirEssai();
  vue = v;
  dessiner();
  // Le bouton cliqué a disparu : le clavier repart du haut de ce qui vient de s'ouvrir.
  const t = $("gauche").querySelector<HTMLElement>("h2, button");
  if (t) {
    if (t.tagName === "H2") t.tabIndex = -1;
    t.focus({ preventScroll: true });
  }
  window.scrollTo({ top: 0 });
}
const retour = (texte = "‹ Toutes les activités") => bouton(texte, "retour", () => aller({ ecran: "accueil" }));

// ---------- Arrêter, ajouter, retirer ----------

async function arreter(a: EnCours) {
  const ids = a.qui.filter(peut);
  const tous = ids.length === a.qui.length;
  await retirer(a, ids, d, moi).then(
    () => dire(tous ? `${a.nom} : c'est arrêté chez tout le monde.` : `${a.nom} : c'est arrêté chez toi.`),
    () => dire("Arrêt refusé. Vérifie ta connexion, puis réessaie.", "err"),
  );
}
async function basculer(a: EnCours, id: string) {
  const dedans = a.qui.includes(id);
  try {
    if (dedans) await retirer(a, [id], d, moi);
    else await ajouter(a, id);
    dire(dedans && a.qui.length === 1 ? `${a.nom} : plus personne, l'activité s'est arrêtée.` : `${a.nom} : ${dedans ? "c'est arrêté" : "c'est parti"} chez ${noms([id], moi, d.actors)}.`);
  } catch {
    dire("Changement refusé. Vérifie ta connexion, puis réessaie.", "err");
  }
}

// ---------- Accueil : ce qui tourne, le pilotage, ce qu'on peut lancer ----------

function accueil(): Bloc {
  const bandeaux = el("div");
  const pilote = el("div");
  pilote.id = "pilote";
  const suite = el("div", "rg-part");
  interface Bande {
    el: HTMLElement;
    titre: HTMLElement;
    sous: HTMLElement;
    voir: HTMLButtonElement;
    stop: HTMLButtonElement;
    a: EnCours;
  }
  const bandes = new Map<string, Bande>();
  let bloc: (Bloc & { cle: string }) | null = null;
  let liste = "";

  function bande(a: EnCours): Bande {
    const titre = el("strong"), sous = el("span");
    const b: Bande = {
      titre, sous, a,
      voir: bouton("Piloter", "", () => ((choisie = b.a.cle), dessiner())),
      stop: bouton("Arrêter", "danger", () => arreter(b.a)),
      el: el("div", "tourne", "", el("div", "rg-texte", "", titre, sous)),
    };
    b.el.append(b.voir, b.stop);
    return b;
  }
  function maj() {
    const cours = enCours(d);
    const a = courante();
    if (a) choisie = a.cle;
    for (const [cle, b] of bandes) if (!cours.some((x) => x.cle === cle)) (b.el.remove(), bandes.delete(cle));
    for (const x of cours) {
      let b = bandes.get(x.cle);
      if (!b) {
        bandes.set(x.cle, (b = bande(x)));
        bandeaux.append(b.el);
      }
      b.a = x;
      b.titre.textContent = x.nom;
      b.sous.textContent = [`En cours chez ${noms(x.qui, moi, d.actors)}`, depuis(debuts[x.cle], Date.now())].filter(Boolean).join(", ");
      b.voir.hidden = x.cle === a?.cle;
      b.voir.setAttribute("aria-label", `Piloter ${x.nom}`);
      b.stop.hidden = !x.qui.some(peut);
      b.stop.setAttribute("aria-label", `Arrêter ${x.nom}`);
    }
    if (bloc && bloc.cle !== a?.cle) (bloc.stop(), bloc.el.remove(), (bloc = null));
    if (a && !bloc) {
      bloc = { ...piloter(a), cle: a.cle };
      pilote.append(bloc.el);
    } else bloc?.maj();
    const p = possibles();
    const cle = `${p.join()}|${!!a}`;
    if (cle !== liste) {
      liste = cle;
      suite.hidden = !p.length;
      suite.replaceChildren(
        el("h2", "", a ? "Lancer autre chose" : "Lancer une activité"),
        el("div", "rg-liste", "", ...p.map((t) => {
          const b = bouton("Préparer", "", () => aller({ ecran: "prep", type: t }));
          b.setAttribute("aria-label", `Préparer ${TITRES[t]}`);
          return el("div", "rg-ligne", "", el("div", "rg-texte", "", el("p", "rg-nom", TITRES[t]), el("p", "rg-aide", LIGNES[t])), b);
        })),
      );
    }
  }
  maj();
  return { el: el("div", "", "", bandeaux, pilote, suite), maj, stop: () => bloc?.stop() };
}

function piloter(a: EnCours): Bloc {
  const actuels = () => enCours(d).find((x) => x.cle === a.cle)?.qui ?? [];
  if (a.type === "pokemmo") return equipes(actuels, "Équipe", (id) => (id === moi ? "À l'écran chez toi" : `À l'écran chez ${nom(id)}`), true);
  if (a.type === "watch") return piloterVideo(a.cible, { moi, qui: actuels, nom, peut, dire, ouvrir });
  const ecran = ecranSalon(a.cible, "Le salon tel que les viewers le voient");
  const grand = bouton("Ouvrir le salon en grand", "primary", () => ouvrir("room.html"));
  const aide = el("p", "rg-aide");
  const maj = () => {
    const la = actuels().includes(moi);
    grand.hidden = !la;
    aide.textContent = la ? "Pour dessiner et poser des GIF." : "Ajoute-toi au salon pour y dessiner.";
  };
  maj();
  return { ...ecran, el: el("div", "rg-part", "", ecran.el, el("div", "rang", "", grand, aide)), maj };
}

/** Équipes PokeMMO : une personne à la fois, ses Pokémon et son écran. */
function equipes(qui: () => string[], titre: string, legende: (id: string) => string, dOuverture: boolean): Bloc {
  const boutons = el("div", "choix personnes");
  boutons.setAttribute("role", "group");
  boutons.setAttribute("aria-label", "Équipe de");
  const h2 = el("h2");
  const equipe = el("div", "rg-part"), ecran = el("div", "rg-part");
  let blocs: Bloc[] = [];
  let pour = "", liste = "";
  function maj() {
    const ids = gens().map((a) => a.id).filter((id) => qui().includes(id) && peut(id));
    if (!ids.includes(personne)) personne = ids[0] ?? moi;
    const cle = ids.map((id) => id + nom(id)).join();
    if (cle !== liste) {
      liste = cle;
      boutons.hidden = ids.length < 2;
      boutons.replaceChildren(...ids.map((id) => {
        const b = bouton(appele(id), "", () => ((personne = id), maj()));
        b.dataset.id = id;
        return b;
      }));
    }
    boutons.querySelectorAll<HTMLElement>("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === personne)));
    if (pour === personne) return;
    pour = personne;
    blocs.forEach((b) => b.stop());
    const team = blocEquipe(personne, dire);
    blocs = [team, ecranPokemmo(personne, legende(personne))];
    h2.textContent = legende(personne);
    equipe.replaceChildren(el("h2", "", titre), boutons, blocs[0].el);
    ecran.replaceChildren(h2, blocs[1].el, team.affichage);
  }
  maj();
  return { el: dOuverture ? el("div", "", "", equipe, ecran) : el("div", "", "", ecran, equipe), maj, stop: () => blocs.forEach((b) => b.stop()) };
}

// ---------- Préparer ----------

/** L'équipe passe par sa propre source dans OBS : sans elle, rien ne s'affiche. */
function avertirObs(): HTMLElement {
  const box = el("div", "averti", "", el("p", "", "Ton OBS n'a pas la source qui affiche ton équipe : tes viewers ne verront rien. Coche « Module » sur tes scènes de jeu pour l'ajouter."), bouton("Installer dans OBS", "", () => ouvrir("obs.html")));
  box.hidden = true;
  const demander = (window.top as Window & { kosModuleObs?: () => Promise<boolean | null> }).kosModuleObs;
  void demander?.().then((la) => (box.hidden = la !== false));
  return box;
}

let essai: { a: EnCours; fin: ReturnType<typeof setInterval> } | null = null;
function finirEssai() {
  if (!essai) return;
  clearInterval(essai.fin);
  const { a } = essai;
  essai = null;
  retirer(a, [moi], d, moi).catch(() => dire(`L'essai n'a pas pu s'arrêter : arrête ${TITRES[a.type]} depuis la Régie.`, "err"));
}

function preparer(type: TypeActivite): Bloc {
  let video: PrepVideo | null = null;
  let contenu: Bloc;
  const salon = el("select");
  const nomSalon = el("input");
  let occupe = false;

  const lancement = (qui: string[]): Lancement => ({
    type,
    qui,
    ...(type === "watch" ? { video: video!.choisie() ?? undefined } : {}),
    ...(type === "salon" ? { salon: salon.value ? { id: salon.value } : { nom: nomSalon.value } } : {}),
  });

  if (type === "watch") contenu = video = preparerVideo(() => peindre());
  else if (type === "salon") contenu = choisirSalon();
  else contenu = equipes(() => [...cochees].filter((id) => d.actors[id]).concat(cochees.size ? [] : moi), "Équipe", (id) => (id === moi ? "PokeMMO : ce que tes viewers verront" : `PokeMMO : ce que verront les viewers de ${nom(id)}`), false);

  function choisirSalon(): Bloc {
    salon.setAttribute("aria-label", "Salon");
    nomSalon.placeholder = "Nom du nouveau salon";
    nomSalon.maxLength = 40;
    nomSalon.setAttribute("aria-label", "Nom du nouveau salon");
    const apercu = el("div");
    let ecran: Bloc | null = null;
    let montre = "", liste = "";
    const majSalon = () => {
      const cle = JSON.stringify(Object.entries(d.rooms).map(([id, r]) => [id, r.name]));
      if (cle !== liste) {
        const avant = liste ? salon.value : Object.entries(d.rooms).sort((a, b) => b[1].createdAt - a[1].createdAt)[0]?.[0] ?? "";
        liste = cle;
        salon.replaceChildren(
          ...Object.entries(d.rooms).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, r]) => Object.assign(el("option", "", r.name), { value: id })),
          Object.assign(el("option", "", "Nouveau salon"), { value: "" }),
        );
        salon.value = d.rooms[avant] ? avant : "";
      }
      nomSalon.hidden = !!salon.value;
      if (montre !== salon.value || (!ecran && salon.value)) {
        montre = salon.value;
        ecran?.stop();
        ecran = montre ? ecranSalon(montre, "Contenu actuel du salon") : null;
        apercu.replaceChildren(...(ecran ? [ecran.el] : []));
      }
    };
    salon.addEventListener("change", () => (majSalon(), peindre()));
    nomSalon.addEventListener("input", () => peindre());
    majSalon();
    return { el: el("div", "", "", el("div", "salon-choix", "", salon, nomSalon), apercu), maj: majSalon, stop: () => ecran?.stop() };
  }

  const lignes = el("div", "rg-liste");
  const go = bouton("", "primary", async () => {
    const qui = choisis();
    occupe = true;
    finirEssai();
    try {
      const a = await lancer(lancement(qui), moi);
      debuts[a.cle] = Date.now();
      garder(DEBUTS, debuts);
      choisie = a.cle;
      dire(`${TITRES[type]} : c'est parti chez ${noms(qui, moi, d.actors)}.`);
      aller({ ecran: "accueil" });
    } catch {
      dire("Lancement refusé. Vérifie ta connexion, puis réessaie.", "err");
    } finally {
      occupe = false;
      peindre();
    }
  });
  const DUREE = type === "watch" ? 20 : 10;
  const essayer = bouton("", "", async () => {
    if (essai) return finirEssai(), peindre();
    try {
      const a = await lancer(lancement([moi]), moi);
      // La page a changé pendant l'envoi : ne rien laisser à l'écran.
      if (vue.ecran !== "prep" || vue.type !== type) return void retirer(a, [moi], d, moi);
      let reste = DUREE;
      essai = { a, fin: setInterval(() => (--reste <= 0 ? finirEssai() : 0, peindre(reste)), 1000) };
      peindre(reste);
    } catch {
      dire("Essai refusé. Vérifie ta connexion, puis réessaie.", "err");
    }
  });
  const choisis = () => gens().map((a) => a.id).filter((id) => cochees.has(id) && peut(id));

  function peindre(reste?: number) {
    const qui = choisis();
    const manque = type === "watch" && !video?.choisie() ? "Choisis d'abord une vidéo" : type === "salon" && !salon.value && !nomSalon.value.trim() ? "Donne un nom au salon" : "";
    go.textContent = manque || (qui.length ? `Lancer chez ${noms(qui, moi, d.actors)}` : "Choisis au moins une personne");
    go.disabled = occupe || !!manque || !qui.length;
    essayer.textContent = essai ? `Arrêter l'essai${reste ? ` (${reste} s)` : ""}` : `Essayer ${DUREE} s sur mon écran`;
    // Un salon à créer est vide : il n'y a encore rien à essayer.
    essayer.hidden = type === "salon" && !salon.value;
    essayer.disabled = !!manque;
  }
  let faites = "";
  function majGens() {
    const l = gens().filter((a) => peut(a.id));
    const cle = JSON.stringify(l.map((a) => [a.id, a.name, etatDe(d, a.id, type)]));
    if (cle === faites) return;
    faites = cle;
    const garde = (document.activeElement as HTMLElement | null)?.dataset.qui;
    lignes.replaceChildren(...l.map((a) => {
      const c = el("input");
      c.type = "checkbox";
      c.checked = cochees.has(a.id);
      c.dataset.qui = a.id;
      c.addEventListener("change", () => {
        if (c.checked) cochees.add(a.id);
        else cochees.delete(a.id);
        garder(QUI, [...cochees]);
        contenu.maj();
        peindre();
      });
      const e = etatDe(d, a.id, type);
      const ligne = el("label", "rg-ligne", "", c, el("div", "rg-texte", "", el("p", "rg-nom", appele(a.id)), el("p", "rg-aide", e.texte)));
      ligne.dataset.verra = e.verra ? "oui" : "non";
      return ligne;
    }));
    if (garde) lignes.querySelector<HTMLElement>(`[data-qui="${CSS.escape(garde)}"]`)?.focus();
  }
  majGens();
  peindre();
  const titre = el("h2", "", type === "watch" ? "Watch-party : quelle vidéo ?" : type === "salon" ? "Salon : lequel ?" : "PokeMMO");
  return {
    el: el("div", "", "",
      retour(),
      ...(type === "pokemmo" ? [avertirObs()] : []),
      el("div", "rg-part", "", ...(type === "pokemmo" ? [] : [titre]), contenu.el),
      el("div", "rg-part", "", el("h2", "", "Qui participe ?"), lignes, el("div", "rang", "", go, essayer)),
    ),
    maj() {
      contenu.maj();
      majGens();
      if (!essai) peindre();
    },
    stop: () => contenu.stop(),
  };
}

// ---------- GIF ----------

const destinataires = () => ($<HTMLSelectElement>("vers").value ? [$<HTMLSelectElement>("vers").value] : gens().map((a) => a.id).filter((id) => id !== moi));
const PAUSE_MS = 3000;
let prochain = 0;

function choisirGif(): Bloc {
  const boite = el("div");
  const picker = mountGifPicker(boite, {
    me: moi,
    keepSelection: false,
    onError: (m) => dire(m, "err"),
    async onPick(gif: GifMedia) {
      const attente = prochain - Date.now();
      if (attente > 0) return picker.flash(gif.url, `Patiente ${Math.ceil(attente / 1000)} s`, true);
      const r = resumeEnvoi(d, destinataires(), "gif", "GIF", moi);
      if (!r.vers.length) return picker.flash(gif.url, "Personne ne le verra", true), dire(r.texte, "err");
      prochain = Date.now() + PAUSE_MS;
      const a = d.actors[moi];
      try {
        await sendGif(r.vers, { url: gif.url, preview: gif.preview, title: gif.title, sticker: gif.sticker, from: moi, fromName: a?.name ?? moi, color: a?.color ?? "#00d4ff" });
        pushRecent(gif);
        picker.refresh();
        picker.flash(gif.url, "Envoyé");
        dire(r.texte);
        pruneMySends(r.vers, moi).catch(() => {});
      } catch {
        picker.flash(gif.url, "Refusé", true);
        dire("Envoi refusé. Vérifie ta connexion, puis réessaie.", "err");
      }
    },
  });
  const titre = el("h2");
  const maj = () => (titre.textContent = `Un clic envoie le GIF : ${$<HTMLSelectElement>("vers").selectedOptions[0]?.textContent?.toLowerCase() === "tout le groupe" ? "tout le groupe" : `chez ${$<HTMLSelectElement>("vers").selectedOptions[0]?.textContent ?? ""}`}`);
  maj();
  return { el: el("div", "rg-part", "", retour("‹ Fermer les GIF"), titre, boite, el("div", "rang", "", bouton("Légende, et GIF que tu reçois", "", () => ouvrir("relog.html")))), maj, stop() {} };
}

// ---------- Le groupe et les messages ----------

const lignesGens = new Map<string, { el: HTMLElement; point: HTMLElement; nom: HTMLElement; etat: HTMLElement; b: HTMLButtonElement }>();
function majGroupe() {
  $("groupe").hidden = vue.ecran === "prep";
  $("acces").hidden = !chef || vue.ecran === "acces";
  const a = vue.ecran === "accueil" ? courante() : undefined;
  const l = gens();
  for (const [id, x] of lignesGens) if (!l.some((g) => g.id === id)) (x.el.remove(), lignesGens.delete(id));
  l.forEach((g, i) => {
    let x = lignesGens.get(g.id);
    if (!x) {
      const point = el("i", "point"), nomE = el("p", "rg-nom"), etat = el("p", "rg-aide");
      const b = bouton("", "btn-sm", () => {
        const c = courante();
        return c && basculer(c, g.id);
      });
      x = { point, nom: nomE, etat, b, el: el("div", "rg-ligne", "", point, el("div", "rg-texte", "", nomE, etat), b) };
      lignesGens.set(g.id, x);
    }
    if ($("gens").children[i] !== x.el) $("gens").insertBefore(x.el, $("gens").children[i] ?? null);
    x.point.classList.toggle("on", g.status === "online");
    x.nom.textContent = appele(g.id);
    x.etat.textContent = etatGroupe(d, g.id);
    x.b.hidden = !a || !peut(g.id);
    if (a) {
      x.b.textContent = a.qui.includes(g.id) ? "Retirer" : "Ajouter";
      x.b.setAttribute("aria-label", a.qui.includes(g.id) ? `Retirer ${nom(g.id)} de ${a.nom}` : `Ajouter ${nom(g.id)} à ${a.nom}`);
      x.b.title = a.nom;
    }
  });
  // Destinataires
  const vers = $<HTMLSelectElement>("vers");
  const autres = l.filter((g) => g.id !== moi);
  const cle = JSON.stringify(autres.map((g) => [g.id, g.name]));
  if (vers.dataset.cle !== cle) {
    const avant = vers.value;
    vers.dataset.cle = cle;
    vers.replaceChildren(...[{ id: "", name: "Tout le groupe" }, ...autres].map((g) => Object.assign(el("option", "", g.name), { value: g.id })));
    vers.value = autres.some((g) => g.id === avant) ? avant : "";
  }
  const ferme = outils?.state("terminal") === "locked";
  $("msg").hidden = $("options").hidden = $("envoyer").hidden = ferme;
  $("gif").hidden = !outils?.active("gif") || vue.ecran === "gif";
  $("effacer").hidden = ferme || !destinataires().some((id) => affiches[id]?.type === "TYPE" && affiches[id].text);
}

async function envoyerMessage() {
  const champ = $<HTMLTextAreaElement>("msg");
  const texte = champ.value.trim();
  if (!texte) return champ.focus(), dire("Écris d'abord un message.", "err");
  const r = resumeEnvoi(d, destinataires(), "terminal", "Message", moi);
  if (!r.vers.length) return dire(r.texte || "Personne à qui l'envoyer.", "err");
  const faits = await Promise.allSettled(r.vers.map((id) => dispatchLive(id, { type: "TYPE", text: texte, raid: $<HTMLInputElement>("alerte").checked, skin: "auto", from: nom(moi) })));
  if (faits.some((f) => f.status === "rejected")) return dire("Envoi refusé chez au moins une personne. Vérifie ta connexion, puis réessaie.", "err");
  champ.value = "";
  $<HTMLInputElement>("alerte").checked = false;
  $<HTMLSelectElement>("archives").value = "";
  dire(r.texte);
}
$("envoyer").addEventListener("click", envoyerMessage);
$("msg").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) (e.preventDefault(), void envoyerMessage());
});
$("effacer").addEventListener("click", async () => {
  const ids = destinataires().filter((id) => affiches[id]?.type === "TYPE");
  await Promise.all(ids.map((id) => resetLive(id))).then(() => dire("Message effacé."), () => dire("Effacement refusé.", "err"));
});
$("gif").addEventListener("click", () => aller({ ecran: "gif" }));
$("acces").addEventListener("click", () => aller({ ecran: "acces" }));
$("vers").addEventListener("change", () => dessiner());
$("archives").addEventListener("change", (e) => {
  const a = archives[(e.target as HTMLSelectElement).value];
  if (!a) return;
  $<HTMLTextAreaElement>("msg").value = a.text;
  $<HTMLInputElement>("alerte").checked = !!a.raid;
});

// ---------- Dessin ----------

let montre: { cle: string; bloc: Bloc } | null = null;
let pret = false;
function dessiner() {
  if (!pret) return;
  const cle = vue.ecran === "prep" ? `prep:${vue.type}` : vue.ecran;
  if (montre?.cle === cle) montre.bloc.maj();
  else {
    montre?.bloc.stop();
    const v = vue;
    const bloc = v.ecran === "prep" ? preparer(v.type) : v.ecran === "gif" ? choisirGif() : v.ecran === "acces" ? pageAcces() : accueil();
    montre = { cle, bloc };
    $("gauche").replaceChildren(bloc.el);
  }
  majGroupe();
}
function pageAcces(): Bloc {
  const b = blocAcces(() => ({ acces, modes, autres: gens().filter((a) => a.id !== moi) }), dire);
  b.el.prepend(retour());
  return b;
}

// ---------- Données ----------

const attendus = new Set(["actors", "modes", "overlays", "parties", "rooms", "outils"]);
function recu(quoi: string) {
  attendus.delete(quoi);
  if (attendus.size) return;
  if (!pret) {
    pret = true;
    // Les débuts d'activités finies ne servent plus.
    const vivantes = new Set(enCours(d).map((a) => a.cle));
    for (const k of Object.keys(debuts)) if (!vivantes.has(k)) delete debuts[k];
  }
  dessiner();
}
watchActors((v) => {
  d = { ...d, actors: v };
  for (const { id } of membres(d)) {
    if (actifs.has(id)) continue;
    const x: { active: (o: ToolId) => boolean; stop: () => void } = { active: () => true, stop: () => {} };
    actifs.set(id, x);
    x.stop = watchActorTools(id, (active) => ((x.active = active), dessiner()));
  }
  recu("actors");
});
watchModes((v) => ((modes = v), recu("modes")));
watchParties((v) => ((d = { ...d, parties: v }), recu("parties")));
watchRooms((v) => ((d = { ...d, rooms: v }), recu("rooms")));
onValue(ref(db, "relog/overlay"), (s) => ((d = { ...d, overlays: s.val() ?? {} }), recu("overlays")));
watchMyTools(membre, (t) => ((outils = t), recu("outils")));
watchAccess((a) => ((acces = a), dessiner()));
onValue(ref(db, "terminal/live"), (s) => ((affiches = s.val() ?? {}), dessiner()));
watchArchives((a) => {
  archives = a;
  const l = Object.values(a).filter((x) => x?.id && x.text);
  $("archives").hidden = !l.length;
  $("archives").replaceChildren(Object.assign(el("option", "", "Reprendre un message enregistré"), { value: "" }), ...l.map((x) => Object.assign(el("option", "", x.label || x.id), { value: x.id })));
});
setInterval(() => montre?.cle === "accueil" && dessiner(), 30_000);
