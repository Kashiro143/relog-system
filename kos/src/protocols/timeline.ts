import { normalizeRain, type RainFields } from "./rain.ts";
import type { Step } from "./model.ts";
import { SMOKE_DEFAULTS, SMOKE_MOTIONS, type SmokeOptions } from "./smoke.ts";

// Timeline des protocoles : des calques (avatars, textes…) animés par images
// clés, et une piste d'actions (parler, fumigène…). Logique pure, sans DOM :
// partagée par le moteur, l'overlay et le studio.
// Coordonnées : écran 1920 × 1080, x/y = CENTRE de l'élément.

export type Ease = "linear" | "ease" | "in" | "out" | "back" | "elastic" | "step";

export const EASES: Record<Ease, string> = {
  linear: "Linéaire",
  ease: "Douce",
  in: "Accélère",
  out: "Ralentit",
  back: "Rebond",
  elastic: "Élastique",
  step: "Coupée",
};

export interface Pose {
  x: number;
  y: number;
  scale: number;
  rot: number;
  opacity: number;
}

/** Image clé : la courbe s'applique vers la clé suivante. */
export interface Key extends Pose {
  t: number;
  ease: Ease;
}

/** Où l'élément est dessiné : sous le vtuber, au-dessus, ou sur l'overlay normal. */
export type StagePlan = "fond" | "devant" | "ecran";
export const STAGE_PLANS: Record<StagePlan, string> = { fond: "Fond (derrière le vtuber)", devant: "Devant (au-dessus du vtuber)", ecran: "Écran (ne bouge pas avec la caméra)" };
export type GrooveKind = "jump" | "sway" | "pulse" | "float";
/** Mouvement en boucle au tempo de la scène. */
export interface Groove {
  kind: GrooveKind;
  amount: number;
  /** Demi tempo, tempo, double tempo. */
  mult: 0.5 | 1 | 2;
}
export type LightType = "beam" | "spot" | "wash" | "dark" | "flash";
export interface CrowdFields {
  avatars: string[];
  count: number;
  rows: 1 | 2 | 3;
  spread: number;
  seed: number;
  mirror: boolean;
}
export interface LightFields {
  type: LightType;
  color: string;
  intensity: number;
  /** Ouverture du faisceau (degrés). */
  spread: number;
  /** Longueur du faisceau (px). */
  length: number;
}
export interface ObsLayerFields {
  /** Scène OBS de la source ; vide = scène en direct. */
  scene: string;
  source: string;
  /** Garder la nouvelle place à la fin. */
  keep: boolean;
}

export const DEFAULT_BPM = 120;
export const CLUB_SCENE = "K-OS Club";

export interface Layer {
  id: string;
  name: string;
  kind: "avatar" | "text" | "image" | "obs" | "camera" | "crowd" | "light";
  /** Avatar : id dans AVATARS ; image : id du média. */
  src?: string;
  /** Image, source OBS : hauteur / largeur. */
  ratio?: number;
  text?: string;
  color?: string;
  /** Largeur de base (px) ; la taille de l'image clé la multiplie. */
  width: number;
  flip?: boolean;
  /** La bouche bouge pendant « parler ». */
  talk?: boolean;
  keys: Key[];
  /** Absent = écran. */
  plan?: StagePlan;
  groove?: Groove;
  obs?: ObsLayerFields;
  camera?: { source: string };
  crowd?: CrowdFields;
  light?: LightFields;
}

/** Jouer un son importé (gardé dans Edge). */
export interface SoundFields {
  sound: string;
  name: string;
  volume: number;
  /** Attendre la fin du son avant de continuer (comme « parler »). */
  wait: boolean;
}
/** Message dans le Terminal de l'overlay. */
export interface TerminalFields {
  text: string;
  raid: boolean;
  /** Effacé après ce délai (ms) ; 0 = reste affiché. */
  dur: number;
}
export type ObsMode = "show" | "hide" | "toggle";
export type ObsFilterMode = "on" | "off" | "toggle";
export interface ObsSceneFields {
  scene: string;
}
export interface ObsSourceFields {
  scene: string;
  source: string;
  mode: ObsMode;
}
export interface ObsFilterFields {
  source: string;
  filter: string;
  mode: ObsFilterMode;
}

