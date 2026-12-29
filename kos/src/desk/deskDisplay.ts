import { ref, get } from "firebase/database";
import { db } from "../firebase";
import { connectChat, type ChatConnection, type ChatMessage } from "../twitch/chat";
import { serverNow } from "../relog/serverTime";
import { FlashGuard, alertFromEvent, alertFromMessage, isLurkCommand, testAlert, type DeskAlert } from "./alerts";
import {
  DEFAULT_DESK,
  EVENT_FRESH_MS,
  H,
  LAYOUT_MS,
  SLIDE_TOTAL,
  TASKBAR_H,
  W,
  WIN_IDS,
  chatVisible,
  easeInOut,
  holeOf,
  layoutRects,
  lerpRect,
  slideOffset,
  watchDesk,
  type DeskEvent,
  type DeskState,
  type Rect,
  type WinId,
} from "./model";

// Source OBS du Bureau K-OS (1920 × 1080). Fond d'écran opaque partout, sauf
// dans les « trous » des fenêtres jeu et cam, où passent les vraies sources
// OBS placées dessous. Lecture seule : tout est piloté par le dock (bureau.html).

const NS = "http://www.w3.org/2000/svg";

const STYLE = `
.kd { position: absolute; inset: 0; width: ${W}px; height: ${H}px; overflow: hidden; font-family: "Inter", "Segoe UI", sans-serif; color: #eef2ff; }
.kd svg.wall { position: absolute; inset: 0; }
.kd svg.wall .icons { transition: opacity .5s; }
.kd.focus svg.wall .icons { opacity: 0; }
.kd .win { position: absolute; box-sizing: border-box; border: 2px solid #00d4ff; box-shadow: 0 0 0 1px rgba(0,0,0,.6), 0 18px 40px rgba(0,0,10,.45); will-change: left, top, width, height; transition: opacity .45s; }
.kd .win.off { opacity: 0; }
.kd .bar { position: absolute; left: 0; right: 0; top: 0; height: 34px; display: flex; align-items: center; gap: 12px; padding: 0 8px 0 12px; background: #000; }
.kd .bar .ico { width: 30px; height: 11px; flex: none; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 14'%3E%3Cg fill='%2300d4ff'%3E%3Cpath d='M6 0h7L7 14H0z'/%3E%3Cpath d='M19 0h7l-6 14h-7z'/%3E%3Cpath d='M32 0h7l-6 14h-7z'/%3E%3C/g%3E%3C/svg%3E") no-repeat center / contain; }
.kd .bar .t { text-transform: uppercase; flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font: 400 13px "MADE Outer Sans Alt", "MADE Outer Sans", "Michroma", sans-serif; letter-spacing: 3.5px; color: #fff; }
.kd .bar .btns { display: flex; gap: 6px; flex: none; }
.kd .bar .btns i { display: grid; place-items: center; width: 22px; height: 20px; border: 1px solid rgba(0,212,255,.55); color: #00d4ff; font: 700 12px/1 "JetBrains Mono", Consolas, monospace; font-style: normal; }
.kd .bar .btns i:last-child { border-color: rgba(255,84,112,.7); color: #ff5470; }
.kd .win.attn .bar { transition: background .6s; background: #3a0614; }
/* Contenu du chat */
.kd .chat .body { position: absolute; left: 0; right: 0; top: 34px; bottom: 0; background: rgba(3, 8, 50, 0.94); display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden; padding: 10px 14px 12px; gap: 6px; }
.kd .chat .ln { font: 500 19px/1.35 "Inter", "Segoe UI", sans-serif; overflow-wrap: anywhere; animation: kd-in .3s ease-out; }
.kd .chat .ln b { color: var(--uc, #00d4ff); font-weight: 700; }
.kd .chat .ln .p { color: #5c6ab8; font: 600 14px "JetBrains Mono", Consolas, monospace; margin-right: 6px; }
.kd .chat .sys { font: 600 14px "JetBrains Mono", Consolas, monospace; color: #8f9ad6; }
.kd .chat .sys.ok { color: #3dffb0; }
@keyframes kd-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
/* Barre des tâches */
.kd .tb { position: absolute; left: 0; right: 0; bottom: 0; height: ${TASKBAR_H}px; display: flex; align-items: center; gap: 8px; padding: 0 16px 0 0; background: rgba(0,0,0,.92); border-top: 2px solid #00d4ff; transition: transform .5s cubic-bezier(.2,.8,.3,1); font: 600 15px "JetBrains Mono", Consolas, monospace; }
.kd .tb.off { transform: translateY(${TASKBAR_H + 10}px); }
.kd .tb .start { display: flex; align-items: center; gap: 10px; height: 100%; padding: 0 22px 0 18px; background: #00d4ff; color: #00102a; font: 400 17px "MADE Outer Sans Alt", "MADE Outer Sans", "Michroma", sans-serif; letter-spacing: 4px; clip-path: polygon(0 0, 100% 0, calc(100% - 14px) 100%, 0 100%); }
.kd .tb .start i { width: 30px; height: 12px; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 14'%3E%3Cg fill='%2300102a'%3E%3Cpath d='M6 0h7L7 14H0z'/%3E%3Cpath d='M19 0h7l-6 14h-7z'/%3E%3Cpath d='M32 0h7l-6 14h-7z'/%3E%3C/g%3E%3C/svg%3E") no-repeat center / contain; }
.kd .tb .tasks { display: flex; gap: 6px; margin-left: 6px; min-width: 0; }
.kd .tb .task { display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 16px; border: 1px solid rgba(0,212,255,.35); background: rgba(0,212,255,.08); color: #c4cdf3; white-space: nowrap; max-width: 260px; overflow: hidden; text-overflow: ellipsis; font: 400 12px "MADE Outer Sans Alt", "MADE Outer Sans", "Michroma", sans-serif; letter-spacing: 2px; }
.kd .tb .task.on { color: #fff; border-color: #00d4ff; box-shadow: inset 0 -3px 0 #00d4ff; background: rgba(0,212,255,.16); }
.kd .tb .task.virus { color: #ff8297; border-color: #ff5470; box-shadow: inset 0 -3px 0 #ff5470; }
.kd .tb .push { margin-left: auto; }
.kd .tb .sleep { position: relative; display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 14px; border: 1px solid rgba(140,165,255,.3); color: #9fb0ff; }
.kd .tb .sleep.zero { opacity: .5; }
.kd .tb .sleep b { color: #fff; }
.kd .tb .note { position: absolute; right: 0; bottom: 50px; width: max-content; max-width: 420px; padding: 10px 14px; background: rgba(3,8,50,.96); border: 2px solid #00d4ff; color: #eef2ff; font: 500 16px "Inter", "Segoe UI", sans-serif; opacity: 0; transform: translateY(10px); transition: opacity .35s, transform .35s; }
.kd .tb .note.on { opacity: 1; transform: none; }
.kd .tb .note b { color: #00d4ff; }
.kd .tb .sig { color: #3dffb0; padding: 0 6px; }
.kd .tb .sig.bad { color: #ffcc33; }
.kd .tb .clock { color: #fff; font-size: 20px; font-variant-numeric: tabular-nums; padding-left: 10px; border-left: 1px solid rgba(140,165,255,.3); }
/* Pop-up ERREUR SYSTÈME */
.kd .alert { position: absolute; left: 50%; top: 300px; width: 640px; margin-left: -320px; box-sizing: border-box; border: 2px solid #ff5470; background: rgba(3, 8, 50, 0.97); box-shadow: 0 0 0 1px #000, 0 0 40px rgba(255,84,112,.35), 0 30px 60px rgba(0,0,10,.6); opacity: 0; transform: scale(.94); transition: opacity .35s, transform .35s cubic-bezier(.2,.9,.3,1.3); z-index: 20; }
.kd .alert.on { opacity: 1; transform: none; }
.kd .alert.on.shake { animation: kd-shake .55s linear; }
.kd .alert .bar { background: #ff5470; position: relative; }
.kd .alert .bar .t { color: #000; }
.kd .alert .bar .btns i { border-color: rgba(0,0,0,.5); color: #000; }
.kd .alert .bar .btns i:last-child { border-color: #000; color: #000; }
.kd .alert .in { display: grid; grid-template-columns: 74px 1fr; gap: 18px; padding: 52px 28px 26px; align-items: center; }
.kd .alert .sign { width: 74px; height: 66px; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 74 66'%3E%3Cpath d='M37 3 71 63H3z' fill='none' stroke='%23ff5470' stroke-width='5' stroke-linejoin='round'/%3E%3Cpath d='M37 24v20' stroke='%23ff5470' stroke-width='6' stroke-linecap='round'/%3E%3Ccircle cx='37' cy='53' r='3.5' fill='%23ff5470'/%3E%3C/svg%3E") no-repeat center / contain; }
.kd .alert .k { font: 400 13px "MADE Outer Sans Alt", "MADE Outer Sans", "Michroma", sans-serif; letter-spacing: 3px; color: #ff8297; margin-bottom: 6px; }
.kd .alert .l { font: 700 30px/1.2 "Inter", "Segoe UI", sans-serif; color: #fff; overflow-wrap: anywhere; }
.kd .alert .l b { color: #00d4ff; }
.kd .alert .d { margin-top: 8px; font: 500 17px/1.35 "Inter", "Segoe UI", sans-serif; color: #c4cdf3; overflow-wrap: anywhere; }
.kd .alert .ok { grid-column: 2; justify-self: end; margin-top: 6px; padding: 6px 26px; border: 1px solid #00d4ff; font: 600 15px "JetBrains Mono", Consolas, monospace; color: #00d4ff; }
@keyframes kd-shake { 0%,100% { translate: 0 0; } 10% { translate: -14px 3px; } 20% { translate: 12px -4px; } 30% { translate: -10px 2px; } 40% { translate: 9px 3px; } 50% { translate: -7px -2px; } 60% { translate: 6px 2px; } 70% { translate: -4px 0; } 85% { translate: 2px 0; } }
/* Virus : fenêtre qui tremble / glitche (déplacements seulement, aucune variation de luminosité). */
.kd .win.shake { animation: kd-shake .6s linear 2; }
.kd .win.glitch { animation: kd-glitch 1.2s steps(1, end); }
@keyframes kd-glitch {
  0% { translate: 0 0; clip-path: inset(0); }
  8% { translate: -18px 0; clip-path: inset(10% 0 55% 0); }
  16% { translate: 14px 4px; clip-path: inset(40% 0 20% 0); }
  24% { translate: 0 0; clip-path: inset(0); }
  36% { translate: 22px -3px; clip-path: inset(65% 0 5% 0); }
  44% { translate: -9px 0; clip-path: inset(0 0 70% 0); }
  52% { translate: 0 0; clip-path: inset(0); }
  70% { translate: -12px 2px; clip-path: inset(25% 0 45% 0); }
  80% { translate: 6px 0; clip-path: inset(0); }
  100% { translate: 0 0; clip-path: inset(0); }
}
/* virus.exe */
.kd .virus { z-index: 15; border-color: #ff5470; background: rgba(3, 8, 50, 0.97); }
.kd .virus .bar .t { color: #ff8297; }
.kd .virus .vb { position: absolute; left: 0; right: 0; top: 34px; bottom: 0; padding: 18px 22px; font: 600 16px/1.5 "JetBrains Mono", Consolas, monospace; color: #c4cdf3; }
.kd .virus .vb pre { margin: 0 0 12px; color: #ff5470; font: 700 15px/1.15 "JetBrains Mono", Consolas, monospace; }
.kd .virus .pg { height: 16px; border: 1px solid #ff5470; margin-top: 10px; }
.kd .virus .pg i { display: block; height: 100%; width: 0; background: repeating-linear-gradient(90deg, #ff5470 0 14px, transparent 14px 18px); }
/* Écran bleu */
.kd .bsod { position: absolute; inset: 0; z-index: 40; background: #0b2fd8; color: #fff; padding: 180px 220px; box-sizing: border-box; opacity: 0; pointer-events: none; }
.kd .bsod.on { opacity: 1; }
.kd .bsod.fade { transition: opacity .45s; }
.kd .bsod .sad { font: 300 200px/1 "Segoe UI", "Inter", sans-serif; margin-bottom: 40px; }
.kd .bsod p { font: 400 34px/1.4 "Segoe UI", "Inter", sans-serif; max-width: 1300px; margin: 0 0 30px; }
.kd .bsod small { display: block; font: 400 20px/1.6 "Segoe UI", "Inter", sans-serif; opacity: .9; }
/* Petit voile plein écran pour l'arrivée du virus (flash compté par le garde-fou). */
.kd .veil { position: absolute; inset: 0; z-index: 39; background: #ff5470; opacity: 0; pointer-events: none; }
.kd .veil.on { opacity: .28; }
.kd.coupe :is(.bsod, .veil, .alert, .win.virus) { display: none; }
.kd .veil.fade { transition: opacity .4s; }
/* Intensité réduite : ni tremblements ni glitchs. */
.kd.reduced .win.shake, .kd.reduced .win.glitch, .kd.reduced .alert.on.shake { animation: none; }
`;

