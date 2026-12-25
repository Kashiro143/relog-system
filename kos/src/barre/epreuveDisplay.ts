import { serverNow } from "../relog/serverTime";
import { epreuvePhase, resists, type Epreuve } from "./epreuve";
import { CORRUPTION_STYLE, createCorruption, createRecharge } from "./fx/corruption";
import { anim, esc, fade, html, type Fx } from "./fx/kit";
import { SURCHARGE_STYLE, createSurcharge } from "./fx/surcharge";
import { texte } from "./identite";
import type { BarreState } from "./model";
import type { SonEngine } from "./son";
import { activeEffets } from "./variants";

// Surcharge et corruption en stream, et ce qu'elles laissent : étiquettes « Bugs
// doublés » et « Corruption », bords tenus. Dessiné depuis l'état et ses heures.

export const EPREUVE_STYLE = SURCHARGE_STYLE + CORRUPTION_STYLE + `
.kb .k-tags { position: absolute; left: 0; bottom: 74px; display: flex; gap: 8px; }
.kb.jeu .k-tags { bottom: 60px; }
.kb.p-xxl:not(.jeu) .k-tags { bottom: 108px; }
.kb .k-tag { padding: 9px 26px 9px 16px; background: var(--c); color: #000; font: 700 18px var(--ui); font-variant-numeric: tabular-nums; white-space: nowrap; clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 100%, 0 100%); }
.kb .k-tag.bad { --c: var(--rd); }
`;

const SHIELD_TAG_MS = 6_000;
/** La barre s'éteint quand le fusible saute. */
const DARK_MS = 600;
/** Une source rechargée ne rejoue pas les sons d'un moment passé. */
const RECENT_MS = 1_500;

export interface EpreuveDisplayCtx {
  root: HTMLElement;
  bar: HTMLElement;
  reduced(): boolean;
  son: SonEngine;
  noteAs(bug: "surcharge" | "corruption"): Fx["note"];
  holdUp(): () => void;
}

