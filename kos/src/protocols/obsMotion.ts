import { cameraToClubPose, studioWidthOf, toObsTransform, type Canvas, type ObsXform } from "./camera.ts";
import { layerPose } from "./motions.ts";
import { DEFAULT_BPM, sample, type Layer, type Timeline } from "./timeline.ts";

// Animateur OBS : pendant une scène, déplace les sources OBS (éléments
// « Source OBS » et caméra) environ 30 fois par seconde, puis les remet à
// leur place. Les places d'origine sont gardées en localStorage pour être
// remises même si la page a été fermée ou OBS déconnecté en plein milieu.

export interface ObsPort {
  request<T = any>(type: string, data?: Record<string, unknown>): Promise<T>;
}

export interface MotionClock {
  /** Temps de la timeline (s'arrête pendant « parler »). */
  t(): number;
  /** Temps réel depuis le début de la scène (mouvements en boucle). */
  realMs(): number;
  /** Horloge pour mesurer la cadence (ms). */
  now(): number;
  /** Tempo des mouvements en boucle (musique) ; absent = BPM de la scène. */
  bpm?(): number;
}

/** Lance fn toutes les ms millisecondes ; renvoie « arrêter ». */
export type Ticker = (fn: () => void, ms: number) => () => void;

interface Saved {
  scene: string;
  itemId: number;
  xform: ObsXform;
}

interface Target {
  layer: Layer;
  camera: boolean;
  scene: string;
  itemId: number;
  key: string;
  orig: ObsXform;
  width: number;
  keep: boolean;
}

export interface AnimatorDeps {
  obs: () => ObsPort | null;
  store: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  key: string;
  log: (kind: "info" | "error", text: string) => void;
  ticker?: Ticker;
  onSlow?: (fps: number) => void;
  /** Sources qu'un autre animateur tient en ce moment : pas écrites ici. */
  skip?: (key: string) => boolean;
  /** Place d'origine qu'un autre animateur a déjà sauvegardée (la source est peut-être déjà déplacée). */
  original?: (key: string) => ObsXform | undefined;
  /** Un autre animateur anime cette source et gardera sa place d'origine : on la lui laisse sans la remettre (pas de saut). */
  handOver?: (key: string) => boolean;
}

const FRAME_MS = 33;
const SLOW_FPS = 20;
/** Champs que OBS calcule lui-même (pas à renvoyer). */
const READ_ONLY = ["sourceWidth", "sourceHeight", "width", "height"];

