import { BLUE_CAUSES, BLUE_MODULES } from "../bugContent";
import { texte } from "../identite";
import type { PetitSigne } from "../../atelier/model";
import { R, anim, ease, esc, fade, html, icon, pickFew, portrait, repaired, type Effect } from "./kit";

// Écran bleu : le K-OS s'éteint et le power le relance. Une fois sur cinq, la scène
// complète, où il se brise… puis refuse.

export const BLEU_STYLE = `
.kb .k-blue { position: absolute; inset: 0; overflow: hidden; color: #fff; background: radial-gradient(circle at 18% 100%, #0040ee 0, #001fa8 34%, transparent 66%), #000352; }
.kb .k-blue .big { position: absolute; right: -60px; top: 0; width: 1080px; height: 1080px; }
.kb .k-blue .big svg { width: 100%; }
.kb .k-blue .main { position: absolute; left: 120px; top: 90px; width: 1100px; }
.kb .k-blue .k-hz { width: 150px; height: 30px; margin-left: 14px; }
.kb .k-blue h2 { margin-top: 36px; font: 400 70px/1.15 var(--dis); letter-spacing: 4px; text-transform: uppercase; }
.kb .k-blue .sep { width: 620px; height: 4px; margin: 28px 0; background: var(--cy); }
.kb .k-blue .why { max-width: 860px; font: 700 30px/1.4 var(--ui); overflow-wrap: anywhere; }
.kb .k-blue .why small { display: block; margin-top: 6px; font: 500 22px var(--ui); color: var(--dim); }
.kb .k-blue .en { margin-top: 30px; font: 400 54px/1.2 var(--dis); text-transform: uppercase; color: var(--cy); font-variant-numeric: tabular-nums; }
.kb .k-blue .en.sm { font-size: 34px; overflow-wrap: anywhere; }
.kb .k-blue .mods { display: flex; width: 860px; margin-top: 30px; background: #000; clip-path: polygon(0 0, 100% 0, calc(100% - 60px) 100%, 0 100%); }
.kb .k-blue .md { align-self: center; padding-left: 32px; font: 500 23px/1.5 var(--mo); white-space: pre; }
.kb .k-blue .md b { color: var(--cy); }
.kb .k-blue .md .off b { color: var(--rd); }
.kb .k-blue .night { position: absolute; inset: 0; background: #000; opacity: 0; }
.kb .k-blue .soul { position: absolute; left: 885px; top: 380px; width: 150px; height: 150px; color: var(--cy); }
.kb .k-blue .soul.hurt { color: #5d74ff; }
.kb .k-blue .soul.back { filter: drop-shadow(0 0 24px var(--cy)); }
.kb .k-blue .soul svg { width: 100%; overflow: visible; }
.kb .k-blue .soul div { position: absolute; inset: 0; clip-path: polygon(0 0, 55% 0, 45% 30%, 58% 52%, 42% 75%, 52% 100%, 0 100%); }
.kb .k-blue .soul div + div { clip-path: polygon(55% 0, 100% 0, 100% 100%, 52% 100%, 42% 75%, 58% 52%, 45% 30%); }
.kb .k-blue .say { position: absolute; left: 0; right: 0; top: 860px; text-align: center; font: 400 56px "K 8bit", monospace; letter-spacing: 3px; }
.kb .k-blue .bit { position: absolute; background: #5d74ff; }
.kb .k-blue .ring { position: absolute; left: 885px; top: 380px; width: 150px; height: 150px; border: 6px solid var(--cy); border-radius: 50%; }
`;

const REFUSED = "But it refused.";
const OFF = [0.15, 0.35, 0.55, 0.75, 0.97];
const ON = [0.15, 0.3, 0.45, 0.6, 0.85];

/** Le haut de l'écran bleu. La cause d'un viewer s'affiche telle quelle, signée. */
export const corpsBleu = (cause: string, petit?: PetitSigne) =>
  `<div class="k-hz"></div><h2>${esc(texte("{moi}.exe"))}<br>ne répond plus</h2><div class="sep"></div><p class="why">Cause : ${esc(petit?.text ?? cause)}${petit ? `<small>Signé ${esc(petit.by)}</small>` : ""}</p>`;

/** Les modules qui s'éteignent. Ceux d'un viewer d'abord ; « Détermination » reste la dernière. */
const modules = (petit?: PetitSigne) => {
  const own = petit?.more ?? [];
  return [...own, ...pickFew(BLUE_MODULES.filter((m) => !own.includes(m)), 4 - own.length), "Détermination"];
};
export const corpsMods = (mods: string[]) => `<div class="mods">${portrait("boit", 230)}<div class="md">${mods.map((m) => `<div>${esc(m.padEnd(22))}<b>en marche</b></div>`).join("")}</div></div>`;

