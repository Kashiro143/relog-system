import { appUrl } from "../../appUrl";
import type { PetitSigne } from "../../atelier/model";
import type { Ad } from "../bugContent";
import { imageOf, texte, type Visage } from "../identite";
import type { Play, SonName } from "../son";
import { createArm } from "./arm";
import { THEME_VARS, TILE_STYLE, icon, tile, type Icon } from "./theme";

export { icon, tile, type Icon };

// Briques communes des bugs : fenêtre du K-OS, bandeau, corruption, portraits.
// Couleurs et polices sont des variables CSS, définies seulement dans theme.ts.

export type Tone = "ok" | "bad";

/** Ce qu'un bug reçoit pour jouer sa scène. */
export interface Fx {
  /** Calque du bug : retiré à la fin quoi qu'il arrive. */
  layer: HTMLElement;
  bar: HTMLElement;
  user: string;
  variant: number;
  /** Fusible grillé : ce bug compte double. */
  double: boolean;
  /** Fausse pub : à jouer à la place d'une pub maison. */
  ad?: Ad;
  /** Petit texte d'un viewer, à la place de celui de la maison. */
  petit?: PetitSigne;
  /** Bug d'une intrusion : aucune notification dans le coin. */
  quiet: boolean;
  /** Scène de jeu : la barre est cachée en bas de l'écran. */
  jeu: boolean;
  reduced: boolean;
  son: Play;
  /** Ces deux-là rejettent si le bug est arrêté. */
  wait(ms: number): Promise<void>;
  tween(ms: number, draw: (p: number, t: number) => void): Promise<void>;
  /** Message de résultat dans le coin. `son` null : le bug a déjà son propre son. */
  note(title: string, text: string, tone?: Tone, son?: SonName | null): void;
  /** Bouton de K-OS Défense : aucun, en attente, cliqué, ou fini sans clic. */
  button(): "none" | "wait" | "clic" | "fin";
  /** Scène de jeu : garde la barre visible jusqu'à la fin du bug. */
  showBar(): void;
  /** À faire à la fin du bug, même arrêté. */
  onEnd(fn: () => void): void;
}
export type Effect = (fx: Fx) => Promise<void>;

export const R = (a: number, b: number) => a + Math.random() * (b - a);
export const ease = (p: number) => 1 - (1 - p) ** 3;
export const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const shuffle = <T>(list: readonly T[]): T[] => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
export const pickFew = <T>(list: readonly T[], n: number) => shuffle(list).slice(0, n);

/** Élément depuis du HTML. Tout texte venu d'un viewer doit passer par esc(). */
export function html(code: string, parent?: HTMLElement): HTMLElement {
  const t = document.createElement("template");
  t.innerHTML = code.trim();
  const e = t.content.firstElementChild as HTMLElement;
  parent?.append(e);
  return e;
}
export const anim = (e: Element, frames: Keyframe[], ms: number, o: KeyframeAnimationOptions = {}) => e.animate(frames, { duration: ms, fill: "both", easing: "cubic-bezier(.2,.8,.2,1)", ...o });
export const fade = (e: Element, from: number, to: number, ms: number) => anim(e, [{ opacity: from }, { opacity: to }], ms, { easing: "linear" });

/** Portrait de la maison, w × h. Sans ses images privées : le logo power. */
export const portrait = (v: Visage, w: number, h = w) => {
  const src = imageOf(v);
  return `<div class="k-face" style="width:${w}px;height:${h}px${src ? `;background-image:url(${src})` : ""}">${src ? "" : icon("power")}</div>`;
};

export function preloadKit() {
  void document.fonts?.load("40px 'K 8bit'").catch(() => {});
}

const STAMP_MAX = 400;
const slide = (fx: Pick<Fx, "reduced">, e: Element, from: string, to: string, ms: number, easing?: string) =>
  fx.reduced ? fade(e, from === "none" ? 1 : 0, from === "none" ? 0 : 1, ms) : anim(e, [{ transform: from }, { transform: to }], ms, easing ? { easing } : {});
export const slideIn = (fx: Pick<Fx, "reduced">, e: Element, from = "translateX(-1920px)") => slide(fx, e, from, "none", 420);
export const slideOut = (fx: Pick<Fx, "reduced">, e: Element, to = "translateX(1920px)") => slide(fx, e, "none", to, 320, "ease-in");

export interface Win {
  el: HTMLElement;
  body: HTMLElement;
  close(): Promise<void>;
}
type WinCtx = Pick<Fx, "layer" | "reduced" | "son">;