export class ObsAnimator {
  private pending = new Map<string, Saved>();
  private targets: Target[] = [];
  /** Clés visées par la scène en cours, jusqu'à la fin de leur remise en place. */
  private held = new Set<string>();
  private tl: Timeline | null = null;
  private clock: MotionClock | null = null;
  /** Scène lancée sans OBS : reprise par resume() à la connexion. */
  private waiting: { tl: Timeline; clock: MotionClock } | null = null;
  private canvas: Canvas = { cw: 1920, ch: 1080 };
  private stopTick: (() => void) | null = null;
  private token = 0;
  private busy = false;
  private win = { start: -1, frames: 0, slowRuns: 0, told: false };
  /** start / restore / restorePending passent l'un après l'autre (sinon une remise en cours peut effacer l'original d'une nouvelle scène). */
  private ops: Promise<unknown> = Promise.resolve();

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.ops.then(fn, fn);
    this.ops = p.catch(() => {});
    return p;
  }

  private deps: AnimatorDeps;

  constructor(deps: AnimatorDeps) {
    this.deps = deps;
    this.load();
  }

  start(tl: Timeline, clock: MotionClock): Promise<void> {
    this.stop();
    this.waiting = null;
    const token = ++this.token;
    return this.serial(() => this.doStart(tl, clock, token));
  }

  private async doStart(tl: Timeline, clock: MotionClock, token: number): Promise<void> {
    if (token !== this.token) return;
    this.targets = [];
    this.held.clear();
    this.tl = tl;
    this.clock = clock;
    this.win = { start: -1, frames: 0, slowRuns: 0, told: false };
    const layers = tl.layers.filter((l) => (l.kind === "obs" && l.obs?.source) || l.kind === "camera");
    const obs = this.deps.obs();
    if (!layers.length) {
      if (obs) await this.restoreKeys(obs, [...this.pending.keys()]);
      return;
    }
    if (!obs) {
      this.deps.log("info", "OBS non connecté : sources OBS ignorées.");
      this.waiting = { tl, clock };
      return;
    }
    try {
      const v = await obs.request<{ baseWidth: number; baseHeight: number }>("GetVideoSettings");
      if (v.baseWidth > 0 && v.baseHeight > 0) this.canvas = { cw: v.baseWidth, ch: v.baseHeight };
    } catch {
      /* canevas par défaut */
    }
    let program: string | null = null;
    const programScene = async () => {
      if (program === null) {
        try {
          const r = await obs.request<{ currentProgramSceneName?: string; sceneName?: string }>("GetCurrentProgramScene");
          program = r.currentProgramSceneName ?? r.sceneName ?? "";
        } catch {
          program = "";
        }
      }
      return program;
    };
    const targets: Target[] = [];
    for (const layer of layers) {
      if (token !== this.token) return;
      const camera = layer.kind === "camera";
      const source = camera ? (layer.camera?.source ?? "") : (layer.obs?.source ?? "");
      const scene = (!camera && layer.obs?.scene) || (await programScene());
      if (!source || !scene) continue;
      let itemId: number;
      try {
        itemId = (await obs.request<{ sceneItemId: number }>("GetSceneItemId", { sceneName: scene, sourceName: source })).sceneItemId;
      } catch {
        this.deps.log("error", `Source OBS « ${source} » introuvable dans « ${scene} » : ignorée.`);
        continue;
      }
      const key = `${scene}|${itemId}`;
      if (targets.some((x) => x.key === key)) continue;
      // Une place d'origine déjà en attente (scène précédente) reste la bonne.
      let orig = this.pending.get(key)?.xform;
      const borrowed = orig ? undefined : this.deps.original?.(key);
      if (borrowed) {
        orig = borrowed;
        this.pending.set(key, { scene, itemId, xform: orig });
        this.save();
      }
      if (!orig) {
        try {
          orig = (await obs.request<{ sceneItemTransform: ObsXform }>("GetSceneItemTransform", { sceneName: scene, sceneItemId: itemId })).sceneItemTransform;
        } catch {
          continue;
        }
        if (token !== this.token) return;
        this.pending.set(key, { scene, itemId, xform: orig });
        this.save();
      }
      const keep = !camera && layer.obs?.keep === true;
      const width = camera ? studioWidthOf(orig, this.canvas) : layer.width;
      targets.push({ layer, camera, scene, itemId, key, orig, width, keep });
    }
    if (token !== this.token) return;
    // Ce qui n'est plus visé par cette scène retourne à sa place tout de suite.
    await this.restoreKeys(
      obs,
      [...this.pending.keys()].filter((k) => !targets.some((x) => x.key === k)),
    );
    if (token !== this.token) return;
    this.targets = targets;
    this.held = new Set(targets.map((x) => x.key));
    if (targets.length && this.deps.ticker) this.stopTick = this.deps.ticker(() => void this.frame(), FRAME_MS);
  }

  /** Une image : un SetSceneItemTransform par cible. */
  async frame(): Promise<void> {
    const obs = this.deps.obs();
    if (!obs || !this.targets.length || !this.tl || !this.clock || this.busy) return;
    this.measure(this.clock.now());
    this.busy = true;
    try {
      const t = this.clock.t();
      const real = this.clock.realMs();
      const bpm = this.clock.bpm?.() ?? this.tl.bpm ?? DEFAULT_BPM;
      await Promise.all(
        this.targets.map((x) => {
          if (this.deps.skip?.(x.key)) return null;
          const p = x.camera ? sample(x.layer, t) : layerPose(x.layer, t, real, bpm);
          if (!p) return null;
          const pose = x.camera ? cameraToClubPose(p) : p;
          return obs
            .request("SetSceneItemTransform", { sceneName: x.scene, sceneItemId: x.itemId, sceneItemTransform: toObsTransform(pose, x.width, x.orig, this.canvas) })
            .catch(() => {});
        }),
      );
    } finally {
      this.busy = false;
    }
  }

  /** Fin de scène : remet les cibles (sauf « garder »). all : « Tout couper », tout est remis. */
  restore(all = false): Promise<void> {
    this.stop();
    this.waiting = null;
    const token = ++this.token;
    const targets = this.targets;
    this.targets = [];
    return this.serial(async () => {
      if (!all) for (const x of targets) if (x.keep) this.pending.delete(x.key);
      this.save();
      const obs = this.deps.obs();
      if (obs) await this.restoreKeys(obs, [...this.pending.keys()]);
      if (token === this.token) this.held.clear();
    });
  }

  /** Cette source est-elle tenue (scène en cours ou remise pas finie) ? */
  holds(key: string): boolean {
    return this.held.has(key);
  }

  /** Cette source est-elle animée en ce moment, avec sa place d'origine sauvegardée ici ? Faux dès que la remise commence. */
  drives(key: string): boolean {
    return this.pending.has(key) && this.targets.some((x) => x.key === key);
  }

  /** Place d'origine sauvegardée pour cette source, si elle attend d'être remise. */
  originalOf(key: string): ObsXform | undefined {
    return this.pending.get(key)?.xform;
  }

  /** Au démarrage ou à la reconnexion OBS : remet ce qui était resté en attente. */
  restorePending(): Promise<void> {
    return this.serial(async () => {
      this.load();
      const obs = this.deps.obs();
      if (!obs) return;
      await this.restoreKeys(
        obs,
        [...this.pending.keys()].filter((k) => !this.targets.some((x) => x.key === k)),
      );
    });
  }

  /** OBS vient de se connecter : relance la scène qui avait démarré sans lui (un mode dure tout le live). */
  resume(): Promise<void> {
    const w = this.waiting;
    if (!w || !this.deps.obs()) return Promise.resolve();
    return this.start(w.tl, w.clock);
  }

  /** Arrête la cadence sans rien remettre. */
  stop(): void {
    this.stopTick?.();
    this.stopTick = null;
  }

  private async restoreKeys(obs: ObsPort, keys: string[]) {
    for (const k of keys) {
      const s = this.pending.get(k);
      if (!s) continue;
      if (this.deps.handOver?.(k)) {
        this.pending.delete(k);
        continue;
      }
      const xform: Record<string, unknown> = { ...s.xform };
      for (const f of READ_ONLY) delete xform[f];
      try {
        await obs.request("SetSceneItemTransform", { sceneName: s.scene, sceneItemId: s.itemId, sceneItemTransform: xform });
        this.pending.delete(k);
      } catch {
        // OBS parti : on réessaiera à la reconnexion.
      }
    }
    this.save();
  }

  private measure(now: number) {
    const w = this.win;
    if (w.start < 0) {
      w.start = now;
      w.frames = 0;
      return;
    }
    w.frames++;
    const span = now - w.start;
    if (span < 1000) return;
    const fps = (w.frames * 1000) / span;
    w.slowRuns = fps < SLOW_FPS ? w.slowRuns + 1 : 0;
    w.start = now;
    w.frames = 0;
    if (w.slowRuns >= 2 && !w.told) {
      w.told = true;
      this.deps.onSlow?.(Math.round(fps));
    }
  }

  private load() {
    try {
      const raw = this.deps.store.getItem(this.deps.key);
      const list = raw ? (JSON.parse(raw) as Saved[]) : [];
      for (const s of list) {
        const k = `${s.scene}|${s.itemId}`;
        if (s && typeof s.scene === "string" && typeof s.itemId === "number" && s.xform && !this.pending.has(k)) this.pending.set(k, s);
      }
    } catch {
      /* stockage illisible : rien à remettre */
    }
  }

  private save() {
    try {
      if (this.pending.size) this.deps.store.setItem(this.deps.key, JSON.stringify([...this.pending.values()]));
      else this.deps.store.removeItem(this.deps.key);
    } catch {
      /* stockage plein ou refusé */
    }
  }
}
