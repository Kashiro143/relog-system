import { texte } from "../identite";
import { anim, fade, html, icon, repaired, R, type Effect } from "./kit";

// La barre plante : elle décroche et tombe, ou elle bégaie par tranches. Puis une
// barre de secours, et une neuve remonte.

export const PLANTAGE_STYLE = `
.kb .bar.gone::before, .kb .bar.gone :is(.pw, .tabs) { visibility: hidden; }
.kb .k-copy { transition: none; }
.kb .k-rescue { position: absolute; left: 0; bottom: 0; width: 940px; height: 56px; display: flex; align-items: center; gap: 20px; padding-left: 22px; background: #000; color: #fff; clip-path: polygon(0 0, calc(100% - 44px) 0, 100% 100%, 0 100%); font: 400 17px var(--dis); letter-spacing: 1px; text-transform: uppercase; }
.kb.p-haut .k-rescue { bottom: auto; top: 0; }
.kb .k-rescue svg { width: 30px; height: 30px; flex: none; color: var(--rd); }
.kb .k-rescue.ok svg { color: var(--cy); }
.kb .k-rescue div { display: flex; gap: 6px; }
.kb .k-rescue i { width: 24px; height: 16px; background: #1b2350; }
.kb .k-rescue i.on { background: var(--cy); }
`;

const SEGMENTS = 12;
const SLICES = 12;
/** Plantages en cours, par barre : s'ils se suivent, elle ne revient qu'à la fin du dernier. */
const down = new WeakMap<HTMLElement, number>();

export const plantage: Effect = async (fx) => {
  const { layer, bar, reduced, son, wait, onEnd } = fx;
  fx.showBar();
  if (fx.jeu) await wait(500);
  const already = down.get(bar) ?? 0;
  down.set(bar, already + 1);
  const pieces = () => bar.querySelectorAll<HTMLElement>(".pw, .tabs");
  const copy = () => {
    const c = bar.cloneNode(true) as HTMLElement;
    c.classList.remove("gone");
    c.classList.add("k-copy");
    c.querySelector(".corner")?.remove();
    layer.append(c);
    return c;
  };
  const copies = already ? [] : Array.from({ length: reduced || fx.variant === 0 ? 1 : SLICES }, copy);
  bar.classList.add("gone");
  onEnd(() => {
    const left = (down.get(bar) ?? 1) - 1;
    down.set(bar, left);
    if (left) return;
    bar.classList.remove("gone");
    pieces().forEach((p, i) => (reduced ? anim(p, [{ opacity: 0 }, { opacity: 1 }], 350, { fill: "none" }) : anim(p, [{ translate: "0 60px" }, { translate: "0 0" }], 350, { delay: i * 90, fill: "backwards" })));
  });

  if (already) await wait(400);
  else if (reduced) {
    son("freeze");
    await wait(700);
    son("powerOff", 0.8);
    fade(copies[0], 1, 0, 500);
    await wait(500);
  } else if (fx.variant === 0) {
    son("fall");
    anim(copies[0], [{ transform: "none" }, { transform: "rotate(-3.2deg)", offset: 0.3, easing: "ease-in" }, { transform: "rotate(-1deg)", offset: 0.48 }, { transform: "rotate(-2.4deg)", offset: 0.62 }, { transform: "rotate(-1.8deg)", offset: 0.75, easing: "ease-in" }, { transform: "translateY(190px) rotate(2deg)" }], 1900, { easing: "linear" });
    await wait(1950);
  } else {
    const step = 1920 / SLICES;
    copies.forEach((c, i) => (c.style.clipPath = `inset(-60px ${1920 - (i + 1) * step}px -60px ${i * step}px)`));
    for (let k = 0; k < 6; k++) {
      son("glitch");
      copies.forEach((c) => (c.style.transform = `translateY(${-Math.round(R(0, 5)) * 9}px)`));
      await wait(190);
    }
    son("powerOff", 0.8);
    copies.forEach((c, i) => anim(c, [{ transform: c.style.transform }, { transform: "translateY(130px)" }], 320, { delay: i * 35, easing: "ease-in" }));
    await wait(760);
  }
  copies.forEach((c) => c.remove());

  const r = html(`<div class="k-rescue">${icon("power")}<span>Barre introuvable</span><div>${"<i></i>".repeat(SEGMENTS)}</div></div>`, layer);
  if (reduced) fade(r, 0, 1, 300);
  else anim(r, [{ transform: "translateY(60px)" }, { transform: "none" }], 300);
  const how = await repaired(fx, fx.double ? 5_000 : 900, 2000, () => son("freeze"));
  r.classList.add("ok");
  r.querySelector("span")!.textContent = "Barre de secours";
  for (const [i, s] of [...r.querySelectorAll("i")].entries()) {
    s.classList.add("on");
    son("seg", i);
    await wait(100);
  }
  await wait(200);
  son("powerOn");
  fx.note("Barre relancée", how === "clic" ? texte("{moi} a trouvé le bouton") : "Celle-ci est presque neuve", "ok", null);
};
