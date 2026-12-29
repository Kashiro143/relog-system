import "../theme.css";
import { bouton, el } from "../app/dom";
import { ObsLien, TEXTE_OBS, type Reglages } from "../app/obsLien";
import { dansProgramme } from "../app/programme";
import { siteUrl } from "../app/siteUrl";
import { appUrl } from "../appUrl";
import { requireMember, blockPage } from "../auth";
import { deskUrl } from "../desk/obsDesk";
import { barreUrl } from "../barre/visages";
import { loadMyVisages } from "../barre/visagesData";
import { ObsClient } from "../obs/obsClient";
import { PART_INFO, STARTING_SCENE, WATCH_SCENE, aFaire, applyPlan, defaultPlan, ensureStartingScene, readState, sceneThumbnail, type ObsState, type Part, type Plan, type SceneState } from "../obs/installer";
import { appliquerPropre, lirePropre, resteAFaire, type Reste } from "../obs/propre";
import { watchActors } from "../registry";
import { obsItems, type ObsItem, type ObsItemId, type ToolId } from "../tools";
import { watchMyTools } from "../toolsLive";

// Installer dans OBS : on coche ses scènes, le K-OS s'y ajoute. Dans le programme, la
// liaison est celle des Réglages ; sur le site, on la saisit ici.

