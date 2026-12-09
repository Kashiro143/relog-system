import { ref, onValue, set, remove, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";
import { watchDesk } from "./deskSignal";

// Disposition de l'overlay : où se place chaque bloc (K-NET, Terminal, GIF…)
// sur l'écran 1920 × 1080. Une disposition par « profil » (ex. principal,
// bureau), choisie par la source OBS avec ?disp=… dans son adresse.
// relog/layout/{membre}/{profil}/{bloc} = { x, y, w, h, s, hidden }

export const W = 1920;
export const H = 1080;

export interface BlockPos {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Échelle du contenu (1 = taille normale). */
  s: number;
  hidden?: boolean;
}

export interface BlockDef {
  id: string;
  label: string;
  hint: string;
  color: string;
  def: BlockPos;
  /** Taille minimale (avant échelle). */
  min: { w: number; h: number };
}

/** Blocs déplaçables. Les dessins des salons et la vidéo restent plein écran. */
export const BLOCKS: BlockDef[] = [
  {
    id: "knet",
    label: "K-NET",
    hint: "Le fil du réseau (posts du chat, transmissions).",
    color: "#00d4ff",
    def: { x: 1414, y: 96, w: 470, h: 760, s: 1 },
    min: { w: 300, h: 200 },
  },
  {
    id: "signal",
    label: "Terminal",
    hint: "Les messages du virus envoyés depuis le Terminal, en bas à gauche de la zone.",
    color: "#3dffb0",
    def: { x: 0, y: 0, w: W, h: H, s: 1 },
    min: { w: 500, h: 160 },
  },
  {
    id: "gifs",
    label: "Zone des GIF",
    hint: "Les GIF des autres membres s'affichent dans cette zone, à l'endroit choisi dans « GIF ».",
    color: "#ff5fd2",
    def: { x: 0, y: 0, w: W, h: H, s: 1 },
    min: { w: 400, h: 300 },
  },
  {
    id: "console",
    label: "Console agent",
    hint: "Le panneau de mission et le QR code de la Console agent (vote, quiz, jauge, casse-code).",
    color: "#ffcc33",
    def: { x: 36, y: 96, w: 440, h: 720, s: 1 },
    min: { w: 320, h: 240 },
  },
  {
    id: "reactions",
    label: "Réactions",
    hint: "Les emojis lancés par le chat et le téléphone montent ici, avec les notifications (« Pseudo éclate de rire. »).",
    color: "#ff9f1c",
    def: { x: 980, y: 600, w: 400, h: 440, s: 1 },
    min: { w: 260, h: 220 },
  },
  {
    id: "directives",
    label: "Directives",
    hint: "Le défi en cours (chrono, résultat), les règles actives et les refus affichés.",
    color: "#b48cff",
    def: { x: 520, y: 96, w: 420, h: 440, s: 1 },
    min: { w: 300, h: 160 },
  },
  {
    id: "instances",
    label: "Instances",
    hint: "Les GIF et les clips envoyés par les viewers qui ont payé, leurs pseudos et le QR code.",
    color: "#3df0a0",
    def: { x: 1380, y: 560, w: 500, h: 480, s: 1 },
    min: { w: 320, h: 240 },
  },
  {
    id: "avatar",
    label: "Cible avatar",
    hint: "Place ce bloc sur ton avatar veadotube : les projectiles visent son centre.",
    color: "#ff5d5d",
    def: { x: 1500, y: 620, w: 380, h: 420, s: 1 },
    min: { w: 120, h: 120 },
  },
];

export const PROFILES: { id: string; label: string; hint: string }[] = [
  { id: "principal", label: "Principal", hint: "Tes scènes habituelles (jeu, discussion…)." },
  { id: "bureau", label: "Bureau K-OS", hint: "La scène « K-OS · Bureau », avec les fenêtres du bureau." },
];

export const DEFAULT_PROFILE = "principal";

export type Layout = Record<string, BlockPos>;

export function blockDef(id: string) {
  return BLOCKS.find((b) => b.id === id);
}

/** Position effective d'un bloc : celle enregistrée, sinon la position par défaut. */
export function posOf(layout: Layout, id: string): BlockPos {
  const def = blockDef(id)?.def ?? { x: 0, y: 0, w: W, h: H, s: 1 };
  const p = layout[id];
  return p ? { ...def, ...p } : { ...def };
}

export function clampPos(p: BlockPos, min = { w: 80, h: 60 }): BlockPos {
  const s = Math.min(3, Math.max(0.4, Math.round(p.s * 100) / 100));
  const w = Math.round(Math.min(W, Math.max(min.w, p.w)));
  const h = Math.round(Math.min(H, Math.max(min.h, p.h)));
  const x = Math.round(Math.min(W - 40, Math.max(-w + 40, p.x)));
  const y = Math.round(Math.min(H - 40, Math.max(-h + 40, p.y)));
  const out: BlockPos = { x, y, w, h, s };
  if (p.hidden) out.hidden = true;
  return out;
}

export function watchLayout(actor: string, profile: string, cb: (l: Layout) => void): Unsubscribe {
  return onValue(ref(db, `relog/layout/${actor}/${profile}`), (s) => cb((s.val() as Layout) ?? {}));
}

export function saveBlock(actor: string, profile: string, id: string, p: BlockPos) {
  return set(ref(db, `relog/layout/${actor}/${profile}/${id}`), clampPos(p, blockDef(id)?.min));
}

export function resetBlock(actor: string, profile: string, id: string) {
  return remove(ref(db, `relog/layout/${actor}/${profile}/${id}`));
}

export function resetProfile(actor: string, profile: string) {
  return remove(ref(db, `relog/layout/${actor}/${profile}`));
}

/** Profil imposé par l'adresse de la source (?disp=bureau), sinon null. */
export function profileFromUrl(): string | null {
  const p = new URLSearchParams(location.search).get("disp") ?? "";
  return /^[a-z0-9_-]{1,20}$/.test(p) ? p : null;
}

/**
 * Place un calque de l'overlay dans un bloc positionné. Le calque garde
 * « inset: 0 » à l'intérieur : son contenu se place relativement au bloc.
 */
export function wrapInBlock(layer: HTMLElement, id: string) {
  const block = document.createElement("div");
  block.className = "kos-block";
  block.dataset.block = id;
  Object.assign(block.style, { position: "absolute", left: "0", top: "0", width: `${W}px`, height: `${H}px`, transformOrigin: "0 0", pointerEvents: "none" });
  layer.replaceWith(block);
  block.appendChild(layer);
  return {
    apply(p: BlockPos) {
      block.style.display = p.hidden ? "none" : "";
      block.style.left = `${p.x}px`;
      block.style.top = `${p.y}px`;
      block.style.width = `${p.w / p.s}px`;
      block.style.height = `${p.h / p.s}px`;
      block.style.transform = p.s === 1 ? "" : `scale(${p.s})`;
    },
  };
}

/**
 * Applique la disposition aux calques de l'overlay. Sans ?disp=…, l'overlay
 * prend « principal », et passe sur « bureau » quand la source Bureau du
 * membre est à l'écran.
 */
export function mountLayout(actor: string, layers: Record<string, HTMLElement | null>) {
  const blocks = Object.entries(layers)
    .filter((e): e is [string, HTMLElement] => !!e[1])
    .map(([id, el]) => ({ id, block: wrapInBlock(el, id) }));
  const apply = (l: Layout) => blocks.forEach(({ id, block }) => block.apply(posOf(l, id)));
  apply({});
  let stop: Unsubscribe | null = null;
  const use = (profile: string) => {
    stop?.();
    stop = watchLayout(actor, profile, apply);
  };
  const fixed = profileFromUrl();
  use(fixed ?? DEFAULT_PROFILE);
  if (!fixed) watchDesk(actor, (active) => use(active ? "bureau" : DEFAULT_PROFILE));
}
