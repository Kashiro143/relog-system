import { ref, get } from "firebase/database";
import { db } from "../firebase";
import { connectChat } from "../twitch/chat";
import { serverNow } from "../relog/serverTime";
import { FlashGuard, isLurkCommand } from "../desk/alerts";
import { firebaseAtelier } from "../atelier/data";
import { adOf, petitOf, type Pool } from "../atelier/model";
import { BUG_STYLE, EFFECTS, preload } from "./bugEffects";
import { watchBarre } from "./data";
import { FAULT_STYLE, createFaultDisplay } from "./faultDisplay";
import { attackOf, createButtons, hasFaultsOf } from "./faults";
import { EPREUVE_STYLE, createEpreuveDisplay } from "./epreuveDisplay";
import { EFFETS_STYLE, createEffets } from "./fx/effets";
import { KIT_STYLE, preloadKit, type Effect, type Fx } from "./fx/kit";
import { bloque } from "./fx/surcharge";
import { createRunner, type RunOpts } from "./fx/run";
import { INTRUSION_STYLE, createIntrusionDisplay } from "./intrusionDisplay";
import {
  BitsLimiter,
  DEFAULT_BARRE,
  GiftBombFilter,
  LurkTracker,
  NotifQueue,
  bugNotif,
  isBug,
  infoNotif,
  isFresh,
  isInfo,
  lurkNotif,
  notifFromEvent,
  notifFromMessage,
  resultNotif,
  testNotif,
  type BarreState,
  type BugId,
  type Notif,
} from "./model";
import { createSon, type SonEngine } from "./son";

// Source OBS de la Barre K-OS (1920 × 1080, fond transparent) : la barre des
// tâches en bas (power, programme en onglets, coin de notifications) et les
// pop-ups qui s'ouvrent sur l'écran (raid, bugs payés, !lurk).

export const BAR_H = 56;
/** Temps d'une notification à l'écran. */
const HOLD_MS = 4500;
/** Bugs annoncés par une alarme ; les autres par un signal normal. */
const ALARM = new Set<BugId>(["popups", "crash", "projectile", "intrusion"]);
const W = 1920;
const H = 1080;