type Base = { id: string; t: number };
export type TlAction =
  | { id: string; t: number; type: "speak"; text: string; voice: string; rate: number; pitch: number; caption: boolean }
  | (Base & { type: "sound" } & SoundFields)
  | (Base & { type: "terminal" } & TerminalFields)
  | (Base & { type: "obs-scene" } & ObsSceneFields)
  | (Base & { type: "obs-source" } & ObsSourceFields)
  | (Base & { type: "obs-filter" } & ObsFilterFields)
  | ({
      id: string;
      t: number;
      type: "smoke";
      /** Sur un élément ; sinon, zone libre (centre x/y, taille w/h). */
      layer?: string;
      x: number;
      y: number;
      w: number;
      h: number;
    } & SmokeOptions)
  | (Base & {
      type: "kill";
      /** feed = bandeau léger ; surcharge = charge, impact, annihilation. */
      variant: "feed" | "surcharge";
      shooter: string;
      target: string;
      cry: string;
      /** Durée du timeout affichée (s). */
      duration: number;
    } & SoundFields)
  /** Pluie d'emotes sur l'overlay écran (emote vide = celle du déclencheur). */
  | (Base & { type: "emote-rain" } & RainFields);

/** Durée de l'effet kill (ms de timeline). */
export const KILL_MS = { feed: 4000, surcharge: 9000 };
/** Impact du tir surchargé, après le début de l'action (ms de timeline). */
export const KILL_IMPACT_MS = 3600;
/** Au-delà, la voix du cri est coupée et l'impact part. */
export const KILL_VOICE_MAX_MS = 15000;

export interface Timeline {
  /** Durée hors pauses voix (ms). */
  length: number;
  layers: Layer[];
  actions: TlAction[];
  /** Tempo des mouvements en boucle (absent = DEFAULT_BPM). */
  bpm?: number;
  /** "music" : les mouvements suivent le tempo de la musique quand il est connu. */
  rhythm?: "bpm" | "music";
  /** Mode : avant ce moment (ms), l'intro, jouée une fois à l'allumage. */
  loopStart?: number;
  /** Mode : après ce moment (ms), la sortie, jouée une fois à l'extinction. */
  loopEnd?: number;
}

/** Un mode (scène en boucle) dure au moins 1 s par tour. */
export const MIN_LOOP_MS = 1000;
export const loopLength = (tl: Timeline) => Math.max(MIN_LOOP_MS, tl.length);

/** Actions d'un tour de boucle entre fromT (exclu) et toT (inclus) ; fromT < 0 = début du tour. */
export function lapActions(tl: Timeline, fromT: number, toT: number): TlAction[] {
  return tl.actions.filter((a) => a.t > fromT && a.t <= toT);
}

export const layerPlan = (l: Layer): StagePlan => l.plan ?? "ecran";

/** Timeline publiée dans relog/stage (lecture publique) : sans les éléments OBS ni la caméra. */
export function publicTimeline(tl: Timeline): Timeline {
  return { ...tl, layers: tl.layers.filter((l) => l.kind !== "obs" && l.kind !== "camera") };
}

export const AVATAR_SIZE = 1425;
/** Partie d'une image de cookie occupée par le dessin (le reste est transparent). */
export const AVATAR_BODY = { l: 0.14, t: 0.08, r: 0.84, b: 0.95 };

const clamp01 = (k: number) => Math.max(0, Math.min(1, k));

