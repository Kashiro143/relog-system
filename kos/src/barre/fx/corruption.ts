import { CRANS, epreuvePhase, resists, type Epreuve } from "../epreuve";
import { createArm } from "./arm";
import { anim, ease, fade, html, icon, type Fx } from "./kit";

// Corruption : la matière du bras tient les bords. Chaque cran de recharge la
// repousse, elle avance quand elle résiste, une onde la chasse. Un seul bras sert
// à l'épreuve et aux 30 s qui suivent : il ne disparaît pas entre les deux.

export const CORRUPTION_STYLE = `
.kb .k-arm { transition: opacity .4s; }
.kb .k-rech { position: absolute; left: 720px; top: 30px; width: 480px; text-align: center; }
.kb .k-rech .r { position: relative; width: 240px; height: 240px; margin: 0 auto; }
.kb .k-rech .r > svg { position: absolute; inset: 0; }
.kb .k-rech .pi { position: absolute; inset: 68px; color: #46539c; transition: color .2s; }
.kb .k-rech.non .pi { color: var(--rd); }
.kb .k-rech.oui .pi { color: var(--cy); filter: drop-shadow(0 0 16px var(--cy)); }
.kb .k-rech p { display: inline-block; margin-top: 8px; padding: 8px 18px; background: #000000d9; color: #fff; font: 700 20px/1.3 var(--ui); font-variant-numeric: tabular-nums; }
.kb .k-rech.non p { color: var(--rd); }
.kb .k-ring { position: absolute; border: solid var(--cy); border-radius: 50%; }
`;

/** Bords tenus : elle respire, dix images par seconde suffisent. */
const SLOW_MS = 100;
const HELD = { level: 0.8, push: 170 };
const GONE = 1100;
const clamp = (v: number) => Math.max(0, Math.min(1, v));


export function createCorruption(fx: { layer: HTMLElement; reduced(): boolean }) {
  let arm: ReturnType<typeof createArm> | null = null;
  let push = 0;
  let last = 0;
  const drop = () => {
    arm?.el.remove();
    arm = null;
  };

  /** Où elle doit être, d'après l'état et l'heure. null : partie. */
  const goal = (e: Epreuve | undefined, bords: boolean, now: number): { level: number; push: number; speed: number } | null => {
    const phase = e?.kind === "corruption" ? epreuvePhase(e, now) : "none";
    if (e && phase === "resultat") {
      const since = now - e.endedAt!;
      if (e.result === "gagne") return since < 1500 ? { level: 0.9, push: GONE, speed: 4 } : null;
      // Elle avale le power, puis se range sur les bords.
      return since < 900 ? { level: 1, push: -160, speed: 5 } : { ...HELD, speed: 3 };
    }
    if (e && phase === "arrive") return { level: 0.7 * ease(clamp(1 - (e.from - now) / (e.from - e.at))), push: 0, speed: 9 };
    if (e && (phase === "joue" || phase === "attend")) return { level: 0.7 + 0.25 * clamp((now - e.from) / (e.until - e.from)), push: e.crans * 62 - (resists(e, now) ? 130 : 0), speed: 9 };
    return bords ? { ...HELD, speed: 3 } : null;
  };

  return {
    /** Rend le délai avant la prochaine image : 0 dès que possible, null rien à dessiner. */
    draw(e: Epreuve | undefined, bords: boolean, now: number): number | null {
      const to = goal(e, bords, now);
      if (!to && !arm) return null;
      const reduced = fx.reduced();
      const dt = Math.min(0.2, (now - last) / 1000);
      if (!arm) {
        arm = createArm(reduced);
        fx.layer.prepend(arm.el);
        push = to!.push;
        last = now;
        if (reduced) fade(arm.el, 0, 1, 400).onfinish = (ev) => (ev.target as Animation).cancel();
      } else if (to || !reduced) {
        const target = to?.push ?? GONE;
        push += (target - push) * (1 - Math.exp(-(to?.speed ?? 2.5) * dt));
        last = now;
      }
      if (reduced) {
        // Aucun mouvement : elle pâlit à chaque cran au lieu de reculer.
        const o = !to || to.push === GONE ? 0 : e && !e.result ? 1 - (e.crans / CRANS) * 0.6 : 0.8;
        arm.el.style.opacity = String(o);
        arm.draw(to ? Math.max(0.7, to.level) : 0.7, 0);
        const old = arm;
        if (!to) setTimeout(() => arm === old && drop(), 450);
        return to ? 200 : null;
      }
      arm.draw(to?.level ?? HELD.level, now, push);
      if (!to && push > GONE * 0.85) {
        drop();
        return null;
      }
      return to && !e && Math.abs(push - to.push) < 4 ? SLOW_MS : 0;
    },
    clear: drop,
  };
}

export function createRecharge(fx: Pick<Fx, "layer" | "reduced">) {
  const el = html(
    `<div class="k-rech"><div class="r"><svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="100" fill="#000c"/><g fill="none" stroke-width="16"><circle cx="100" cy="100" r="86" stroke="#263074" stroke-dasharray="36 9.03"/><circle class="rg" cx="100" cy="100" r="86" stroke="var(--cy)" stroke-dasharray="0 999" transform="rotate(-90 100 100)"/></g></svg><div class="pi">${icon("power")}</div></div><p></p></div>`,
    fx.layer,
  );
  fade(el, 0, 1, 350);
  const rg = el.querySelector(".rg")!;
  const p = el.querySelector("p")!;
  let text = "";
  let shown = -1;
  let over = false;
  return {
    draw(e: Epreuve, now: number) {
      if (e.crans !== shown) rg.setAttribute("stroke-dasharray", e.crans ? "36 9.03 ".repeat(e.crans * 2) + "0 999" : "0 999");
      shown = e.crans;
      const phase = epreuvePhase(e, now);
      const no = phase === "joue" && resists(e, now);
      el.classList.toggle("non", no || e.result === "perdu");
      el.classList.toggle("oui", e.result === "gagne");
      const pc = Math.round((e.crans / CRANS) * 100);
      const t = e.result === "gagne" ? "Énergie rétablie" : e.result === "perdu" ? "Corruption installée" : phase === "arrive" ? `${e.user} a touché le bras…` : no ? "Elle résiste…" : phase === "joue" ? `Recharge ${pc} % · ${Math.ceil((e.until - now) / 1000)} s` : `Recharge ${pc} %`;
      if (t !== text) p.textContent = text = t;
      if (e.result && !over && now > e.endedAt! + 2200) {
        over = true;
        fade(el, 1, 0, 400);
      }
    },
    /** L'onde qui chasse la corruption. */
    wave() {
      for (let i = 0; i < (fx.reduced ? 1 : 3); i++) {
        const o = html(`<div class="k-ring" style="left:840px;top:30px;width:240px;height:240px;border-width:${[16, 7, 3][i]}px"></div>`, fx.layer);
        (fx.reduced ? fade(o, 0.8, 0, 900) : anim(o, [{ transform: "scale(1)", opacity: 1 }, { transform: "scale(7)", opacity: 0 }], 1000, { delay: i * 130, easing: "ease-out" })).onfinish = () => o.remove();
      }
    },
  };
}
