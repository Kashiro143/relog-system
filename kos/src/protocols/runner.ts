import type { RainFields } from "./rain.ts";
import { MAX_BLOCKS, MAX_LOGIC_MS, MAX_REPEAT, cleanVarName, evalConds, fillText, pickBranch, toNumber, type Block, type TextVars } from "./recipe.ts";

// Interprète de recette : exécute les blocs dans l'ordre. Toutes les actions
// passent par le Runtime fourni (le moteur en vrai, un faux dans les tests).

export type ActionBlock = Extract<Block, { type: "speak" | "sound" | "terminal" | "obs-scene" | "obs-source" | "obs-filter" }>;

export interface Runtime {
  user: string;
  message: string;
  /** Valeurs des variables (modifiées sur place). */
  vars: Record<string, number | string>;
  /** Appelé après chaque changement de variable. */
  setVar(name: string, value: number | string): void;
  /** Résout à la fin de la scène si wait, sinon tout de suite. */
  playScene(id: string, wait: boolean): Promise<"ok" | "missing">;
  /** Action simple ; le texte est déjà rempli. */
  act(b: ActionBlock): Promise<void>;
  /** Doit se terminer tôt si cancelled() devient vrai. */
  sleep(ms: number): Promise<void>;
  cancelled(): boolean;
  now(): number;
  rng(): number;
  log(kind: "info" | "error", text: string): void;
  /** Rend la main au navigateur (appelé tous les YIELD_EVERY blocs). */
  yieldNow?(): Promise<void>;
  /** Timeout Twitch (bloc « timeout ») ; reason est déjà rempli. */
  timeout(b: Extract<Block, { type: "timeout" }>, reason: string): Promise<{ ok: true; shot: Shot } | { ok: false; text: string }>;
  /** Écrit par le runner après un timeout réussi : {cible}, {tireur}, {cri}. */
  shot?: Shot;
  /** Déclencheur « Emote spammée » : {emote}. */
  emote?: string;
  /** Allumer une scène en boucle (sans attendre) ou éteindre le mode. */
  mode(op: "on" | "off", sceneId: string): Promise<"ok" | "missing" | "not-loop">;
  /** Pluie d'emotes (emote : nom, vide = celle du déclencheur). */
  rain(f: RainFields): Promise<void>;
  /** Élément vivant : joue une réaction (résout à sa fin si wait). Les refus sont écrits dans le journal. */
  react(element: string, state: string, wait: boolean): Promise<void>;
  /** Met un élément à l'écran ou le retire. */
  element(op: "show" | "hide", element: string): Promise<void>;
  /** Nom d'une scène de la bibliothèque (messages). */
  sceneName?(id: string): string | null;
}

export type Shot = NonNullable<TextVars["shot"]>;

/** Une boucle de blocs instantanés ne doit pas geler la page. */
export const YIELD_EVERY = 50;

export type RunResult = "done" | "stopped" | "cancelled" | "limit" | "refused";

