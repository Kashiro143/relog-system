// Couleurs, polices et dessins communs au stream et à K-OS Défense. Un thème n'aura
// que ce fichier à changer. Sans canvas ni image : les petites fenêtres restent légères.

import type { Tile } from "../faults";

export const THEME_VARS = `--cy: #00d4ff; --rd: #ff3347; --wh: #f4f5f8; --pan: #030728; --dim: #b9c2ea; --dis: "MADE Outer Sans Alt", "MADE Outer Sans", "Michroma", sans-serif; --ui: "Inter", "Segoe UI", sans-serif; --mo: "JetBrains Mono", Consolas, monospace; --c: var(--cy);`;

const PATHS = {
  power: `<g fill="none" stroke="currentColor" stroke-width="13"><path d="M31 20A37 37 0 1 0 69 20"/><path d="M50 6V46"/></g>`,
  fleches: `<g fill="none" stroke="currentColor" stroke-width="11" stroke-linecap="round" stroke-linejoin="round">${[0, 90, 180, 270].map((a) => `<path d="M42 42L10 10M8 32V8H32" transform="rotate(${a} 50 50)"/>`).join("")}</g>`,
};
export type Icon = keyof typeof PATHS;
export const icon = (n: Icon, style = "") => `<svg viewBox="0 0 100 100" aria-hidden="true" style="${style}">${PATHS[n]}</svg>`;

/** Une case du captcha : le vrai power, ou une contrefaçon. */
export const tile = (t: Tile) =>
  ({
    vrai: icon("power", "color:var(--cy)"),
    retourne: icon("power", "color:var(--cy);transform:rotate(180deg)"),
    rouge: icon("power", "color:var(--rd)"),
    pointille: icon("power", "color:var(--cy);stroke-dasharray:9 9"),
    penche: icon("power", "color:var(--cy);transform:scaleX(-1) rotate(35deg)"),
    fleches: icon("fleches", "color:var(--cy)"),
    pub: `<span class="k-pub">100 %<br>POWER</span>`,
  })[t];
/** Ce que dit un lecteur d'écran : la forme, sans donner la réponse. */
export const TILE_LABEL: Record<Tile, string> = { vrai: "power cyan, droit", retourne: "power cyan, tête en bas", rouge: "power rouge", pointille: "power cyan en pointillés", penche: "power cyan penché", fleches: "quatre flèches", pub: "pub, 100 % power" };
export const TILE_STYLE = `.k-pub { display: grid; place-content: center; width: 100%; height: 100%; background: #ffe14a; color: #5a2400; font: 900 var(--pub, 26px)/1.05 var(--ui); text-align: center; transform: rotate(-8deg); }`;