export function ease(kind: Ease, k: number): number {
  k = clamp01(k);
  switch (kind) {
    case "linear":
      return k;
    case "ease":
      return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
    case "in":
      return k * k * k;
    case "out":
      return 1 - (1 - k) ** 3;
    case "back": {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2;
    }
    case "elastic":
      if (k === 0 || k === 1) return k;
      return 2 ** (-10 * k) * Math.sin((k * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
    case "step":
      return k < 1 ? 0 : 1;
  }
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Pose d'un calque à l'instant t (null = pas encore apparu). */
export function sample(layer: Layer, t: number): Pose | null {
  const keys = layer.keys;
  if (!keys.length || t < keys[0].t) return null;
  const last = keys[keys.length - 1];
  if (t >= last.t) return pick(last);
  let i = 0;
  while (i < keys.length - 2 && t >= keys[i + 1].t) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const span = b.t - a.t;
  const k = span > 0 ? ease(a.ease, (t - a.t) / span) : 1;
  return {
    x: lerp(a.x, b.x, k),
    y: lerp(a.y, b.y, k),
    scale: lerp(a.scale, b.scale, k),
    rot: lerp(a.rot, b.rot, k),
    opacity: clamp01(lerp(a.opacity, b.opacity, k)),
  };
}

const pick = (p: Pose): Pose => ({ x: p.x, y: p.y, scale: p.scale, rot: p.rot, opacity: p.opacity });

const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? v : v && typeof v === "object" ? (Object.values(v) as T[]) : []);
const isEase = (v: unknown): v is Ease => typeof v === "string" && v in EASES;

/** Remet d'aplomb une timeline lue dans Firebase (tableaux vides supprimés, etc.). */
export function normalizeTimeline(raw: unknown): Timeline {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const layers = arr<Record<string, unknown>>(r.layers).map((l, i): Layer => ({
    id: String(l.id ?? `l${i}`),
    name: String(l.name ?? `Calque ${i + 1}`),
    kind: LAYER_KINDS.includes(l.kind as Layer["kind"]) ? (l.kind as Layer["kind"]) : "avatar",
    ratio: typeof l.ratio === "number" && l.ratio > 0 ? l.ratio : undefined,
    src: typeof l.src === "string" ? l.src : undefined,
    text: typeof l.text === "string" ? l.text : undefined,
    color: typeof l.color === "string" ? l.color : undefined,
    width: num(l.width, 400),
    flip: l.flip === true,
    talk: l.talk === true,
    keys: arr<Record<string, unknown>>(l.keys)
      .map((q) => ({
        t: num(q.t, 0),
        x: num(q.x, 960),
        y: num(q.y, 540),
        scale: num(q.scale, 1),
        rot: num(q.rot, 0),
        opacity: num(q.opacity, 1),
        ease: isEase(q.ease) ? q.ease : "ease",
      }))
      .sort((a, b) => a.t - b.t),
    ...clubFields(l),
  }));
  const actions = arr<Record<string, unknown>>(r.actions)
    .map((a, i): TlAction | null => {
      const base = { id: String(a.id ?? `a${i}`), t: num(a.t, 0) };
      if (a.type === "speak")
        return { ...base, type: "speak", text: String(a.text ?? "{message}"), voice: String(a.voice ?? ""), rate: num(a.rate, 1), pitch: num(a.pitch, 1), caption: a.caption !== false };
      const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
      if (a.type === "sound")
        return { ...base, type: "sound", sound: str(a.sound, 40), name: str(a.name, 80), volume: Math.max(0, Math.min(1, num(a.volume, 1))), wait: a.wait === true };
      if (a.type === "terminal") return { ...base, type: "terminal", text: str(a.text, 500), raid: a.raid === true, dur: Math.max(0, Math.min(120000, num(a.dur, 8000))) };
      if (a.type === "obs-scene") return { ...base, type: "obs-scene", scene: str(a.scene, 200) };
      if (a.type === "obs-source")
        return { ...base, type: "obs-source", scene: str(a.scene, 200), source: str(a.source, 200), mode: a.mode === "hide" || a.mode === "toggle" ? a.mode : "show" };
      if (a.type === "obs-filter")
        return { ...base, type: "obs-filter", source: str(a.source, 200), filter: str(a.filter, 200), mode: a.mode === "off" || a.mode === "toggle" ? a.mode : "on" };
      if (a.type === "smoke")
        return {
          ...base,
          type: "smoke",
          layer: typeof a.layer === "string" && a.layer ? a.layer : undefined,
          x: num(a.x, 960),
          y: num(a.y, 540),
          w: Math.max(40, num(a.w, 500)),
          h: Math.max(40, num(a.h, 400)),
          dur: Math.max(200, Math.min(20000, num(a.dur, SMOKE_DEFAULTS.dur))),
          density: Math.max(0.1, Math.min(3, num(a.density, SMOKE_DEFAULTS.density))),
          size: Math.max(0.2, Math.min(4, num(a.size, SMOKE_DEFAULTS.size))),
          color: typeof a.color === "string" && /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : SMOKE_DEFAULTS.color,
          opacity: Math.max(0, Math.min(1, num(a.opacity, SMOKE_DEFAULTS.opacity))),
          motion: typeof a.motion === "string" && a.motion in SMOKE_MOTIONS ? (a.motion as SmokeOptions["motion"]) : SMOKE_DEFAULTS.motion,
        };
      if (a.type === "kill")
        return {
          ...base,
          t: Math.max(0, base.t),
          type: "kill",
          variant: a.variant === "surcharge" ? "surcharge" : "feed",
          shooter: typeof a.shooter === "string" ? a.shooter.slice(0, 120) : "{tireur}",
          target: typeof a.target === "string" ? a.target.slice(0, 120) : "{cible}",
          cry: typeof a.cry === "string" ? a.cry.slice(0, 80) : "{cri}",
          duration: Math.max(1, Math.min(1209600, Math.round(num(a.duration, 5)))),
          sound: str(a.sound, 40),
          name: str(a.name, 80),
          volume: Math.max(0, Math.min(1, num(a.volume, 1))),
          wait: false,
        };
      if (a.type === "emote-rain") return { ...base, t: Math.max(0, base.t), type: "emote-rain", ...normalizeRain(a) };
      return null;
    })
    .filter((a): a is TlAction => !!a)
    .sort((a, b) => a.t - b.t);
  const tl: Timeline = { length: Math.max(500, num(r.length, 0), endOf(layers, actions)), layers, actions };
  if (r.bpm !== undefined) tl.bpm = Math.round(bound(r.bpm, 60, 200, DEFAULT_BPM));
  if (r.rhythm === "music") tl.rhythm = "music";
  {
    const ls = typeof r.loopStart === "number" && Number.isFinite(r.loopStart) ? Math.round(r.loopStart) : undefined;
    const le = typeof r.loopEnd === "number" && Number.isFinite(r.loopEnd) ? Math.round(r.loopEnd) : undefined;
    const start = ls ?? 0;
    const end = le ?? tl.length;
    // Repères dans la scène et dans le bon ordre, sinon on les oublie (tout boucle).
    if (start >= 0 && end <= tl.length && start < end) {
      if (ls !== undefined && ls > 0) tl.loopStart = ls;
      if (le !== undefined && le < tl.length) tl.loopEnd = le;
    }
  }
  return tl;
}

const LAYER_KINDS: Layer["kind"][] = ["avatar", "text", "image", "obs", "camera", "crowd", "light"];
const LIGHT_TYPES: LightType[] = ["beam", "spot", "wash", "dark", "flash"];
const GROOVES: GrooveKind[] = ["jump", "sway", "pulse", "float"];
const bound = (v: unknown, min: number, max: number, d: number) => Math.max(min, Math.min(max, num(v, d)));
const color = (v: unknown, d: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Champs du studio Club (tous optionnels : absents sur les anciennes scènes). */
function clubFields(l: Record<string, unknown>): Partial<Layer> {
  const out: Partial<Layer> = {};
  if (l.plan === "fond" || l.plan === "devant" || l.plan === "ecran") out.plan = l.plan;
  const g = obj(l.groove);
  if (g && GROOVES.includes(g.kind as GrooveKind))
    out.groove = { kind: g.kind as GrooveKind, amount: bound(g.amount, 0, 2, 1), mult: g.mult === 0.5 || g.mult === 2 ? g.mult : 1 };
  if (l.kind === "obs") {
    const o = obj(l.obs) ?? {};
    out.obs = { scene: text(o.scene, 200), source: text(o.source, 200), keep: o.keep === true };
  }
  if (l.kind === "camera") {
    const c = obj(l.camera) ?? {};
    out.camera = { source: text(c.source, 200) || CLUB_SCENE };
  }
  if (l.kind === "crowd") {
    const c = obj(l.crowd) ?? {};
    out.crowd = {
      avatars: arr<unknown>(c.avatars).filter((a): a is string => typeof a === "string").slice(0, 20),
      count: Math.round(bound(c.count, 1, 40, 12)),
      rows: Math.round(bound(c.rows, 1, 3, 2)) as 1 | 2 | 3,
      spread: bound(c.spread, 0, 1, 0.5),
      seed: Math.round(num(c.seed, 1)),
      mirror: c.mirror !== false,
    };
  }
  if (l.kind === "light") {
    const c = obj(l.light) ?? {};
    out.light = {
      type: LIGHT_TYPES.includes(c.type as LightType) ? (c.type as LightType) : "beam",
      color: color(c.color, "#ffffff"),
      intensity: bound(c.intensity, 0, 1, 0.8),
      spread: bound(c.spread, 5, 90, 25),
      length: bound(c.length, 100, 2500, 1100),
    };
  }
  return out;
}

function endOf(layers: Layer[], actions: TlAction[]) {
  let end = 0;
  for (const l of layers) for (const k of l.keys) end = Math.max(end, k.t);
  for (const a of actions) end = Math.max(end, a.t + (a.type === "kill" ? KILL_MS[a.variant] : 0));
  return end;
}

/** Kill effect par défaut : textes remplis au lancement ({tireur}, {cible}, {cri}). */
export function killAt(id: string, t: number, variant: "feed" | "surcharge"): TlAction {
  return { id, t, type: "kill", variant, shooter: "{tireur}", target: "{cible}", cry: "{cri}", duration: 5, sound: "", name: "", volume: 1, wait: false };
}

/** Fumigène réglé par défaut. */
export function smokeAt(id: string, t: number, layer?: string): TlAction {
  return { id, t, type: "smoke", layer, x: 960, y: 540, w: 500, h: 400, ...SMOKE_DEFAULTS };
}

/**
 * Traduit la liste d'étapes du mode simple en timeline (même rendu, même
 * moteur). Les temps reprennent ceux de la première version du Cookie TTS.
 */
export function stepsToTimeline(steps: Step[]): Timeline {
  const layers: Layer[] = [];
  const actions: TlAction[] = [];
  let T = 0;
  let cur: Layer | null = null;
  let n = 0;
  for (const s of steps) {
    if (s.type === "wait") T += Math.max(0, s.ms);
    else if (s.type === "sound" || s.type === "terminal" || s.type === "obs-scene" || s.type === "obs-source" || s.type === "obs-filter")
      actions.push({ ...s, id: `a${n++}`, t: T } as TlAction);
    else if (s.type === "speak") actions.push({ id: `a${n++}`, t: T, type: "speak", text: s.text, voice: s.voice, rate: s.rate, pitch: s.pitch, caption: s.caption });
    else if (s.type === "avatar-in") {
      // Un nouvel avatar remplace le précédent, comme avant.
      const prev = cur ? sample(cur, T) : null;
      if (cur && prev) cur.keys.push({ ...prev, t: T, opacity: 0, ease: "step" });
      const w = AVATAR_SIZE * s.scale;
      const cx = s.x + w / 2;
      const cy = s.y + w / 2;
      cur = {
        id: `l${layers.length}`,
        name: "Avatar",
        kind: "avatar",
        src: s.avatar,
        width: w,
        flip: s.flip !== false,
        talk: true,
        keys: [
          // Entrée depuis le bas de l'écran, avec un léger rebond.
          { t: T, x: cx, y: 1080 + w / 2 + 40, scale: 0.9, rot: 0, opacity: 1, ease: "back" },
          { t: T + 750, x: cx, y: cy, scale: 1, rot: 0, opacity: 1, ease: "ease" },
        ],
      };
      layers.push(cur);
      if (s.smoke) actions.push(smokeAt(`a${n++}`, T + 120, cur.id));
      T += 900;
    } else if (s.type === "avatar-out") {
      if (cur) {
        const p = sample(cur, T) ?? { x: 960, y: 540, scale: 1, rot: 0, opacity: 1 };
        cur.keys.push({ ...pick(p), t: T, ease: "in" }, { ...pick(p), t: T + 650, y: 1080 + cur.width / 2 + 60, scale: 0.92, ease: "linear" });
        if (s.smoke) actions.push(smokeAt(`a${n++}`, T, cur.id));
        cur = null;
      }
      T += 1100;
    }
  }
  return normalizeTimeline({ length: T, layers, actions });
}

/**
 * Temps à afficher : la timeline repart de `from` mais ne dépasse jamais la
 * prochaine action « parler » (elle attend que la voix soit lancée puis finie).
 */
/** Actions qui suspendent la timeline jusqu'à leur fin (voix, son « attendre »). */
export const isHold = (a: TlAction) => a.type === "speak" || (a.type === "sound" && a.wait);

export function clampToHold(tl: Timeline, from: number, t: number, hold: boolean): number {
  if (hold) return from;
  const next = tl.actions.find((a) => isHold(a) && a.t > from);
  return next ? Math.min(t, next.t) : t;
}

/** Crée ou met à jour l'image clé de l'instant t (à 20 ms près). */
export function upsertKey(layer: Layer, t: number, patch: Partial<Pose>): Key {
  const near = layer.keys.find((k) => Math.abs(k.t - t) <= 20);
  if (near) {
    Object.assign(near, patch);
    return near;
  }
  const base = sample(layer, t) ?? layer.keys[0] ?? { x: 960, y: 540, scale: 1, rot: 0, opacity: 1 };
  const prev = [...layer.keys].reverse().find((k) => k.t < t);
  const key: Key = { ...pick(base), ...patch, t: Math.round(t), ease: prev?.ease ?? "ease" };
  layer.keys.push(key);
  layer.keys.sort((a, b) => a.t - b.t);
  return key;
}

/** Un mode tient-il après une mise à jour de la bibliothèque ? Un mode de test (scène pas forcément enregistrée) tient toujours. */
export function modeSurvives(mode: { sceneId: string; test?: boolean }, scenes: Record<string, { loop?: boolean }>): boolean {
  return mode.test === true || scenes[mode.sceneId]?.loop === true;
}

/** Fin d'un pas de l'aperçu du studio : en boucle, repart à 0 ; sinon s'arrête à la fin. */
export function previewEnd(t: number, length: number, loop: boolean, wrapTo = 0): { t: number; stop: boolean; wrapped: boolean } {
  if (t < length) return { t, stop: false, wrapped: false };
  return loop ? { t: wrapTo, stop: false, wrapped: true } : { t, stop: true, wrapped: false };
}

/** Écart minimal entre les deux repères (ms). */
const MIN_LOOP_PART = 100;

/** Place les repères d'intro et de sortie (undefined = sans), bornés dans la scène ; au bord, le repère est retiré. */
export function setLoopMarks(tl: Timeline, start: number | undefined, end: number | undefined): void {
  let e = end === undefined ? tl.length : Math.round(Math.max(MIN_LOOP_PART, Math.min(tl.length, end)));
  let st = start === undefined ? 0 : Math.round(Math.max(0, Math.min(e - MIN_LOOP_PART, start)));
  if (st < 0) st = 0;
  if (e - st < MIN_LOOP_PART) e = Math.min(tl.length, st + MIN_LOOP_PART);
  if (st > 0) tl.loopStart = st;
  else delete tl.loopStart;
  if (e < tl.length) tl.loopEnd = e;
  else delete tl.loopEnd;
}


// ----- Mode : intro (avant loopStart), boucle, sortie (après loopEnd) -----

export interface LoopSpan {
  start: number;
  end: number;
  /** Durée d'un tour (au moins MIN_LOOP_MS : la pose reste sur la fin si la boucle est plus courte). */
  period: number;
  /** Durée de la sortie (0 = pas de sortie). */
  outro: number;
}

export function loopSpan(tl: Timeline): LoopSpan {
  const start = tl.loopStart ?? 0;
  const end = tl.loopEnd ?? tl.length;
  return { start, end, period: Math.max(MIN_LOOP_MS, end - start), outro: tl.loopEnd !== undefined ? Math.max(0, tl.length - end) : 0 };
}

/** Moment de la scène, elapsed ms après l'allumage. lap -1 = intro. */
export function modeClock(tl: Timeline, elapsed: number): { t: number; lap: number } {
  const s = loopSpan(tl);
  const el = Math.max(0, elapsed);
  if (el < s.start) return { t: el, lap: -1 };
  const k = el - s.start;
  const lap = Math.floor(k / s.period);
  return { t: Math.min(s.start + (k - lap * s.period), s.end), lap };
}

/** Actions à lancer entre deux moments du mode (prev null = allumage). Celles de la sortie n'y sont jamais. */
export function modeActions(tl: Timeline, prev: { t: number; lap: number } | null, cur: { t: number; lap: number }): TlAction[] {
  const s = loopSpan(tl);
  const p = prev ?? { t: -1, lap: -1 };
  const intro = (from: number, to: number) => tl.actions.filter((a) => a.t > from && a.t <= to && a.t < s.start);
  const loop = (from: number, to: number, withFrom: boolean) => tl.actions.filter((a) => (withFrom ? a.t >= from : a.t > from) && a.t <= to && a.t >= s.start && a.t <= s.end);
  if (cur.lap === p.lap) return cur.lap < 0 ? intro(p.t, cur.t) : loop(p.t, cur.t, false);
  const out = p.lap < 0 ? intro(p.t, s.start) : loop(p.t, s.end, false);
  if (cur.lap >= 0) out.push(...loop(s.start, cur.t, true));
  return out;
}

/** Moment de la sortie, since ms après l'extinction ; null = sortie finie (ou pas de sortie). */
export function outroTime(tl: Timeline, since: number): number | null {
  const s = loopSpan(tl);
  return since < s.outro ? s.end + Math.max(0, since) : null;
}

/** Actions de la sortie entre deux moments (fromT exclu). */
export function outroActions(tl: Timeline, fromT: number, toT: number): TlAction[] {
  const end = loopSpan(tl).end;
  return tl.actions.filter((a) => a.t > Math.max(fromT, end) && a.t <= toT);
}