const STYLE = `
.kb { position: absolute; inset: 0; width: ${W}px; height: ${H}px; overflow: hidden; pointer-events: none; font-family: "Inter", "Segoe UI", sans-serif; color: #eef2ff; }
.kb .bar { z-index: 5; position: absolute; left: 0; right: 0; bottom: 0; height: ${BAR_H}px; transition: opacity .5s; }
.kb .bar::before { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 18px; background: #000; }
.kb .pw { position: absolute; left: 0; bottom: 0; height: ${BAR_H}px; width: 74px; background: #000; display: grid; place-items: center; }
.kb .pw::after { content: ""; position: absolute; right: 0; top: 12px; bottom: 12px; width: 1px; background: rgba(0,212,255,.55); }
.kb .pw svg { width: 26px; height: 26px; fill: none; stroke: #00d4ff; stroke-width: 2.6; stroke-linecap: round; filter: drop-shadow(0 0 5px rgba(0,212,255,.8)); }
.kb .tabs { position: absolute; left: 74px; bottom: 0; height: ${BAR_H}px; display: flex; align-items: stretch; }
.kb .tab { position: relative; display: flex; align-items: center; height: 100%; padding: 0 46px 0 26px; margin-right: -20px; background: #16171d; color: #c4cdf3; font: 400 15px "MADE Outer Sans Alt", "MADE Outer Sans", "Michroma", sans-serif; letter-spacing: 2px; text-transform: uppercase; white-space: nowrap; clip-path: polygon(0 0, calc(100% - 28px) 0, 100% 100%, 0 100%); }
.kb .tab:nth-child(n+2) { height: 40px; align-self: flex-end; padding-left: 40px; background: #0d0e13; color: #8f9ad6; font-size: 13px; }
.kb .tab:first-child { background: #000; color: #fff; z-index: 3; }
.kb .tab:first-child::after { content: ""; position: absolute; left: 26px; right: 52px; bottom: 9px; height: 2px; background: #00d4ff; box-shadow: 0 0 8px #00d4ff; }
.kb .tab:nth-child(2) { z-index: 2; }
.kb .tab.in { animation: kb-in .55s cubic-bezier(.2,.8,.3,1) both; }
@keyframes kb-in { from { opacity: 0; transform: translateX(40px); } to { opacity: 1; transform: none; } }
.kb .corner { position: absolute; right: 0; bottom: 0; height: ${BAR_H}px; width: 560px; background: #000; clip-path: polygon(34px 0, 100% 0, 100% 100%, 0 100%); overflow: hidden; }
.kb .corner .fill { position: absolute; inset: 0; background: var(--nc, #00d4ff); transform: scaleX(0); transform-origin: 0 50%; transition: transform .45s cubic-bezier(.2,.8,.3,1); }
.kb .corner.on .fill { transform: scaleX(1); }
.kb .corner .msg { position: absolute; left: 48px; right: 18px; top: 0; bottom: 0; display: flex; align-items: center; gap: 12px; color: #000; opacity: 0; transition: opacity .3s .2s; white-space: nowrap; overflow: hidden; }
.kb .corner.on .msg { opacity: 1; }
.kb .corner .msg b { font: 400 13px "MADE Outer Sans Alt", "MADE Outer Sans", "Michroma", sans-serif; letter-spacing: 2px; padding: 3px 8px; background: #000; color: var(--nc); }
.kb .corner .msg span { font: 700 18px "Inter", "Segoe UI", sans-serif; overflow: hidden; text-overflow: ellipsis; }
.kb .corner.glitch { animation: kb-glitch .9s steps(1, end); }
.kb .corner.big .fill { animation: kb-pulse .7s ease-in-out infinite alternate; }
@keyframes kb-pulse { from { filter: brightness(1); } to { filter: brightness(1.45) saturate(1.3); } }
@keyframes kb-glitch {
  0%,100% { translate: 0 0; clip-path: none; }
  10% { translate: -14px 0; }
  20% { translate: 9px -3px; }
  30% { translate: 0 0; }
  45% { translate: 18px 2px; }
  60% { translate: -6px 0; }
  75% { translate: 4px 0; }
}
/* Pop-ups */
.kb .pop { position: absolute; width: 520px; box-sizing: border-box; border: 2px solid var(--nc, #00d4ff); background: rgba(3, 8, 50, 0.97); box-shadow: 0 0 0 1px #000, 0 0 30px rgba(0,0,0,.4), 0 24px 50px rgba(0,0,10,.55); opacity: 0; transform: translate(var(--fx, 0px), var(--fy, 0px)) scale(.3); transition: opacity .35s, transform .45s cubic-bezier(.2,.9,.3,1.15); }
.kb .pop.on { opacity: 1; transform: none; }
.kb .pop.shake { animation: kb-shake .5s linear; }
.kb .pop .tt { display: flex; align-items: center; gap: 10px; height: 32px; padding: 0 8px 0 12px; background: var(--nc, #00d4ff); color: #000; font: 400 12px "MADE Outer Sans Alt", "MADE Outer Sans", "Michroma", sans-serif; letter-spacing: 3px; text-transform: uppercase; }
.kb .pop .tt i { margin-left: auto; display: flex; gap: 5px; font-style: normal; }
.kb .pop .tt i em { display: grid; place-items: center; width: 20px; height: 18px; border: 1px solid rgba(0,0,0,.55); font: 700 11px "JetBrains Mono", Consolas, monospace; font-style: normal; }
.kb .pop .bd { padding: 20px 22px 22px; }
.kb .pop .bd .l { font: 700 26px/1.2 "Inter", "Segoe UI", sans-serif; overflow-wrap: anywhere; }
.kb .pop .bd .l b { color: var(--nc, #00d4ff); }
.kb .pop .bd .d { margin-top: 6px; font: 500 16px/1.35 "Inter", "Segoe UI", sans-serif; color: #c4cdf3; }
@keyframes kb-shake { 0%,100% { translate: 0 0; } 15% { translate: -10px 2px; } 30% { translate: 9px -3px; } 45% { translate: -7px 2px; } 60% { translate: 5px 0; } 80% { translate: -2px 0; } }
.kb .veil { position: absolute; inset: 0; background: #ff4757; opacity: 0; }
.kb .veil.on { opacity: .22; }
.kb .veil.fade { transition: opacity .4s; }
/* Scène de jeu : pas de barre. Le coin glisse depuis la droite pour annoncer, la barre ne monte que pour planter. */
.kb.jeu .bar::before, .kb.jeu .pw, .kb.jeu .tabs { transform: translateY(${BAR_H + 4}px); transition: transform .4s cubic-bezier(.2,.8,.3,1); }
.kb.jeu .bar.up::before, .kb.jeu .bar.up .pw, .kb.jeu .bar.up .tabs, .kb.jeu .bar.up .corner { transform: none; }
.kb.jeu .corner { transform: translateX(101%); transition: transform .35s .3s cubic-bezier(.2,.8,.3,1); }
.kb.jeu .corner.on { transform: none; transition-delay: 0s; }
/* Intensité réduite : ni tremblements ni glitchs. */
.kb.reduced .pop.shake, .kb.reduced .corner.glitch { animation: none; }
`;