export function createEpreuveDisplay(ctx: EpreuveDisplayCtx) {
  const layer = html(`<div class="k-fx"></div>`);
  const tagsEl = html(`<div class="k-tags"></div>`, layer);
  ctx.root.insertBefore(layer, ctx.bar);
  const arm = createCorruption({ layer, reduced: ctx.reduced });
  let s: BarreState | null = null;
  let scene: { seq: number; el: HTMLElement; surcharge?: ReturnType<typeof createSurcharge>; recharge?: ReturnType<typeof createRecharge> } | null = null;
  /** Dernière épreuve dessinée, pour repérer un cran ou un résultat. */
  let prev: Epreuve | undefined;
  let bordsUntil = 0;
  let resisting = false;
  let shieldUntil = 0;
  let frame = 0;
  let timer = 0;

  const close = () => {
    scene?.el.remove();
    scene = null;
  };
  const open = (e: Epreuve, now: number) => {
    close();
    const el = html(`<div class="k-fx"></div>`, layer);
    const fx = { layer: el, reduced: ctx.reduced(), son: ctx.son.of(e.kind) };
    scene = { seq: e.seq, el, ...(e.kind === "surcharge" ? { surcharge: createSurcharge(fx) } : { recharge: createRecharge(fx) }) };
    resisting = false;
    if (e.result) return;
    // Une seule montée, coupée par le clic.
    if (e.kind === "surcharge") fx.son("strain", Math.max(0.5, (e.until - now) / 1000));
    else if (now < e.from) fx.son("creep", Math.max(0.5, (e.from - now) / 1000));
  };

  const ended = (e: Epreuve) => {
    const son = ctx.son.of(e.kind);
    const note = ctx.noteAs(e.kind);
    ctx.son.cut(e.kind);
    if (e.kind === "surcharge") {
      if (e.result === "gagne") {
        son("powerOff", 0.9);
        shieldUntil = e.endedAt! + SHIELD_TAG_MS;
        return note("Bouclier", `Le prochain bug de ${e.user} sera bloqué`, "ok", null);
      }
      son("split");
      son("powerOff", 1.1);
      ctx.root.classList.add("sautee");
      setTimeout(() => ctx.root.classList.remove("sautee"), DARK_MS);
      setTimeout(ctx.holdUp(), 2_000);
      return note("Fusible grillé", "Bugs doublés pendant 30 s", "bad", null);
    }
    if (e.result === "gagne") {
      son("powerOn");
      son("wave");
      scene?.recharge?.wave();
      return note("Corruption chassée", texte("{moi} a rechargé le K-OS"), "ok", null);
    }
    son("creep", 1.4);
    note("Corruption installée", "Elle garde les bords", "bad", null);
  };

  /** Ce qui vient de changer : un cran, une résistance, un résultat, une corruption relancée. */
  const events = (e: Epreuve | undefined, now: number) => {
    const same = e && prev && e.seq === prev.seq;
    if (e?.kind === "corruption" && !e.result) {
      const no = resists(e, now);
      if (no && !resisting) ctx.son.of("corruption")("crunch");
      resisting = no;
    }
    if (same && e.crans > prev!.crans) ctx.son.of("corruption")("charge", e.crans * 2);
    if (same && e.crans < prev!.crans) ctx.son.of("corruption")("crunch");
    if (e?.result && !(same && prev!.result) && now < e.endedAt! + RECENT_MS) ended(e);
    prev = e;
    const until = s!.effets.bords && now < s!.effets.bords.until ? s!.effets.bords.until : 0;
    if (bordsUntil && until > bordsUntil && now < bordsUntil) {
      ctx.son.of("corruption")("creep", 1.6);
      ctx.noteAs("corruption")("Corruption relancée", "Elle s'accroche encore", "bad", null);
    }
    bordsUntil = until;
  };

  const tags = (now: number) => {
    const a = activeEffets(s!.effets, now);
    const left = (until: number) => Math.max(1, Math.ceil((until - now) / 1000));
    const list: [string, string, string][] = [];
    if (!s!.intrusion) {
      if (now < shieldUntil) list.push(["b", "", "Bouclier · 1 bug"]);
      if (a.fusible) list.push(["f", "bad", `Bugs doublés · ${left(s!.effets.fusible!.until)} s`]);
      if (a.bords) list.push(["c", "bad", `Corruption · ${left(s!.effets.bords!.until)} s`]);
    }
    for (const old of [...tagsEl.children] as HTMLElement[]) if (!list.some(([id]) => id === old.dataset.id)) old.remove();
    for (const [id, tone, text] of list) {
      let el = tagsEl.querySelector<HTMLElement>(`[data-id="${id}"]`);
      if (!el) {
        el = html(`<div class="k-tag ${tone}" data-id="${id}">${esc(text)}</div>`, tagsEl);
        if (ctx.reduced()) fade(el, 0, 1, 300);
        else anim(el, [{ transform: "translateX(-300px)" }, { transform: "none" }], 300);
      }
      if (el.textContent !== text) el.textContent = text;
    }
    return list.length > 0;
  };

  const draw = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    if (!s) return;
    const now = serverNow();
    const e = epreuvePhase(s.epreuve, now) === "none" ? undefined : s.epreuve;
    if (e && scene?.seq !== e.seq) open(e, now);
    events(e, now);
    if (!e) close();
    else {
      scene?.surcharge?.draw(e, now);
      scene?.recharge?.draw(e, now);
    }
    const a = activeEffets(s.effets, now);
    const next = arm.draw(e, !!a.bords && !s.intrusion, now);
    const some = tags(now);
    if (e || next === 0) frame = requestAnimationFrame(draw);
    else if (next !== null) timer = window.setTimeout(draw, next);
    else if (some) timer = window.setTimeout(draw, 250);
    else if (a.next !== null) timer = window.setTimeout(draw, Math.max(20, a.next - now + 5));
  };

  return {
    sync(next: BarreState) {
      const first = !s;
      s = next;
      // Source rechargée : ce qui durait déjà n'est pas une nouvelle.
      if (first) bordsUntil = 0;
      draw();
    },
    /** « Tout arrêter » : tout part d'un coup, sans résultat. */
    clear() {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      close();
      arm.clear();
      tagsEl.replaceChildren();
      prev = undefined;
      bordsUntil = shieldUntil = 0;
      ctx.root.classList.remove("sautee");
    },
  };
}
