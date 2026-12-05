import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { getPrefs, onPrefs, savePrefs, watchPrefs } from "../prefs";
import { appUrl } from "../appUrl";
import { watchActors } from "../registry";
import type { Member } from "../auth";
import { allowed, toolOfPage, watchAccess } from "../access";

// Barre de navigation commune à toutes les pages connectées du K-OS.
// En dock OBS étroit, elle se réduit aux icônes.

interface NavItem {
  page: string;
  href: string;
  icon: string;
  label: string;
  title: string;
}

const STYLE = `
.kos-shell { position: sticky; top: 0; z-index: 50; display: flex; align-items: center; gap: 6px; padding: 0 14px; height: var(--shell-h); background: rgba(0, 0, 0, 0.72); backdrop-filter: blur(8px); border-bottom: 1px solid rgba(var(--accent-rgb), 0.35); }
.kos-shell .brand { font: 400 13px var(--font-display); letter-spacing: 5px; color: #fff; text-decoration: none; padding: 6px 12px 6px 0; margin-right: 6px; white-space: nowrap; }
.kos-shell .brand b { font-weight: 400; color: var(--accent-neon); letter-spacing: 1px; margin-left: 4px; }
.kos-shell .links { display: flex; align-items: center; gap: 4px; flex: 1; min-width: 0; }
.kos-shell .gm { position: relative; }
.kos-shell .gm[hidden] { display: none; }
.kos-shell .gm > button { display: inline-flex; align-items: center; gap: 7px; padding: 7px 12px 7px 14px; font-size: 12.5px; font-weight: 600; color: var(--text-dim); background: transparent; border: 0; box-shadow: none; white-space: nowrap; clip-path: polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%); }
.kos-shell .gm > button:hover, .kos-shell .gm.open > button { color: #fff; background: rgba(var(--accent-rgb), 0.14); }
.kos-shell .gm.here > button { color: #00102a; background: var(--accent-neon); }
.kos-shell .gm > button .cur { font-weight: 400; opacity: 0.85; }
.kos-shell .gm > button .cur:not(:empty)::before { content: "· "; }
.kos-shell .gm > button .ch { font-size: 9px; opacity: 0.7; }
.kos-shell .gm .drop { display: none; position: absolute; left: 0; top: calc(100% + 8px); min-width: 240px; padding: 6px; background: rgba(2, 6, 40, 0.97); border: 1px solid rgba(var(--accent-rgb), 0.45); box-shadow: 0 14px 40px rgba(0, 0, 0, 0.55); z-index: 60; }
.kos-shell .gm.open .drop { display: grid; gap: 2px; }
.kos-shell .gm .drop a { clip-path: none; padding: 9px 12px; font-size: 13px; }
.kos-shell .gm .drop a[hidden] { display: none; }
.kos-shell .gm .drop a small { display: block; font-weight: 400; font-size: 11px; color: var(--text-faint); margin-top: 1px; white-space: normal; }
.kos-shell .gm .drop a[aria-current="page"] small { color: rgba(0, 16, 42, 0.7); }
.kos-shell .gm .drop a .t { display: block; }
.kos-shell .links a { position: relative; display: inline-flex; align-items: center; gap: 7px; padding: 7px 14px; color: var(--text-dim); text-decoration: none; font-size: 12.5px; font-weight: 600; white-space: nowrap; clip-path: polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%); transition: color .15s, background .15s; }
.kos-shell .links a:hover { color: #fff; background: rgba(var(--accent-rgb), 0.14); }
.kos-shell .links a[aria-current="page"] { color: #00102a; background: var(--accent-neon); }
.kos-shell .links .sep { width: 1px; height: 18px; background: var(--border-strong); margin: 0 8px; flex: none; }
.kos-shell .links .grp { font: 400 9px var(--font-display); letter-spacing: 2px; text-transform: uppercase; color: var(--text-faint); padding: 0 4px 0 2px; white-space: nowrap; }
.kos-shell .me { display: flex; align-items: center; gap: 8px; flex: none; font-size: 13px; }
.kos-shell .me .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--c, var(--accent-neon)); box-shadow: 0 0 8px var(--c, var(--accent-neon)); }
.kos-shell .me .acct { color: inherit; text-decoration: none; padding: 4px 6px; }
.kos-shell .me .acct:hover .name { color: var(--accent-neon); }
.kos-shell .me .acct[aria-current="page"] .name { color: var(--accent-neon); }
.kos-shell .me .name { font-weight: 700; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kos-shell .me .role { font-size: 11px; color: var(--text-dim); }
.kos-shell .me button { padding: 6px 10px; font-size: 12px; }
@media (max-width: 1240px) { .kos-shell .links .grp, .kos-shell .me .role { display: none; } }
@media (max-width: 1080px) {
  .kos-shell .links > a .t, .kos-shell .gm > button .t, .kos-shell .gm > button .cur { display: none; }
  .kos-shell .links > a, .kos-shell .gm > button { padding: 7px 11px; font-size: 16px; }
  .kos-shell .gm:last-of-type .drop { left: auto; right: 0; }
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
.kos-status .clock { color: #fff; font-variant-numeric: tabular-nums; }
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
.kos-closed { position: fixed; inset: var(--shell-h) 0 var(--status-h); z-index: 40; display: grid; place-items: center; padding: 16px; background: rgba(2, 6, 40, 0.94); backdrop-filter: blur(6px); }
.kos-closed .panel { max-width: 440px; text-align: center; display: grid; gap: 12px; justify-items: center; }
.kos-closed p { margin: 0; color: var(--text-dim); }
/* Page affichée dans un onglet du Cockpit : le Cockpit fournit déjà la navigation. */
.kos-in-cockpit .kos-shell, .kos-in-cockpit .kos-status { display: none; }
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
function guardAccess(member: Member, nav: HTMLElement, page: string): Promise<boolean> {
  let screen: HTMLElement | null = null;
  let first: boolean | null = null;
  let resolveFirst!: (open: boolean) => void;
  const ready = new Promise<boolean>((r) => (resolveFirst = r));
  watchAccess((access) => {
    nav.querySelectorAll<HTMLAnchorElement>("a[data-page]").forEach((a) => {
      const tool = toolOfPage(a.dataset.page!);
      a.hidden = !!tool && !allowed(access, member.actorId, "tools", tool.id, member.isOwner);
    });
    nav.querySelectorAll<HTMLElement>(".gm").forEach((g) => (g.hidden = !g.querySelector("a[data-page]:not([hidden])")));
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
      screen.innerHTML = `<div class="panel"><h3>Accès fermé</h3><p></p><a class="btn" href="${appUrl("master.html")}">Retour au tableau de bord</a></div>`;
      screen.querySelector("p")!.textContent = `L'outil « ${tool!.label} » n'est pas ouvert pour toi en ce moment. Demande à Kashiro de l'activer.`;
      document.body.appendChild(screen);
    } else if (!closed && screen) {
      screen.remove();
      screen = null;
    }
  });
  return ready;
}