function injectStyleOnce() {
  if (document.getElementById("kb-style")) return;
  const s = document.createElement("style");
  s.id = "kb-style";
  s.textContent = STYLE + KIT_STYLE + BUG_STYLE + FAULT_STYLE + INTRUSION_STYLE + EFFETS_STYLE + EPREUVE_STYLE;
  document.head.appendChild(s);
}

export const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface BarreSources {
  /** Une notification à afficher (déjà filtrée : lurk une fois, bits limités). */
  onNotif(n: Notif): void;
  /** Un bug payé (ou testé) à jouer, sauf s'il a créé des pannes : elles sont dans l'état. */
  onBug?(id: BugId, user: string, o: RunOpts): void;
  /** Un bouclier vient de bloquer le bug de ce viewer. */
  onBlocked?(user: string): void;
  /** Nouvel état de la barre (programme, intensité). */
  onState?(s: BarreState): void;
  onStatus?(s: "connecting" | "connected" | "closed" | "nochannel"): void;
}

/**
 * Écoute tout ce qui produit des notifications pour un membre : son chat
 * (subs, bits, raid, !lurk) et les événements écrits par le dock (bugs, tests).
 * Partagé par la source OBS et la fenêtre de notifications.
 */
export function listenBarreSources(actorId: string, h: BarreSources): () => void {
  const lurk = new LurkTracker();
  const bits = new BitsLimiter();
  const gifts = new GiftBombFilter();
  let lastSeq: number | null = null;
  let chat: { close(): void } | null = null;
  let closed = false;

  const off = watchBarre(actorId, (s) => {
    h.onState?.(s);
    const e = s.event;
    if (!e) return;
    const first = lastSeq === null;
    if (e.seq === lastSeq) return;
    lastSeq = e.seq;
    // Premier chargement : on ne rejoue qu'un événement tout récent.
    if (!isFresh(e.at, serverNow()) || (first && serverNow() - e.at > 4000)) return;
    // Des pannes sont arrivées avec l'événement : la source les affiche, l'effet qui se referme seul ne part pas.
    const faults = hasFaultsOf(s.faults, e.seq);
    const o: RunOpts = { variant: e.variant ?? 0, attack: attackOf(e.seq), quiet: e.kind === "hack", double: e.double, creation: e.creation };
    if (e.kind === "bug" && isBug(e.text)) {
      h.onNotif(bugNotif(e.text, e.user ?? "Agent"));
      if (!faults) h.onBug?.(e.text, e.user ?? "Agent", o);
    } else if (e.kind === "hack" && isBug(e.text)) {
      if (!faults) h.onBug?.(e.text, e.user ?? "Agent", o);
    } else if (e.kind === "info" && isInfo(e.text)) {
      h.onNotif(infoNotif(e.text, e.user ?? "Agent"));
      if (e.text === "bouclier") h.onBlocked?.(e.user ?? "Agent");
    } else if (e.kind === "test") {
      if (isBug(e.text)) {
        h.onNotif(bugNotif(e.text, "Agent_Test"));
        if (!faults) h.onBug?.(e.text, "Agent_Test", o);
      } else h.onNotif(testNotif(e.text));
    }
  });

  get(ref(db, `registry/users/${actorId}/twitch`))
    .then((snap) => {
      const channel = snap.val();
      if (closed) return;
      if (typeof channel !== "string" || !channel) return h.onStatus?.("nochannel");
      chat = connectChat(channel, {
        onMessage: (m) => {
          if (isLurkCommand(m.text)) {
            if (lurk.first(m.login)) h.onNotif(lurkNotif(m.user));
            return;
          }
          const n = notifFromMessage(m);
          if (n && bits.allow(m.login, Date.now())) h.onNotif(n);
        },
        onEvent: (e) => gifts.keep(e) && h.onNotif(notifFromEvent(e)),
        onStatus: (st) => h.onStatus?.(st),
      });
    })
    .catch(() => h.onStatus?.("nochannel"));

  return () => {
    closed = true;
    off();
    chat?.close();
  };
}

