import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { getPrefs, onPrefs, savePrefs, watchPrefs } from "../prefs";
import { appUrl } from "../appUrl";
import { watchActors } from "../registry";
import type { Member } from "../auth";
import { allowed, toolOfPage, watchAccess } from "../access";
import { watchMyTools } from "../toolsLive";
import { dansProgramme } from "../app/programme";
import { CATALOG, type ToolId } from "../tools";
import { familyTarget, navFamilies, navPlace, type NavFamily, type NavPage, type NavViewer } from "../nav";

// Barre de navigation commune à toutes les pages connectées du K-OS : 5 familles
// (nav.ts), et les pages de la famille ouverte en onglets juste dessous.
// En dock OBS étroit, elle se réduit aux icônes.

const STYLE = `
.kos-shell { position: sticky; top: 0; z-index: 50; display: flex; align-items: center; gap: 6px; padding: 0 14px; height: var(--shell-h); background: rgba(0, 0, 0, 0.72); backdrop-filter: blur(8px); border-bottom: 1px solid rgba(var(--accent-rgb), 0.35); }
.kos-shell .brand { font: 400 13px var(--font-display); letter-spacing: 5px; color: var(--text-strong); text-decoration: none; padding: 6px 12px 6px 0; margin-right: 6px; white-space: nowrap; }
.kos-shell .brand b { font-weight: 400; color: var(--accent-neon); letter-spacing: 1px; margin-left: 4px; }
.kos-shell .links { display: flex; align-items: center; gap: 4px; flex: 1; min-width: 0; }
.kos-shell .links a { position: relative; display: inline-flex; align-items: center; gap: 7px; padding: 7px 14px; color: var(--text-dim); text-decoration: none; font-size: 12.5px; font-weight: 600; white-space: nowrap; clip-path: polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%); transition: color .15s, background .15s; }
.kos-shell .links a[hidden] { display: none; }
.kos-shell .links a:hover { color: var(--text-strong); background: rgba(var(--accent-rgb), 0.14); }
.kos-shell .links a[aria-current="page"] { color: var(--on-accent); background: var(--accent-neon); }
.kos-shell .me { display: flex; align-items: center; gap: 8px; flex: none; font-size: 13px; }
.kos-shell .me .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--c, var(--accent-neon)); box-shadow: 0 0 8px var(--c, var(--accent-neon)); }
.kos-shell .me .acct { color: inherit; text-decoration: none; padding: 4px 6px; }
.kos-shell .me .acct:hover .name { color: var(--accent-neon); }
.kos-shell .me .acct[aria-current="page"] .name { color: var(--accent-neon); }
.kos-shell .me .name { font-weight: 700; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kos-shell .me .role { font-size: 11px; color: var(--text-dim); }
.kos-shell .me button { padding: 6px 10px; font-size: 12px; }
.kos-tabs { display: flex; align-items: stretch; gap: 2px; padding: 0 14px; background: var(--panel-strong, rgba(2, 6, 40, 0.94)); border-bottom: 1px solid var(--border); overflow-x: auto; scrollbar-width: none; }
.kos-tabs[hidden] { display: none; }
.kos-tabs::-webkit-scrollbar { display: none; }
.kos-tabs a { display: inline-flex; align-items: center; gap: 7px; padding: 9px 13px; border-bottom: 2px solid transparent; color: var(--text-dim); text-decoration: none; font-size: 13px; font-weight: 600; white-space: nowrap; }
.kos-tabs a[hidden] { display: none; }
.kos-tabs a:hover { color: var(--text-strong); background: rgba(var(--accent-rgb), 0.12); }
.kos-tabs a[aria-current="page"] { color: var(--text-strong); border-bottom-color: var(--accent-neon); background: rgba(var(--accent-rgb), 0.16); }
@media (max-width: 1080px) { .kos-shell .me .role { display: none; } }
@media (max-width: 860px) {
  .kos-shell .links > a .t { display: none; }
  .kos-shell .links > a { padding: 7px 11px; font-size: 16px; }
}
@media (max-width: 520px) {
  .kos-shell .me .name, .kos-shell .me .out-t { display: none; }
  .kos-shell .brand { letter-spacing: 2px; }
  .kos-shell .brand b { display: none; }
}

.kos-status { position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; height: var(--status-h); display: flex; align-items: center; gap: 16px; padding-right: max(14px, env(safe-area-inset-right, 0px)); background: #000; font: 11px var(--font-mono); color: var(--text-dim); }
.kos-status .pw { flex: none; display: grid; place-items: center; width: 50px; height: 100%; border-right: 1px solid rgba(var(--accent-rgb), 0.35); }
.kos-status .pw svg { width: 17px; height: 17px; fill: none; stroke: var(--accent-neon); stroke-width: 2.4; stroke-linecap: round; filter: drop-shadow(0 0 4px rgba(var(--accent-rgb), 0.8)); }
.kos-status .net.ok { color: var(--status-online); }
.kos-status .net.bad { color: var(--status-offline); }
.kos-status .push { margin-left: auto; }
.kos-status .clock { color: var(--text-strong); font-variant-numeric: tabular-nums; }
.kos-status .snd { padding: 2px 8px; font: 11px var(--font-mono); background: transparent; border: 1px solid rgba(140,165,255,0.3); color: var(--text-dim); box-shadow: none; }
.kos-status .snd.on { color: var(--accent-neon); border-color: var(--accent-neon); }
@media (max-width: 520px) { .kos-status .who { display: none; } }
@media (max-width: 520px) { .kos-status .ver { display: none; } }

.kos-boot { position: fixed; inset: 0; z-index: 200; display: grid; place-items: center; background: radial-gradient(120% 90% at 20% 0%, #0d2cf0, #030a6e 60%, #020652); cursor: pointer; transition: opacity .35s, visibility .35s; }
.kos-boot.done { opacity: 0; visibility: hidden; }
.kos-boot .box { position: relative; width: min(460px, calc(100vw - 32px)); background: rgba(3,8,52,0.85); padding: 34px 22px 20px; }
.kos-boot .box::after { content: ""; position: absolute; inset: 5px -5px -5px 5px; border: 1px solid rgba(var(--accent-rgb), 0.7); border-left: 0; border-top: 0; }
.kos-boot .tab { position: absolute; left: 0; top: -14px; background: #000; color: #fff; font: 400 13px var(--font-display); letter-spacing: 7px; padding: 7px 14px; }
.kos-boot .tab::after { content: ""; display: inline-block; width: 40px; height: 14px; margin-left: 12px; vertical-align: middle; background: var(--stripes); }
.kos-boot pre { margin: 0; min-height: 118px; font: 12px/1.7 var(--font-mono); color: #9fdcff; white-space: pre-wrap; }
.kos-boot pre b { color: var(--accent-neon); font-weight: 600; }
.kos-boot .bar { height: 3px; margin-top: 14px; background: rgba(255,255,255,0.08); overflow: hidden; }
.kos-boot .bar i { display: block; height: 100%; width: 0; background: var(--accent-neon); box-shadow: 0 0 8px var(--accent-neon); transition: width .25s; }
.kos-boot small { display: block; margin-top: 10px; font-size: 11px; color: var(--text-faint); }
.kos-closed { position: fixed; inset: var(--shell-h) 0 var(--status-h); z-index: 40; display: grid; place-items: center; padding: 16px; background: var(--panel-strong, rgba(2, 6, 40, 0.94)); backdrop-filter: blur(6px); }
.kos-closed .panel { max-width: 440px; text-align: center; display: grid; gap: 12px; justify-items: center; }
.kos-closed p { margin: 0; color: var(--text-dim); }
/* D'une page à l'autre, les barres restent en place : seul le contenu glisse, et la
   place de l'ascenseur est toujours gardée pour que rien ne se décale de côté. */
.kos-framed { scrollbar-gutter: stable; }
.kos-shell { view-transition-name: kos-shell; }
.kos-tabs { view-transition-name: kos-tabs; }
.kos-status { view-transition-name: kos-status; }
::view-transition-group(kos-shell), ::view-transition-group(kos-tabs), ::view-transition-group(kos-status) { z-index: 2; animation-duration: 0s; }
::view-transition-old(kos-shell), ::view-transition-old(kos-tabs), ::view-transition-old(kos-status) { display: none; }
::view-transition-new(kos-shell), ::view-transition-new(kos-tabs), ::view-transition-new(kos-status) { animation: none; }
/* Page affichée dans un onglet du Cockpit : le Cockpit fournit déjà la navigation. */
.kos-in-cockpit .kos-shell, .kos-in-cockpit .kos-tabs, .kos-in-cockpit .kos-status { display: none; }
.kos-in-cockpit body { padding-bottom: 0; }
.kos-in-cockpit .kos-closed { inset: 0; }
`;