interface WinOpts {
  x: number;
  y: number;
  w?: number;
  title: string;
  /** Titre écrit par un viewer : affiché tel quel, sans {moi}. */
  raw?: boolean;
  icon?: Icon;
  red?: boolean;
  body: string;
  son?: SonName;
}

/** La fenêtre, sans son ouverture. */
export const winHtml = (o: WinOpts) =>
  `<div class="k-win ${o.red ? "red" : ""}" style="left:${o.x}px;top:${o.y}px;width:${o.w ?? 560}px"><div class="in"><div class="off"></div><div class="tb">${icon(o.icon ?? "power")}<span>${esc(o.raw ? o.title : texte(o.title))}</span></div><div class="k-hz"></div><div class="pan">${o.body}</div></div></div>`;

/** Fenêtre du K-OS : des faisceaux descendent, elle s'ouvre dedans, des pixels restent au bord. */
export function openWin(fx: WinCtx, o: WinOpts): Win {
  const w = o.w ?? 560;
  fx.son(o.son ?? "open");
  const el = html(winHtml(o), fx.layer);
  const inner = el.firstElementChild!;
  const h = el.offsetHeight;
  if (fx.reduced) fade(el, 0, 1, 400);
  else {
    anim(inner, [{ clipPath: `inset(-20px ${w / 2}px -20px ${w / 2}px)` }, { clipPath: "inset(-20px -20px -20px -20px)" }], 420, { delay: 140 });
    for (let i = 0; i < 4; i++) {
      const b = html(`<div class="k-beam" style="left:${((i + 0.5) * w) / 4 - 9}px;width:${[18, 8, 26, 10][i]}px;height:${h + 120}px"></div>`, el);
      anim(b, [{ transform: "scaleY(0)", opacity: 1 }, { transform: "scaleY(1)", opacity: 1, offset: 0.45 }, { transform: "scaleY(1)", opacity: 0 }], 560, { delay: i * 45 }).onfinish = () => b.remove();
    }
    for (let i = 0; i < 5; i++) {
      const s = R(8, 20);
      const p = html(`<div class="k-px" style="left:${Math.random() < 0.5 ? R(-24, 10) : w - R(0, 24)}px;top:${R(40, h)}px;width:${s}px;height:${s}px"></div>`, el);
      anim(p, [{ opacity: 0, transform: "none" }, { opacity: 1, offset: 0.3 }, { opacity: 0, transform: `translateY(${-R(30, 90)}px)` }], R(700, 1300), { delay: 250, easing: "steps(7)" }).onfinish = () => p.remove();
    }
  }
  let closed: Promise<void> | null = null;
  return {
    el,
    body: el.querySelector<HTMLElement>(".pan")!,
    close: () =>
      (closed ??= new Promise((done) => {
        fx.son("close");
        if (fx.reduced) fade(el, 1, 0, 350);
        else anim(inner, [{ clipPath: "inset(-20px -20px -20px -20px)" }, { clipPath: `inset(-20px ${w / 2}px -20px ${w / 2}px)` }], 260);
        // Par minuteur : dans une source cachée, l'animation ne finirait pas.
        setTimeout(() => (el.remove(), done()), 360);
      })),
  };
}

/** Grand bandeau : réservé au résultat d'une intrusion. */
export function banner(fx: WinCtx, o: { text: string; sub?: string; danger: boolean }): { el: HTMLElement; out(): void } {
  fx.son("whoosh", 0.35);
  const el = html(
    `<div class="k-cut ${o.danger ? "danger" : ""}"><div class="b1"></div><div class="b2"><div class="bk"></div><div class="pp">${portrait("yeux", 1100, 340)}</div><div class="b3 c"></div><div class="b3"></div></div><div class="tt"><span class="i">${icon("power")}</span><div class="tw"><span class="tz">${esc(o.text)}</span>${o.sub ? `<small>${esc(o.sub)}</small>` : ""}</div></div></div>`,
    fx.layer,
  );
  const q = (s: string) => el.querySelector<HTMLElement>(s)!;
  const z = q(".tz");
  // Le plus gros texte qui tient sur deux lignes.
  for (let f = 108; f > 40; f -= 4) {
    z.style.fontSize = `${f}px`;
    if (z.scrollWidth <= 780 && z.offsetHeight <= f * 2.2) break;
  }
  setTimeout(() => el.isConnected && fx.son("slam"), 330);
  if (fx.reduced) fade(el, 0, 1, 350);
  else {
    anim(q(".b1"), [{ transform: "translateX(-1920px)" }, { transform: "none" }], 300);
    anim(q(".b2"), [{ transform: "translateX(-1920px)" }, { transform: "none" }], 380, { delay: 70 });
    anim(q(".pp"), [{ transform: "translateX(700px)" }, { transform: "translateX(40px)", offset: 0.25 }, { transform: "translateX(-30px)" }], 2600, { delay: 200, easing: "ease-out" });
    anim(q(".tt"), [{ opacity: 0, transform: "rotate(-1.4deg) scale(1.5)" }, { opacity: 1, transform: "rotate(-1.4deg)" }], 240, { delay: 330 });
    q(".bk").animate([{ transform: "none" }, { transform: "translateX(-460px)" }], { duration: 7000, iterations: 9 });
  }
  return { el, out: () => void slideOut(fx, el) };
}

