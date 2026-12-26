import type { Ad } from "../bugContent";
import { texte } from "../identite";
import { KIT_STYLE, esc, html, winHtml } from "./kit";
import { MOI_AT, PUB_AT, PUB_STYLE, corpsPub, fitPub, moi, onglet } from "./pub";

// La fausse pub en image fixe, au moment où tout est collé : l'aperçu de l'Atelier.
// `poser` sert aussi aux petits textes (petitFixe.ts). Même dessin que sur le stream, sans animation ni son.

const W = 1920;
const H = 1080;
/** Place et rotation des autocollants : toujours les mêmes, l'aperçu ne bouge pas pendant la frappe. */
const STICKS = [[40, 80, -8], [1480, 380, 7], [80, 690, 6], [240, 930, -5], [960, 950, 4], [1160, 60, -4]];
/** Vue rapprochée, pour un téléphone ou une carte du dock : la fenêtre seule, sans morceaux coupés autour. */
const NEAR = { x: 525, y: 184, w: 770, h: 433 };

const STYLE = `
.pub-fixe { position: relative; overflow: hidden; aspect-ratio: 16 / 9; contain: strict; }
.pub-fixe > .kb { position: absolute; inset: 0 auto auto 0; width: ${W}px; height: ${H}px; overflow: hidden; pointer-events: none; transform-origin: 0 0; }
.pub-fixe .k-ad.stick.on { z-index: 6; outline: 5px solid #fff; outline-offset: 5px; scale: 1.7; }
`;
const fits = new WeakMap<HTMLElement, () => void>();

/** Cadre montré, en pixels du stream. */
export interface Vue {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Pose une image fixe du stream dans `root`, réduite à sa largeur. Rappelée, elle la remplace. */
export function poser(root: HTMLElement, label: string, inside: string, style: string, v: Vue, more: (kb: HTMLElement) => void = () => {}): HTMLElement {
  if (!document.getElementById("pub-fixe-style")) document.head.append(html(`<style id="pub-fixe-style">${KIT_STYLE + STYLE}</style>`));
  root.classList.add("pub-fixe");
  // Une image : lue d'un coup par un lecteur d'écran, sans son décor.
  root.setAttribute("role", "img");
  root.setAttribute("aria-label", label);
  root.style.aspectRatio = `${v.w} / ${v.h}`;
  const kb = html(`<div class="kb"><style>${style}</style><div class="k-fx">${inside}</div></div>`);
  root.replaceChildren(kb);
  const fit = () => {
    const w = root.clientWidth;
    if (!w) return;
    kb.style.transform = `scale(${w / v.w}) translate(${-v.x}px, ${-v.y}px)`;
    more(kb);
  };
  if (!fits.has(root)) new ResizeObserver(() => fits.get(root)!()).observe(root);
  fits.set(root, fit);
  fit();
  return kb;
}

/** Dessine la pub dans `root`. `near` : vue rapprochée ; `on` : autocollant en cours d'écriture. */
export function pubFixe(root: HTMLElement, ad: Ad, near = false, on = -1): void {
  const t = ad.by ? esc : (s: string) => esc(texte(s));
  const texts = [...ad.bits, ad.cta];
  const hide = near ? ";visibility:hidden" : "";
  poser(
    root,
    `${ad.title}. ${ad.text} Bouton : ${ad.cta}${ad.by ? `. Pub de ${ad.by}` : ""}`,
    `${winHtml({ ...PUB_AT, title: onglet(ad), icon: "fleches", body: corpsPub(ad, t) })}${winHtml({ ...MOI_AT, title: "{moi}", body: moi(ad) })}${STICKS.map(([x, y, r], i) => `<div class="k-ad stick ${ad.look}${i === on ? " on" : ""}" style="left:${x}px;top:${y}px;transform:rotate(${r}deg)${hide}">${t(texts[i % texts.length])}</div>`).join("")}`,
    PUB_STYLE,
    near ? NEAR : { x: 0, y: 0, w: W, h: H },
    (kb) => {
      const main = kb.querySelector<HTMLElement>(".main")!;
      main.parentElement!.style.overflow = "visible";
      main.style.transform = "rotate(-1deg) scale(1.02)";
      const face = kb.querySelectorAll<HTMLElement>(".k-win")[1];
      face.style.zIndex = "4";
      if (near) face.style.visibility = "hidden";
      fitPub(main);
      for (const s of kb.querySelectorAll<HTMLElement>(".stick")) s.style.left = `${Math.min(s.offsetLeft, W - 30 - s.offsetWidth)}px`;
    },
  );
}
