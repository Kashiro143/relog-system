import { appUrl } from "../appUrl";
import { CATALOG, TOOL_GROUPS, type ToolGroup, type ToolId } from "../tools";
import type { MyTools } from "../toolsLive";
import { el } from "./dom";
import { DANS_REGIE, HORS_PROGRAMME } from "./programme";

// Le menu du programme et les pages actuelles, chacune dans un cadre gardé ouvert.
// Même principe que cockpit.ts : les moteurs démarrent seuls, un par un ; les
// autres outils au premier clic, pour rester léger derrière un jeu.

interface Outil {
  id: string;
  page: string;
  href: string;
  icon: string;
  label: string;
  tool: ToolId | null;
  engine: boolean;
  family: ToolGroup;
}
const pageDe = (href: string) => (href.split(/[?#]/)[0].split("/").pop() || "index").replace(/\.html$/, "");

// Protocoles tourne aussi ici : c'est le programme qui lit la voix.
const OUTILS: Outil[] = [
  { id: "regie", page: "regie", href: "regie.html", icon: "📡", label: "Régie", tool: null, engine: false, family: "groupe" },
  ...CATALOG.filter((t) => t.cockpit && !HORS_PROGRAMME.includes(t.id) && !DANS_REGIE.includes(t.id)).map(
    (t): Outil => ({ id: t.id, page: pageDe(t.cockpit!.href), href: t.cockpit!.href, icon: t.icon, label: t.label, tool: t.id, engine: !!t.cockpit!.engine || t.id === "protocoles", family: t.group }),
  ),
  { id: "reactions", page: "reactions", href: "reactions.html", icon: "💬", label: "Réactions du chat", tool: "reactions", engine: false, family: "creer" },
  { id: "visu", page: "visualiseur", href: "visualiseur.html", icon: "▶", label: "Visualiseur", tool: null, engine: false, family: "ecran" },
];
/** Pages sans onglet (Mon compte, Disposition, un salon en grand…), ouvertes depuis un autre écran. */
const AUTRE = "autre";
/** Écrans du programme lui-même, sans cadre. */
const VUES = ["live", "tester", "reglages"];
const LIVE = ["app", "index", "cockpit", "defense", "master"];

const ECART_MS = 1200;

export interface Cadres {
  /** À chaque changement d'outils allumés. */
  appliquer(outils: MyTools): void;
  /** Le programme pilote : les moteurs peuvent tourner. */
  piloter(): void;
  /** Un autre programme a pris la main : tout s'arrête ici. */
  arreter(): void;
  montrer(id: string): void;
  ouvrirPage(href: string): void;
  /** La page d'un outil, si son cadre est ouvert. */
  fenetre(id: string): Window | null;
  /** À chaque changement d'écran. */
  surMontrer(cb: (id: string) => void): void;
  /** Nombre à traiter, sur le tableau de bord. */
  compter(n: number): void;
}

export function creerCadres(nav: HTMLElement, stage: HTMLElement): Cadres {
  const cadres = new Map<string, HTMLIFrameElement>();
  const boutons = new Map<string, HTMLButtonElement>();
  /** Cadres partis sur une autre page que la leur : un clic sur l'onglet y ramène. */
  const ailleurs = new Set<string>();
  let outils: MyTools | null = null;
  let pilote = false;
  let actuel = "live";
  /** D'où la page sans onglet a été ouverte : son bouton y ramène. */
  let origine = "reglages";
  let prevenir: (id: string) => void = () => {};
  let minuterie: ReturnType<typeof setTimeout> | undefined;

  const allume = (o: Outil) => !o.tool || !!outils?.active(o.tool);

  function onglet(id: string, icon: string, label: string) {
    const b = el("button", "ap-tab");
    b.type = "button";
    b.title = label;
    const i = el("span", "i", icon);
    i.setAttribute("aria-hidden", "true");
    b.append(i, el("span", "t", label));
    b.addEventListener("click", () => {
      if (actuel === id && ailleurs.delete(id)) cadres.get(id)!.src = adresse(OUTILS.find((o) => o.id === id)!.href);
      montrer(id);
    });
    boutons.set(id, b);
    return b;
  }
  const compte = el("span", "n");
  compte.hidden = true;
  const live = onglet("live", "●", "Tableau de bord");
  live.append(compte);
  // Tableau de bord et Réglages restent en vue quand la liste des outils défile.
  const defile = el("div", "ap-defile");
  nav.append(live, onglet("tester", "▶", "Tester"), defile);
  const familles = TOOL_GROUPS.map((g) => {
    const titre = g.id === "live" ? "Pendant le live" : g.id === "groupe" ? "Re:Log" : g.label;
    const box = el("div", "ap-fam", "", el("span", "ap-fam-t", titre));
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", titre);
    const siens = OUTILS.filter((o) => o.family === g.id);
    for (const o of siens) {
      const b = onglet(o.id, o.icon, o.label);
      b.hidden = true;
      box.append(b);
    }
    defile.append(box);
    return { box, siens };
  });
  nav.append(onglet("reglages", "⚙", "Réglages"));
  // Une page sans onglet : ce bouton en fait sortir.
  const retour = el("button", "ap-retour");
  retour.type = "button";
  retour.hidden = true;
  retour.addEventListener("click", () => {
    const o = origine;
    montrer(o);
    boutons.get(o)?.focus();
  });
  stage.append(retour);

  /** ?cockpit : la page cache sa barre et confie ses liens au programme. */
  function adresse(href: string) {
    const url = new URL(appUrl(href));
    url.searchParams.set("cockpit", "1");
    return url.pathname + url.search + url.hash;
  }

  function cadre(id: string, titre: string, href: string) {
    let f = cadres.get(id);
    if (!f) {
      f = el("iframe");
      f.title = titre;
      f.classList.toggle("ap-page", id === AUTRE);
      f.src = adresse(href);
      f.allow = "clipboard-write; fullscreen; autoplay";
      // Même raison que dans app.css : pas d'animation qui tourne en continu derrière le jeu.
      f.addEventListener("load", () => {
        const doc = cadres.get(id)?.contentDocument;
        const s = doc?.createElement("style");
        if (!doc || !s) return;
        s.textContent = "body::after { display: none !important; }";
        doc.head.append(s);
      });
      stage.append(f);
      cadres.set(id, f);
    }
    return f;
  }

  function montrer(id: string) {
    const o = OUTILS.find((x) => x.id === id);
    if (o && !(pilote && allume(o))) id = "live";
    else if (o) cadre(o.id, o.label, o.href);
    if (id === AUTRE && !cadres.has(AUTRE)) id = "reglages";
    actuel = id;
    retour.hidden = id !== AUTRE;
    for (const v of VUES) {
      const vue = document.getElementById(`view-${v}`)!;
      vue.classList.toggle("on", v === id);
      vue.inert = v !== id;
    }
    for (const [k, f] of cadres) {
      f.classList.toggle("on", k === id);
      // Un cadre caché ne prend pas le clavier.
      f.tabIndex = k === id ? 0 : -1;
    }
    const allumeId = id === AUTRE ? origine : id;
    for (const [k, b] of boutons) {
      if (k === allumeId) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    }
    prevenir(actuel);
  }

  function retirer(id: string) {
    cadres.get(id)?.remove();
    cadres.delete(id);
    ailleurs.delete(id);
  }

  function moteurs() {
    clearTimeout(minuterie);
    if (!pilote) return;
    const o = OUTILS.find((x) => x.engine && allume(x) && !cadres.has(x.id));
    if (!o) return;
    cadre(o.id, o.label, o.href).tabIndex = -1;
    minuterie = setTimeout(moteurs, ECART_MS);
  }

  function ouvrirPage(href: string) {
    const url = new URL(href, location.href);
    if (url.origin !== location.origin) return;
    const page = pageDe(url.pathname);
    if (page === "app" && url.hash === "#reglages") return montrer("reglages");
    // L'ancien tableau de bord du site : ses parties sont ici dans la Régie et les Réactions du chat.
    if (page === "master" && url.hash) return ouvrirPage(appUrl(url.hash === "#rx-panel" ? "reactions.html" : "regie.html"));
    if (LIVE.includes(page) && !href.includes("index")) return montrer("live");
    const o = OUTILS.find((x) => x.page === page && allume(x));
    if (o && pilote) {
      const deja = cadres.has(o.id);
      const f = cadre(o.id, o.label, o.href);
      // Un lien avec un réglage précis (?…) change la page du cadre ; sinon elle reste telle quelle.
      const veut = adresse(url.pathname.slice(import.meta.env.BASE_URL.length) + url.search + url.hash);
      if ((url.search || url.hash) && !(deja && f.src.endsWith(veut))) {
        f.src = veut;
        ailleurs.add(o.id);
      }
      return montrer(o.id);
    }
    if (actuel !== AUTRE) origine = actuel === "regie" ? "regie" : "reglages";
    retour.textContent = origine === "regie" ? "‹ Retour à la Régie" : "‹ Retour aux réglages";
    retirer(AUTRE);
    cadre(AUTRE, "Autre page", url.pathname.slice(import.meta.env.BASE_URL.length) + url.search + url.hash);
    montrer(AUTRE);
  }

  montrer("live");

  // Lien cliqué dans une page : elle demande au programme de l'ouvrir.
  addEventListener("message", (e) => {
    if (e.origin !== location.origin) return;
    const d = e.data as { kos?: string; href?: string } | null;
    if (d?.kos === "cockpit-open" && typeof d.href === "string") ouvrirPage(d.href === import.meta.env.BASE_URL ? "app.html" : d.href);
  });

  return {
    appliquer(t) {
      outils = t;
      for (const { box, siens } of familles) {
        for (const o of siens) boutons.get(o.id)!.hidden = !allume(o);
        box.hidden = !siens.some(allume);
      }
      // Outil éteint : son cadre est retiré, ce qui arrête aussi ce qu'il faisait tourner.
      for (const o of OUTILS) if (!allume(o)) retirer(o.id);
      if (!VUES.includes(actuel) && !cadres.has(actuel)) montrer("live");
      moteurs();
    },
    piloter() {
      pilote = true;
      moteurs();
    },
    arreter() {
      pilote = false;
      clearTimeout(minuterie);
      for (const id of [...cadres.keys()]) retirer(id);
      montrer("live");
    },
    montrer,
    ouvrirPage,
    fenetre: (id) => cadres.get(id)?.contentWindow ?? null,
    surMontrer: (cb) => void (prevenir = cb),
    compter(n) {
      compte.hidden = !n;
      compte.textContent = n ? String(n) : "";
    },
  };
}