function injectStyleOnce() {
  if (document.getElementById("kos-shell-style")) return;
  const style = document.createElement("style");
  style.id = "kos-shell-style";
  style.textContent = STYLE;
  document.head.appendChild(style);
}

/**
 * Accès réglés par le propriétaire (Tableau de bord → Accès) : les outils
 * fermés disparaissent du menu, et leur page affiche un écran « accès fermé ».
 */
function guardAccess(member: Member, page: string): Promise<boolean> {
  let screen: HTMLElement | null = null;
  let first: boolean | null = null;
  let resolveFirst!: (open: boolean) => void;
  const ready = new Promise<boolean>((r) => (resolveFirst = r));
  watchAccess((access) => {
    const tool = toolOfPage(page);
    const closed = !!tool && !allowed(access, member.actorId, "tools", tool.id, member.isOwner);
    if (first === null) {
      first = closed;
      resolveFirst(!closed);
    } else if (closed !== first) {
      // Accès changé pendant que la page est ouverte : on recharge pour démarrer ou arrêter l'outil proprement.
      location.reload();
      return;
    }
    if (closed && !screen) {
      screen = document.createElement("div");
      screen.className = "kos-closed";
      screen.innerHTML = `<div class="panel"><h3>Accès fermé</h3><p></p><a class="btn" href="${appUrl(dansProgramme() ? "app.html" : "master.html")}">Retour au tableau de bord</a></div>`;
      screen.querySelector("p")!.textContent = `L'outil « ${tool!.label} » n'est pas ouvert pour toi en ce moment. Demande à Kashiro de l'activer.`;
      document.body.appendChild(screen);
    } else if (!closed && screen) {
      screen.remove();
      screen = null;
    }
  });
  return ready;
}

