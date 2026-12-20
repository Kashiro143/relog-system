import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { requireMember } from "../auth";
import { appUrl } from "../appUrl";
import { watchInbox } from "../directives/data";
import { CATALOG, TOOL_GROUPS, toolById, type ToolDef, type ToolGroup, type ToolId } from "../tools";
import { watchMyTools, type MyTools } from "../toolsLive";

// Cockpit : un seul dock OBS avec les familles du menu, et les onglets de la
// famille ouverte juste dessous. Chaque outil est chargé dans un
// cadre qui reste ouvert quand on change d'onglet, pour que la lecture du chat
// (K-NET), le virus automatique (Bureau) et les missions (Console) continuent
// de tourner. Ces trois-là démarrent même si on n'ouvre jamais leur onglet.
// Protocoles reste dans Edge (voix) : son onglet sert aux réglages.

interface Tab {
  id: string;
  /** Nom du fichier HTML, sans .html. */
  page: string;
  href: string;
  icon: string;
  label: string;
  /** Outil du catalogue (null = toujours là). */
  tool: ToolId | null;
  /** Tourne en fond : chargé dès l'ouverture du Cockpit. */
  engine?: boolean;
  family: ToolGroup;
}

/** Onglets : le Tableau de bord, puis les outils du catalogue qui ont un onglet (déjà rangés par famille). */
const toolTab = (t: ToolDef): Tab => ({
  id: t.id,
  page: (t.cockpit!.href.split("/").pop() ?? "").replace(/\.html$/, ""),
  href: t.cockpit!.href,
  icon: t.icon,
  label: t.label,
  tool: t.id,
  engine: t.cockpit!.engine,
  family: t.group,
});
const TABS: Tab[] = [
  { id: "live", page: "master", href: "master.html", icon: "📊", label: "Tableau de bord", tool: null, family: "live" },
  ...CATALOG.filter((t) => t.cockpit).map(toolTab),
];

const STORE = "kos.cockpit.tab";

const member = await requireMember();
const me = member.actorId;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const famsEl = $("families");
const tabsEl = $("tabs");
const stage = $("stage");

/** Adresse d'une page dans un onglet : ?cockpit cache sa barre et route ses liens vers le Cockpit. */
function embedUrl(href: string) {
  const url = new URL(appUrl(href), location.href);
  url.searchParams.set("cockpit", "1");
  return url.pathname + url.search;
}

const frames = new Map<string, HTMLIFrameElement>();
/** Onglets dont le cadre a quitté sa page d'origine (lien suivi) : un clic dessus y revient. */
const away = new Set<string>();
let visible = new Set<string>();
let current = "";
/** Dernier onglet ouvert dans chaque famille. */
const lastIn: Partial<Record<ToolGroup, string>> = {};

const famButtons = new Map<ToolGroup, HTMLButtonElement>();
for (const g of TOOL_GROUPS) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "ck-fam";
  b.innerHTML = `<span class="i" aria-hidden="true">${g.icon}</span><span class="t">${g.label}</span><span class="n" hidden></span>`;
  b.addEventListener("click", () => {
    const shown = TABS.filter((t) => t.family === g.id && visible.has(t.id));
    const t = shown.find((x) => x.id === lastIn[g.id]) ?? shown[0];
    if (t) show(t.id);
  });
  famsEl.appendChild(b);
  famButtons.set(g.id, b);
}

/** Familles qui ont au moins un outil allumé, et onglets de la famille ouverte seulement. */
function renderBars() {
  const open = TABS.find((t) => t.id === current)?.family;
  for (const [id, b] of famButtons) {
    const shown = TABS.filter((t) => t.family === id && visible.has(t.id));
    b.hidden = !shown.length;
    b.title = shown.map((t) => t.label).join(" · ");
    b.setAttribute("aria-pressed", String(id === open));
  }
  for (const t of TABS) buttons.get(t.id)!.hidden = !visible.has(t.id) || t.family !== open;
}

const buttons = new Map<string, HTMLButtonElement>();
for (const t of TABS) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "ck-tab";
  b.setAttribute("role", "tab");
  b.dataset.tab = t.id;
  b.title = t.engine ? `${t.label} · tourne en fond, même quand l'onglet n'est pas affiché` : t.label;
  b.innerHTML = `<span class="i" aria-hidden="true">${t.icon}</span><span class="t">${t.label}</span><span class="run" aria-hidden="true"></span>`;
  b.addEventListener("click", () => {
    if (b.getAttribute("aria-selected") === "true" && away.has(t.id)) {
      away.delete(t.id);
      frames.get(t.id)!.src = embedUrl(t.href);
    }
    show(t.id);
  });
  tabsEl.appendChild(b);
  buttons.set(t.id, b);
}

function frameOf(t: Tab) {
  let f = frames.get(t.id);
  if (!f) {
    f = document.createElement("iframe");
    f.title = t.label;
    f.src = embedUrl(t.href);
    f.dataset.tab = t.id;
    // Autorisations utiles aux outils (copier un lien, plein écran d'une vidéo, son).
    f.allow = "clipboard-write; fullscreen; autoplay";
    stage.appendChild(f);
    frames.set(t.id, f);
    buttons.get(t.id)!.classList.toggle("live", !!t.engine);
  }
  return f;
}

