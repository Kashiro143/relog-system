import { SCALE, fadeAlpha, type Board, type Cursor, type Item, type Stroke } from "./room";
import { serverNow } from "./serverTime";
import { isAllowedMediaUrl, isVideoUrl } from "./gifs";

// Rendu d'un salon, partagé par l'overlay OBS (1920 x 1080) et la page du salon
// (taille variable). Les traits et lasers sont dessinés sur un canvas ; textes
// et GIF sont des éléments positionnés en %, mis à l'échelle via --k (= hauteur / 1080).

const STYLE = `
.kos-room { position: absolute; inset: 0; overflow: hidden; --k: 1; }
.kos-room-board { position: absolute; inset: 0; pointer-events: none; transition: background-color .3s; }
.kos-room-board.grid { background-image: linear-gradient(rgba(255,255,255,0.18) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.18) 1px, transparent 1px); background-size: calc(var(--k) * 60px) calc(var(--k) * 60px); }
.kos-room-board.dark { background: radial-gradient(ellipse at 50% 40%, #1f2d2a, #0f1715 75%); box-shadow: inset 0 0 calc(var(--k) * 80px) rgba(0,0,0,0.6); }
.kos-room-board.light { background: #f6f7f9; }
.kos-room-board.paper { background-color: #fbfbf8; background-image: linear-gradient(rgba(40,90,160,0.16) 1px, transparent 1px), linear-gradient(90deg, rgba(40,90,160,0.16) 1px, transparent 1px); background-size: calc(var(--k) * 40px) calc(var(--k) * 40px); }
.kos-room-items, .kos-room-canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.kos-room-canvas { pointer-events: none; }
.kos-room-items { pointer-events: none; }
.kos-room-item { position: absolute; transform: translate(-50%, -50%); white-space: pre; line-height: 1.15; user-select: none; }
.kos-room-item .t { font: 800 calc(var(--k) * var(--s) * 1px) / 1.15 "Segoe UI", system-ui, sans-serif; color: var(--c);
  -webkit-text-stroke: calc(var(--k) * var(--s) * 0.09px) #000; paint-order: stroke fill; text-shadow: 0 0 calc(var(--k) * 14px) rgba(0,0,0,0.6); }
.kos-room-item img, .kos-room-item video { display: block; height: calc(var(--k) * var(--s) * 1px); width: auto; border-radius: calc(var(--k) * 8px);
  box-shadow: 0 0 0 calc(var(--k) * 2px) var(--c), 0 0 calc(var(--k) * 20px) color-mix(in srgb, var(--c) 50%, transparent); }
.kos-room-item.sticker img, .kos-room-item.sticker video { box-shadow: none; border-radius: 0; filter: drop-shadow(0 0 calc(var(--k) * 10px) rgba(0,0,0,0.55)); }
.kos-room.editable .kos-room-items.movable { pointer-events: auto; }
.kos-room.editable .kos-room-items.movable .kos-room-item { cursor: grab; }
.kos-room-item.selected { outline: 2px dashed #fff; outline-offset: 6px; border-radius: 6px; }
`;

function injectStyleOnce() {
  if (document.getElementById("kos-room-style")) return;
  const style = document.createElement("style");
  style.id = "kos-room-style";
  style.textContent = STYLE;
  document.head.appendChild(style);
}