const LAST = "kos.nav.last";

/** Dernière page ouverte dans chaque famille, retenue dans ce navigateur. */
function readLast(): Partial<Record<string, string>> {
  try {
    return (JSON.parse(localStorage.getItem(LAST) ?? "{}") as Record<string, string> | null) ?? {};
  } catch {
    return {};
  }
}

function saveLast(family: string, page: string) {
  try {
    localStorage.setItem(LAST, JSON.stringify({ ...readLast(), [family]: page }));
  } catch {
    /* stockage indisponible : la famille ouvrira sa première page */
  }
}

function navLink(p: { href: string; icon: string; label: string; title: string }, current: boolean) {
  const a = document.createElement("a");
  a.href = appUrl(p.href);
  a.title = p.title;
  if (current) a.setAttribute("aria-current", "page");
  a.innerHTML = `<span class="i" aria-hidden="true"></span><span class="t"></span>`;
  a.querySelector(".i")!.textContent = p.icon;
  a.querySelector(".t")!.textContent = p.label;
  return a;
}

/** Ce que le menu montrait la dernière fois, pour l'afficher avant la réponse du compte. */
interface NavMemo extends NavViewer {
  member: string | null;
  on: ToolId[];
  name: string;
  color: string;
}
const MEMO = "kos.nav.memo";

