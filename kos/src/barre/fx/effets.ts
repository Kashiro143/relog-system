import { serverNow } from "../../relog/serverTime";
import { drawRestes } from "../faultDisplay";
import type { SonEngine } from "../son";
import { activeEffets, type Effets } from "../variants";
import { html, type Fx } from "./kit";

// Ce qui reste après un bug : patch de la barre, barre de travers, pop-ups
// oubliées. Dessiné depuis l'état et ses heures : une source rechargée au milieu
// retrouve la même chose, et tout s'arrête à l'heure.

/** Dans l'ordre des fins de « maj ». */
export const PATCH_CLASSES = ["p-bonbon", "p-haut", "p-comic", "p-miroir", "p-xxl"];
/** Largeur du bouton power et du coin de notifications ; agrandis par le patch XXL, le programme aussi. */
const POWER_W = 74;
const CORNER_W = 560;
const XXL = PATCH_CLASSES.indexOf("p-xxl");
/** Scène de jeu : la barre monte le temps de voir ce qui lui arrive. */
const SHOW_MS = 6_000;

const BAR = ".kb .bar";
export const EFFETS_STYLE = `
/* Rangées dans la barre, entre le programme et le coin : elles se serrent si la place manque. */
.kb .k-restes { position: absolute; left: var(--l, 74px); right: var(--r, 560px); bottom: 0; height: 40px; display: flex; gap: 6px; }
.kb .k-reste { flex: 0 1 120px; min-width: 0; height: 100%; box-sizing: border-box; display: flex; gap: 6px; align-items: center; justify-content: space-between; padding: 0 12px; background: #000; border-bottom: 4px solid var(--rd); color: #fff; font: 700 18px var(--ui); }
.kb .k-reste span { min-width: 0; overflow: hidden; }
.kb .k-reste b { color: var(--rd); }
/* Trop serrées pour le mot : juste les croix, sur un fond plein. */
.kb .k-restes.serre { background: #000; }
.kb .k-restes.serre .k-reste { justify-content: center; padding: 0; }
.kb .k-restes.serre span { display: none; }
.kb.jeu .bar:not(.up) .k-restes { left: 20px; bottom: 8px; }
.kb .bar.gone .k-restes { visibility: hidden; }
/* Barre percutée. rotate et scale restent séparés : un patch et un choc se cumulent. */
${BAR} { transform-origin: 0 100%; transition: opacity .5s, rotate .4s cubic-bezier(.2,.8,.2,1); }
.kb.travers .bar { rotate: -2deg; }
.kb.reduced.travers .bar { rotate: -1deg; }
/* Patchs */
.kb.p-bonbon .bar::before, .kb.p-bonbon .pw { background: #ff7ab8; }
.kb.p-bonbon .pw svg { stroke: #fff; filter: none; }
.kb.p-bonbon .tab:first-child { background: #ff7ab8; color: #5a0030; }
.kb.p-bonbon .tab:first-child::after { background: #fff; box-shadow: none; }
.kb.p-bonbon .tab { background: #ffc2de; color: #5a0030; }
.kb.p-bonbon .corner { background: #ff7ab8; }
.kb.p-haut .bar { bottom: auto; top: 0; transform-origin: 0 0; }
.kb.p-haut.travers .bar { rotate: 2deg; }
.kb.jeu.p-haut .bar:not(.up)::before, .kb.jeu.p-haut .bar:not(.up) :is(.pw, .tabs) { transform: translateY(-60px); }
.kb.p-comic .bar :is(.tab, .corner b, .corner span) { font-family: "Comic Sans MS", "Comic Neue", cursive; letter-spacing: 0; }
.kb.p-comic .tab { font-size: 19px; text-transform: none; }
.kb.p-miroir .bar { scale: -1 1; transform-origin: 50% 100%; }
.kb.p-miroir .corner .msg { scale: -1 1; left: 18px; right: 48px; }
.kb.p-xxl .pw { scale: 1.6; transform-origin: 0 100%; }
.kb.p-xxl .tabs { scale: 1.6; transform-origin: -74px 100%; }
.kb.p-xxl .corner { scale: 1.6; transform-origin: 100% 100%; }
.kb.p-xxl .bar::before { height: 29px; }
`;

export function createEffets(ctx: { root: HTMLElement; bar: HTMLElement; jeu: boolean; reduced(): boolean; son: SonEngine; note: Fx["note"]; holdUp(): () => void }) {
  const layer = html(`<div class="k-restes"></div>`);
  const tabs = ctx.bar.querySelector<HTMLElement>(".tabs")!;
  tabs.after(layer);
  /** Juste après le programme, sans jamais passer sous le coin. */
  const place = () => {
    const k = ctx.root.classList.contains(PATCH_CLASSES[XXL]) ? 1.6 : 1;
    const right = CORNER_W * k;
    const left = Math.min((POWER_W + tabs.offsetWidth) * k, 1920 - right - 300);
    layer.style.setProperty("--l", `${left}px`);
    layer.style.setProperty("--r", `${right}px`);
    layer.classList.toggle("serre", layer.childElementCount * 116 > 1920 - right - left);
  };
  new ResizeObserver(place).observe(tabs);
  let e: Effets = { stop: 0 };
  /** Heure de fin de la barre de travers affichée, et arrêt général connu à ce moment. */
  let crookedUntil = 0;
  let crookedStop = 0;
  let timer = 0;
  let restes = "";
  let shownUp = "";

  const draw = () => {
    clearTimeout(timer);
    const now = serverNow();
    const a = activeEffets(e, now);
    PATCH_CLASSES.forEach((c, i) => ctx.root.classList.toggle(c, a.patch === i));
    ctx.root.classList.toggle("travers", a.travers);
    // Rien à dire si c'est « Tout arrêter » qui l'a redressée.
    if (crookedUntil && !a.travers && e.stop === crookedStop) ctx.note("Barre redressée", now < crookedUntil ? "D'un bon coup de coude" : "Elle s'est remise toute seule", "ok", "win");
    crookedUntil = a.travers ? e.travers!.until : 0;
    crookedStop = e.stop;

    const key = a.restes ? `${a.restes.n}/${e.restes!.until}` : "";
    if (key !== restes) drawRestes(layer, a.restes?.n ?? 0, ctx.reduced(), () => {});
    place();
    if (key && key !== restes) ctx.son.of("popups")("tick");
    restes = key;

    if (ctx.jeu) {
      const from = a.patch !== null ? e.patch!.from : a.travers ? e.travers!.from : 0;
      const left = from + SHOW_MS - now;
      if (from && left > 0 && shownUp !== String(from)) {
        shownUp = String(from);
        setTimeout(ctx.holdUp(), left);
      }
    }
    if (a.next !== null) timer = window.setTimeout(draw, Math.max(20, a.next - now + 5));
  };
  return {
    sync(next: Effets) {
      e = next;
      draw();
    },
  };
}
