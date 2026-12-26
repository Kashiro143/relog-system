import { MAJ_LOAD, MAJ_NOTES, PATCHES } from "../bugContent";
import { texte } from "../identite";
import type { PetitSigne } from "../../atelier/model";
import { anim, esc, fade, html, icon, pickFew, slideIn, slideOut, type Effect } from "./kit";

// Mise à jour forcée : elle bloque à 99 %, puis s'installe vraiment. Le patch
// lui-même est dans l'état (effets.ts) et commence à MAJ_MS.

export const MAJ_STYLE = `
.kb .k-maj .s1 { position: absolute; inset: 0; background: var(--cy); clip-path: polygon(52% 0, 56% 0, 36% 100%, 32% 100%); }
.kb .k-maj .s2 { position: absolute; inset: 0; background: #000; color: #fff; clip-path: polygon(55% 0, 100% 0, 100% 100%, 35% 100%); }
.kb .k-maj .n { position: absolute; right: 56px; top: 60px; width: 900px; text-align: right; font: 400 500px/1 var(--dis); letter-spacing: -22px; font-variant-numeric: tabular-nums; color: #1238ff; }
.kb .k-maj .nv { position: absolute; left: 1110px; top: 80px; width: 770px; }
.kb .k-maj .nv .long { font-size: 20px; line-height: 1.35; }
.kb .k-maj .nv b { font: 400 24px var(--dis); letter-spacing: 3px; text-transform: uppercase; color: var(--cy); }
.kb .k-maj ul { margin: 24px 0 0; padding: 0; list-style: none; font: 700 27px/1.45 var(--ui); overflow-wrap: anywhere; }
.kb .k-maj li:first-child { margin-bottom: 14px; padding: 8px 18px; background: var(--cy); color: #000; }
.kb .k-maj .st { position: absolute; left: 935px; top: 640px; display: flex; gap: 40px; align-items: center; }
.kb .k-maj .rg { position: relative; width: 190px; height: 190px; flex: none; color: var(--cy); }
.kb .k-maj .rg > svg { position: absolute; inset: 0; }
.kb .k-maj .rg div { position: absolute; inset: 50px; }
.kb .k-maj h2 { font: 400 42px/1.2 var(--dis); letter-spacing: 2px; text-transform: uppercase; white-space: nowrap; }
.kb .k-maj .l { margin-top: 16px; max-width: 640px; font: 700 28px/1.3 var(--ui); overflow-wrap: anywhere; }
.kb .k-maj [hidden] { display: none; }
`;

/** Douze segments de 30°, avec un petit vide entre eux. */
const SEG = 37;
const GAP = 9.07;
const LOAD_MS = 3_200;

const signe = (list: string[], by: string) => list.map((t, i) => (i === list.length - 1 ? `${t} (${by})` : t));
/** L'anneau et la ligne de chargement. */
export const corpsAvance = (line = "") =>
  `<div class="st"><div class="rg"><svg viewBox="0 0 200 200"><g fill="none" stroke-width="17"><circle cx="100" cy="100" r="88" stroke="#0b2a8c" stroke-dasharray="${SEG} ${GAP}"/><circle class="go" cx="100" cy="100" r="88" stroke="currentColor" stroke-dasharray="0 999" transform="rotate(-90 100 100)" pathLength="552.9"/></g></svg><div>${icon("power")}</div></div>
    <div><h2>Mise à jour forcée</h2><p class="l">${esc(line)}</p></div></div>`;
/** Les notes de version. Celles d'un viewer passent les premières, signées à la dernière. */
export const corpsMaj = (version: string, news: string, notes: string[], petit?: PetitSigne) =>
  `<b>Notes de version · K-OS ${version}</b><ul${[petit?.text, ...(petit?.more ?? [])].join("").length > 120 ? ` class="long"` : ""}><li>${news}</li>${[...(petit ? signe([petit.text, ...(petit.more ?? [])], petit.by) : []), ...notes].slice(0, 3).map((n) => `<li>· ${esc(n)}</li>`).join("")}</ul>`;

export const maj: Effect = async (fx) => {
  const { layer, reduced, son, wait, tween } = fx;
  layer.classList.add("over");
  const patch = PATCHES[fx.variant] ?? PATCHES[0];
  const version = `2.0.${fx.variant + 4}`;
  const t = (s: string) => esc(texte(s, fx.user));
  const e = html(
    `<div class="k-maj"><div class="s1"></div><div class="s2"><div class="n">0</div>
    <div class="nv" hidden>${corpsMaj(version, `Nouveau : ${t(patch.line)} (${fx.double ? 120 : 60} s)`, pickFew(MAJ_NOTES, 3).map((n) => texte(n, fx.user)), fx.petit)}</div>
    ${corpsAvance()}</div></div>`,
    layer,
  );
  const q = (s: string) => e.querySelector<HTMLElement>(s)!;
  const set = (v: number) => {
    const n = (v / 100) * 12;
    const whole = Math.floor(n + 1e-6);
    q(".go").setAttribute("stroke-dasharray", `${`${SEG} ${GAP} `.repeat(whole)}${Math.max(0, n - whole) * SEG} 999`);
    const text = String(Math.floor(v));
    if (q(".n").textContent !== text) q(".n").textContent = text;
  };

  son("whoosh", 0.45);
  if (reduced) fade(e, 0, 1, 400);
  else {
    slideIn(fx, q(".s2"), "translateX(1300px)");
    anim(q(".s1"), [{ transform: "translateX(1300px)" }, { transform: "none" }], 480, { delay: 120 });
  }
  // Le panneau s'installe d'abord : le compteur partirait sinon pendant l'image la plus lourde.
  await wait(500);
  // Une montée continue, qui ralentit en approchant de la fin.
  const loads = [...(fx.petit?.loads ?? []), ...pickFew(MAJ_LOAD, 3)].slice(0, 3).concat("Presque fini…");
  son("load", LOAD_MS / 1000);
  let shown = -1;
  await tween(LOAD_MS, (p) => {
    set(99 * (1 - (1 - p) ** 1.7));
    const i = Math.min(3, Math.floor(p * 4));
    if (i !== shown) q(".l").textContent = loads[(shown = i)];
  });
  son("hang", 2.4);
  await wait(1200);
  q(".l").textContent = "Toujours presque fini…";
  await wait(1400);
  son("done");
  set(100);
  q("h2").textContent = "Mise à jour installée";
  q(".l").textContent = "Redémarrage de la barre…";
  await wait(900);
  q(".n").hidden = true;
  q(".nv").hidden = false;
  if (!reduced) anim(q(".nv"), [{ opacity: 0, transform: "translateX(80px)" }, { opacity: 1, transform: "none" }], 350);
  await wait(3600);
  son("whoosh", 0.3);
  slideOut(fx, e, "translateX(1400px)");
  await wait(340);
  fx.note(`Patch ${version}`, `${patch.name} · ${fx.double ? 120 : 60} s`);
};
