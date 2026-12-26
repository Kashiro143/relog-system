import { LEAD_MS } from "../faults";
import type { PetitSigne } from "../../atelier/model";
import type { Ad } from "../bugContent";
import type { BugId } from "../model";
import type { SonEngine } from "../son";
import type { Effect, Fx, Tone } from "./kit";
import { tweenOn, type Clock } from "./tween";

// Lance les bugs visuels. Chacun a son calque et son bouton d'arrêt : quoi qu'il
// arrive (fin, erreur, « Tout arrêter »), son calque disparaît et la barre revient.

const clock: Clock = {
  now: () => performance.now(),
  frame(cb) {
    const id = requestAnimationFrame(cb);
    return () => cancelAnimationFrame(id);
  },
  later(cb, ms) {
    const id = setTimeout(cb, ms);
    return () => clearTimeout(id);
  },
};

export interface RunOpts {
  /** Bug d'une intrusion : sans notification. */
  quiet?: boolean;
  /** Suite d'un bug déjà annoncé : part tout de suite. */
  now?: boolean;
  /** Fin tirée au sort par le dock. */
  variant?: number;
  /** Attaque d'origine, pour retrouver son bouton de K-OS Défense. */
  attack?: string;
  /** Fusible grillé : ce bug compte double. */
  double?: boolean;
  /** La création de viewer jouée : une pub complète ou un petit texte. */
  creation?: string;
  ad?: Ad;
  petit?: PetitSigne;
}

export interface RunnerCtx {
  root: HTMLElement;
  bar: HTMLElement;
  jeu: boolean;
  reduced(): boolean;
  son: SonEngine;
  note(title: string, text: string, tone: Tone): void;
  holdUp(): () => void;
  button(attack: string): ReturnType<Fx["button"]>;
}

export function createRunner(ctx: RunnerCtx) {
  /** Bugs en cours, avec la création qu'ils jouent. */
  const live = new Map<AbortController, string | undefined>();
  const halt = (s: AbortController) => s.abort(new Error("arrêté"));
  return {
    async run(bug: BugId, effect: Effect, user: string, { quiet = false, now = false, variant = 0, attack = "", double = false, creation, ad, petit }: RunOpts = {}) {
      const stop = new AbortController();
      const { signal } = stop;
      const layer = document.createElement("div");
      layer.className = "k-fx";
      ctx.root.insertBefore(layer, ctx.bar);
      const ends: (() => void)[] = [];
      const son = ctx.son.of(bug);
      const wait = (ms: number) =>
        new Promise<void>((resolve, reject) => {
          if (signal.aborted) return reject(signal.reason);
          const abort = () => (clearTimeout(t), reject(signal.reason));
          const t = setTimeout(() => (signal.removeEventListener("abort", abort), resolve()), ms);
          signal.addEventListener("abort", abort, { once: true });
        });
      const fx: Fx = {
        layer,
        bar: ctx.bar,
        user,
        variant,
        double,
        ad,
        petit,
        quiet,
        jeu: ctx.jeu,
        reduced: ctx.reduced(),
        son: (name, arg) => signal.aborted || son(name, arg),
        wait,
        tween: (ms, draw) => tweenOn(clock, ms, (p) => draw(p, performance.now()), signal),
        note(title, text, tone = "ok", sound) {
          if (quiet || signal.aborted) return;
          if (sound !== null) son(sound ?? (tone === "bad" ? "alert" : "info"));
          ctx.note(title, text, tone);
        },
        button: () => ctx.button(attack),
        showBar: () => void ends.push(ctx.holdUp()),
        onEnd: (fn) => ends.push(fn),
      };
      live.set(stop, creation);
      try {
        if (!now) await wait(LEAD_MS);
        await effect(fx);
      } catch (e) {
        if (!signal.aborted) console.error("bug", bug, e);
      } finally {
        live.delete(stop);
        for (const fn of ends) fn();
        layer.remove();
      }
    },
    /** Arrête tout de suite les images et les sons. */
    stop() {
      for (const s of live.keys()) halt(s);
      ctx.son.stop();
    },
    /** Arrête seulement les bugs qui jouent cette création. */
    stopCreation(id: string) {
      for (const [s, c] of live) if (c === id) halt(s);
    },
    /** Créations à l'écran. */
    creations: () => [...live.values()].filter((c) => c !== undefined),
  };
}
