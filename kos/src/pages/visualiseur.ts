import Sortable from "sortablejs";
import { blockPage, requireMember } from "../auth";
import { serverNow } from "../relog/serverTime";
import { piloterVisu, reglerVisu, retirerVisu, watchVisu } from "../visu/data";
import { garderCourante, garderListe, garderReglages, lireCourante, lireListe, lireReglages, suivreLocal } from "../visu/local";
import { TAILLES, ajouter, deplacer, genreDe, position, retirer, voisine, type Cadre, type EtatVisu, type Reglages } from "../visu/model";
import type { KosVisu } from "../visu/tenir";
import { mountVisuDisplay } from "../visu/visuDisplay";

// Le Visualiseur : montrer sur le stream une vidéo ou une image du PC.

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const kosVisu = (window.top as (Window & { kosVisu?: KosVisu }) | null)?.kosVisu;
if (!kosVisu) {
  $("vz").replaceChildren(Object.assign(document.createElement("p"), { className: "vz-hors", textContent: "Le Visualiseur marche seulement dans le programme K-OS." }));
  throw new Error("hors programme");
}
const membre = await requireMember();
if (!membre.actorId) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}
const moi: string = membre.actorId;

const NOMS_TAILLES: Record<number, string> = { 640: "S", 960: "M", 1280: "L", 1600: "XL", 1920: "Plein écran" };
const CASES = ["en haut à gauche", "en haut", "en haut à droite", "à gauche", "au centre", "à droite", "en bas à gauche", "en bas", "en bas à droite"];

const temps = (sec: number) => {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0)), m = Math.floor(s / 60), r = String(s % 60).padStart(2, "0");
  return `${m}:${r}`;
};

let etat: EtatVisu | null = null;
let reglages = lireReglages();

// ---------- Ligne d'état ----------

const etatLigne = $("etat");
function dire(texte: string, genre: "ok" | "err" = "ok") {
  etatLigne.textContent = texte;
  etatLigne.classList.toggle("err", genre === "err");
}
const essayer = (p: Promise<unknown>) => p.catch((e) => dire(`Pas fait : ${(e as Error).message}`, "err"));

// ---------- Aperçu ----------

const ecouter = $<HTMLInputElement>("ecouter");
const apercu = mountVisuDisplay($("couche"), moi, { actif() {}, ecouter: () => ecouter.checked });
ecouter.addEventListener("change", () => apercu.maj());
const videoApercu = () => {
  const m = apercu.media();
  return m instanceof HTMLVideoElement ? m : null;
};

// ---------- Commandes ----------

const lecture = $<HTMLButtonElement>("lecture");
const avance = $<HTMLInputElement>("avance");
const minutage = $("minutage");
const volume = $<HTMLInputElement>("volume");
const volumeO = $("volume-o");
let glisse = false;

const ou = () => (etat ? position(etat, serverNow()) : 0);
const duree = () => {
  const d = videoApercu()?.duration;
  return d !== undefined && Number.isFinite(d) ? d : NaN;
};
function aller(state: EtatVisu["state"], s: number) {
  const d = duree();
  const p = Math.max(0, Number.isFinite(d) ? Math.min(s, Math.max(0, d - 0.5)) : s);
  void essayer(piloterVisu(moi, state, p));
}
lecture.addEventListener("click", () => etat && aller(etat.state === "playing" ? "paused" : "playing", ou()));
$("moins").addEventListener("click", () => etat && aller(etat.state, ou() - 10));
$("plus").addEventListener("click", () => etat && aller(etat.state, ou() + 10));
avance.addEventListener("input", () => {
  glisse = true;
  minutage.textContent = `${temps(Number(avance.value))} / ${temps(duree())}`;
});
avance.addEventListener("change", () => {
  glisse = false;
  if (etat) aller(etat.state, Number(avance.value));
});
$("retirer").addEventListener("click", () => {
  garderCourante(null);
  void essayer(retirerVisu(moi));
});

function majMinutage() {
  if (!etat || etat.genre !== "video") return;
  const d = duree();
  if (!glisse) {
    avance.max = String(Number.isFinite(d) ? d : 0);
    avance.value = String(ou());
    minutage.textContent = `${temps(ou())} / ${temps(d)}`;
  }
}
setInterval(majMinutage, 500);

// ---------- Réglages : cadre, taille, place ----------

function regler(patch: Partial<Reglages>) {
  reglages = { ...reglages, ...patch };
  garderReglages(reglages);
  peindreReglages();
  if (etat) void essayer(reglerVisu(moi, patch));
}
function choix<T>(box: HTMLElement, liste: [T, string, string?][], clic: (v: T) => void) {
  const bs = liste.map(([v, texte, aide]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = texte;
    if (aide) b.setAttribute("aria-label", aide);
    b.addEventListener("click", () => clic(v));
    box.appendChild(b);
    return [v, b] as const;
  });
  return (v: T) => bs.forEach(([x, b]) => b.setAttribute("aria-pressed", String(x === v)));
}
const poserCadre = choix<Cadre>($("cadre"), [["fenetre", "Fenêtre"], ["coins", "Coins"]], (cadre) => regler({ cadre }));
const poserTaille = choix<number>($("taille"), TAILLES.map((w) => [w, NOMS_TAILLES[w]]), (width) => regler({ width }));
const poserPlace = choix<number>($("place"), CASES.map((aide, i) => [i, "", aide]), (cell) => regler({ cell }));
volume.addEventListener("input", () => (volumeO.textContent = `${volume.value} %`));
volume.addEventListener("change", () => regler({ volume: Number(volume.value) }));

