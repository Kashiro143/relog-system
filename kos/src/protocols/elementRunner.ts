import { elementClock, MAX_ELEMENTS, MAX_WAITING, reactionEnd, stateMs, stateTimeline, toPublic, type LivingElement, type PublicElement, type Reaction } from "./elements.ts";
import type { TlAction } from "./timeline.ts";

// Éléments vivants, côté moteur : met à l'écran, range les réactions en attente
// (une à la fois par élément) et lance leurs actions au bon moment. Le temps et
// Firebase passent par RunnerDeps (de faux dans les tests).

export type ReactResult = "ok" | "missing" | "off" | "full";

export interface RunnerDeps {
  /** Heure serveur. */
  now(): number;
  /** Renvoie « annuler ». */
  later(fn: () => void, ms: number): () => void;
  publish(id: string, p: Omit<PublicElement, "ts" | "reaction">, ts?: number): Promise<void>;
  reaction(id: string, r: Omit<Reaction, "ts"> | null): Promise<void>;
  unpublish(id: string): Promise<void>;
  act(a: TlAction): void;
  log(kind: "info" | "error", text: string): void;
  seed(): number;
}

interface Waiting {
  state: string;
  fill: (text: string) => string;
  end: () => void;
}
interface Slot {
  queue: Waiting[];
  /** Réaction en cours. */
  cur: Waiting | null;
  /** Minuteurs à annuler : actions, fin, ou attente d'une réaction d'avant le rechargement. */
  cancels: (() => void)[];
  seq: number;
}

export class ElementRunner {
  library: Record<string, LivingElement> = {};
  live: Record<string, PublicElement> = {};
  /** Versions essayées avant d'être enregistrées ; oubliées quand les recettes essayées (`runs`) et leurs mouvements sont finis. */
  private trials = new Map<string, { e: LivingElement; runs: number }>();
  private slots = new Map<string, Slot>();
  private deps: RunnerDeps;

  constructor(deps: RunnerDeps) {
    this.deps = deps;
  }

  /** Ce qui est à l'écran (lu dans Firebase). Un élément disparu libère tout ce qui l'attendait. */
  setLive(live: Record<string, PublicElement>) {
    this.live = live;
    for (const id of this.slots.keys()) if (!live[id]) this.drop(id);
  }

  show(id: string): "ok" | "missing" | "full" {
    const e = this.library[id];
    if (!e) {
      this.deps.log("error", "Élément introuvable : rien n'est mis à l'écran.");
      return "missing";
    }
    return this.live[id] ? "ok" : this.put(e);
  }

  /** Essai : met à l'écran (ou met à jour) cette version, sans toucher à la bibliothèque. */
  preview(next: LivingElement): "ok" | "full" {
    const old = this.trials.get(next.id);
    // Un essai précédent peut encore jouer : ses mouvements restent.
    const e = old ? { ...next, states: [...next.states, ...old.e.states.filter((s) => !next.states.some((x) => x.id === s.id))] } : next;
    const on = this.live[e.id];
    if (!on && this.put(e) === "full") return "full";
    this.trials.set(e.id, { e, runs: (old?.runs ?? 0) + 1 });
    if (on) {
      const p = toPublic(e, on.seed);
      this.live = { ...this.live, [e.id]: { ...on, ...p } };
      this.send(this.deps.publish(e.id, p, on.ts), e.name);
    }
    return "ok";
  }

  /** La recette essayée est finie ; ses mouvements encore en attente se jouent quand même. */
  endTrial(id: string) {
    const t = this.trials.get(id);
    if (!t) return;
    t.runs--;
    this.forget(id);
  }

  private forget(id: string) {
    const s = this.slots.get(id);
    if ((this.trials.get(id)?.runs ?? 1) <= 0 && !s?.cur && !s?.queue.length) this.trials.delete(id);
  }

  private put(e: LivingElement): "ok" | "full" {
    const id = e.id;
    if (Object.keys(this.live).length >= MAX_ELEMENTS) {
      this.deps.log("error", `« ${e.name} » pas affiché : ${MAX_ELEMENTS} éléments sont déjà à l'écran.`);
      return "full";
    }
    const p = toPublic(e, this.deps.seed());
    this.live = { ...this.live, [id]: { ...p, ts: this.deps.now() } };
    this.send(this.deps.publish(id, p), e.name);
    return "ok";
  }

  hide(id: string) {
    this.drop(id);
    this.trials.delete(id);
    const name = this.live[id]?.name ?? this.library[id]?.name ?? "Élément";
    const { [id]: _gone, ...rest } = this.live;
    this.live = rest;
    // Toujours envoyé : juste après un chargement, la liste à l'écran peut ne pas être encore là.
    this.send(this.deps.unpublish(id), name);
  }

  /** Republie un élément à l'écran après une modification, sans relancer ses repos. */
  refresh(id: string) {
    this.trials.delete(id);
    const e = this.library[id];
    const on = this.live[id];
    if (e && on) this.send(this.deps.publish(id, toPublic(e, on.seed), on.ts), e.name);
  }