function readMemo(): NavMemo | null {
  try {
    const m = JSON.parse(localStorage.getItem(MEMO) ?? "null") as NavMemo | null;
    return m && Array.isArray(m.on) ? m : null;
  } catch {
    return null;
  }
}

function saveMemo(part: Partial<NavMemo>) {
  try {
    const base: NavMemo = readMemo() ?? { member: null, linked: false, isOwner: false, on: [], name: "", color: "" };
    localStorage.setItem(MEMO, JSON.stringify({ ...base, ...part }));
  } catch {
    /* stockage indisponible : le menu se remplira après la connexion */
  }
}

function clearMemo() {
  try {
    localStorage.removeItem(MEMO);
  } catch {
    /* rien à effacer */
  }
}

let bars: { nav: HTMLElement; tabs: HTMLElement } | null = null;

/**
 * Pose les barres du haut tout de suite, avant la connexion, avec le menu de la
 * dernière visite : le contenu ne descend pas quand le compte répond.
 */
export function mountBars() {
  if (bars) return bars;
  injectStyleOnce();
  const nav = document.createElement("nav");
  nav.className = "kos-shell";
  nav.setAttribute("aria-label", "Navigation K-OS");
  nav.innerHTML = `
    <a class="brand" href="${appUrl("")}" title="Accueil du K-OS">K-OS<b>///</b></a>
    <div class="links"></div>
    <div class="me">
      <span class="dot"></span>
      <a class="acct" href="${appUrl("compte.html")}" title="Mon compte : profil, style du K-OS, préférences"><span class="name"></span> <span class="role"></span></a>
      <button title="Se déconnecter"><span aria-hidden="true">⏻</span> <span class="out-t">Déconnexion</span></button>
    </div>`;
  const tabs = document.createElement("nav");
  tabs.className = "kos-tabs";
  bars = { nav, tabs };
  const page = currentPage();
  // Le Cockpit et le programme ont leur propre barre, et la fournissent aux pages de leurs cadres.
  if (page === "cockpit" || page === "app") return bars;
  if (inCockpit()) document.documentElement.classList.add("kos-in-cockpit");
  else document.documentElement.classList.add("kos-framed");
  const memo = readMemo();
  if (memo) {
    buildNav(navFamilies(memo), page, bars)((id) => memo.on.includes(id));
    nav.querySelector(".name")!.textContent = memo.name;
    nav.querySelector(".role")!.textContent = roleText(memo.isOwner);
    if (memo.color) nav.querySelector<HTMLElement>(".me")!.style.setProperty("--c", memo.color);
  } else {
    // Première visite : la place des onglets est gardée, sans rien annoncer.
    tabs.hidden = !navPlace(navFamilies({ linked: true, isOwner: true }), page);
    tabs.innerHTML = `<a aria-hidden="true">&nbsp;</a>`;
  }
  document.body.prepend(nav, tabs);
  return bars;
}

const roleText = (isOwner: boolean) => `· ${isOwner ? "propriétaire" : "membre"}`;

/** Remplit les familles et les onglets ; renvoie la mise à jour à appeler quand les outils changent. */
function buildNav(families: NavFamily[], page: string, { nav, tabs }: { nav: HTMLElement; tabs: HTMLElement }) {
  const place = navPlace(families, page);
  const last = readLast();
  const heads = families.map((f) => ({ f, a: navLink({ href: f.pages[0].href, icon: f.icon, label: f.label, title: f.label }, f === place?.family) }));
  nav.querySelector(".links")!.replaceChildren(...heads.map((h) => h.a));
  const entries = (place?.family.pages ?? []).map((p) => ({ p, a: navLink(p, p === place?.entry) }));
  tabs.replaceChildren(...entries.map((e) => e.a));
  tabs.setAttribute("aria-label", place ? `Pages : ${place.family.label}` : "Pages");
  tabs.hidden = !place;

  return (active: (id: ToolId) => boolean) => {
    const isVisible = (p: NavPage) => !p.tool || active(p.tool);
    for (const { f, a } of heads) {
      const target = familyTarget(f, isVisible, last[f.id]);
      a.hidden = !target;
      if (!target) continue;
      a.href = appUrl(target.href);
      a.title = f.pages.filter(isVisible).map((p) => p.label).join(" · ");
    }
    // La page ouverte garde son onglet même si son outil est éteint (ouverte par un lien direct).
    for (const { p, a } of entries) a.hidden = !isVisible(p) && p !== place?.entry;
  };
}

