import { serverNow } from "../relog/serverTime";
import { GRACE_MS, HACKS, flux, phase, type World } from "./intrusion";

// L'intrusion en stream : bandeau (pirate, temps, commandes, FLUX), « système
// saturé » et résultat. Lit l'état et s'arrête de lui-même, même sans dock.

const FULL_MS = 2000;

export const INTRUSION_STYLE = `
.kb .intr { position: absolute; left: 50%; top: 0; width: 1560px; margin-left: -780px; box-sizing: border-box; z-index: 22; border: 2px solid #ff4757; border-top: 0; background: rgba(8, 2, 14, .96); box-shadow: 0 16px 40px rgba(0,0,10,.55); transform: translateY(-110%); visibility: hidden; transition: visibility .45s, transform .45s cubic-bezier(.2,.8,.3,1); }
.kb .intr.on { transform: none; visibility: visible; }
.kb .intr .hd { display: flex; align-items: center; gap: 20px; height: 52px; padding: 0 22px; background: #ff4757; color: #000; font: 900 28px/1 "Inter", "Segoe UI", sans-serif; }
.kb .intr .hd .who { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.3; }
.kb .intr .hd .t { font: 600 32px/1 "JetBrains Mono", Consolas, monospace; }
.kb .intr .lo { display: flex; align-items: center; gap: 30px; height: 58px; padding: 0 22px; }
.kb .intr .cmds { flex: 1; display: flex; gap: 10px; white-space: nowrap; font: 600 20px/1 "JetBrains Mono", Consolas, monospace; color: #fff; }
.kb .intr .cmds span { padding: 7px 10px; border: 1px solid rgba(255, 71, 87, .6); }
.kb .intr .cmds.txt span { border-color: transparent; padding-left: 0; }
.kb .intr .fx { --fc: #3dffb0; display: flex; align-items: center; gap: 12px; color: var(--fc); font: 900 22px/1 "Inter", "Segoe UI", sans-serif; font-variant-numeric: tabular-nums; }
.kb .intr .fx.mid { --fc: #ffb81c; }
.kb .intr .fx.low { --fc: #ff6b78; }
.kb .intr .fx .tr { width: 220px; height: 16px; background: #000; border: 1px solid var(--fc); }
.kb .intr .fx .tr div { height: 100%; background: var(--fc); transform-origin: 0 50%; transition: transform .3s; }
.kb .intr .fx b { width: 74px; text-align: right; }
.kb .satur { position: absolute; left: 50%; top: 132px; z-index: 22; transform: translateX(-50%); padding: 12px 26px; background: #ffb81c; color: #1c1400; font: 900 26px/1 "Inter", "Segoe UI", sans-serif; opacity: 0; transition: opacity .25s; }
.kb .satur.on { opacity: 1; }
.kb .verdict { --vc: #3dffb0; position: absolute; left: 0; right: 0; top: 380px; z-index: 22; box-sizing: border-box; padding: 46px 120px; text-align: center; border: solid var(--vc); border-width: 4px 0; background: rgba(0, 8, 6, .95); color: var(--vc); font: 900 76px/1.1 "Inter", "Segoe UI", sans-serif; overflow-wrap: anywhere; opacity: 0; transition: opacity .4s; }
.kb .verdict.pirate { --vc: #ff4757; background: rgba(16, 0, 4, .95); }
.kb .verdict.on { opacity: 1; }
.kb.reduced .intr { transform: none; opacity: 0; transition: visibility .4s, opacity .4s; }
.kb.reduced .intr.on { opacity: 1; }
`;

function el(cls: string, text = ""): HTMLElement {
  const e = document.createElement("div");
  e.className = cls;
  e.textContent = text;
  return e;
}
const span = (text: string) => Object.assign(document.createElement("span"), { textContent: text });

export function createIntrusionDisplay({ root }: { root: HTMLElement }) {
  const box = el("intr");
  const who = el("who");
  const time = el("t");
  const head = el("hd");
  head.append(who, time);
  const cmds = el("cmds");
  const gauge = el("fx", "FLUX");
  const fill = el("");
  const track = el("tr");
  track.append(fill);
  const num = document.createElement("b");
  gauge.append(track, num);
  const low = el("lo");
  low.append(cmds, gauge);
  box.append(head, low);
  const satur = el("satur", "SYSTÈME SATURÉ");
  const verdict = el("verdict");
  root.append(box, satur, verdict);

  let w: World = { faults: [], defenseSeen: 0 };
  let timer = 0;
  let shownPhase = "";

  const draw = () => {
    clearTimeout(timer);
    const now = serverNow();
    const i = w.intrusion;
    const ph = phase(i, now);
    const playing = ph === "open" || ph === "repair";
    box.classList.toggle("on", playing);
    satur.classList.toggle("on", ph === "open" && now - i!.fullAt < FULL_MS);
    verdict.classList.toggle("on", ph === "result");
    if (i && playing) {
      who.textContent = `⚠ INTRUSION : ${i.user}.exe`;
      const left = Math.max(0, Math.ceil(((ph === "open" ? i.until : i.until + GRACE_MS) - now) / 1000));
      time.textContent = `${left} s`;
      if (ph !== shownPhase) cmds.classList.toggle("txt", ph === "repair");
      if (ph === "repair") cmds.replaceChildren(span(`Réparation : ${left} s`));
      else if (ph !== shownPhase) cmds.replaceChildren(...HACKS.map((h) => span(h.cmd)));
      const f = flux(w, now);
      fill.style.transform = `scaleX(${f / 100})`;
      num.textContent = `${f} %`;
      gauge.classList.toggle("mid", f === 60);
      gauge.classList.toggle("low", f <= 40);
    }
    if (i && ph === "result") {
      verdict.classList.toggle("pirate", i.result === "pirate");
      verdict.textContent = i.result === "pirate" ? `${i.user}.exe a pris le contrôle` : "FLUX RÉTABLI";
    }
    shownPhase = ph;
    if (ph !== "none") timer = window.setTimeout(draw, 250);
  };

  return {
    sync(next: World) {
      w = next;
      if (w.intrusion || shownPhase !== "none") draw();
    },
  };
}
