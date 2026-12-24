import type { Ad } from "../bugContent";
import { texte } from "../identite";
import { KIT_STYLE, esc, html, portrait, winHtml } from "./kit";
import { MOI_AT, PUB_AT, PUB_STYLE, corpsPub, fitPub, onglet } from "./pub";

// La fausse pub en image fixe, au moment où tout est collé : l'aperçu de l'Atelier.
// Même dessin que sur le stream, sans animation ni son.

const W = 1920;
const H = 1080;
/** Place et rotation des autocollants : toujours les mêmes, l'aperçu ne bouge pas pendant la frappe. */
const STICKS = [[40, 80, -8], [1480, 380, 7], [80, 690, 6], [240, 930, -5], [960, 950, 4], [1160, 60, -4]];
/** Vue rapprochée, pour un téléphone ou une carte du dock : la fenêtre seule, sans morceaux coupés autour. */
const NEAR = { x: 372, y: 82, w: 1100, h: 619 };

const STYLE = `
.pub-fixe { position: relative; overflow: hidden; aspect-ratio: 16 / 9; contain: strict; }
.pub-fixe > .kb { position: absolute; inset: 0 auto auto 0; width: ${W}px; height: ${H}px; overflow: hidden; pointer-events: none; transform-origin: 0 0; }
.pub-fixe .k-ad.stick.on { z-index: 6; outline: 5px solid #fff; outline-offset: 5px; scale: 1.7; }
`;
const fits = new WeakMap<HTMLElement, () => void>();

/** Dessine la pub dans `root`, réduite à sa largeur. Rappelée, elle remplace l'image. `near` : vue rapprochée ; `on` : autocollant en cours d'écriture. */
export function pubFixe(root: HTMLElement, ad: Ad, near = false, on = -1): void {
  if (!document.getElementById("pub-fixe-style")) document.head.append(html(`<style id="pub-fixe-style">${KIT_STYLE + PUB_STYLE + STYLE}</style>`));
  const t = ad.by ? esc : (s: string) => esc(texte(s));
  root.classList.add("pub-fixe");
  // Une image : lue d'un coup par un lecteur d'écran, sans son décor.
  root.setAttribute("role", "img");
  root.setAttribute("aria-label", `${ad.title}. ${ad.text} Bouton : ${ad.cta}${ad.by ? `. Pub de ${ad.by}` : ""}`);
  const texts = [...ad.bits, ad.cta];
  const kb = html(`<div class="kb"><div class="k-fx">${winHtml({ ...PUB_AT, title: onglet(ad), icon: "fleches", body: corpsPub(ad, t) })}${winHtml({ ...MOI_AT, title: "{moi}", body: portrait(ad.face, 400, 250) })}${STICKS.map(([x, y, r], i) => `<div class="k-ad stick ${ad.look}${i === on ? " on" : ""}" style="left:${x}px;top:${y}px;transform:rotate(${r}deg)">${t(texts[i % texts.length])}</div>`).join("")}</div></div>`);
  const main = kb.querySelector<HTMLElement>(".main")!;
  main.parentElement!.style.overflow = "visible";
  main.style.transform = "rotate(-1deg) scale(1.02)";
  kb.querySelectorAll<HTMLElement>(".k-win")[1].style.zIndex = "4";
  if (near) for (const e of [kb.querySelectorAll<HTMLElement>(".k-win")[1], ...kb.querySelectorAll<HTMLElement>(".stick")]) e.style.visibility = "hidden";
  root.replaceChildren(kb);
  const fit = () => {
    const w = root.clientWidth;
    if (!w) return;
    const v = near ? NEAR : { x: 0, y: 0, w: W, h: H };
    kb.style.transform = `scale(${w / v.w}) translate(${-v.x}px, ${-v.y}px)`;
    fitPub(main);
    for (const s of kb.querySelectorAll<HTMLElement>(".stick")) s.style.left = `${Math.min(s.offsetLeft, W - 30 - s.offsetWidth)}px`;
  };
  if (!fits.has(root)) new ResizeObserver(() => fits.get(root)!()).observe(root);
  fits.set(root, fit);
  fit();
}