  /** done se termine à la fin de cette réaction, ou tout de suite si elle est refusée, coupée ou si l'élément est retiré. */
  react(id: string, state: string, fill: (text: string) => string): { result: ReactResult; done: Promise<void> } {
    const refuse = (result: ReactResult, text: string) => {
      this.deps.log("error", text);
      return { result, done: Promise.resolve() };
    };
    const e = this.version(id);
    if (!e) return refuse("missing", "Faire bouger : élément introuvable.");
    const st = this.find(id, state);
    if (!st) return refuse("missing", `Faire bouger « ${e.name} » : mouvement introuvable.`);
    if (!this.live[id]) return refuse("off", `« ${e.name} » n'est pas à l'écran : mouvement « ${st.name} » ignoré.`);
    const slot = this.slot(id);
    if (slot.queue.length >= MAX_WAITING) return refuse("full", `« ${e.name} » a déjà ${MAX_WAITING} mouvements en attente : « ${st.name} » ignoré.`);
    const done = new Promise<void>((end) => slot.queue.push({ state, fill, end }));
    this.pump(id);
    return { result: "ok", done };
  }

  /** Remettre au repos : arrête la réaction et vide l'attente. */
  rest(id: string) {
    this.drop(id);
    const on = this.live[id];
    if (on) this.send(this.deps.reaction(id, null), on.name);
  }

  /** « Tout couper » : les éléments restent à l'écran, au repos. */
  restAll() {
    for (const [id, e] of Object.entries(this.live)) {
      const s = this.slots.get(id);
      const c = elementClock(e, this.deps.now());
      const resting = !!c && e.states.some((x) => x.id === c.state && x.kind === "idle");
      if (!resting || s?.cur || s?.queue.length) this.rest(id);
    }
  }

  private version(id: string): LivingElement | undefined {
    return this.trials.get(id)?.e ?? this.library[id];
  }

  private find(id: string, state: string) {
    return this.version(id)?.states.find((s) => s.id === state && s.kind === "reaction");
  }

  private slot(id: string): Slot {
    let s = this.slots.get(id);
    if (!s) this.slots.set(id, (s = { queue: [], cur: null, cancels: [], seq: 0 }));
    return s;
  }

  /** Lance la prochaine réaction dès que l'élément est libre. */
  private pump(id: string): void {
    const s = this.slot(id);
    if (s.cur || s.cancels.length || !s.queue.length) return;
    const on = this.live[id];
    if (!on) return this.drop(id);
    const wait = reactionEnd(on) - this.deps.now();
    if (wait > 0) {
      s.cancels.push(
        this.deps.later(() => {
          s.cancels = [];
          this.pump(id);
        }, wait),
      );
      return;
    }
    const job = s.queue.shift()!;
    const st = this.find(id, job.state);
    if (!st) {
      this.deps.log("error", `« ${on.name} » : mouvement supprimé entre-temps, sauté.`);
      job.end();
      return this.pump(id);
    }
    const tl = stateTimeline(st.timeline);
    const texts: Record<string, string> = {};
    tl.layers.forEach((l, i) => {
      const t = l.kind === "text" ? job.fill(l.text ?? "").slice(0, 500) : "";
      if (l.kind === "text" && t !== l.text) texts[`i${i}`] = t;
    });
    s.cur = job;
    s.seq = Math.max(s.seq, on.reaction?.seq ?? 0) + 1;
    this.send(this.deps.reaction(id, { state: st.id, seq: s.seq, ...(Object.keys(texts).length ? { texts } : {}) }), on.name);
    for (const a of tl.actions) {
      if (a.type === "smoke") continue; // dessiné par l'overlay
      s.cancels.push(this.deps.later(() => this.deps.act(this.filled(a, job.fill)), a.t));
    }
    s.cancels.push(
      this.deps.later(() => {
        s.cur = null;
        s.cancels = [];
        job.end();
        this.forget(id);
        this.pump(id);
      }, stateMs(tl)),
    );
  }

  /** Textes remplis ; pluie sans emote choisie = celle du déclencheur. */
  private filled(a: TlAction, fill: (text: string) => string): TlAction {
    if (a.type === "terminal") return { ...a, text: fill(a.text) };
    if (a.type === "emote-rain" && !a.emote) {
      const emote = fill("{emote}");
      return { ...a, emote: emote === "{emote}" ? "" : emote };
    }
    return a;
  }

  /** Oublie la réaction en cours et l'attente (le numéro de séquence est gardé). */
  private drop(id: string) {
    const s = this.slots.get(id);
    if (!s) return;
    for (const c of s.cancels) c();
    const ends = [...(s.cur ? [s.cur] : []), ...s.queue];
    s.cancels = [];
    s.cur = null;
    s.queue = [];
    for (const j of ends) j.end();
    this.forget(id);
  }

  private send(p: Promise<void>, name: string) {
    p.catch(() => this.deps.log("error", `« ${name} » : transmission refusée, l'écran n'a pas changé.`));
  }
}