const member = await requireMember();
const me = member.actorId;
if (!me) {
  blockPage("Pas encore membre", "Ton compte n'est lié à aucun membre Re:log : demande une invitation à Kashiro.");
  throw new Error("no actor");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const PORT_KEY = "kos.obs.port";
const programme = dansProgramme();

let state: ObsState | null = null;
let plan: Plan = {};
let showNested = false;

// ---------- Ce qui sert ----------
// Calculé d'après les outils allumés : seulement ce qui sert est proposé.

const u = encodeURIComponent(me);
const ITEM_INFO: Record<ObsItemId, { label: string; url: string }> = {
  overlay: { label: "Overlay", url: `${siteUrl("overlay.html")}?u=${u}&module=0` },
  module: { label: "Module", url: `${siteUrl("module.html")}?u=${u}` },
  bureau: { label: "Bureau", url: deskUrl(me) },
  startingsoon: { label: "Starting soon", url: `${siteUrl("soon-ecran.html")}?u=${u}` },
  barre: { label: "Barre", url: barreUrl(siteUrl("barre.html"), me, null) },
};
const COCKPIT_URL = siteUrl("cockpit.html");

function copier(nom: string, url: string) {
  const b = bouton("Copier l'adresse", "btn-sm", async () => {
    try {
      await navigator.clipboard.writeText(url);
      b.textContent = "Copiée ✓";
    } catch {
      b.textContent = "Copie impossible";
    }
    setTimeout(() => (b.textContent = "Copier l'adresse"), 1500);
  });
  b.setAttribute("aria-label", `Copier l'adresse : ${nom}`);
  return b;
}
function lien(texte: string, href: string) {
  const a = el("a", "btn btn-sm", texte);
  a.href = href;
  return a;
}
const ligne = (nom: string, aide: Node, ...actions: Node[]) => el("div", "rg-ligne", "", el("div", "rg-texte", "", el("h3", "", nom), aide), el("div", "btn-row", "", ...actions));

const ouvrirCockpit = lien("Ouvrir", COCKPIT_URL);
ouvrirCockpit.target = "_blank";
ouvrirCockpit.rel = "noopener";
$("docks").append(copier("Cockpit", COCKPIT_URL), ouvrirCockpit);
// Le programme remplace le Cockpit : les deux ensemble se gêneraient.
$("step-docks").hidden = programme;

let items: ObsItem[] = [];
let toolsActive: ((id: ToolId) => boolean) | null = null;
let hasModule: boolean | null = null;
const wanted = (id: ObsItemId) => !!items.find((i) => i.id === id)?.wanted;
/** Outils et module connus : avant, le plan proposé serait faux. */
let pret = () => {};
const outilsConnus = new Promise<void>((r) => (pret = r));

function renderSummary() {
  if (!toolsActive || hasModule === null) return;
  items = obsItems(toolsActive, hasModule);
  pret();
  const aPart: Node[] = [];
  if (wanted("barre")) aPart.push(ligne("Barre", el("p", "rg-aide", "Une source navigateur à mettre tout en haut de tes scènes. Les adresses sont dans sa page, onglet « Dans OBS »."), lien("Ouvrir Barre", appUrl("barre-dock.html"))));
  // La scène Bureau a besoin du jeu et de la cam : elle se crée depuis la page Bureau.
  if (wanted("bureau") && !programme) aPart.push(ligne("Bureau", el("p", "rg-aide", "Sa scène demande ton jeu et ta caméra : elle se crée depuis sa page."), lien("Ouvrir Bureau", appUrl("bureau.html"))));
  $("a-part").replaceChildren(...aPart);
  $("part-main").hidden = !aPart.length;
  $("manual").replaceChildren(...items.filter((i) => i.wanted).map((i) => ligne(ITEM_INFO[i.id].label, el("code", "", ITEM_INFO[i.id].url.replace(/#k=.*/, "#k=••••")), copier(ITEM_INFO[i.id].label, ITEM_INFO[i.id].url))));
  if (state) renderScenes();
}
loadMyVisages(me).then((key) => {
  ITEM_INFO.barre.url = barreUrl(siteUrl("barre.html"), me, key);
  renderSummary();
}, () => {});
watchMyTools(member, (t) => {
  toolsActive = t.active;
  renderSummary();
});
watchActors((actors) => {
  const mode = actors[me]?.currentMode;
  // Dans le programme, la Régie lance PokeMMO à tout moment : sa source est toujours proposée.
  hasModule = programme || (!!mode && mode !== "idle");
  renderSummary();
});

// ---------- Liaison ----------

const obs = new ObsClient();
const portInput = $<HTMLInputElement>("obs-port");
const passInput = $<HTMLInputElement>("obs-pass");
const connBtn = $<HTMLButtonElement>("obs-connect");

function etatObs(ton: "ok" | "bad" | "", texte: string) {
  $("obs-etat").dataset.ton = ton;
  $("obs-etat").textContent = texte;
}
function feedback(kind: "ok" | "err" | "", text: string) {
  const f = $("apply-feedback");
  f.className = `feedback ${kind}`.trim();
  f.textContent = text;
}
/** Ce que la page montre, selon que OBS est relié ou non. */
function montrerLiaison(relie: boolean) {
  $("conn-form").hidden = $("aide-obs").hidden = programme || relie;
  $("obs-couper").hidden = programme || !relie;
  $("obs-reglages").hidden = !programme || relie;
  $("obs-refresh").hidden = !relie;
  if (relie) return;
  $("step-scenes").hidden = $("propre").hidden = true;
  state = null;
}
montrerLiaison(false);

if (programme) {
  etatObs("", "Liaison en cours…");
  const lienObs = new ObsLien(obs, () => (window.top as Window & { kosObs?: () => Promise<Reglages | null> }).kosObs?.() ?? Promise.resolve(null));
  void outilsConnus.then(async () => {
    // Le premier essai dit l'état ; ensuite la liaison se refait seule.
    await lienObs.essayer();
    lienObs.onEtat((e) => {
      montrerLiaison(e === "ok");
      etatObs(e === "ok" ? "ok" : e === "ferme" ? "" : "bad", e === "ok" ? "Relié" : e === "ferme" ? "OBS est fermé : ouvre-le, la page se remplira toute seule" : TEXTE_OBS[e]);
      if (e === "ok") void refresh();
    });
    lienObs.demarrer();
  });
} else {
  etatObs("", "Pas encore relié");
  try {
    portInput.value = localStorage.getItem(PORT_KEY) || "4455";
  } catch {}
  $("conn-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const port = Number(portInput.value);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return etatObs("bad", "Port invalide (par défaut : 4455).");
    connBtn.disabled = true;
    etatObs("", "Liaison en cours…");
    try {
      await obs.connect(port, passInput.value);
      try {
        localStorage.setItem(PORT_KEY, String(port));
      } catch {}
      passInput.value = "";
      montrerLiaison(true);
      etatObs("ok", "Relié");
      await outilsConnus;
      await refresh();
    } catch (err) {
      etatObs("bad", (err as Error).message);
    } finally {
      connBtn.disabled = false;
    }
  });
  $("obs-couper").addEventListener("click", () => {
    obs.close();
    montrerLiaison(false);
    etatObs("", "Pas encore relié");
  });
  obs.onClose = () => {
    montrerLiaison(false);
    etatObs("bad", "Liaison perdue (OBS fermé ?). Relie-le à nouveau.");
  };
}

// ---------- Scènes ----------

/** Cases proposées pour chaque scène : Overlay si un outil a une couche, Module si un module est choisi. */
const shownParts = (): Part[] => (["relog", "module"] as Part[]).filter((p) => wanted(p === "relog" ? "overlay" : "module"));

async function refresh() {
  try {
    state = await readState(obs, me!);
  } catch (err) {
    // Liaison coupée pendant la lecture : son état est déjà affiché.
    if (obs.connected) etatObs("bad", `Lecture d'OBS impossible : ${(err as Error).message}`);
    return;
  }
  plan = defaultPlan(state);
  // Élément non voulu (aucun module choisi, aucun outil à couche) : on ne propose pas
  // de l'ajouter, et on ne retire pas ce qui est déjà là.
  if (!wanted("module")) for (const sc of state.scenes) plan[sc.name].module = !!sc.items.module;
  if (!wanted("overlay")) for (const sc of state.scenes) plan[sc.name].relog = !!sc.items.relog;
  // Tant que l'ancien rangement est là, une seule chose à faire à la fois.
  const reste = programme ? await lirePropre(obs, me!).then(resteAFaire).catch(() => null) : null;
  montrerPropre(reste);
  $("step-scenes").hidden = !!reste;
  $("watch-scene-opt").hidden = state.scenes.some((s) => s.name === WATCH_SCENE);
  // Une scène « watch… » existe déjà (faite à la main) : on ne propose pas d'en créer une 2ᵉ par défaut.
  $<HTMLInputElement>("make-watch").checked = !state.scenes.some((s) => /watch/i.test(s.name));
  renderScenes();
}

// ---------- Remettre au propre ----------

type Copier = (collection: string, moment: string) => Promise<{ fichier: string; enregistree: number }>;
const copierScenes = () => (window.top as Window & { kosObsCopie?: Copier }).kosObsCopie;

function direPropre(kind: "ok" | "err" | "", texte: string) {
  $("propre-dit").className = `feedback ${kind}`.trim();
  $("propre-dit").textContent = texte;
}
function montrerPropre(r: Reste | null) {
  $("propre").hidden = !r;
  if (!r) return;
  const scenes = [...new Set([...r.retraits, ...r.ajouts].map((x) => x.scene))];
  $("propre-liste").replaceChildren(
    ...scenes.map((scene) => {
      const plus = r.ajouts.filter((x) => x.scene === scene).map((x) => el("li", "plus", `Ajouter ${x.nom}, ${x.sous ? `sous ${x.sous}` : "tout en haut"}`));
      const moins = r.retraits.filter((x) => x.scene === scene).map((x) => el("li", "moins", `Retirer ${x.source}${x.visible ? "" : " (cachée)"}`));
      return el("div", "rg-ligne", "", el("div", "rg-texte", "", el("h3", "", scene), el("ul", "propre", "", ...plus, ...moins)));
    }),
  );
  const n = (x: number, mot: string) => `${x} ${mot}${x > 1 ? "s" : ""}`;
  $("propre-resume").textContent = `${n(r.ajouts.length, "ajout")}, ${n(r.retraits.length, "retrait")}. Rien ne change dans OBS avant ce bouton.`;
}
const deux = (x: number) => String(x).padStart(2, "0");
$("propre-go").addEventListener("click", async () => {
  const bouton = $<HTMLButtonElement>("propre-go");
  bouton.disabled = true;
  let copie = "";
  try {
    if (window.top!.document.body.classList.contains("est-coupe")) throw new Error("tout est coupé : appuie d'abord sur Reprendre");
    for (const [type, quoi] of [["GetStreamStatus", "ton stream est en cours"], ["GetRecordStatus", "un enregistrement est en cours"]] as const)
      if ((await obs.request(type)).outputActive) throw new Error(`${quoi} : attends qu'il soit fini`);
    const copier = copierScenes();
    if (!copier) throw new Error("ouvre cette page dans le programme K-OS, il est seul à pouvoir copier tes scènes");
    direPropre("", "Copie de tes scènes…");
    const { currentSceneCollectionName } = await obs.request("GetSceneCollectionList");
    const d = new Date();
    const c = await copier(currentSceneCollectionName, `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())} ${deux(d.getHours())}h${deux(d.getMinutes())}m${deux(d.getSeconds())}`).catch((e) => {
      throw new Error(`copie impossible (${(typeof e === "string" ? e : (e as Error).message).replace(/\.$/, "")})`);
    });
    copie = ` Copie de tes scènes, telles qu'OBS les avait enregistrées le ${new Date(c.enregistree).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} : ${c.fichier}`;
    const r = await appliquerPropre(obs, me!, (t) => direPropre("", t));
    await refresh();
    direPropre("ok", `C'est rangé : ${r.ajouts} ajouts, ${r.retraits} retraits.${copie}`);
  } catch (err) {
    if (obs.connected) await refresh();
    direPropre("err", `Pas terminé : ${(err as Error).message}.${copie || " Rien n'a changé dans OBS."}`);
  } finally {
    bouton.disabled = false;
  }
});

// Miniatures des scènes (capture OBS), gardées entre deux rendus.
const thumbs = new Map<string, string>();
let thumbRun = 0;

async function loadThumbs(names: string[]) {
  const run = ++thumbRun;
  for (const name of names) {
    if (run !== thumbRun || !obs.connected) return;
    if (!thumbs.has(name)) {
      const url = await sceneThumbnail(obs, name);
      if (!url) continue;
      thumbs.set(name, url);
    }
    document.querySelectorAll<HTMLImageElement>(`.vignette img[data-scene="${CSS.escape(name)}"]`).forEach((img) => {
      img.src = thumbs.get(name)!;
    });
  }
}

function sceneRow(s: SceneState): HTMLElement {
  const img = el("img");
  img.alt = "";
  img.dataset.scene = s.name;
  if (thumbs.has(s.name)) img.src = thumbs.get(s.name)!;
  const nom = el("h3", "", s.name);
  nom.title = s.name;
  const etat = el("p", "rg-etat");
  const row = el("div", "rg-ligne scene", "", el("div", "vignette", "", img), el("div", "rg-texte", "", nom, etat));
  const dire = () => {
    const dits: string[] = [];
    let change = false;
    for (const part of ["relog", "module"] as Part[]) {
      const veut = !!plan[s.name]?.[part], a = !!s.items[part];
      if (veut !== a) change = true;
      if (veut || a) dits.push(`${PART_INFO[part].label} ${veut === a ? "en place" : veut ? "à ajouter" : "à retirer"}`);
    }
    row.classList.toggle("change", change);
    etat.textContent = dits.join(", ") || "Sans K-OS";
  };
  const cases = shownParts().map((part) => {
    const c = el("input");
    c.type = "checkbox";
    c.checked = plan[s.name][part];
    c.setAttribute("aria-label", `${PART_INFO[part].label} dans ${s.name}`);
    c.addEventListener("change", () => {
      plan[s.name][part] = c.checked;
      dire();
      summarize();
    });
    const l = el("label", "check", "", c, PART_INFO[part].label);
    l.title = PART_INFO[part].hint;
    return l;
  });
  row.append(el("div", "cases", "", ...cases));
  dire();
  return row;
}

function renderScenes() {
  if (!state) return;
  const main = state.scenes.filter((s) => s.kind === "main");
  const nested = state.scenes.filter((s) => s.kind === "nested");
  // Une sous-scène déjà équipée reste visible pour qu'on la voie.
  const touched = (s: SceneState) => !!s.items.relog || !!s.items.module || !!plan[s.name]?.relog || !!plan[s.name]?.module;
  const shown = [...main, ...nested.filter((s) => showNested || touched(s))];
  $("scene-grid").replaceChildren(...shown.map(sceneRow));
  const hiddenNested = nested.filter((s) => !showNested && !touched(s)).length;
  $("nested-pied").hidden = !nested.length || (!showNested && !hiddenNested);
  $("nested-toggle").textContent = showNested ? "Masquer les scènes imbriquées" : `Voir ${hiddenNested} scène${hiddenNested > 1 ? "s" : ""} utilisée${hiddenNested > 1 ? "s" : ""} dans une autre`;
  const overlay = wanted("overlay");
  $("aide-relog").hidden = $("all-relog").hidden = $("none-relog").hidden = !overlay;
  $("aide-module").hidden = !wanted("module");
  $("starting-ligne").hidden = !wanted("startingsoon");
  $("starting-etat").textContent = state.attente || state.scenes.some((s) => s.name === STARTING_SCENE) ? "Sa scène est déjà dans OBS" : "Son écran d'attente aura sa propre scène";
  $("scenes-plus").hidden = $("starting-ligne").hidden && $("watch-scene-opt").hidden;
  summarize();
  loadThumbs(shown.map((s) => s.name));
}
$("nested-toggle").addEventListener("click", () => {
  showNested = !showNested;
  renderScenes();
});

/** Déjà une scène d'attente à soi : on n'en crée pas une deuxième. */
const veutAttente = () => wanted("startingsoon") && !state?.attente;
const veutWatch = () => !$("watch-scene-opt").hidden && $<HTMLInputElement>("make-watch").checked;

function summarize() {
  if (!state) return;
  const faire = aFaire(state, plan, { watch: veutWatch(), starting: veutAttente() });
  $("plan-summary").textContent = faire.length ? `À faire : ${faire.join(", ")}. Rien ne change dans OBS avant ce bouton.` : "Tout est déjà en place.";
  $<HTMLButtonElement>("obs-apply").disabled = !faire.length;
  // Un nouveau choix : le dernier « C'est fait » n'est plus vrai.
  if (faire.length && $("apply-feedback").classList.contains("ok")) feedback("", "");
}
$("make-watch").addEventListener("change", summarize);

function setAll(part: Part, value: boolean) {
  // « Partout » = les scènes principales, pas les sous-scènes.
  for (const s of state?.scenes ?? []) if (s.kind === "main" || !value) plan[s.name][part] = value;
  renderScenes();
}
$("all-relog").addEventListener("click", () => setAll("relog", true));
$("none-relog").addEventListener("click", () => setAll("relog", false));
$("obs-refresh").addEventListener("click", () => {
  thumbs.clear();
  feedback("", "");
  void refresh();
});

$("obs-apply").addEventListener("click", async () => {
  if (!state) return;
  $<HTMLButtonElement>("obs-apply").disabled = true;
  try {
    const res = await applyPlan(obs, me!, state, structuredClone(plan), {
      createWatchScene: veutWatch(),
      onStep: (t) => feedback("", t),
    });
    if (veutAttente()) {
      feedback("", "Scène Starting soon…");
      if (await ensureStartingScene(obs, ITEM_INFO.startingsoon.url)) res.created.push(STARTING_SCENE);
    }
    const parts = [
      res.created.length && `${res.created.length} scène${res.created.length > 1 ? "s créées" : " créée"} (${res.created.join(", ")})`,
      res.added && `${res.added} ajout${res.added > 1 ? "s" : ""}`,
      res.removed && `${res.removed} retrait${res.removed > 1 ? "s" : ""}`,
      res.updated && `${res.updated} mise${res.updated > 1 ? "s" : ""} à jour`,
    ].filter(Boolean);
    await refresh();
    feedback("ok", parts.length ? `C'est fait : ${parts.join(", ")}.` : "Tout était déjà en place.");
  } catch (err) {
    await refresh();
    feedback("err", `OBS a refusé : ${(err as Error).message}`);
  } finally {
    summarize();
  }
});