const safeColor = (c: string | undefined) => (c && /^#[0-9a-f]{3,8}$/i.test(c) ? c : "#00d4ff");
const TRAIL_MS = 500;
const CURSOR_TTL_MS = 2500;

export interface RoomView {
  setStrokes(strokes: Map<string, Stroke>): void;
  setItems(items: Map<string, Item>): void;
  setCursors(cursors: Record<string, Cursor>): void;
  /** Trait en cours de l'utilisateur, affiché sans attendre le serveur. */
  setLocalStroke(stroke: Stroke | null): void;
  /** Laser de l'utilisateur, affiché sans attendre le serveur. */
  setLocalCursor(actorId: string, cursor: Cursor | null): void;
  /** Fond du salon (tableau noir, blanc, grille…), sous les dessins. */
  setBoard(board: Board): void;
  itemElement(id: string): HTMLElement | undefined;
  clear(): void;
}

export function createRoomView(root: HTMLElement, opts: { editable?: boolean } = {}): RoomView {
  injectStyleOnce();
  root.classList.add("kos-room");
  if (opts.editable) root.classList.add("editable");
  const boardLayer = document.createElement("div");
  boardLayer.className = "kos-room-board";
  const itemsLayer = document.createElement("div");
  itemsLayer.className = "kos-room-items";
  // Deux couches : la « fixe » (traits terminés, repeinte seulement quand leur
  // liste change) et la « vive » (trait en cours, traits des autres en train
  // d'être tracés, fondus, lasers), repeinte à chaque image mais presque vide.
  const fixedCanvas = document.createElement("canvas");
  fixedCanvas.className = "kos-room-canvas";
  const canvas = document.createElement("canvas");
  canvas.className = "kos-room-canvas";
  root.append(boardLayer, itemsLayer, fixedCanvas, canvas);
  const fctx = fixedCanvas.getContext("2d")!;
  // desynchronized : moins de latence entre le stylet et l'écran (page du salon).
  const ctx = (opts.editable ? canvas.getContext("2d", { desynchronized: true }) : null) ?? canvas.getContext("2d")!;

  let strokes = new Map<string, Stroke>();
  let local: Stroke | null = null;
  let cursors: Record<string, Cursor> = {};
  const localCursors = new Map<string, Cursor>();
  const trails = new Map<string, { x: number; y: number; t: number }[]>();
  const itemEls = new Map<string, HTMLElement>();
  const itemAlpha = new Map<string, number>();
  let items = new Map<string, Item>();
  let w = 0, h = 0, k = 1;
  let frame = 0;
  /** Traits actuellement peints sur la couche fixe (comparés par référence). */
  let fixed: Stroke[] = [];
  let fixedDirty = true;
  let liveWasEmpty = false;
  /** Chemins déjà calculés, par trait et par taille de scène. */
  const paths = new WeakMap<Stroke, { w: number; h: number; line: Path2D; fill?: Path2D }>();

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    w = root.clientWidth;
    h = root.clientHeight;
    k = h / 1080 || 1;
    root.style.setProperty("--k", String(k));
    for (const [c, cx] of [[canvas, ctx], [fixedCanvas, fctx]] as const) {
      c.width = Math.max(1, Math.round(w * dpr));
      c.height = Math.max(1, Math.round(h * dpr));
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    fixedDirty = true;
    liveWasEmpty = false;
    schedule();
  }
  new ResizeObserver(resize).observe(root);

  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  // Les éléments éphémères commencent à s'effacer plus tard : vérification régulière.
  setInterval(schedule, 400);

  function buildPaths(s: Stroke): { line: Path2D; fill?: Path2D } {
    const cached = paths.get(s);
    if (cached && cached.w === w && cached.h === h) return cached;
    const p = s.points;
    const X = (i: number) => (p[i] / SCALE) * w;
    const Y = (i: number) => (p[i + 1] / SCALE) * h;
    const line = new Path2D();
    let fill: Path2D | undefined;
    if (s.shape && p.length >= 4) {
      const x0 = X(0), y0 = Y(0), x1 = X(p.length - 2), y1 = Y(p.length - 2);
      if (s.shape === "rect") line.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      else if (s.shape === "ellipse") line.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2);
      else {
        line.moveTo(x0, y0);
        line.lineTo(x1, y1);
      }
      if (s.shape === "arrow") {
        // Pointe proportionnelle à l'épaisseur, jamais plus longue que la flèche.
        const len = Math.hypot(x1 - x0, y1 - y0);
        const head = Math.min(len * 0.6, Math.max(14 * k, Math.max(1, s.width * k) * 4));
        const a = Math.atan2(y1 - y0, x1 - x0);
        fill = new Path2D();
        fill.moveTo(x1, y1);
        fill.lineTo(x1 - head * Math.cos(a - 0.45), y1 - head * Math.sin(a - 0.45));
        fill.lineTo(x1 - head * Math.cos(a + 0.45), y1 - head * Math.sin(a + 0.45));
        fill.closePath();
      }
    } else if (p.length < 4) {
      fill = new Path2D();
      fill.arc(X(0), Y(0), Math.max(1, s.width * k) / 2, 0, Math.PI * 2);
    } else {
      line.moveTo(X(0), Y(0));
      for (let i = 2; i < p.length - 2; i += 2) line.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 2)) / 2, (Y(i) + Y(i + 2)) / 2);
      line.lineTo(X(p.length - 2), Y(p.length - 2));
    }
    const built = { w, h, line, fill };
    // Un trait en cours change à chaque image : inutile de le garder.
    if (s.done) paths.set(s, built);
    return built;
  }

  function drawStroke(c: CanvasRenderingContext2D, s: Stroke, alpha: number) {
    if (s.points.length < 2) return;
    const { line, fill } = buildPaths(s);
    const color = safeColor(s.color);
    c.globalAlpha = alpha;
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineWidth = Math.max(1, s.width * k);
    c.lineCap = "round";
    c.lineJoin = "round";
    c.shadowColor = color;
    c.shadowBlur = 6 * k;
    c.stroke(line);
    if (fill) c.fill(fill);
  }

  function draw() {
    frame = 0;
    const now = serverNow();
    const t = performance.now();
    let again = false;

    // Tri : ce qui ne bouge plus va sur la couche fixe, le reste sur la vive.
    const nextFixed: Stroke[] = [];
    const live: [Stroke, number][] = [];
    for (const s of strokes.values()) {
      if (local && s.id === local.id) continue;
      const a = fadeAlpha(s.fade, s.end, s.done, now);
      if (a <= 0) continue;
      if (s.done && a >= 1) nextFixed.push(s);
      else {
        live.push([s, a]);
        if (a < 1) again = true;
      }
    }
    if (fixedDirty || nextFixed.length !== fixed.length || nextFixed.some((s, i) => s !== fixed[i])) {
      // Seulement des traits ajoutés à la fin : on les peint par-dessus, sans tout refaire.
      const appended = !fixedDirty && nextFixed.length > fixed.length && fixed.every((s, i) => s === nextFixed[i]);
      if (!appended) fctx.clearRect(0, 0, w, h);
      for (let i = appended ? fixed.length : 0; i < nextFixed.length; i++) drawStroke(fctx, nextFixed[i], 1);
      fctx.globalAlpha = 1;
      fctx.shadowBlur = 0;
      fixed = nextFixed;
      fixedDirty = false;
    }

    for (const [id, el] of itemEls) {
      const it = items.get(id);
      if (!it) continue;
      const a = fadeAlpha(it.fade, it.end, true, now);
      if (itemAlpha.get(id) !== a) {
        itemAlpha.set(id, a);
        el.style.opacity = String(a);
        el.style.visibility = a > 0 ? "" : "hidden";
      }
      if (a > 0 && a < 1) again = true;
    }

    const all = new Map<string, Cursor>(Object.entries(cursors));
    for (const [id, c] of localCursors) all.set(id, c);
    const liveEmpty = !live.length && !local && !all.size && !trails.size;
    if (liveEmpty && liveWasEmpty) {
      if (again) schedule();
      return;
    }
    liveWasEmpty = liveEmpty;
    ctx.clearRect(0, 0, w, h);
    for (const [s, a] of live) drawStroke(ctx, s, a);
    if (local) drawStroke(ctx, local, 1);

    // Lasers : point lumineux + traînée courte, avec le nom.
    ctx.shadowBlur = 0;
    for (const [id, c] of all) {
      const fresh = c.on && (localCursors.has(id) || now - c.ts < CURSOR_TTL_MS);
      const trail = trails.get(id) ?? [];
      while (trail.length && t - trail[0].t > TRAIL_MS) trail.shift();
      if (!trail.length) trails.delete(id);
      if (!fresh && !trail.length) continue;
      again = true;
      const color = safeColor(c.color);
      ctx.strokeStyle = color;
      ctx.lineCap = "round";
      for (let i = 1; i < trail.length; i++) {
        ctx.globalAlpha = (1 - (t - trail[i].t) / TRAIL_MS) * 0.8;
        ctx.lineWidth = 6 * k;
        ctx.beginPath();
        ctx.moveTo((trail[i - 1].x / SCALE) * w, (trail[i - 1].y / SCALE) * h);
        ctx.lineTo((trail[i].x / SCALE) * w, (trail[i].y / SCALE) * h);
        ctx.stroke();
      }
      if (!fresh) continue;
      const x = (c.x / SCALE) * w, y = (c.y / SCALE) * h;
      ctx.globalAlpha = 1;
      ctx.shadowColor = color;
      ctx.shadowBlur = 18 * k;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, 9 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(x, y, 3.5 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `700 ${Math.round(15 * k)}px "Segoe UI", sans-serif`;
      ctx.lineWidth = 4 * k;
      ctx.strokeStyle = "rgba(0,0,0,0.8)";
      ctx.strokeText(c.name, x + 14 * k, y - 12 * k);
      ctx.fillStyle = color;
      ctx.fillText(c.name, x + 14 * k, y - 12 * k);
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    if (again) schedule();
  }

  function pushTrail(id: string, c: Cursor) {
    if (!c.on) return;
    const list = trails.get(id) ?? [];
    const last = list[list.length - 1];
    if (!last || last.x !== c.x || last.y !== c.y) list.push({ x: c.x, y: c.y, t: performance.now() });
    trails.set(id, list);
  }

  function renderItem(it: Item) {
    let el = itemEls.get(it.id);
    if (!el) {
      el = document.createElement("div");
      el.className = `kos-room-item${it.sticker ? " sticker" : ""}`;
      el.dataset.id = it.id;
      if (it.type === "text") {
        const t = document.createElement("div");
        t.className = "t";
        el.appendChild(t);
      } else if (it.url && isAllowedMediaUrl(it.url)) {
        const media = isVideoUrl(it.url) ? document.createElement("video") : document.createElement("img");
        if (media instanceof HTMLVideoElement) Object.assign(media, { muted: true, autoplay: true, loop: true, playsInline: true });
        media.draggable = false;
        media.src = it.url;
        el.appendChild(media);
      }
      itemsLayer.appendChild(el);
      itemEls.set(it.id, el);
    }
    el.style.left = `${(it.x / SCALE) * 100}%`;
    el.style.top = `${(it.y / SCALE) * 100}%`;
    el.style.setProperty("--s", String(it.size));
    el.style.setProperty("--c", safeColor(it.color));
    if (it.type === "text") el.querySelector<HTMLElement>(".t")!.textContent = it.text ?? "";
  }

  return {
    setStrokes(map) {
      strokes = map;
      schedule();
    },
    setItems(map) {
      items = map;
      for (const [id, el] of itemEls) if (!map.has(id)) { el.remove(); itemEls.delete(id); itemAlpha.delete(id); }
      for (const it of map.values()) renderItem(it);
      schedule();
    },
    setCursors(map) {
      cursors = map;
      for (const [id, c] of Object.entries(map)) if (!localCursors.has(id)) pushTrail(id, c);
      schedule();
    },
    setLocalStroke(stroke) {
      local = stroke;
      schedule();
    },
    setLocalCursor(id, c) {
      if (c) {
        localCursors.set(id, c);
        pushTrail(id, c);
      } else localCursors.delete(id);
      schedule();
    },
    setBoard(board) {
      boardLayer.className = `kos-room-board${board === "none" ? "" : ` ${board}`}`;
    },
    itemElement: (id) => itemEls.get(id),
    clear() {
      boardLayer.className = "kos-room-board";
      strokes = new Map();
      items = new Map();
      cursors = {};
      local = null;
      itemEls.forEach((el) => el.remove());
      itemEls.clear();
      itemAlpha.clear();
      trails.clear();
      schedule();
    },
  };
}

const boxes = new WeakMap<Stroke, number[]>();

/** Distance (px) d'un point au segment [a, b]. */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Le point (px, py), en pixels d'une scène w x h, touche-t-il ce trait ou cette
 * forme ? Sert à la gomme. tol : marge en pixels en plus de l'épaisseur.
 */
export function strokeHit(s: Stroke, px: number, py: number, w: number, h: number, tol: number): boolean {
  const p = s.points;
  if (p.length < 2) return false;
  const X = (i: number) => (p[i] / SCALE) * w, Y = (i: number) => (p[i + 1] / SCALE) * h;
  const k = h / 1080 || 1;
  const reach = (s.width * k) / 2 + tol;
  // Boîte englobante (en unités 0..10000) calculée une fois : écarte vite les traits lointains.
  let box = boxes.get(s);
  if (!box) {
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length - 1; i += 2) {
      if (p[i] < box[0]) box[0] = p[i];
      if (p[i] > box[2]) box[2] = p[i];
      if (p[i + 1] < box[1]) box[1] = p[i + 1];
      if (p[i + 1] > box[3]) box[3] = p[i + 1];
    }
    if (s.done) boxes.set(s, box);
  }
  if (px < (box[0] / SCALE) * w - reach || px > (box[2] / SCALE) * w + reach || py < (box[1] / SCALE) * h - reach || py > (box[3] / SCALE) * h + reach) return false;
  if (s.shape && p.length >= 4) {
    const x0 = X(0), y0 = Y(0), x1 = X(p.length - 2), y1 = Y(p.length - 2);
    if (s.shape === "rect") {
      const l = Math.min(x0, x1), r = Math.max(x0, x1), t = Math.min(y0, y1), b = Math.max(y0, y1);
      return [segDist(px, py, l, t, r, t), segDist(px, py, r, t, r, b), segDist(px, py, r, b, l, b), segDist(px, py, l, b, l, t)].some((d) => d <= reach);
    }
    if (s.shape === "ellipse") {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2 || 1, ry = Math.abs(y1 - y0) / 2 || 1;
      // Distance approchée au contour : écart du rayon normalisé, ramené en pixels.
      const n = Math.hypot((px - cx) / rx, (py - cy) / ry);
      return Math.abs(n - 1) * Math.min(rx, ry) <= reach;
    }
    return segDist(px, py, x0, y0, x1, y1) <= reach;
  }
  if (p.length < 4) return Math.hypot(px - X(0), py - Y(0)) <= reach;
  for (let i = 0; i < p.length - 2; i += 2) if (segDist(px, py, X(i), Y(i), X(i + 2), Y(i + 2)) <= reach) return true;
  return false;
}