/**
 * Attend le bouton de K-OS Défense, ou son heure de fin. Sans bouton (Défense
 * fermée, intrusion) : juste `short`. `again` revient toutes les `every` ms.
 */
export async function repaired(fx: Pick<Fx, "button" | "wait">, short: number, every: number, again: () => void): Promise<"clic" | "fin"> {
  if (fx.button() === "none") {
    await fx.wait(short);
    return "fin";
  }
  const STEP = 100;
  for (let t = STEP; fx.button() === "wait"; t += STEP) {
    await fx.wait(STEP);
    if (t % every < STEP) again();
  }
  return fx.button() === "clic" ? "clic" : "fin";
}

/** Tampon posé de travers sur une fenêtre. */
export function stamp(fx: Pick<Fx, "son">, parent: HTMLElement, text: string, tone: Tone, x: number, y: number): HTMLElement {
  fx.son("stamp");
  const e = html(`<div class="k-stamp ${tone}" style="left:${x}px;top:${y}px">${esc(text)}</div>`, parent);
  // Un long pseudo rétrécit au lieu de sortir de l'écran.
  for (let f = 30; f > 14 && e.offsetWidth > STAMP_MAX; f -= 2) e.style.fontSize = `${f}px`;
  anim(e, [{ transform: "rotate(-7deg) scale(2)", opacity: 0 }, { transform: "rotate(-7deg)", opacity: 1 }], 220);
  return e;
}

/** La corruption monte jusqu'à `level`, reste, puis se retire. */
export async function corrupt(fx: Pick<Fx, "layer" | "reduced" | "son" | "tween">, level: number, stay: number, during?: () => void) {
  const a = createArm(fx.reduced);
  fx.layer.prepend(a.el);
  fx.son("creep", 1.6);
  if (fx.reduced) {
    // Pas de mouvement : la forme complète apparaît puis s'efface.
    a.draw(level, 0);
    await fx.tween(400, (p) => (a.el.style.opacity = String(p)));
    await fx.tween(stay + 1200, () => {});
    during?.();
    await fx.tween(400, (p) => (a.el.style.opacity = String(1 - p)));
  } else {
    await fx.tween(1600, (p, t) => a.draw(ease(p) * level, t));
    await fx.tween(stay, (_p, t) => a.draw(level, t));
    during?.();
    await fx.tween(700, (p, t) => a.draw(level * (1 - p), t));
  }
  a.el.remove();
}