function show(id: string) {
  const t = TABS.find((x) => x.id === id && visible.has(x.id)) ?? TABS.find((x) => visible.has(x.id));
  if (!t) return;
  current = t.id;
  lastIn[t.family] = t.id;
  renderBars();
  frameOf(t);
  for (const [fid, f] of frames) f.classList.toggle("on", fid === t.id);
  for (const [bid, b] of buttons) b.setAttribute("aria-selected", String(bid === t.id));
  buttons.get(t.id)!.scrollIntoView({ block: "nearest", inline: "nearest" });
  stage.querySelector(".ck-empty")?.remove();
  try {
    localStorage.setItem(STORE, t.id);
  } catch {
    /* stockage indisponible : on ne retient pas l'onglet */
  }
  if (location.hash !== `#${t.id}`) history.replaceState(null, "", `#${t.id}`);
}

let engineTimer: ReturnType<typeof setTimeout> | undefined;
function applyTools(tools: MyTools) {
  // Sans membre relié, seuls les outils du groupe ont un sens (les autres lisent ta chaîne).
  visible = new Set(TABS.filter((t) => !t.tool || (tools.active(t.tool) && (me || toolById(t.tool).group === "groupe"))).map((t) => t.id));
  for (const t of TABS) {
    // Outil fermé : son cadre est retiré, ce qui arrête aussi ce qu'il faisait tourner.
    if (!visible.has(t.id) && frames.has(t.id)) {
      frames.get(t.id)!.remove();
      frames.delete(t.id);
      away.delete(t.id);
      buttons.get(t.id)!.classList.remove("live");
    }
  }
  renderBars();

  if (!current || !visible.has(current)) {
    let wanted = location.hash.slice(1);
    if (!wanted) {
      try {
        wanted = localStorage.getItem(STORE) ?? "";
      } catch {
        wanted = "";
      }
    }
    show(wanted || "live");
  }
  // Les moteurs démarrent après l'onglet affiché, un par un, pour ne pas tout charger d'un coup.
  clearTimeout(engineTimer);
  const pending = TABS.filter((t) => t.engine && visible.has(t.id) && !frames.has(t.id));
  const next = () => {
    const t = pending.shift();
    if (!t) return;
    if (visible.has(t.id)) frameOf(t);
    engineTimer = setTimeout(next, 1200);
  };
  engineTimer = setTimeout(next, 1500);
}
watchMyTools(member, applyTools);

// Lien cliqué dans un onglet : vers l'onglet qui a cette page, sinon dans l'onglet affiché.
window.addEventListener("message", (e) => {
  if (e.origin !== location.origin) return;
  const d = e.data as { kos?: string; href?: string } | null;
  if (!d || d.kos !== "cockpit-open" || typeof d.href !== "string") return;
  const url = new URL(d.href, location.href);
  if (url.origin !== location.origin) return;
  const page = (url.pathname.split("/").pop() || "index").replace(/\.html$/, "") || "index";
  if (page === "cockpit" || page === "index") return show("live");
  const tab = TABS.find((t) => t.page === page && visible.has(t.id));
  if (tab) {
    const f = frameOf(tab);
    const wanted = embedUrl(url.pathname.slice(import.meta.env.BASE_URL.length) + url.search);
    if (url.search && !f.src.endsWith(wanted)) {
      f.src = wanted;
      away.add(tab.id);
    }
    return show(tab.id);
  }
  // Un onglet qui tourne en fond garde sa page : les autres pages s'ouvrent dans l'onglet Live.
  const host = TABS.find((t) => t.id === current)?.engine ? "live" : current;
  const f = frames.get(host) ?? frameOf(TABS[0]);
  url.searchParams.set("cockpit", "1");
  f.src = url.pathname + url.search;
  away.add(host);
  show(host);
});

window.addEventListener("hashchange", () => {
  const id = location.hash.slice(1);
  if (id && id !== current) show(id);
});

$("reload").addEventListener("click", () => {
  const f = frames.get(current);
  f?.contentWindow?.location.reload();
});
$("popout").addEventListener("click", () => {
  const f = frames.get(current);
  if (!f?.contentWindow) return;
  const url = new URL(f.contentWindow.location.href);
  url.searchParams.delete("cockpit");
  window.open(url.pathname + url.search, "_blank", "noopener");
});

// Nombre de propositions en attente : sur l'onglet Directives, et sur sa famille quand on est ailleurs.
if (me)
  watchInbox(me, (inbox) => {
    const n = Object.keys(inbox).length;
    const tab = buttons.get("directives")!;
    if (!tab.querySelector(".n")) tab.insertAdjacentHTML("beforeend", `<span class="n"></span>`);
    for (const b of [tab, famButtons.get(toolById("directives").group)!]) {
      const badge = b.querySelector<HTMLElement>(".n")!;
      badge.textContent = n ? String(n) : "";
      badge.hidden = !n;
    }
  });

const net = $("net");
onValue(ref(db, ".info/connected"), (snap) => {
  const ok = snap.val() === true;
  net.className = `ck-net ${ok ? "ok" : "bad"}`;
  net.title = ok ? "K-OS : signal stable" : "K-OS : signal perdu, reconnexion…";
});