export const bleu: Effect = async (fx) => {
  const { layer, user, reduced, son, wait, tween } = fx;
  const full = fx.variant === 0 && !fx.quiet;
  // Couvre aussi la barre.
  layer.classList.add("over");
  const cause = texte(pickFew(BLUE_CAUSES, 1)[0], user);
  const e = html(
    `<div class="k-blue"><div class="big" style="color:#0a0f9c">${icon("power")}</div><div class="big lit" style="color:#1d4bff">${icon("power")}</div>
    <div class="main">${corpsBleu(cause, fx.petit)}<p class="en">Énergie 100 %</p>
    ${corpsMods(modules(fx.petit))}</div>
    <div class="night"><div class="soul"><div>${icon("power")}</div><div>${icon("power")}</div></div><p class="say"></p></div></div>`,
    layer,
  );
  const q = (s: string) => e.querySelector<HTMLElement>(s)!;
  const rows = [...q(".md").children];
  const level = (v: number) => {
    q(".lit").style.clipPath = `inset(${(1 - v) * 100}% 0 0 0)`;
    q(".en").textContent = `Énergie ${Math.round(v * 100)} %`;
  };
  const module = (i: number, on: boolean) => {
    rows[i].classList.toggle("off", !on);
    rows[i].querySelector("b")!.textContent = on ? (i === 4 ? "remplie" : "relancé") : i === 4 ? "0" : "arrêté";
  };

  // ---------- Il s'éteint ----------
  son("freeze");
  if (reduced) fade(e, 0, 1, 450);
  else anim(e, [{ clipPath: "inset(50% 0)" }, { clipPath: "inset(0 0)" }], 260);
  await wait(full ? 1200 : 900);
  son("powerOff", full ? 6 : 2.6);
  let k = 0;
  await tween(full ? 6500 : 2700, (p) => {
    level(1 - p);
    while (k < 5 && p > OFF[k]) module(k++, false);
  });
  const night = q(".night");
  const soul = q(".soul");
  const [left, right] = [...soul.children];
  fade(night, 0, 1, 500);
  await wait(full ? 700 : 550);
  // Le noir : seul le power reste, de plus en plus faible. Lent, jamais un clignotement.
  const pulse = (o: number) => {
    if (o > 0.3) son("beat", o);
    anim(soul, [{ opacity: o }, { opacity: 0.12 }], 480, { easing: "ease-in" });
  };
  for (const o of full ? [1, 0.8, 0.5] : [1]) {
    pulse(o);
    await wait(500);
  }

  if (full) {
    // Il se fend, puis éclate.
    soul.getAnimations().forEach((a) => a.cancel());
    soul.classList.add("hurt");
    if (!reduced) anim(soul, [{ transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "none" }], 120, { iterations: 2, fill: "none" });
    await wait(300);
    son("split");
    const apart = ["translate(-14px, 4px) rotate(-6deg)", "translate(14px, 4px) rotate(6deg)"];
    [left, right].forEach((h, i) => anim(h, [{ transform: "none" }, { transform: apart[i] }], 250));
    await wait(900);
    son("shatter");
    soul.style.visibility = "hidden";
    const bits = Array.from({ length: 14 }, (_, i) => {
      const z = R(10, 24);
      const b = html(`<i class="bit" style="left:${R(900, 1010)}px;top:${R(400, 500)}px;width:${z}px;height:${z}px;${i % 3 ? "" : "clip-path:polygon(50% 0,100% 100%,0 100%)"}"></i>`, night);
      return { b, to: `translate(${R(-260, 260)}px, ${R(160, 330)}px) rotate(${R(-200, 200)}deg)` };
    });
    for (const { b, to } of bits) reduced ? fade(b, 0, 0.6, 300) : anim(b, [{ transform: "none" }, { transform: to, opacity: 0.55 }], 900, { easing: "cubic-bezier(.3,.6,.6,1)" });
    await wait(1100);
    // C'est le geste de {moi} dans Défense qui le fait refuser.
    await repaired(fx, fx.double ? 3_400 : 400, 1500, () => son("beat", 0.35));
    const say = q(".say");
    for (let i = 1; i <= REFUSED.length; i++) {
      say.textContent = REFUSED.slice(0, i);
      if (REFUSED[i - 1] !== " ") son("type");
      await wait(60);
    }
    await wait(600);
    if (!reduced) {
      for (const { b, to } of bits) anim(b, [{ transform: to }, { transform: `${to} translate(3px, -2px)` }, { transform: to }], 90, { iterations: 4, fill: "none" });
      await wait(400);
    }
    son("gather");
    bits.forEach(({ b, to }, i) => (reduced ? fade(b, 0.6, 0, 300) : anim(b, [{ transform: to, opacity: 0.55 }, { transform: "none", opacity: 1 }], 420, { delay: i * 35, easing: "cubic-bezier(.6,0,.4,1)" })));
    await wait(reduced ? 300 : 900);
    bits.forEach(({ b }) => b.remove());
    soul.style.visibility = "";
    [left, right].forEach((h, i) => anim(h, [{ transform: apart[i] }, { transform: "none" }], 260, { easing: "cubic-bezier(.6,0,.4,1.4)" }));
    await wait(260);
  } else await repaired(fx, fx.double ? 3_100 : 100, 1200, () => pulse(0.7));

  // ---------- Il se rallume ----------
  son("powerOn");
  soul.getAnimations().forEach((a) => a.cancel());
  soul.classList.remove("hurt");
  soul.classList.add("back");
  if (!reduced) {
    anim(soul, [{ transform: "scale(1)" }, { transform: "scale(1.35)" }, { transform: "scale(1)" }], 450);
    anim(html(`<div class="ring"></div>`, night), [{ transform: "scale(1)", opacity: 1 }, { transform: "scale(4)", opacity: 0 }], 800, { easing: "ease-out" });
  }
  await wait(650);
  q("h2").innerHTML = "Redémarrage<br>du K-OS";
  fade(night, 1, 0, 500);
  k = 0;
  await tween(full ? 3200 : 1300, (p) => {
    level(ease(p));
    while (k < 5 && p > ON[k]) module(k++, true);
  });
  son("info");
  q("h2").innerHTML = `${esc(texte("{moi}.exe"))}<br>relancé`;
  q(".en").textContent = `Incident signé ${user}`;
  q(".en").classList.add("sm");
  await wait(full ? 2000 : 1500);
  if (reduced) fade(e, 1, 0, 260);
  else anim(e, [{ clipPath: "inset(0 0)" }, { clipPath: "inset(50% 0)" }], 260);
  await wait(300);
};