export const KIT_STYLE = `
@font-face { font-family: "K 8bit"; src: url("${typeof window === "undefined" ? "" : appUrl("barre/8bitoperator/8bitoperator.otf")}") format("opentype"); }
.kb { ${THEME_VARS} }
.kb ${TILE_STYLE}
.kb .k-fx { position: absolute; inset: 0; z-index: 4; }
.kb .k-fx * { box-sizing: border-box; }
.kb .k-fx.over { z-index: 20; }
.kb .k-fx :is(h2, p, ul) { margin: 0; }
.kb .k-dis { font-family: var(--dis); font-weight: 400; text-transform: uppercase; }
.kb .k-face { flex: none; display: grid; place-items: center; background: #0033e0 50% 50% / cover no-repeat; }
.kb .k-face > svg { width: auto; height: 62%; color: #fff; }
.kb .k-arm { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; pointer-events: none; }
.kb .k-hz { width: 96px; height: 20px; background: repeating-linear-gradient(90deg, var(--c) 0 15px, transparent 15px 25px); transform: skewX(-42deg); }
.kb .k-win { position: absolute; }
.kb .k-win.red { --c: var(--rd); }
.kb .k-win .in { position: relative; padding-top: 44px; }
.kb .k-win .tb { position: absolute; left: 0; top: 0; height: 45px; min-width: 52%; max-width: calc(100% - 110px); padding: 0 64px 0 18px; display: flex; align-items: center; gap: 12px; background: #000; color: #fff; clip-path: polygon(0 0, calc(100% - 44px) 0, 100% 100%, 0 100%); font: 400 16px var(--dis); letter-spacing: 2px; text-transform: uppercase; white-space: nowrap; }
.kb .k-win .tb span { overflow: hidden; text-overflow: ellipsis; line-height: 1.4; }
.kb .k-win .tb svg { width: 20px; height: 20px; color: var(--c); flex: none; }
.kb .k-win .in > .k-hz { position: absolute; right: 10px; top: 15px; }
.kb .k-win .pan { position: relative; min-height: 120px; background: rgba(3, 7, 40, .96); color: #fff; overflow: hidden; }
.kb .k-win .off { position: absolute; left: 14px; top: 58px; right: -10px; bottom: -10px; border: solid var(--c); border-width: 0 2px 2px 0; }
.kb .k-tx { padding: 24px 30px; font: 700 25px/1.28 var(--ui); overflow-wrap: anywhere; }
.kb .k-tx small { display: block; margin-top: 8px; font: 500 18px var(--ui); color: #b9c2ea; }
.kb .k-beam { position: absolute; top: -60px; background: linear-gradient(90deg, transparent, var(--c) 25%, #fff 50%, var(--c) 75%, transparent); transform-origin: 50% 0; pointer-events: none; }
.kb .k-px { position: absolute; background: #fff; box-shadow: -5px 0 0 var(--cy), 5px -5px 0 #ffe14a; }
.kb .k-stamp { position: absolute; z-index: 3; background: #000; color: var(--cy); border: 4px solid currentColor; box-shadow: 0 0 0 3px #000; font: 400 32px var(--dis); text-transform: uppercase; padding: 8px 20px; transform: rotate(-7deg); white-space: nowrap; }
.kb .k-stamp.bad { color: var(--rd); }
.kb .k-cut { position: absolute; left: 0; right: 0; top: 350px; height: 340px; z-index: 40; --c: var(--cy); }
.kb .k-cut.danger { --c: var(--rd); }
.kb .k-cut > .b1 { position: absolute; inset: 0; background: var(--c); clip-path: polygon(0 15%, 100% 0, 100% 86%, 0 100%); }
.kb .k-cut > .b2 { position: absolute; inset: 0; background: #000; clip-path: polygon(0 19%, 100% 4%, 100% 82%, 0 96%); }
.kb .k-cut .bk { position: absolute; top: 0; bottom: 0; left: 0; right: -480px; background: radial-gradient(circle, #000 34%, transparent 36%) 0 0 / 46px 46px, radial-gradient(circle, #000 34%, transparent 36%) 23px 23px / 46px 46px, linear-gradient(90deg, #0020c8, #0a5cff); }
.kb .k-cut.danger .bk { background: radial-gradient(circle, #000 34%, transparent 36%) 0 0 / 46px 46px, radial-gradient(circle, #000 34%, transparent 36%) 23px 23px / 46px 46px, linear-gradient(90deg, #9c0014, var(--rd)); }
.kb .k-cut .pp { position: absolute; right: 0; top: 0; }
.kb .k-cut .b3 { position: absolute; inset: 0; background: #000; clip-path: polygon(0 0, 60% 0, 53% 100%, 0 100%); }
.kb .k-cut .b3.c { background: var(--c); clip-path: polygon(0 0, 61.2% 0, 54.2% 100%, 0 100%); }
.kb .k-cut .tt { position: absolute; left: 90px; top: 0; height: 340px; width: 980px; display: flex; align-items: center; gap: 36px; color: #fff; transform: rotate(-1.4deg); font: 400 88px/1.06 var(--dis); text-transform: uppercase; }
.kb .k-cut .i { width: 110px; flex: none; display: flex; color: var(--c); }
.kb .k-cut .tw { width: 780px; }
.kb .k-cut small { display: block; margin-top: 14px; font: 700 30px/1.2 var(--ui); letter-spacing: 0; text-transform: none; color: var(--c); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb .k-cut .tz { display: block; letter-spacing: 3px; overflow-wrap: anywhere; }
`;
