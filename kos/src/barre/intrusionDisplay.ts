import { serverNow } from "../relog/serverTime";
import { createArm } from "./fx/arm";
import { banner, html, slideIn, slideOut } from "./fx/kit";
import { icon } from "./fx/theme";
import { GRACE_MS, HACKS, flux, phase, type World } from "./intrusion";
import type { SonEngine } from "./son";

// L'intrusion en stream : bandeau (pirate, temps, commandes, FLUX), corruption qui
// suit le FLUX, « système saturé » et résultat. Lit l'état et s'arrête de lui-même,
// même sans dock.

const FULL_MS = 2000;
/** Temps pour que la corruption rejoigne le FLUX. */
const EASE_MS = 500;
const SEGMENTS = 5;

export const INTRUSION_STYLE = `
.kb .k-intr { position: absolute; inset: 0; z-index: 22; }
.kb .k-intr .bn { position: absolute; left: 0; right: 0; top: 0; height: 150px; color: #fff; }
.kb .k-intr.low .bn { --c: var(--rd); }
.kb .k-intr .g1 { position: absolute; inset: 0; background: var(--c); clip-path: polygon(0 0, 100% 0, 100% 64%, 97% 100%, 0 100%); }
.kb .k-intr .g2 { position: absolute; inset: 0 0 7px 0; background: #000; clip-path: polygon(0 0, 100% 0, 100% 62%, 97% 100%, 0 100%); }
.kb .k-intr .ic { position: absolute; left: 34px; top: 24px; width: 96px; color: var(--c); }
.kb .k-intr .who { position: absolute; left: 160px; top: 20px; width: 1090px; font: 400 40px/1.25 var(--dis); letter-spacing: 3px; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kb .k-intr .cm { position: absolute; left: 160px; top: 86px; font: 700 22px/1.3 var(--mo); color: #cfd6f5; white-space: pre; }
.kb .k-intr .fl { position: absolute; right: 290px; top: 24px; width: 360px; font: 700 21px var(--ui); font-variant-numeric: tabular-nums; }
.kb .k-intr .fl p { display: flex; justify-content: space-between; margin: 0; }
.kb .k-intr .fl div { display: flex; gap: 13px; margin: 13px 0 0 16px; }
.kb .k-intr .fl i { width: 54px; height: 42px; background: var(--c); transform: skewX(-32deg); }
.kb .k-intr .fl i.off { background: #ffffff2e; }
.kb .k-intr .tm { position: absolute; right: 70px; top: 34px; width: 190px; text-align: right; font: 400 64px/1.2 var(--dis); font-variant-numeric: tabular-nums; color: var(--c); }
.kb .k-intr .sat { position: absolute; left: 50%; top: 168px; transform: translateX(-50%); padding: 12px 28px; background: #000; border: 4px solid var(--wh); color: var(--wh); font: 400 24px var(--dis); text-transform: uppercase; }
.kb .k-under { position: absolute; inset: 0; z-index: 2; }
.kb .k-intr [hidden] { display: none; }
`;

export function createIntrusionDisplay({ root, bar, reduced, son }: { root: HTMLElement; bar: HTMLElement; reduced(): boolean; son: SonEngine }) {
  const box = html(`<div class="k-intr" hidden></div>`, root);
  // La corruption passe derrière les fenêtres d'attaque, pour qu'on les lise.
  const under = html(`<div class="k-under"></div>`);
  root.insertBefore(under, bar);
  const play = son.of("intrusion");

  let w: World = { faults: [], defenseSeen: 0 };
  let timer = 0;
  let shownPhase = "none";
  let band: HTMLElement | null = null;
  let result: ReturnType<typeof banner> | null = null;
  let shownFlux = 100;

  // ---------- Corruption ----------
  let level = 0;
  let goal = 0;
  let frame = 0;
  const grow = () => {
    if (frame) return;
    const arm = createArm(reduced());
    under.append(arm.el);
    let before = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - before) / EASE_MS);
      before = t;
      level += (goal - level) * k;
      if (goal === 0 && level < 0.01) level = 0;
      arm.draw(level, t);
      if (level || goal) frame = requestAnimationFrame(step);
      else {
        frame = 0;
        arm.el.remove();
      }
    };
    frame = requestAnimationFrame(step);
  };

  const makeBand = (user: string) => {
    const e = html(`<div class="bn"><div class="g1"></div><div class="g2"></div><div class="ic">${icon("fleches")}</div><div class="who"></div><div class="cm"></div><div class="fl"><p><span>FLUX</span><span class="fv"></span></p><div>${"<i></i>".repeat(SEGMENTS)}</div></div><div class="tm"></div><div class="sat" hidden>Système saturé</div></div>`, box);
    const who = e.querySelector<HTMLElement>(".who")!;
    who.textContent = `Intrusion : ${user}.exe`;
    for (let f = 40; f > 24 && who.scrollWidth > who.clientWidth; f -= 2) who.style.fontSize = `${f}px`;
    slideIn({ reduced: reduced() }, e, "translateY(-160px)");
    return e;
  };
  const dropBand = () => {
    const e = band;
    band = null;
    if (!e) return;
    slideOut({ reduced: reduced() }, e, "translateY(-160px)");
    setTimeout(() => e.remove(), 340);
  };

  const draw = () => {
    clearTimeout(timer);
    const now = serverNow();
    const i = w.intrusion;
    const ph = phase(i, now);
    const playing = ph === "open" || ph === "repair";
    if (ph !== "none") box.hidden = false;
    if (i && playing) {
      band ??= makeBand(i.user);
      const q = (s: string) => band!.querySelector<HTMLElement>(s)!;
      const left = Math.max(0, Math.ceil(((ph === "open" ? i.until : i.until + GRACE_MS) - now) / 1000));
      q(".tm").textContent = String(left);
      q(".cm").textContent = ph === "open" ? HACKS.map((h) => h.cmd).join("  ") : `Commandes fermées. ${left} s pour tout réparer.`;
      q(".sat").hidden = !(ph === "open" && now - i.fullAt < FULL_MS);
      const f = flux(w, now);
      q(".fv").textContent = `${f} %`;
      q(".fl div").childNodes.forEach((s, k) => (s as HTMLElement).classList.toggle("off", f <= k * 20));
      box.classList.toggle("low", f <= 60);
      if (f < shownFlux) {
        play("crunch");
        play("beat", 0.6 + (100 - f) / 250);
      } else if (f > shownFlux) play("charge", f / 10);
      shownFlux = f;
      goal = (100 - f) / 100;
    } else {
      dropBand();
      shownFlux = 100;
      goal = ph === "result" && i!.result === "pirate" ? 1 : 0;
    }
    if (goal || level) grow();
    if (i && ph === "result" && !result) {
      const pirate = i.result === "pirate";
      play(pirate ? "lose" : "powerOn");
      result = banner({ layer: box, reduced: reduced(), son: play }, { text: pirate ? "Flux perdu" : "Flux rétabli", sub: pirate ? `${i.user}.exe a gagné` : `${i.user}.exe est dehors`, danger: pirate });
    }
    if (ph !== "result" && result) {
      const { el, out } = result;
      result = null;
      out();
      setTimeout(() => el.remove(), 340);
    }
    shownPhase = ph;
    if (ph !== "none") timer = window.setTimeout(draw, 250);
    else setTimeout(() => (box.hidden = !band && !result), 360);
  };

  return {
    sync(next: World) {
      w = next;
      if (w.intrusion || shownPhase !== "none") draw();
    },
  };
}
