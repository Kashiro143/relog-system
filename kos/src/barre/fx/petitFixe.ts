import type { PetitSigne } from "../../atelier/model";
import { FAULT_STYLE, corpsCaptcha, corpsPopup } from "../faultDisplay";
import { MAJ_LOAD, PATCHES } from "../bugContent";
import { BLEU_STYLE, corpsBleu, corpsMods } from "./bleu";
import { winHtml } from "./kit";
import { MAJ_STYLE, corpsAvance, corpsMaj } from "./maj";
import { poser, type Vue } from "./pubFixe";
import { SCAN_STYLE, SCAN_W, corpsScan, fichiers } from "./scan";

// Un petit texte de l'Atelier en image fixe : la partie de l'écran où il apparaît,
// avec le même dessin que sur le stream.

const FOND = `.kb .k-fixe-fond { position: absolute; left: 0; top: 0; background: #0b1a6b; } .kb .k-mid { top: 50% !important; transform: translateY(-50%); }`;
/** D'une pop-up à la suivante. */
const STEP = 200;
/** Toujours les mêmes : l'aperçu ne bouge pas pendant la frappe. */
const NOTES = ["Ajout d'un bug. Puis d'un autre", "La RAM a été rangée par couleur"];
const MODULES = ["Alertes", "Barre K-OS", "Patience", "Lumières RGB"];

function inside(p: PetitSigne): { html: string; style: string; v: Vue } {
  const more = p.more ?? [];
  const fond = (w: number, h: number, wins: string[], style: string) => ({ v: { x: 0, y: 0, w, h }, style: style + FOND, html: `<div class="k-fixe-fond" style="width:${w}px;height:${h}px">${wins.map((win) => win.replace('class="k-win', `class="k-flt ${wins.length > 1 ? "" : "k-mid "}k-win`)).join("")}</div>` });
  switch (p.type) {
    case "popup":
      return fond(500, 281 + more.length * STEP, [p.text, ...more].map((t, i) => winHtml({ x: 50, y: 30 + i * STEP, w: 390, title: "Erreur", icon: "fleches", red: true, body: corpsPopup(t, `Message de ${p.by}`) })), FAULT_STYLE);
    case "captcha":
      // Plus haute : trois réponses doivent rester lisibles sur un téléphone.
      return fond(560, 470, [winHtml({ x: 35, y: 0, w: 480, title: "Captcha K-OS", body: corpsCaptcha({ user: p.by, n: 0, petit: p }) })], FAULT_STYLE);
    case "scan":
      return fond(SCAN_W + 60, 470, [winHtml({ x: 25, y: 0, w: SCAN_W, title: "Antivirus K-OS", body: corpsScan(97, fichiers(p), p) })], SCAN_STYLE);
    case "maj":
      return { v: { x: 920, y: 50, w: 980, h: 800 }, style: MAJ_STYLE, html: `<div class="k-maj"><div class="s1"></div><div class="s2"><div class="nv">${corpsMaj(`2.0.${(p.patch ?? 0) + 4}`, `Nouveau : ${p.patch === undefined ? "un effet surprise sur la barre" : PATCHES[p.patch].line}`, NOTES, p)}</div>${corpsAvance(p.loads?.[0] ?? MAJ_LOAD[0])}</div></div>` };
    case "bleu":
      return { v: { x: 60, y: 60, w: 1000, h: 850 }, style: BLEU_STYLE, html: `<div class="k-blue"><div class="main">${corpsBleu("", p)}<p class="en">Énergie 100 %</p>${corpsMods([...more, ...MODULES.filter((m) => !more.includes(m))].slice(0, 4).concat("Détermination"))}</div></div>` };
  }
}

export function petitFixe(root: HTMLElement, p: PetitSigne): void {
  const { html, style, v } = inside(p);
  const said = [p.text, ...(p.more ?? []), ...(p.loads ?? [])].join(". ");
  poser(root, `${said}${p.choices ? `. Réponses : ${p.choices.join(", ")}` : ""}. Par ${p.by}`, html, style, v);
}