export interface BarreDisplay {
  apply(s: BarreState): void;
  notify(n: Notif): void;
  /** Se termine avec le bug, qu'il finisse ou qu'il soit arrêté. */
  bug(id: BugId, user: string, o?: RunOpts): Promise<void>;
  /** Le bug d'un viewer rebondit sur le bouclier. */
  blocked(user: string): void;
  /** Arrête tout de suite les bugs en cours, image et son. */
  stop(): void;
  /** Créations acceptées. Une création retirée pendant qu'elle passe s'arrête aussitôt. */
  creations(pool: Pool): void;
  /** Tout couper : plus rien des viewers ne s'affiche, jusqu'à la reprise. */
  coupe(on: boolean): void;
  son: SonEngine;
}

const POWER = `<svg viewBox="0 0 24 24"><path d="M12 3v8"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/></svg>`;

/** `jeu` : scène de jeu en plein écran, sans la barre ; le reste ne change pas. */
export function mountBarre(root: HTMLElement, actorId: string, opts: { live?: boolean; jeu?: boolean; son?: boolean; onNotif?: (n: Notif) => void } = {}): BarreDisplay {
  injectStyleOnce();
  root.classList.add("kb");
  root.classList.toggle("jeu", !!opts.jeu);
  const bar = document.createElement("div");
  bar.className = "bar";
  bar.innerHTML = `<div class="pw">${POWER}</div><div class="tabs"></div><div class="corner"><div class="fill"></div><div class="msg"></div></div>`;
  const veil = document.createElement("div");
  veil.className = "veil";
  root.append(veil, bar);
  const tabsEl = bar.querySelector<HTMLElement>(".tabs")!;
  const corner = bar.querySelector<HTMLElement>(".corner")!;
  const msgEl = corner.querySelector<HTMLElement>(".msg")!;

  const guard = new FlashGuard(3, 1000);
  let state: BarreState = DEFAULT_BARRE;
  let shown = new Set<string>();
  let tabsKey = "";
  let lastStop = 0;
  const reduced = () => state.intensity === "reduced";
  const son = createSon(opts.son ? "source" : "muet");
  preloadKit();
  /** Scène de jeu : garde la barre visible. Plusieurs bugs peuvent la demander en même temps. */
  let ups = 0;
  const holdUp = () => {
    ups++;
    bar.classList.add("up");
    let done = false;
    return () => {
      if (done) return;
      done = true;
      if (!--ups) bar.classList.remove("up");
    };
  };
  const buttons = createButtons();
  const faultLayer = document.createElement("div");
  faultLayer.className = "k-fx";
  root.insertBefore(faultLayer, bar);
  /** Résultat hors d'un bug en cours (panne réparée, barre redressée). */
  const sayAs = (bug: BugId): Fx["note"] => (title, text, tone = "ok", sound) => {
    if (sound !== null) son.of(bug)(sound ?? (tone === "bad" ? "alert" : "info"));
    note(title, text, tone);
  };
  const faultsUi = createFaultDisplay({ layer: faultLayer, reduced, son, note: sayAs("popups"), play: (bug, effect, user, o) => void runner.run(bug, effect, user, o) });
  const intrusionUi = createIntrusionDisplay({ root, bar, reduced, son });
  const effetsUi = createEffets({ root, bar, jeu: !!opts.jeu, reduced, son, note: sayAs("projectile"), holdUp });
  const epreuveUi = createEpreuveDisplay({ root, bar, reduced, son, noteAs: sayAs, holdUp });

  // ---------- Programme ----------
  const renderTabs = (names: string[], animate = true) => {
    tabsEl.innerHTML = "";
    const keys = new Set<string>();
    names.forEach((name, i) => {
      const key = `${i === 0 ? "c" : "n"}:${name}`;
      keys.add(key);
      const t = document.createElement("div");
      t.className = "tab";
      if (animate && !shown.has(key)) t.classList.add("in");
      t.style.animationDelay = `${i * 70}ms`;
      t.textContent = name;
      tabsEl.appendChild(t);
    });
    shown = keys;
  };
  const programNames = () => [state.current.name, ...state.next.map((i) => i.name)].filter(Boolean);

  const apply = (s: BarreState) => {
    state = s;
    root.classList.toggle("reduced", s.intensity === "reduced");
    son.set(s.son);
    son.reduced(reduced());
    if (s.effets.stop > lastStop) stop();
    lastStop = s.effets.stop;
    // L'état arrive aussi à chaque signal de Défense : on ne redessine que ce qui change.
    const names = JSON.stringify(programNames());
    if (names !== tabsKey) renderTabs(programNames());
    tabsKey = names;
    buttons.sync(s.faults);
    faultsUi.sync(s.faults.filter((f) => f.kind !== "bouton"), new Set((s.intrusion?.attacks ?? []).map((a) => attackOf(a.seq))));
    intrusionUi.sync(s);
    effetsUi.sync(s.effets);
    epreuveUi.sync(s);
  };

  // ---------- Notifications (une à la fois) ----------
  const queue = new NotifQueue();
  let busy = false;
  let shownNotif: Notif | null = null;
  let holdUntil = 0;

  let coupee = false;

  const flashVeil = () => {
    if (coupee) return;
    const hard = !reduced() && guard.take();
    veil.classList.toggle("fade", !hard);
    veil.classList.add("on");
    setTimeout(() => {
      const hard2 = !reduced() && guard.take();
      veil.classList.toggle("fade", !hard2);
      veil.classList.remove("on");
    }, 160);
  };

  /** Pop-up « ouverte depuis le coin » à (x, y). Renvoie une fonction qui la referme. */
  const popup = (n: Notif, x: number, y: number, title?: string): (() => void) => {
    if (coupee) return () => {};
    const el = document.createElement("div");
    el.className = "pop";
    el.style.setProperty("--nc", n.color);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    // Départ : le coin de la barre (en bas à droite).
    el.style.setProperty("--fx", `${W - 220 - x}px`);
    el.style.setProperty("--fy", `${H - BAR_H / 2 - y}px`);
    el.innerHTML = `<div class="tt">${esc(title ?? n.title)}<i><em>_</em><em>□</em><em>×</em></i></div><div class="bd"><div class="l"><b>${esc(n.who)}</b> ${esc(n.text)}</div></div>`;
    root.insertBefore(el, bar);
    // Lecture forcée de la mise en page : la transition part de l'état « fermé ».
    void el.offsetWidth;
    el.classList.add("on");
    if (!reduced()) el.classList.add("shake");
    return () => {
      el.classList.remove("on", "shake");
      setTimeout(() => el.remove(), 500);
    };
  };

  const fillCorner = (n: Notif) => {
    corner.style.setProperty("--nc", n.color);
    msgEl.innerHTML = `<b>${esc(n.title)}</b><span>${n.who ? `${esc(n.who)} · ` : ""}${esc(n.text)}</span>`;
    corner.classList.add("on");
    shownNotif = n;
    if (n.bug) son.of(n.bug)(ALARM.has(n.bug) ? "alert" : "info");
    corner.classList.toggle("big", n.level === 3 && !reduced());
  };
  const emptyCorner = () => {
    shownNotif = null;
    corner.classList.remove("on", "glitch", "big");
  };

  const raidChaos = async (n: Notif) => {
    if (!reduced()) corner.classList.add("glitch");
    await wait(900);
    flashVeil();
    const count = n.level === 3 ? 16 : n.level === 2 ? 6 + Math.min(4, Math.floor((n.count ?? 0) / 20)) : 3;
    const lines = ["a rejoint le système", "connexion établie", "nouvel utilisateur actif", "synchronisation en cours", "session ouverte"];
    const titles = ["CONNEXION ENTRANTE", "NOUVEL UTILISATEUR", "ACCÈS AUTORISÉ", "SYNCHRONISATION", "RÉSEAU SATURÉ"];
    const closers: (() => void)[] = [];
    for (let i = 0; i < count; i++) {
      const x = Math.round(60 + Math.random() * (W - 640));
      const y = Math.round(60 + Math.random() * (H - BAR_H - 320));
      closers.push(popup({ ...n, text: i === 0 ? n.text : lines[Math.floor(Math.random() * lines.length)] }, x, y, titles[i % titles.length]));
      await wait(reduced() ? 260 : 170);
    }
    await wait(2600);
    for (const c of closers) {
      c();
      await wait(140);
    }
  };

  const nextNotif = async () => {
    const n = queue.shift();
    if (!n) {
      busy = false;
      return;
    }
    busy = true;
    opts.onNotif?.(n);
    fillCorner(n);
    if (n.kind === "raid") await raidChaos(n);
    else if (n.popup && n.kind !== "bug") {
      await wait(700);
      const close = popup(n, Math.round((W - 520) / 2), 330);
      await wait(4200);
      close();
    } else {
      holdUntil = performance.now() + (n.level === 3 ? 6500 : HOLD_MS);
      // Un résultat arrivé entre-temps repousse la fin.
      for (let left; (left = holdUntil - performance.now()) > 0; ) await wait(left);
    }
    emptyCorner();
    await wait(650);
    nextNotif();
  };

  const notify = (n: Notif) => {
    if (coupee) return;
    queue.push(n);
    if (!busy) nextNotif();
  };

  /** Résultat d'un bug : prend la place de son annonce, sinon attend son tour. */
  const note = (title: string, text: string, tone: "ok" | "bad") => {
    const n = resultNotif(title, text, tone);
    if (shownNotif?.kind !== "bug") return notify(n);
    fillCorner(n);
    holdUntil = performance.now() + HOLD_MS;
  };

  // ---------- Bugs payés ----------
  const runner = createRunner({ root, bar, jeu: !!opts.jeu, reduced, son, note, holdUp, button: (attack) => buttons.of(attack, serverNow()) });
  const stop = () => {
    runner.stop();
    faultsUi.clear();
    epreuveUi.clear();
  };

  const effects: Partial<Record<BugId, Effect>> = { ...EFFECTS, popups: faultsUi.localPopups, captcha: faultsUi.localCaptcha };

  const bug = async (id: BugId, user: string, o?: RunOpts) => {
    if (coupee) return;
    preload(id);
    const effect = effects[id];
    if (!effect) return;
    // Création inconnue de cette source : un texte de la maison passe à sa place.
    const creation = o?.creation && pool[o.creation] ? o.creation : undefined;
    const made = pool[creation ?? ""];
    await runner.run(id, effect, user, { ...o, creation, ad: o?.ad ?? adOf(made) ?? undefined, petit: o?.petit ?? petitOf(made) ?? undefined });
  };

  const blocked = (user: string) => void runner.run("surcharge", bloque, user, { now: true, quiet: true });

  let pool: Pool = {};
  const creations = (p: Pool) => {
    for (const id of Object.keys(pool)) if (!p[id]) faultsUi.forget(id);
    pool = p;
    for (const id of runner.creations()) if (!pool[id]) runner.stopCreation(id);
  };

  const coupe = (on: boolean) => {
    coupee = on;
    if (!on) return;
    while (queue.shift());
    stop();
    root.querySelectorAll(".pop").forEach((p) => p.remove());
    emptyCorner();
  };

  apply(state);
  if (opts.live !== false && actorId) {
    firebaseAtelier(actorId).watchPool(creations);
    listenBarreSources(actorId, { onNotif: notify, onBug: (id, user, o) => void bug(id, user, o), onBlocked: blocked, onState: apply });
  }
  return { apply, notify, bug, blocked, stop, creations, coupe, son };
}