function peindreReglages() {
  poserCadre(reglages.cadre);
  poserTaille(reglages.width);
  poserPlace(reglages.cell);
  $("place-rang").hidden = reglages.width >= 1920;
  volume.value = String(reglages.volume);
  volumeO.textContent = `${reglages.volume} %`;
}

// ---------- La liste ----------

const listeEl = $<HTMLOListElement>("liste");
const enchainer = $<HTMLInputElement>("enchainer");

function peindreListe() {
  const l = lireListe();
  const courante = etat ? lireCourante() : null;
  enchainer.checked = l.enchainer;
  $("vide").hidden = l.lignes.length > 0;
  listeEl.replaceChildren(
    ...l.lignes.map((ligne, i) => {
      const li = document.createElement("li");
      li.className = "vz-ligne";
      li.classList.toggle("courante", i === courante);
      li.classList.toggle("absent", !!ligne.absent);
      const n = Object.assign(document.createElement("span"), { className: "vz-n", textContent: String(i + 1) });
      const nom = Object.assign(document.createElement("span"), { className: "vz-nom", textContent: ligne.nom, title: ligne.nom });
      nom.appendChild(Object.assign(document.createElement("small"), { textContent: ligne.absent ? "fichier introuvable" : ligne.genre === "video" ? "vidéo" : "image" }));
      const montrer = Object.assign(document.createElement("button"), { type: "button", textContent: i === courante ? "À l'écran" : "Montrer" });
      montrer.disabled = i === courante;
      montrer.addEventListener("click", () => void montrerLigne(i));
      const enlever = Object.assign(document.createElement("button"), { type: "button", textContent: "×" });
      enlever.setAttribute("aria-label", `Enlever ${ligne.nom} de la liste`);
      enlever.addEventListener("click", () => enleverLigne(i));
      const actions = document.createElement("span");
      actions.append(montrer, " ", enlever);
      li.append(n, nom, actions);
      return li;
    }),
  );
  peindreBoutons();
}

function peindreBoutons() {
  const l = lireListe();
  const courante = etat ? lireCourante() : null;
  $<HTMLButtonElement>("prec").disabled = courante === null || voisine(l, courante, -1) === null;
  $<HTMLButtonElement>("suiv").disabled = voisine(l, courante ?? -1, 1) === null;
}

/** Garde la ligne affichée à jour quand la liste bouge. */
function decaler(apres: (i: number) => number | null) {
  const c = lireCourante();
  if (c !== null) garderCourante(apres(c));
}

function enleverLigne(i: number) {
  garderListe(retirer(lireListe(), i));
  decaler((c) => (c === i ? null : c > i ? c - 1 : c));
  peindreListe();
}

async function montrerLigne(i: number) {
  dire("");
  const err = await kosVisu!.montrer(i);
  if (err) dire(`${lireListe().lignes[i]?.nom ?? "Fichier"} : ${err}`, "err");
  peindreListe();
}

function ajouterChemins(chemins: string[]) {
  if (!chemins.length) return;
  const refuses = chemins.filter((c) => !genreDe(c));
  garderListe(ajouter(lireListe(), chemins));
  peindreListe();
  if (refuses.length) dire(`${refuses.length === 1 ? "Un fichier ignoré" : `${refuses.length} fichiers ignorés`} : seulement mp4, webm, png, jpg, gif, webp.`, "err");
  else dire("");
}

enchainer.addEventListener("change", () => garderListe({ ...lireListe(), enchainer: enchainer.checked }));
$("prec").addEventListener("click", () => {
  const c = lireCourante();
  const i = c === null ? null : voisine(lireListe(), c, -1);
  if (i !== null) void montrerLigne(i);
});
$("suiv").addEventListener("click", () => {
  const i = voisine(lireListe(), (etat ? lireCourante() : null) ?? -1, 1);
  if (i !== null) void montrerLigne(i);
});
$("ajouter").addEventListener("click", async () => ajouterChemins(await kosVisu!.choisir()));
$("volee").addEventListener("click", async () => {
  const [chemin] = await kosVisu!.choisir();
  if (!chemin) return;
  dire("");
  const err = await kosVisu!.montrer(null, chemin);
  if (err) dire(err, "err");
  peindreListe();
});

// Le programme reçoit lui-même les fichiers glissés : le tri de la liste se fait sans le glisser du navigateur.
Sortable.create(listeEl, {
  animation: 120,
  forceFallback: true,
  filter: "button",
  preventOnFilter: false,
  onEnd(e) {
    const de = e.oldIndex, vers = e.newIndex;
    if (de === undefined || vers === undefined || de === vers) return;
    garderListe(deplacer(lireListe(), de, vers));
    decaler((c) => (c === de ? vers : de < c && c <= vers ? c - 1 : vers <= c && c < de ? c + 1 : c));
    peindreListe();
  },
});
const offDepot = kosVisu.surDepot(ajouterChemins);
addEventListener("pagehide", () => offDepot());

// ---------- Ce qui est à l'écran ----------

function peindreEtat() {
  $("commandes").hidden = !etat;
  $("rien").hidden = !!etat;
  const video = etat?.genre === "video";
  $("lecture-rang").hidden = !video;
  $("son-rang").hidden = !video;
  if (etat) lecture.textContent = etat.state === "playing" ? "Pause" : "Lecture";
  majMinutage();
  peindreListe();
}

watchVisu(moi, (e) => {
  etat = e;
  peindreEtat();
});
suivreLocal(() => {
  reglages = lireReglages();
  peindreReglages();
  peindreListe();
});
peindreReglages();
peindreEtat();