export async function runRecipe(blocks: Block[], rt: Runtime): Promise<RunResult> {
  let count = 0;
  let sceneMs = 0;
  const start = rt.now();
  const tv = (): TextVars => ({ user: rt.user, message: rt.message, vars: rt.vars, rng: () => rt.rng(), ...(rt.shot ? { shot: rt.shot } : {}), ...(rt.emote !== undefined ? { emote: rt.emote } : {}) });

  const setVar = (name: string, value: number | string) => {
    if (typeof value === "number" && !Number.isFinite(value)) {
      rt.log("error", `Variable « ${name} » : nombre trop grand, valeur gardée.`);
      return;
    }
    rt.vars[name] = value;
    rt.setVar(name, value);
  };

  async function runList(list: Block[]): Promise<RunResult | null> {
    for (const b of list) {
      if (rt.cancelled()) return "cancelled";
      if (++count % YIELD_EVERY === 0) await rt.yieldNow?.();
      if (count > MAX_BLOCKS) {
        rt.log("error", "Recette arrêtée : trop de blocs (boucle ?).");
        return "limit";
      }
      if (rt.now() - start - sceneMs > MAX_LOGIC_MS) {
        rt.log("error", "Recette arrêtée : plus de 2 minutes.");
        return "limit";
      }
      const r = await runBlock(b);
      if (r) return r;
    }
    return null;
  }

  async function runBlock(b: Block): Promise<RunResult | null> {
    switch (b.type) {
      case "scene": {
        if (!b.scene) return null;
        const t0 = rt.now();
        const r = await rt.playScene(b.scene, b.wait);
        if (b.wait) sceneMs += rt.now() - t0;
        if (r === "missing") rt.log("error", `Scène « ${b.scene} » introuvable : la recette continue.`);
        return rt.cancelled() ? "cancelled" : null;
      }
      case "wait":
        await rt.sleep(Math.max(0, b.ms));
        return rt.cancelled() ? "cancelled" : null;
      case "speak":
      case "terminal":
        await rt.act({ ...b, text: fillText(b.text, tv()) });
        return null;
      case "sound":
      case "obs-scene":
      case "obs-source":
      case "obs-filter":
        await rt.act(b);
        return null;
      case "var": {
        const name = cleanVarName(b.name);
        if (!name) {
          rt.log("error", "Variable sans nom : bloc ignoré.");
          return null;
        }
        const raw = fillText(b.value, tv());
        if (b.op === "set") {
          const n = toNumber(raw);
          setVar(name, n ?? raw);
          return null;
        }
        let cur = toNumber(Object.hasOwn(rt.vars, name) ? rt.vars[name] : 0);
        if (cur === null) {
          rt.log("info", `${name} n'est pas un nombre : compté comme 0.`);
          cur = 0;
        }
        let d = toNumber(raw);
        if (d === null) {
          rt.log("info", `« ${raw} » n'est pas un nombre : compté comme 0.`);
          d = 0;
        }
        setVar(name, b.op === "add" ? cur + d : cur - d);
        return null;
      }
      case "if":
        return runList(evalConds(b.match, b.conds, tv()) ? b.then : b.else);
      case "random": {
        const i = pickBranch(
          b.branches.map((br) => br.weight),
          rt.rng(),
        );
        return i < 0 ? null : runList(b.branches[i].blocks);
      }
      case "repeat": {
        const n = Math.max(0, Math.min(MAX_REPEAT, Math.round(toNumber(fillText(b.times, tv())) ?? 0)));
        for (let i = 0; i < n; i++) {
          const r = await runList(b.blocks);
          if (r) return r;
        }
        return null;
      }
      case "mode": {
        if (b.op === "on" && !b.scene) return null;
        const r = await rt.mode(b.op, b.op === "on" ? b.scene : "");
        if (r === "missing") rt.log("error", "Mode : scène introuvable.");
        else if (r === "not-loop") rt.log("error", `Mode : la scène « ${rt.sceneName?.(b.scene) ?? b.scene} » n'est pas en boucle.`);
        return rt.cancelled() ? "cancelled" : null;
      }
      case "emote-rain":
        await rt.rain({ emote: b.emote, count: b.count, durationMs: b.durationMs, size: b.size });
        return null;
      case "element-react": {
        if (!b.element || !b.state) return null;
        const t0 = rt.now();
        await rt.react(b.element, b.state, b.wait);
        if (b.wait) sceneMs += rt.now() - t0;
        return rt.cancelled() ? "cancelled" : null;
      }
      case "element":
        if (b.element) await rt.element(b.op, b.element);
        return null;
      case "timeout": {
        const r = await rt.timeout(b, fillText(b.reason, tv()));
        if (r.ok) {
          rt.shot = r.shot;
          return rt.cancelled() ? "cancelled" : null;
        }
        rt.log("info", r.text);
        const f = await runList(b.onFail);
        return f && f !== "stopped" ? f : "refused";
      }
      case "stop":
        return "stopped";
    }
  }

  return (await runList(blocks)) ?? "done";
}