/** Vrai si la page est chargée dans un onglet du Cockpit (dock OBS unique). */
export function inCockpit(): boolean {
  try {
    return window.parent !== window && new URLSearchParams(location.search).has("cockpit");
  } catch {
    return false;
  }
}

/** Dans le Cockpit, les liens internes changent d'onglet au lieu de quitter la page. */
function routeLinksToCockpit() {
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith(import.meta.env.BASE_URL)) return;
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
    e.preventDefault();
    window.parent.postMessage({ kos: "cockpit-open", href: url.pathname + url.search + url.hash }, location.origin);
  });
}

function currentPage(): string {
  const file = location.pathname.split("/").pop() || "index.html";
  return file.replace(/\.html$/, "") || "index";
}

export function mountShell(member: Member, onSignOut: () => void): Promise<boolean> {
  const { nav, tabs } = mountBars();
  const me = member.actorId;
  const page = currentPage();
  const embedded = inCockpit();
  if (embedded) routeLinksToCockpit();

  const viewer: NavViewer = { linked: !!me, isOwner: member.isOwner };
  const memo = readMemo();
  // Un autre compte s'est connecté dans ce navigateur : on oublie le menu du précédent.
  const known = memo && memo.member === me && memo.isOwner === viewer.isOwner;
  if (!known) saveMemo({ ...viewer, member: me, name: "", color: "" });
  const families = navFamilies(viewer);
  const updateNav = buildNav(families, page, { nav, tabs });
  if (known) updateNav((id) => memo.on.includes(id));
  watchMyTools(member, (tools) => {
    updateNav(tools.active);
    saveMemo({ on: CATALOG.filter((t) => tools.active(t.id)).map((t) => t.id) });
  });
  const here = navPlace(families, page);
  if (here && !embedded) saveLast(here.family.id, here.entry.page);

  nav.querySelector(".role")!.textContent = roleText(member.isOwner);
  nav.querySelector(".me button")!.addEventListener("click", () => {
    clearMemo();
    onSignOut();
  });
  if (page === "compte") nav.querySelector(".acct")?.setAttribute("aria-current", "page");
  if (me) watchPrefs(me);
  const access = guardAccess(member, page);
  if (!embedded && page !== "cockpit" && page !== "app") mountStatusBar(member);
  if (!embedded) bootSequence(member);

  const name = nav.querySelector<HTMLElement>(".name")!;
  // Jamais l'adresse e-mail à l'écran : elle pourrait passer en stream.
  if (!me) name.textContent = "compte non relié";
  else if (!known || !memo.name) name.textContent = me;
  if (me) {
    watchActors((actors) => {
      const a = actors[me];
      if (!a) return;
      name.textContent = a.name;
      const color = a.color || "#00d4ff";
      nav.querySelector<HTMLElement>(".me")!.style.setProperty("--c", color);
      saveMemo({ name: a.name, color });
    });
  }
  /** true si l'outil de cette page est ouvert au membre (connu au premier chargement des accès). */
  return access;
}