function injectStyleOnce() {
  if (document.getElementById("kd-style")) return;
  const s = document.createElement("style");
  s.id = "kd-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** Petit générateur pseudo-aléatoire déterministe (positions tirées du n° d'événement). */
const rand = (seed: number) => {
  let x = (seed * 2654435761) >>> 0;
  return () => ((x = (x * 1103515245 + 12345) >>> 0) / 4294967296);
};

/** Fond d'écran K-OS, masqué par les trous. Renvoie les rectangles du masque à animer. */
function buildWallpaper(root: HTMLElement): Record<"game" | "cam", SVGRectElement> {
  const s = svg("svg", { class: "wall", width: W, height: H, viewBox: `0 0 ${W} ${H}` });
  const defs = svg("defs");
  defs.innerHTML = `
    <linearGradient id="kd-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#020652"/><stop offset=".55" stop-color="#030a6e"/><stop offset="1" stop-color="#0b25c9"/>
    </linearGradient>
    <radialGradient id="kd-glow" cx=".72" cy=".2" r=".7">
      <stop offset="0" stop-color="#00d4ff" stop-opacity=".18"/><stop offset="1" stop-color="#00d4ff" stop-opacity="0"/>
    </radialGradient>
    <pattern id="kd-grid" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M48 0H0V48" fill="none" stroke="#8ca5ff" stroke-opacity=".09" stroke-width="1"/>
    </pattern>
    <pattern id="kd-scan" width="4" height="4" patternUnits="userSpaceOnUse">
      <rect width="4" height="1" fill="#000" fill-opacity=".16"/>
    </pattern>`;
  const mask = svg("mask", { id: "kd-holes", maskUnits: "userSpaceOnUse", x: 0, y: 0, width: W, height: H });
  mask.appendChild(svg("rect", { x: 0, y: 0, width: W, height: H, fill: "#fff" }));
  const game = svg("rect", { fill: "#000" });
  const cam = svg("rect", { fill: "#000" });
  mask.append(game, cam);
  defs.appendChild(mask);
  s.appendChild(defs);

  const g = svg("g", { mask: "url(#kd-holes)" });
  g.appendChild(svg("rect", { width: W, height: H, fill: "url(#kd-bg)" }));
  g.appendChild(svg("rect", { width: W, height: H, fill: "url(#kd-glow)" }));
  g.appendChild(svg("rect", { width: W, height: H, fill: "url(#kd-grid)" }));
  // Logo fantôme au centre.
  const logo = svg("g", { opacity: 0.1, transform: `translate(${W / 2} ${H / 2 + 40})` });
  logo.innerHTML = `
    <text text-anchor="middle" font-family="MADE Outer Sans Alt, MADE Outer Sans, Michroma, sans-serif" font-size="230" letter-spacing="40" fill="#fff">K-OS</text>
    <g fill="#00d4ff" transform="translate(-190 60) scale(9.5)"><path d="M6 0h7L7 14H0z"/><path d="M19 0h7l-6 14h-7z"/><path d="M32 0h7l-6 14h-7z"/></g>`;
  g.appendChild(logo);
  // Icônes du bureau (visibles sous les fenêtres jeu/cam selon la disposition).
  const iconsG = svg("g", { class: "icons" });
  g.appendChild(iconsG);
  const icons = ["RE:LOG", "K-NET", "VIRUS.EXE", "CORBEILLE"];
  icons.forEach((label, i) => {
    const x = 40 + i * 128;
    const y = 878;
    const ic = svg("g", { transform: `translate(${x} ${y})` });
    const red = label === "VIRUS.EXE";
    ic.innerHTML = `
      <rect x="20" y="0" width="60" height="60" fill="#000" fill-opacity=".55" stroke="${red ? "#ff5470" : "#00d4ff"}" stroke-width="2"/>
      <g fill="${red ? "#ff5470" : "#00d4ff"}" transform="translate(34 24) scale(.8)"><path d="M6 0h7L7 14H0z"/><path d="M19 0h7l-6 14h-7z"/><path d="M32 0h7l-6 14h-7z"/></g>
      <text x="50" y="86" text-anchor="middle" font-family="JetBrains Mono, Consolas, monospace" font-weight="600" font-size="14" fill="#eef2ff">${label}</text>`;
    iconsG.appendChild(ic);
  });
  g.appendChild(svg("rect", { width: W, height: H, fill: "url(#kd-scan)" }));
  s.appendChild(g);
  root.appendChild(s);
  return { game, cam };
}

function windowEl(id: string, extra = ""): HTMLElement {
  const el = document.createElement("div");
  el.className = `win ${extra}`.trim();
  el.dataset.win = id;
  el.innerHTML = `<div class="bar"><i class="ico"></i><span class="t"></span><span class="btns"><i>_</i><i>□</i><i>×</i></span></div>`;
  return el;
}

export interface DeskDisplay {
  /** Applique un état (aperçu sans Firebase). */
  apply(s: DeskState): void;
  /** Joue un événement tout de suite (aperçu). */
  play(e: DeskEvent): void;
  /** Affiche une alerte (passe par la file). */
  alert(a: DeskAlert): void;
  /** La Barre K-OS prend le relais : barre des tâches masquée, alertes du chat coupées. */
  setHandover(on: boolean): void;
  /** Tout couper : virus, écran bleu et alertes masqués, plus rien ne se joue. */
  setCoupe(on: boolean): void;
}

export function mountDesk(root: HTMLElement, actorId: string, opts: { live?: boolean } = {}): DeskDisplay {
  injectStyleOnce();
  root.classList.add("kd");
  const holes = buildWallpaper(root);

  const wins: Record<WinId, HTMLElement> = {
    game: windowEl("game"),
    cam: windowEl("cam"),
    chat: windowEl("chat", "chat"),
  };
  const chatBody = document.createElement("div");
  chatBody.className = "body";
  wins.chat.appendChild(chatBody);
  // Ordre : jeu, puis chat, puis cam (la cam passe par-dessus le jeu en Focus).
  root.append(wins.game, wins.chat, wins.cam);

  // Barre des tâches
  const tb = document.createElement("div");
  tb.className = "tb";
  tb.innerHTML = `<div class="start"><i></i>K-OS</div><div class="tasks"></div><div class="push"></div>
    <div class="sleep zero"><span>💤</span><span>processus en veille : <b>0</b></span><div class="note"></div></div>
    <span class="sig">● signal stable</span><span class="clock"></span>`;
  root.appendChild(tb);
  const tasksEl = tb.querySelector<HTMLElement>(".tasks")!;
  const sleepEl = tb.querySelector<HTMLElement>(".sleep")!;
  const noteEl = tb.querySelector<HTMLElement>(".note")!;
  const sigEl = tb.querySelector<HTMLElement>(".sig")!;
  const clockEl = tb.querySelector<HTMLElement>(".clock")!;
  const tick = () => (clockEl.textContent = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }));
  tick();
  setInterval(tick, 5000);

  // Couches du virus
  const veil = document.createElement("div");
  veil.className = "veil";
  const bsod = document.createElement("div");
  bsod.className = "bsod";
  bsod.innerHTML = `<div class="sad">:(</div><p>K-OS a rencontré un problème et doit redémarrer. Le virus collecte quelques informations sur ton stream, puis tout reviendra comme avant.</p><small>Infection : <span class="pc">0</span> % effectuée<br/>Code d'arrêt : KOS_VIRUS_OVERFLOW</small>`;
  root.append(veil, bsod);

  const guard = new FlashGuard(3, 1000);
  let state: DeskState = { ...DEFAULT_DESK, titles: { ...DEFAULT_DESK.titles }, show: { ...DEFAULT_DESK.show } };

  // ---------- Géométrie animée ----------
  let cur = layoutRects(state.layout);
  let from = cur;
  let target = cur;
  let tweenStart = 0;
  let slide: { win: WinId; seq: number; start: number } | null = null;
  let raf = 0;

  const place = (el: HTMLElement, r: Rect) => {
    el.style.left = `${r.x}px`;
    el.style.top = `${r.y}px`;
    el.style.width = `${r.w}px`;
    el.style.height = `${r.h}px`;
  };
  const setHole = (el: SVGRectElement, r: Rect) => {
    const h = holeOf(r);
    el.setAttribute("x", String(h.x));
    el.setAttribute("y", String(h.y));
    el.setAttribute("width", String(Math.max(0, h.w)));
    el.setAttribute("height", String(Math.max(0, h.h)));
  };

  const frame = (now: number) => {
    raf = 0;
    const k = Math.min(1, (now - tweenStart) / LAYOUT_MS);
    const e = easeInOut(k);
    for (const id of WIN_IDS) cur[id] = lerpRect(from[id], target[id], e);
    const shown: Record<WinId, Rect> = { game: { ...cur.game }, cam: { ...cur.cam }, chat: { ...cur.chat } };
    let sliding = false;
    if (slide) {
      const t = now - slide.start;
      if (t >= SLIDE_TOTAL) slide = null;
      else {
        sliding = true;
        const o = slideOffset(slide.seq, t);
        shown[slide.win].x += o.dx;
        shown[slide.win].y += o.dy;
      }
    }
    for (const id of WIN_IDS) place(wins[id], shown[id]);
    setHole(holes.game, shown.game);
    setHole(holes.cam, shown.cam);
    if (k < 1 || sliding) raf = requestAnimationFrame(frame);
  };
  const animate = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };

  // ---------- État ----------
  // Relais de la Barre K-OS : elle affiche le programme et les notifications à la place du Bureau.
  let handover = false;
  let coupe = false;
  const chatAlerts = () => state.alerts && !handover && !coupe;
  const render = (s: DeskState) => {
    const prev = state;
    state = s;
    root.classList.toggle("reduced", s.intensity === "reduced");
    root.classList.toggle("focus", s.layout === "focus");
    for (const id of WIN_IDS) wins[id].querySelector(".bar .t")!.textContent = s.titles[id];
    wins.chat.classList.toggle("off", !chatVisible(s));
    tb.classList.toggle("off", !s.show.taskbar || handover);
    renderTasks();
    if (prev.layout !== s.layout || !raf) {
      from = { game: { ...cur.game }, cam: { ...cur.cam }, chat: { ...cur.chat } };
      target = layoutRects(s.layout);
      tweenStart = performance.now();
      animate();
    }
  };

  const virusTasks = new Set<string>();
  const renderTasks = () => {
    const list: { t: string; on?: boolean; virus?: boolean }[] = [{ t: state.titles.game, on: true }, { t: state.titles.cam }];
    if (chatVisible(state)) list.push({ t: state.titles.chat });
    for (const v of virusTasks) list.push({ t: v, virus: true });
    tasksEl.innerHTML = list.map((x) => `<div class="task${x.on ? " on" : ""}${x.virus ? " virus" : ""}">${esc(x.t)}</div>`).join("");
  };

  // ---------- Alertes (une à la fois) ----------
  const queue: DeskAlert[] = [];
  let showing = false;
  const alertEl = document.createElement("div");
  alertEl.className = "alert";
  root.appendChild(alertEl);
  const nextAlert = () => {
    const a = queue.shift();
    if (!a) {
      showing = false;
      return;
    }
    showing = true;
    const line = esc(a.line).replace("{who}", `<b>${esc(a.who)}</b>`);
    alertEl.innerHTML = `<div class="bar"><i class="ico"></i><span class="t">ERREUR SYSTÈME · ${esc(a.code)}</span><span class="btns"><i>_</i><i>□</i><i>×</i></span></div>
      <div class="in"><div class="sign"></div><div><div class="k">${esc(a.title)}</div><div class="l">${line}</div>${a.detail ? `<div class="d">${esc(a.detail)}</div>` : ""}</div><div class="ok">OK</div></div>`;
    alertEl.classList.remove("on", "shake");
    void alertEl.offsetWidth;
    alertEl.classList.add("on");
    if (state.intensity === "normal") alertEl.classList.add("shake");
    setTimeout(() => {
      alertEl.classList.remove("on", "shake");
      setTimeout(nextAlert, 700);
    }, 6500);
  };
  const pushAlert = (a: DeskAlert) => {
    if (coupe) return;
    if (queue.length >= 20) queue.shift();
    queue.push(a);
    if (!showing) nextAlert();
  };

  // ---------- Événements du virus ----------
  /** Allume/éteint une couche plein écran : coupure nette si le garde-fou l'autorise, sinon fondu. */
  const toggleLayer = (el: HTMLElement, on: boolean) => {
    const hard = state.intensity === "normal" && guard.take();
    el.classList.toggle("fade", !hard);
    el.classList.toggle("on", on);
  };

  const bluescreen = () => {
    const pc = bsod.querySelector<HTMLElement>(".pc")!;
    pc.textContent = "0";
    toggleLayer(bsod, true);
    const t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 1800);
      pc.textContent = String(Math.round(k * 100));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    setTimeout(() => toggleLayer(bsod, false), 2000);
  };

  const visibleWins = (): WinId[] => (chatVisible(state) ? WIN_IDS : ["game", "cam"]);
  const pickWin = (text: string | undefined, seq: number): WinId => {
    const ok = visibleWins();
    if (text && (ok as string[]).includes(text)) return text as WinId;
    return ok[Math.floor(rand(seq)() * ok.length)];
  };

  const glitch = (win: WinId) => {
    const el = wins[win];
    if (state.intensity === "reduced") {
      // Pas de mouvement : la barre de titre rougit doucement, puis revient.
      el.classList.add("attn");
      setTimeout(() => el.classList.remove("attn"), 1600);
      return;
    }
    const cls = Math.random() < 0.5 ? "glitch" : "shake";
    el.classList.remove("glitch", "shake");
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), 1300);
  };

  let virusN = 0;
  const virusWindow = (seq: number) => {
    const r = rand(seq);
    const w = 560;
    const h = 300;
    const x = Math.round(80 + r() * (W - w - 160));
    const y = Math.round(80 + r() * (H - TASKBAR_H - h - 160));
    const name = `VIRUS.EXE${virusN++ ? ` (${virusN})` : ""}`;
    const el = windowEl("virus", "virus");
    el.querySelector(".bar .t")!.textContent = name;
    place(el, { x, y, w, h });
    const body = document.createElement("div");
    body.className = "vb";
    body.innerHTML = `<pre>  ▄▀▀▀▀▄   K-OS//VIRUS
 █ ▀  ▀ █  souche inconnue
 █  ▄▄  █
  ▀▄▄▄▄▀</pre><div class="st">Infection du bureau en cours…</div><div class="pg"><i></i></div>`;
    el.appendChild(body);
    el.style.opacity = "0";
    root.appendChild(el);
    toggleLayer(veil, true);
    setTimeout(() => toggleLayer(veil, false), 160);
    virusTasks.add(name);
    renderTasks();
    requestAnimationFrame(() => {
      el.style.opacity = "1";
      if (state.intensity === "normal") el.classList.add("shake");
    });
    const bar = body.querySelector<HTMLElement>(".pg i")!;
    const st = body.querySelector<HTMLElement>(".st")!;
    const t0 = performance.now();
    const DUR = 5200;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / DUR);
      bar.style.width = `${Math.round(k * 100)}%`;
      if (k < 1) requestAnimationFrame(step);
      else st.textContent = "Infection terminée. Bonne chance.";
    };
    requestAnimationFrame(step);
    setTimeout(() => {
      el.style.opacity = "0";
      setTimeout(() => {
        el.remove();
        virusTasks.delete(name);
        if (!virusTasks.size) virusN = 0;
        renderTasks();
      }, 500);
    }, DUR + 1400);
  };

  const play = (e: DeskEvent) => {
    if (coupe) return;
    switch (e.kind) {
      case "bluescreen":
        return bluescreen();
      case "virus":
        return virusWindow(e.seq);
      case "glitch":
        return glitch(pickWin(e.text, e.seq));
      case "slide":
        slide = { win: pickWin(e.text, e.seq), seq: e.seq, start: performance.now() };
        return animate();
      case "test":
        return pushAlert(testAlert(e.text ?? "sub"));
    }
  };

  // ---------- Chat ----------
  const sys = (text: string, ok = false) => {
    const d = document.createElement("div");
    d.className = `sys${ok ? " ok" : ""}`;
    d.textContent = `> ${text}`;
    addLine(d);
  };
  const addLine = (el: HTMLElement) => {
    chatBody.appendChild(el);
    while (chatBody.children.length > 40) chatBody.firstElementChild?.remove();
  };
  const lurkers = new Set<string>();
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  const note = (html: string) => {
    noteEl.innerHTML = html;
    noteEl.classList.add("on");
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => noteEl.classList.remove("on"), 4500);
  };
  const renderSleep = () => {
    sleepEl.querySelector("b")!.textContent = String(lurkers.size);
    sleepEl.classList.toggle("zero", lurkers.size === 0);
  };
  const onMessage = (m: ChatMessage) => {
    if (isLurkCommand(m.text)) {
      if (!lurkers.has(m.login)) {
        lurkers.add(m.login);
        renderSleep();
        note(`💤 <b>${esc(m.user)}</b> passe en veille`);
      }
      return;
    }
    if (lurkers.delete(m.login)) {
      renderSleep();
      note(`⚡ <b>${esc(m.user)}</b> sort de veille`);
    }
    const d = document.createElement("div");
    d.className = "ln";
    d.style.setProperty("--uc", m.color ?? "#00d4ff");
    d.innerHTML = `<span class="p">&gt;</span><b>${esc(m.user)}</b> ${esc(m.text)}`;
    addLine(d);
    const a = alertFromMessage(m);
    if (a && chatAlerts()) pushAlert(a);
  };

  let chat: ChatConnection | null = null;
  const startChat = async () => {
    const snap = await get(ref(db, `registry/users/${actorId}/twitch`)).catch(() => null);
    const channel = snap?.val();
    if (typeof channel !== "string" || !channel) {
      sys("aucune chaîne Twitch reliée à ce membre");
      sigEl.textContent = "● hors réseau";
      sigEl.classList.add("bad");
      return;
    }
    sys(`connexion au canal #${channel}…`);
    chat = connectChat(channel, {
      onMessage,
      onEvent: (e) => chatAlerts() && pushAlert(alertFromEvent(e)),
      onStatus: (st) => {
        sigEl.textContent = st === "connected" ? "● signal stable" : st === "connecting" ? "● recherche du signal" : "● signal perdu";
        sigEl.classList.toggle("bad", st !== "connected");
        if (st === "connected") sys(`canal #${channel} ouvert`, true);
      },
    });
  };

  render(state);

  if (opts.live !== false && actorId) {
    let lastSeq: number | null = null;
    watchDesk(actorId, (s) => {
      render(s);
      const e = s.event;
      if (!e) return;
      if (lastSeq === null) {
        // Premier chargement : on ne rejoue que si l'événement est tout récent.
        lastSeq = e.seq;
        if (serverNow() - e.at < 4000) play(e);
        return;
      }
      if (e.seq === lastSeq) return;
      lastSeq = e.seq;
      if (serverNow() - e.at < EVENT_FRESH_MS) play(e);
    });
    startChat();
    window.addEventListener("beforeunload", () => chat?.close());
  }

  const setHandover = (on: boolean) => {
    if (on === handover) return;
    handover = on;
    render(state);
  };
  const setCoupe = (on: boolean) => {
    coupe = on;
    root.classList.toggle("coupe", on);
  };
  return { apply: render, play, alert: pushAlert, setHandover, setCoupe };
}
