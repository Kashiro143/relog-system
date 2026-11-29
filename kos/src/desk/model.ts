// Bureau K-OS : le stream devient le bureau d'un système d'exploitation.
// Ce fichier est partagé par la source OBS (desk.html) et le dock (bureau.html) :
// mêmes données, mêmes positions de fenêtres, mêmes calculs d'animation.

import { ref, onValue, update, serverTimestamp, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";

export const W = 1920;
export const H = 1080;
export const TASKBAR_H = 56;
/** Barre de titre et bordure des fenêtres (en px de l'overlay). */
export const TITLE_H = 34;
export const BORDER = 2;

export type LayoutId = "game" | "talk" | "focus";
export type WinId = "game" | "cam" | "chat";
export type Intensity = "normal" | "reduced";
export type DeskEventKind = "bluescreen" | "virus" | "glitch" | "slide" | "test";

export const LAYOUTS: { id: LayoutId; label: string; hint: string }[] = [
  { id: "game", label: "Jeu", hint: "Grand jeu, cam et chat à droite" },
  { id: "talk", label: "Discussion", hint: "Grande cam, petit jeu, chat" },
  { id: "focus", label: "Focus", hint: "Jeu presque plein écran, petite cam, sans chat" },
];

export const WIN_IDS: WinId[] = ["game", "cam", "chat"];

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DeskEvent {
  seq: number;
  kind: DeskEventKind;
  /** Fenêtre visée (glitch, glissement) ou type d'alerte testée. */
  text?: string;
  at: number;
}

export interface DeskState {
  layout: LayoutId;
  titles: Record<WinId, string>;
  show: { chat: boolean; taskbar: boolean };
  alerts: boolean;
  intensity: Intensity;
  auto: { on: boolean; every: number };
  event?: DeskEvent;
}

export const DEFAULT_TITLES: Record<WinId, string> = { game: "POKEMMO.EXE", cam: "CAM.FEED", chat: "CHAT.LOG" };

export const DEFAULT_DESK: DeskState = {
  layout: "game",
  titles: { ...DEFAULT_TITLES },
  show: { chat: true, taskbar: true },
  alerts: true,
  intensity: "normal",
  auto: { on: false, every: 15 },
};

export const MAX_TITLE = 32;

/** Fenêtre complète (bordure + barre de titre) pour une zone de contenu. */
function around(hole: Rect): Rect {
  return { x: hole.x - BORDER, y: hole.y - TITLE_H - BORDER, w: hole.w + 2 * BORDER, h: hole.h + TITLE_H + 2 * BORDER };
}

/** Zone de contenu (le « trou ») d'une fenêtre. */
export function holeOf(win: Rect): Rect {
  return { x: win.x + BORDER, y: win.y + TITLE_H + BORDER, w: win.w - 2 * BORDER, h: win.h - TITLE_H - 2 * BORDER };
}

/**
 * Fenêtres de chaque disposition, sur la zone au-dessus de la barre des tâches
 * (1920 × 1024). Le jeu et la cam ont un contenu en 16:9 : leurs sources OBS
 * y entrent sans déformation.
 */
const GEOMETRY: Record<LayoutId, Record<WinId, Rect>> = {
  game: {
    game: around({ x: 26, y: 60, w: 1392, h: 783 }),
    cam: around({ x: 1446, y: 60, w: 448, h: 252 }),
    chat: { x: 1444, y: 338, w: 452, h: 662 },
  },
  talk: {
    cam: around({ x: 26, y: 60, w: 1104, h: 621 }),
    game: around({ x: 1158, y: 60, w: 736, h: 414 }),
    chat: { x: 1156, y: 500, w: 740, h: 500 },
  },
  focus: {
    game: around({ x: 112, y: 52, w: 1696, h: 954 }),
    cam: around({ x: 1396, y: 744, w: 384, h: 216 }),
    // Pas de chat en Focus : il glisse hors de l'écran, à droite.
    chat: { x: W + 40, y: 338, w: 452, h: 662 },
  },
};

export function layoutRects(layout: LayoutId): Record<WinId, Rect> {
  const g = GEOMETRY[layout] ?? GEOMETRY.game;
  return { game: { ...g.game }, cam: { ...g.cam }, chat: { ...g.chat } };
}

/** Le chat est-il présent dans cette disposition (et affiché) ? */
export function chatVisible(s: Pick<DeskState, "layout" | "show">): boolean {
  return s.layout !== "focus" && s.show.chat;
}

export function lerpRect(a: Rect, b: Rect, t: number): Rect {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, w: a.w + (b.w - a.w) * t, h: a.h + (b.h - a.h) * t };
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Durée de la transition entre deux dispositions (overlay et OBS). */
export const LAYOUT_MS = 700;

/** Glissement d'une fenêtre (événement virus) : aller, pause, retour. */
export const SLIDE = { out: 700, hold: 1600, back: 700 };

/** Décalage d'une fenêtre qui glisse, à l'instant `t` (ms) depuis le début. Déterministe : même résultat dans le dock et l'overlay. */
export function slideOffset(seq: number, t: number): { dx: number; dy: number } {
  const dirs = [
    { dx: -260, dy: 40 },
    { dx: 220, dy: -30 },
    { dx: 60, dy: 180 },
    { dx: -120, dy: -140 },
  ];
  const d = dirs[Math.abs(seq) % dirs.length];
  let k: number;
  if (t <= 0) k = 0;
  else if (t < SLIDE.out) k = easeInOut(t / SLIDE.out);
  else if (t < SLIDE.out + SLIDE.hold) k = 1;
  else if (t < SLIDE.out + SLIDE.hold + SLIDE.back) k = 1 - easeInOut((t - SLIDE.out - SLIDE.hold) / SLIDE.back);
  else k = 0;
  return { dx: d.dx * k, dy: d.dy * k };
}

export const SLIDE_TOTAL = SLIDE.out + SLIDE.hold + SLIDE.back;

// ---------- Données ----------

const str = (v: unknown, fallback: string, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : fallback);

/** Lecture tolérante : un champ absent ou invalide prend sa valeur par défaut. */
export function normalizeDesk(raw: any): DeskState {
  const r = raw && typeof raw === "object" ? raw : {};
  const layout: LayoutId = r.layout === "talk" || r.layout === "focus" ? r.layout : "game";
  const t = r.titles ?? {};
  const every = Number(r.auto?.every);
  const ev = r.event;
  return {
    layout,
    titles: { game: str(t.game, DEFAULT_TITLES.game, MAX_TITLE), cam: str(t.cam, DEFAULT_TITLES.cam, MAX_TITLE), chat: str(t.chat, DEFAULT_TITLES.chat, MAX_TITLE) },
    show: { chat: r.show?.chat !== false, taskbar: r.show?.taskbar !== false },
    alerts: r.alerts !== false,
    intensity: r.intensity === "reduced" ? "reduced" : "normal",
    auto: { on: r.auto?.on === true, every: Number.isFinite(every) && every >= 1 && every <= 120 ? Math.round(every) : 15 },
    event: ev && typeof ev.seq === "number" && typeof ev.kind === "string" ? { seq: ev.seq, kind: ev.kind, text: typeof ev.text === "string" ? ev.text : undefined, at: Number(ev.at) || 0 } : undefined,
  };
}

export const deskPath = (actorId: string) => `relog/desk/${actorId}`;

export function watchDesk(actorId: string, cb: (s: DeskState) => void): Unsubscribe {
  return onValue(ref(db, deskPath(actorId)), (snap) => cb(normalizeDesk(snap.val())));
}

/** Écrit des champs du bureau (chemins relatifs, ex. { "titles/game": "…" }). */
export function saveDesk(actorId: string, patch: Record<string, unknown>) {
  return update(ref(db, deskPath(actorId)), patch);
}

export function fireEvent(actorId: string, prevSeq: number, kind: DeskEventKind, text?: string) {
  const event: Record<string, unknown> = { seq: prevSeq + 1, kind, at: serverTimestamp() };
  if (text) event.text = text.slice(0, 80);
  return update(ref(db, deskPath(actorId)), { event });
}

/** Un événement plus vieux que ça n'est pas rejoué (source OBS rechargée, scène réaffichée…). */
export const EVENT_FRESH_MS = 15000;

/** Types d'alertes, pour le bouton « tester une alerte ». */
export const TEST_ALERTS: { id: string; label: string }[] = [
  { id: "sub", label: "Sub" },
  { id: "gift", label: "Sub offert" },
  { id: "raid", label: "Raid" },
  { id: "bits", label: "Bits" },
  { id: "first", label: "Premier message" },
];