/** Menus déroulants : un seul ouvert à la fois, fermés au clic dehors ou avec Échap. */
function setupMenus(nav: HTMLElement) {
  const close = () =>
    nav.querySelectorAll(".gm.open").forEach((g) => {
      g.classList.remove("open");
      g.querySelector("button")!.setAttribute("aria-expanded", "false");
    });
  nav.querySelectorAll<HTMLElement>(".gm").forEach((g) => {
    const btn = g.querySelector("button")!;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = !g.classList.contains("open");
      close();
      g.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", String(open));
    });
  });
  document.addEventListener("click", close);
  document.addEventListener("keydown", (e) => e.key === "Escape" && close());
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
    window.parent.postMessage({ kos: "cockpit-open", href: url.pathname + url.search }, location.origin);
  });
}

function currentPage(): string {
  const file = location.pathname.split("/").pop() || "index.html";
  return file.replace(/\.html$/, "") || "index";
}

export function mountShell(member: Member, onSignOut: () => void): Promise<boolean> {
  injectStyleOnce();
  const me = member.actorId;
  const u = me ? encodeURIComponent(me) : "";
  // Trois groupes, selon le moment où on s'en sert.
  const groups: { id: string; icon: string; label: string; items: NavItem[] }[] = [
    {
      id: "live",
      icon: "🔴",
      label: "En live",
      items: [
        { page: "master", href: "master.html", icon: "📊", label: "Tableau de bord", title: "Ton stream : ton module, ton équipe, ton bouton panique, les signaux" },
        ...(me
          ? [
              { page: "player", href: `player.html?u=${u}`, icon: "🎮", label: "Mon player", title: "Ton module actuel et ton bouton panique" },
              { page: "knet", href: "knet.html", icon: "📡", label: "K-NET", title: "Le réseau du virus : posts du chat, transmissions, modération" },
              { page: "bureau", href: "bureau.html", icon: "🖥", label: "Bureau", title: "Le Bureau K-OS : fenêtres, alertes ERREUR SYSTÈME, virus" },
              { page: "console", href: "console.html", icon: "🛰", label: "Console agent", title: "Le chat devient une console sur son téléphone : votes, jauge, quiz, casse-code" },
              { page: "directives", href: "directives.html", icon: "📜", label: "Directives", title: "Le chat propose des défis et des règles, tu acceptes ou tu refuses" },
              { page: "kashiro-terminal", href: "kashiro-terminal.html", icon: "💻", label: "Terminal", title: "Messages du virus sur ton overlay" },
            ]
          : []),
      ],
    },
    {
      id: "ensemble",
      icon: "🤝",
      label: "Ensemble",
      items: [
        { page: "relog", href: "relog.html", icon: "💬", label: "GIF", title: "Envoyer des GIF aux autres streams" },
        { page: "room", href: "room.html", icon: "🎨", label: "Salons", title: "Dessiner, écrire, poser des GIF ensemble" },
        { page: "watch", href: "watch.html", icon: "📺", label: "Watch-party", title: "Regarder une vidéo ensemble, sur le stream de tout le salon" },
        { page: "controle", href: "controle.html", icon: "🛰", label: "Salle de contrôle", title: "Page publique à partager : tous les streams du collectif en direct" },
      ],
    },
    {
      id: "studio",
      icon: "🎬",
      label: "Studio",
      items: me ? [{ page: "protocoles", href: "protocoles.html", icon: "⚙", label: "Protocoles", title: "Créer tes automatisations et mises en scène" }] : [],
    },
    {
      id: "reglages",
      icon: "⚙",
      label: "Réglages",
      items: [
        ...(me
          ? [
              { page: "cockpit", href: "cockpit.html", icon: "🎛", label: "Cockpit", title: "Tous tes outils du live dans un seul dock OBS, avec des onglets" },
              { page: "obs", href: "obs.html", icon: "🧩", label: "Installer OBS", title: "Ajouter le K-OS dans tes scènes OBS automatiquement" },
              { page: "disposition", href: "disposition.html", icon: "🧭", label: "Disposition", title: "Placer chaque bloc de l'overlay sur ton stream" },
            ]
          : []),
        { page: "compte", href: "compte.html", icon: "👤", label: "Mon compte", title: "Profil, style du K-OS, préférences" },
        ...(member.isOwner ? [{ page: "forge", href: "forge.html", icon: "👥", label: "Membres", title: "Membres, invitations, modes, clé GIPHY" }] : []),
      ],
    },
  ];

  const page = currentPage();
  const embedded = inCockpit();
  if (embedded) {
    document.documentElement.classList.add("kos-in-cockpit");
    routeLinksToCockpit();
  }
  const link = (item: NavItem) =>
    `<a href="${appUrl(item.href)}" data-page="${item.page}" title="${item.title}"${item.page === page ? ' aria-current="page"' : ""}><span class="i" aria-hidden="true">${item.icon}</span><span class="t">${item.label}</span></a>`;
  /** Dans un menu : le nom et une ligne d'explication. */
  const dropLink = (item: NavItem) =>
    `<a href="${appUrl(item.href)}" data-page="${item.page}"${item.page === page ? ' aria-current="page"' : ""}><span class="i" aria-hidden="true">${item.icon}</span><span class="t">${item.label}<small>${item.title}</small></span></a>`;
  const groupHtml = (g: (typeof groups)[number]) => {
    const here = g.items.find((i) => i.page === page);
    return `<div class="gm${here ? " here" : ""}" data-g="${g.id}"><button type="button" aria-haspopup="true" aria-expanded="false" title="${g.label}"><span class="i" aria-hidden="true">${g.icon}</span><span class="t">${g.label}</span><span class="cur">${here ? here.label : ""}</span><span class="ch" aria-hidden="true">▾</span></button><div class="drop" role="menu">${g.items.map(dropLink).join("")}</div></div>`;
  };

  const nav = document.createElement("nav");
  nav.className = "kos-shell";
  nav.setAttribute("aria-label", "Navigation K-OS");
  nav.innerHTML = `
    <a class="brand" href="${appUrl("")}" title="Accueil du K-OS">K-OS<b>///</b></a>
    <div class="links">
      ${link({ page: "index", href: "", icon: "🏠", label: "Accueil", title: "Accueil et liens OBS" })}
      ${groups.filter((g) => g.items.length).map(groupHtml).join("")}
    </div>
    <div class="me">
      <span class="dot"></span>
      <a class="acct" href="${appUrl("compte.html")}" title="Mon compte : profil, style du K-OS, préférences"><span class="name"></span> <span class="role"></span></a>
      <button title="Se déconnecter"><span aria-hidden="true">⏻</span> <span class="out-t">Déconnexion</span></button>
    </div>`;
  const role = member.isOwner ? "propriétaire" : "membre";
  nav.querySelector(".role")!.textContent = `· ${role}`;
  nav.querySelector(".me button")!.addEventListener("click", onSignOut);
  if (page === "compte") nav.querySelector(".acct")?.setAttribute("aria-current", "page");
  // Le Cockpit a ses propres onglets : la barre reste hors de la page (elle sert encore aux accès).
  if (page !== "cockpit") document.body.prepend(nav);
  setupMenus(nav);
  if (me) watchPrefs(me);
  const access = guardAccess(member, nav, page);
  if (!embedded && page !== "cockpit") mountStatusBar(member);
  if (!embedded) bootSequence(member);

  const name = nav.querySelector<HTMLElement>(".name")!;
  // Jamais l'adresse e-mail à l'écran : elle pourrait passer en stream.
  name.textContent = me ?? "compte non relié";
  if (me) {
    watchActors((actors) => {
      const a = actors[me];
      if (!a) return;
      name.textContent = a.name;
      nav.querySelector<HTMLElement>(".me")!.style.setProperty("--c", a.color || "#00d4ff");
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
