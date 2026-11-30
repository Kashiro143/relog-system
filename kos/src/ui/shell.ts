import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { getPrefs, onPrefs, savePrefs, watchPrefs } from "../prefs";
import { appUrl } from "../appUrl";
import { watchActors } from "../registry";
import type { Member } from "../auth";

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
.kos-shell .links { display: flex; align-items: center; gap: 2px; flex: 1; min-width: 0; overflow-x: auto; scrollbar-width: none; }
.kos-shell .links::-webkit-scrollbar { display: none; }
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
  .kos-shell .links a .t { display: none; }
  .kos-shell .links a { padding: 7px 11px; font-size: 16px; }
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
`;

function injectStyleOnce() {
  if (document.getElementById("kos-shell-style")) return;
  const style = document.createElement("style");
  style.id = "kos-shell-style";
  style.textContent = STYLE;
  document.head.appendChild(style);
}

function currentPage(): string {
  const file = location.pathname.split("/").pop() || "index.html";
  return file.replace(/\.html$/, "") || "index";
}

export function mountShell(member: Member, onSignOut: () => void) {
  injectStyleOnce();
  const me = member.actorId;
  const reLog: NavItem[] = [
    { page: "relog", href: "relog.html", icon: "💬", label: "GIF", title: "Envoyer des GIF aux autres streams" },
    { page: "room", href: "room.html", icon: "🎨", label: "Salons", title: "Dessiner, écrire, poser des GIF ensemble" },
    { page: "watch", href: "watch.html", icon: "📺", label: "Watch-party", title: "Regarder une vidéo ensemble, sur le stream de tout le salon" },
  ];
  if (me) reLog.push({ page: "console", href: "console.html", icon: "🛰", label: "Console agent", title: "Le chat devient une console sur son téléphone : votes, jauge, quiz, casse-code" });
  if (me) reLog.push({ page: "knet", href: "knet.html", icon: "📡", label: "K-NET", title: "Le réseau du virus : posts du chat, transmissions, modération" });
  if (me) reLog.push({ page: "bureau", href: "bureau.html", icon: "🖥", label: "Bureau", title: "Le Bureau K-OS : fenêtres, alertes ERREUR SYSTÈME, virus" });
  if (me) reLog.push({ page: "protocoles", href: "protocoles.html", icon: "⚙", label: "Protocoles", title: "Tes automatisations : Cookie TTS, commandes, mises en scène" });
  if (me) reLog.push({ page: "player", href: `player.html?u=${encodeURIComponent(me)}`, icon: "🎮", label: "Mon player", title: "Ton module actuel et ton bouton panique" });
  const owner: NavItem[] = member.isOwner
    ? [
        { page: "master", href: "master.html", icon: "📡", label: "Tableau de bord", title: "Ton stream, les modules du groupe et les signaux" },
        { page: "forge", href: "forge.html", icon: "👥", label: "Membres", title: "Membres, modes, invitations, clé GIPHY" },
        { page: "kashiro-terminal", href: "kashiro-terminal.html", icon: "💻", label: "Terminal", title: "Terminal virus de Kashiro" },
      ]
    : [];

  const page = currentPage();
  const link = (item: NavItem) =>
    `<a href="${appUrl(item.href)}" title="${item.title}"${item.page === page ? ' aria-current="page"' : ""}><span class="i" aria-hidden="true">${item.icon}</span><span class="t">${item.label}</span></a>`;

  const nav = document.createElement("nav");
  nav.className = "kos-shell";
  nav.setAttribute("aria-label", "Navigation K-OS");
  nav.innerHTML = `
    <a class="brand" href="${appUrl("")}" title="Accueil du K-OS">K-OS<b>///</b></a>
    <div class="links">
      ${link({ page: "index", href: "", icon: "🏠", label: "Accueil", title: "Accueil et liens OBS" })}
      ${me ? link({ page: "obs", href: "obs.html", icon: "🧩", label: "Installer OBS", title: "Ajouter le K-OS dans tes scènes OBS automatiquement" }) : ""}
      ${me ? link({ page: "disposition", href: "disposition.html", icon: "🧭", label: "Disposition", title: "Placer chaque bloc de l'overlay (K-NET, Terminal, GIF) sur ton stream" }) : ""}
      <span class="sep"></span><span class="grp">Re:log</span>
      ${reLog.map(link).join("")}
      ${owner.length ? `<span class="sep"></span><span class="grp">Gestion</span>${owner.map(link).join("")}` : ""}
    </div>
    <div class="me">
      <span class="dot"></span>
      <a class="acct" href="${appUrl("compte.html")}" title="Mon compte : profil, style du K-OS, préférences"><span class="name"></span> <span class="role"></span></a>
      <button title="Se déconnecter"><span aria-hidden="true">⏻</span> <span class="out-t">Déconnexion</span></button>
    </div>`;
  const role = member.isOwner ? "propriétaire" : "membre";
  nav.querySelector(".role")!.textContent = `· ${role}`;
  nav.querySelector("button")!.addEventListener("click", onSignOut);
  if (page === "compte") nav.querySelector(".acct")?.setAttribute("aria-current", "page");
  document.body.prepend(nav);
  if (me) watchPrefs(me);
  mountStatusBar(member);
  bootSequence(member);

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
  // Lien actif visible même dans une barre qui défile (dock étroit).
  nav.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ inline: "center", block: "nearest" });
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
