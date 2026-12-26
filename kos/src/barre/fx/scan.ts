import { SCAN_ENDS, SCAN_LINES } from "../bugContent";
import { texte } from "../identite";
import type { PetitSigne } from "../../atelier/model";
import { createArm } from "./arm";
import { ease, esc, html, openWin, portrait, stamp, type Effect } from "./kit";

// Scan antivirus : une barre lumineuse passe sur {moi}, puis une fin sur quatre.

export const SCAN_STYLE = `
.kb .k-scan { display: flex; height: 304px; }
.kb .k-scan .im { position: relative; width: 304px; flex: none; overflow: hidden; }
.kb .k-scan .ray { position: absolute; left: 0; top: 0; bottom: 0; width: 76px; border-right: 3px solid var(--c); background: linear-gradient(90deg, transparent, var(--c)); opacity: .75; }
.kb .k-scan .info { flex: 1; min-width: 0; padding: 22px 26px; }
.kb .k-scan .pc { font: 400 68px/1 var(--dis); text-transform: uppercase; color: var(--c); font-variant-numeric: tabular-nums; }
.kb .k-scan .pc.end { font-size: 38px; }
.kb .k-scan .lb { margin-top: 10px; font: 700 20px/1.3 var(--ui); overflow-wrap: anywhere; }
.kb .k-scan .ls { margin-top: 14px; font: 500 15px/1.7 var(--mo); color: #c4cdf3; white-space: nowrap; }
.kb .k-scan .dt { margin-top: 22px; padding: 11px 15px; background: var(--c); color: #000; font: 400 19px/1.3 var(--dis); text-transform: uppercase; overflow-wrap: anywhere; }
`;

const SCAN_MS = 3_000;
const PASS_MS = 680;
const SOUND = ["lose", "win", "alert", "alert"] as const;

export const SCAN_W = 760;
/** L'analyse en cours. */
export const corpsScan = (percent: number, lines: string[], petit?: PetitSigne) =>
  `<div class="k-scan"><div class="im"><div class="ph">${portrait("boit", 304)}</div><div class="ray"></div></div><div class="info"><div class="pc">${percent} %</div><p class="lb">${esc(petit ? `Fichiers trouvés par ${petit.by}` : texte("Analyse de {moi} en cours…"))}</p><div class="ls">${lines.map((l) => `<div>${esc(l)}</div>`).join("")}</div></div></div>`;
/** Les fichiers d'un viewer d'abord, ceux de la maison ensuite. */
export const fichiers = (petit?: PetitSigne) => [...(petit ? [petit.text, ...(petit.more ?? [])] : []), ...SCAN_LINES].slice(0, SCAN_LINES.length);

export const scan: Effect = async (fx) => {
  const { user, reduced, son, wait, tween, variant } = fx;
  const w = openWin(fx, {
    x: 580,
    y: 280,
    w: SCAN_W,
    title: "Antivirus K-OS",
    body: corpsScan(0, [], fx.petit),
  });
  const q = (s: string) => w.body.querySelector<HTMLElement>(s)!;
  q(".ray").animate([{ transform: "translateX(-76px)" }, { transform: "translateX(304px)" }], { duration: reduced ? 1500 : PASS_MS, direction: "alternate", iterations: 20, easing: reduced ? "linear" : "cubic-bezier(.5,0,.5,1)" });
  son("scan");
  const files = fichiers(fx.petit);
  let lines = 0;
  const rounds = fx.double ? 2 : 1;
  let again = fx.double;
  await tween(SCAN_MS * rounds, (p) => {
    if (again && p >= 0.5) {
      again = false;
      son("scan");
    }
    q(".pc").textContent = `${Math.round(p * 97)} %`;
    while (lines < Math.floor(p * files.length)) html(`<div>${esc(files[lines++])}</div>`, q(".ls"));
  });
  q(".ray").remove();

  const end = SCAN_ENDS[variant] ?? SCAN_ENDS[0];
  const t = (s: string) => texte(s, user);
  if (end.bad) w.el.classList.add("red");
  son("scanEnd");
  son(SOUND[variant] ?? "alert");
  fx.note(end.title, t(end.result), end.bad ? "bad" : "ok", null);
  q(".pc").textContent = end.title;
  q(".pc").classList.add("end");
  q(".lb").textContent = t(end.result);
  q(".ph").innerHTML = portrait(end.face, 304);
  q(".ls").replaceWith(html(`<div class="dt">${esc(t(end.detail))}</div>`));

  // L'antivirus infecté : la corruption entre dans l'écran.
  const arm = variant === 3 ? createArm(reduced) : null;
  if (arm) {
    fx.layer.prepend(arm.el);
    son("creep", 1.5);
    await tween(1500, (p, time) => arm.draw(reduced ? 0.8 : ease(p) * 0.8, time));
  } else await wait(1500);
  stamp(fx, w.el, t(end.stamp), end.bad ? "bad" : "ok", 390, 262);
  if (arm) await tween(2200, (_p, time) => arm.draw(0.8, time));
  else await wait(2200);
  void w.close();
  if (arm) await tween(500, (p, time) => arm.draw(0.8 * (1 - p), time));
  await wait(400);
};