/** Barre d'état en bas de chaque page : connexion au K-OS, membre, heure. */
function mountStatusBar(member: Member) {
  const bar = document.createElement("footer");
  bar.className = "kos-status";
  bar.setAttribute("aria-label", "État du K-OS");
  bar.innerHTML = `<span class="pw" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3v8"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/></svg></span><span class="net">● connexion…</span><span class="who"></span><span class="ver">K-OS v2</span><button class="snd push" type="button" title="Sons d'interface (bips discrets au clic)"></button><span class="clock"></span>`;
  bar.querySelector(".who")!.textContent = member.actorId ? `membre · ${member.actorId}` : "compte non relié";
  document.body.appendChild(bar);
  const net = bar.querySelector<HTMLElement>(".net")!;
  onValue(ref(db, ".info/connected"), (snap) => {
    const ok = snap.val() === true;
    net.className = `net ${ok ? "ok" : "bad"}`;
    net.textContent = ok ? "● signal stable" : "● signal perdu, reconnexion…";
  });
  setupSounds(bar.querySelector<HTMLButtonElement>(".snd")!, member);
  const clock = bar.querySelector<HTMLElement>(".clock")!;
  const tick = () => (clock.textContent = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
  tick();
  setInterval(tick, 1000);
}

/** Démarrage du K-OS : une fois par session (onglet), passable d'un clic, absent si animations réduites. */
function bootSequence(member: Member) {
  let seen = false;
  try {
    seen = sessionStorage.getItem("kos.booted") === "1";
    sessionStorage.setItem("kos.booted", "1");
  } catch {
    seen = true;
  }
  const prefs = getPrefs();
  if (seen || !prefs.boot || prefs.motion === "reduced" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const who = (member.actorId ?? "invité").toUpperCase().replace(/[<>&"]/g, "");
  const lines = [
    "> K-OS v2 · noyau chargé",
    `> identification ........ <b>${who}</b>`,
    "> synchronisation registre ... OK",
    "> canaux Re:log ouverts",
    "> <b>ACCÈS AUTORISÉ</b> ▌",
  ];
  const el = document.createElement("div");
  el.className = "kos-boot";
  el.setAttribute("role", "status");
  el.innerHTML = `<div class="box"><span class="tab">K - O S</span><pre></pre><div class="bar"><i></i></div><small>Clique pour passer</small></div>`;
  document.body.appendChild(el);
  const pre = el.querySelector("pre")!;
  const bar = el.querySelector<HTMLElement>(".bar i")!;
  let i = 0;
  let timer: ReturnType<typeof setTimeout>;
  const close = () => {
    clearTimeout(timer);
    el.classList.add("done");
    setTimeout(() => el.remove(), 400);
  };
  const step = () => {
    i++;
    pre.innerHTML = lines.slice(0, i).join("\n");
    bar.style.width = `${(i / lines.length) * 100}%`;
    timer = i < lines.length ? setTimeout(step, 230) : setTimeout(close, 550);
  };
  el.addEventListener("click", close);
  step();
}

/** Sons d'interface synthétisés (aucun fichier) : coupés par défaut, réglage gardé par navigateur. */
function setupSounds(btn: HTMLButtonElement, member: Member) {
  let on = getPrefs().sound;
  let ctx: AudioContext | null = null;
  const beep = (freq: number, dur = 0.05, vol = 0.04, type: OscillatorType = "square") => {
    if (!on) return;
    ctx ??= new AudioContext();
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 1.5, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  };
  const render = () => {
    btn.classList.toggle("on", on);
    btn.textContent = on ? "♪ son" : "♪ muet";
    btn.setAttribute("aria-pressed", String(on));
  };
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    on = !on;
    if (member.actorId) savePrefs(member.actorId, { sound: on }).catch(() => {});
    render();
    beep(880, 0.07, 0.05);
  });
  render();
  // Le réglage peut changer ailleurs (page Mon compte, autre appareil).
  onPrefs((p) => {
    on = p.sound;
    render();
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      const el = (e.target as HTMLElement).closest("button, a[href], input[type=checkbox], select, .seg span");
      if (!el || el === btn) return;
      if (el.matches("button.primary, .btn-primary")) beep(660, 0.08, 0.05);
      else if (el.matches("button.danger")) beep(220, 0.09, 0.05, "sawtooth");
      else if (el.matches("a[href]")) beep(520, 0.06, 0.035, "triangle");
      else beep(440, 0.035, 0.03);
    },
    true,
  );
}
