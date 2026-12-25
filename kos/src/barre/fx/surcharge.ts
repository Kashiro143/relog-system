import { TIMES, epreuvePhase, type Epreuve } from "../epreuve";
import { texte } from "../identite";
import { R, anim, ease, fade, html, openWin, type Fx, type Win } from "./kit";

// Surcharge : l'énergie monte sur les côtés, le milieu reste au jeu. Tout est
// calculé depuis l'heure du serveur : une source rechargée retrouve la même image.

export const SURCHARGE_STYLE = `
.kb .k-volts { position: absolute; left: 0; right: 0; top: 0; bottom: 56px; overflow: hidden; }
.kb.jeu .k-volts, .kb.p-haut .k-volts { bottom: 0; }
.kb .k-volts i { position: absolute; bottom: 0; height: 1024px; transform-origin: 50% 100%; transform: scaleY(0); background: linear-gradient(0deg, #fff, var(--c) 55%, transparent); }
.kb .k-volts i.big { background: linear-gradient(0deg, #0a5cff, #0a5cffb0 55%, transparent); }
.kb .k-volts.red { --c: var(--rd); }
.kb .k-nrj { padding: 18px 22px 20px; }
.kb .k-nrj .n { font: 400 56px/1 var(--dis); color: var(--c); font-variant-numeric: tabular-nums; }
.kb .k-nrj .g { height: 18px; margin-top: 14px; background: #ffffff22; overflow: hidden; }
.kb .k-nrj .g i { display: block; height: 100%; background: repeating-linear-gradient(115deg, var(--c) 0 13px, transparent 13px 20px); }
.kb .k-nrj p { margin-top: 14px; font: 700 20px/1.3 var(--ui); overflow-wrap: anywhere; }
.kb.sautee .bar { filter: grayscale(1) brightness(.35); }
`;

const DRAIN_MS = 900;
/** « 9 001 % » reste lisible avant que tout s'éteigne. */
const BLOW_MS = 900;
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Hauteur de l'énergie (0 à 1) et pourcentage affiché. */
function level(e: Epreuve, now: number): { k: number; pc: number } {
  const t = TIMES.surcharge;
  const rise = (at: number) => {
    const p = at - e.from;
    return p < 0 ? 0.6 * ease(clamp(1 + p / t.from)) : 0.6 + 0.4 * clamp(p / (e.until - e.from));
  };
  const top = rise(Math.min(now, e.endedAt ?? now));
  if (!e.result) return { k: top, pc: 100 + top * 250 };
  const since = now - e.endedAt!;
  if (e.result === "gagne") {
    const left = 1 - ease(clamp(since / DRAIN_MS));
    return { k: top * left, pc: 100 + top * 250 * left };
  }
  return { k: since < BLOW_MS ? 1 : 1 - clamp((since - BLOW_MS) / 400), pc: 9001 };
}

export function createSurcharge(fx: Pick<Fx, "layer" | "reduced" | "son">) {
  const volts = html(`<div class="k-volts"></div>`, fx.layer);
  const bars: { b: HTMLElement; h: number; o: number }[] = [];
  for (let x = 0, i = 0; x < 1920; i++) {
    const w = [10, 44, 6, 80, 18, 28, 8][i % 7];
    // Hautes aux bords, à ras au milieu : on doit toujours voir le jeu.
    const side = clamp((Math.abs(x + w / 2 - 960) - 330) / 520);
    bars.push({ b: html(`<i class="${w > 30 ? "big" : ""}" style="left:${x}px;width:${w}px;opacity:${0.35 + 0.65 * side}"></i>`, volts), h: 0.05 + 0.95 * side * R(0.75, 1), o: R(0, 9) });
    x += w + R(14, 46);
  }
  let win: Win | null = openWin(fx, { x: 720, y: 60, w: 480, title: "Énergie", body: `<div class="k-nrj"><div class="n"></div><div class="g"><i></i></div><p></p></div>` });
  const [n, g, p] = [".n", ".g i", "p"].map((s) => win!.body.querySelector<HTMLElement>(s)!);
  let text = "";
  const say = (t: string) => t !== text && (p.textContent = text = t);
  return {
    draw(e: Epreuve, now: number) {
      const { k, pc } = level(e, now);
      for (const { b, h, o } of bars) b.style.transform = `scaleY(${k * h * (fx.reduced ? 1 : 1 + 0.08 * Math.sin(now / 160 + o))})`;
      const phase = epreuvePhase(e, now);
      const red = phase === "joue" || phase === "attend" || e.result === "perdu";
      volts.classList.toggle("red", red);
      if (!win) return;
      win.el.classList.toggle("red", red);
      n.textContent = `${Math.round(pc).toLocaleString("fr-FR")} %`;
      g.style.width = `${Math.min(100, (pc / 350) * 100)}%`;
      if (e.result === "gagne") say(texte(`Délesté par {moi}. L'énergie de ${e.user} est stockée.`));
      else if (e.result === "perdu") say("Le fusible a sauté.");
      else if (phase === "arrive") say(`Le K-OS absorbe l'énergie de ${e.user}…`);
      else say(phase === "joue" ? `Délestage manuel : ${Math.ceil((e.until - now) / 1000)} s dans K-OS Défense` : "Délestage manuel : trop tard ?");
      if (e.result && now > e.endedAt! + (e.result === "gagne" ? 1800 : BLOW_MS)) {
        void win.close();
        win = null;
      }
    },
  };
}

/** Le bug d'un viewer arrive, tape dans le bouclier et repart. */
export async function bloque(fx: Fx) {
  const w = openWin(fx, { x: 760, y: 250, w: 400, title: "Erreur", icon: "fleches", red: true, son: "popup", body: `<div class="k-tx" style="font-size:20px"></div>` });
  w.body.style.minHeight = "0";
  w.body.firstElementChild!.textContent = `Bug de ${fx.user}`;
  await fx.wait(800);
  const s = html(`<div class="k-ring" style="left:760px;top:140px;width:400px;height:400px;border-width:8px"></div>`, fx.layer);
  fx.son("bounce");
  if (fx.reduced) {
    fade(s, 0.8, 0, 900);
    fade(w.el, 1, 0, 500);
  } else {
    anim(s, [{ transform: "scale(.7)", opacity: 1 }, { transform: "scale(1.15)", opacity: 0 }], 700, { easing: "ease-out" });
    anim(w.el, [{ transform: "none", opacity: 1 }, { transform: "translateY(-420px) rotate(-14deg)", opacity: 0 }], 520, { easing: "ease-in" });
  }
  await fx.wait(1000);
}
