import "../theme.css";
import { ref, onValue, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";
import { requireMember, blockPage } from "../auth";
import { watchActors } from "../registry";
import type { Actor } from "../types";
import {
  MAX_POINTS_CHARS,
  SCALE,
  addItem,
  createRoom,
  deleteRoom,
  finishStroke,
  isExpired,
  joinRoom,
  leaveRoom,
  moveItem,
  newStrokeId,
  pointsLength,
  removeContent,
  setCursor,
  startStroke,
  updateStroke,
  watchCursors,
  watchItems,
  watchRooms,
  watchStrokes,
  type Item,
  type RoomMeta,
  type Stroke,
  type Shape,
  type Board,
  BOARDS,
  setBoard,
  watchBoard,
  setRoomParty,
  watchRoomParty,
} from "../relog/room";
import { createRoomView, strokeHit } from "../relog/roomView";
import { mountGifPicker } from "../relog/gifPicker";
import { pushRecent, type GifMedia } from "../relog/gifs";
import { serverNow } from "../relog/serverTime";
import { createVideoLayer } from "../relog/videoLayer";
import { createScreenShare, type ScreenShare } from "../relog/screenShare";
import { SOURCE_LABELS, controlVideo, expectedPosition, joinParty, sourceOf, watchMyParty, watchParties, watchVideo, watchVolume, type PartyMeta, type RoomVideo } from "../relog/watch";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const member = await requireMember();
const me = member.actorId;
if (!me) {
  blockPage("Membre non lié", "Ton adresse n'est liée à aucun membre Re:log : demande à Kashiro de t'inviter depuis la page Membres.");
  throw new Error("[K-OS] membre non lié");
}

type Tool = "pen" | "shape" | "eraser" | "laser" | "text" | "gif" | "move";
const SIZES: Record<"pen" | "text" | "gif", number[]> = { pen: [4, 8, 16], text: [36, 60, 96], gif: [200, 320, 480] };
const PALETTE = ["#ffffff", "#ffd34d", "#ff4757", "#00e58a", "#a46bff", "#00d4ff"];

let actors: Record<string, Actor> = {};
let overlays: Record<string, { room?: string; muted?: boolean }> = {};
let rooms: Record<string, RoomMeta> = {};
let myRoom: string | null = null;
let strokes = new Map<string, Stroke>();
let items = new Map<string, Item>();
let roomStops: Unsubscribe[] = [];

const state = {
  tool: "pen" as Tool,
  shape: "arrow" as Shape,
  color: "",
  size: 1,
  fade: 15,
  gif: null as GifMedia | null,
  selectedItem: null as string | null,
};
/** Chaque entrée : les chemins créés par un geste (un long trait = plusieurs segments). */
const undoStack: string[][] = [];

const myColor = () => actors[me!]?.color || "#00d4ff";
const myName = () => actors[me!]?.name || me!;

function showError(text: string) {
  const el = $("error");
  el.textContent = text;
  if (text) setTimeout(() => el.textContent === text && (el.textContent = ""), 4000);
}

// ---------- Liste des salons ----------

function participants(roomId: string): Actor[] {
  return Object.entries(overlays)
    .filter(([id, o]) => o?.room === roomId && actors[id]?.name)
    .map(([id]) => actors[id]);
}

function armed(btn: HTMLButtonElement, onConfirm: () => void) {
  const label = btn.textContent;
  let timer: ReturnType<typeof setTimeout>;
  btn.addEventListener("click", () => {
    if (!btn.classList.contains("armed")) {
      btn.classList.add("armed");
      btn.textContent = "Confirmer ?";
      timer = setTimeout(() => {
        btn.classList.remove("armed");
        btn.textContent = label;
      }, 3000);
      return;
    }
    clearTimeout(timer);
    btn.classList.remove("armed");
    btn.textContent = label;
    onConfirm();
  });
}

function renderRooms() {
  const box = $("rooms");
  box.replaceChildren();
  const list = Object.entries(rooms).sort(([, a], [, b]) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!list.length) {
    const p = document.createElement("div");
    p.className = "empty";
    p.textContent = "Aucun salon actif sur le réseau : ouvre le premier.";
    box.appendChild(p);
    return;
  }
  for (const [id, r] of list) {
    const card = document.createElement("div");
    card.className = `room-card${id === myRoom ? " mine" : ""}`;
    const top = document.createElement("div");
    top.className = "top";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = r.name;
    top.appendChild(name);

    const people = document.createElement("div");
    people.className = "people";
    const ps = participants(id);
    if (!ps.length) people.innerHTML = `<span style="font-size:11px;color:var(--text-dim)">Personne pour l'instant</span>`;
    for (const a of ps) {
      const p = document.createElement("span");
      p.className = "person";
      p.style.setProperty("--c", a.color || "#00d4ff");
      p.textContent = a.name;
      people.appendChild(p);
    }

    const acts = document.createElement("div");
    acts.className = "acts";
    const join = document.createElement("button");
    if (id === myRoom) {
      join.textContent = "Quitter";
      join.addEventListener("click", () => leaveRoom(me!, myRoom));
    } else {
      join.textContent = myRoom ? "Rejoindre (quitte l'autre)" : "Rejoindre";
      join.className = "join";
      join.addEventListener("click", async () => {
        if (myRoom) await leaveRoom(me!, myRoom);
        await joinRoom(me!, id);
      });
    }
    acts.appendChild(join);
    if (r.by === me || member.isOwner) {
      const del = document.createElement("button");
      del.className = "del";
      del.textContent = "Supprimer";
      del.title = "Supprime le salon et tout son contenu";
      armed(del, () => deleteRoom(id).catch(() => showError("Suppression refusée.")));
      acts.appendChild(del);
    }
    card.append(top, people, acts);
    box.appendChild(card);
  }
}

$("create-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>("create-name");
  const name = input.value.trim() || `Salon de ${myName()}`;
  try {
    const id = await createRoom(name, me!);
    if (myRoom) await leaveRoom(me!, myRoom);
    await joinRoom(me!, id);
    input.value = "";
  } catch {
    showError("Création refusée.");
  }
});

// ---------- Vue du salon ----------

const stage = $("stage");
const stageVideo = createVideoLayer($("video-view"), { muted: true });
let video: RoomVideo | null = null;
const capture = $("capture");
const view = createRoomView($("view"), { editable: true });

function enterRoom(roomId: string | null) {
  roomStops.forEach((stop) => stop());
  roomStops = [];
  view.clear();
  strokes = new Map();
  items = new Map();
  undoStack.length = 0;
  state.selectedItem = null;
  $("no-room").hidden = !!roomId;
  $("room-ui").hidden = !roomId;
  setupShare(roomId);
  followRoomParty(roomId);
  if (!roomId) return;
  roomStops = [
    watchBoard(roomId, (b) => {
      view.setBoard(b);
      $<HTMLSelectElement>("board").value = b;
    }),
    watchStrokes(roomId, (m) => {
      strokes = m;
      view.setStrokes(m);
    }),
    watchItems(roomId, (m) => {
      items = m;
      view.setItems(m);
      markSelection();
    }),
    watchCursors(roomId, (c) => {
      const others = { ...c };
      delete others[me!];
      view.setCursors(others);
    }),
  ];
  renderHint();
}

// Les éléments éphémères expirés sont retirés de la base par les participants.
setInterval(() => {
  if (!myRoom) return;
  const now = serverNow();
  const paths = [
    ...[...strokes.values()].filter((s) => isExpired(s.fade, s.end, s.done, now)).map((s) => `strokes/${s.id}`),
    ...[...items.values()].filter((i) => isExpired(i.fade, i.end, true, now)).map((i) => `items/${i.id}`),
  ];
  removeContent(myRoom, paths).catch(() => {});
}, 5000);

// ---------- Outils ----------

function renderTools() {
  $("tools").querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.classList.toggle("on", b.dataset.tool === state.tool));
  $("sizes").querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.classList.toggle("on", Number(b.dataset.size) === state.size));
  $("fades").querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.classList.toggle("on", Number(b.dataset.fade) === state.fade));
  const sw = $("swatches");
  sw.replaceChildren();
  for (const c of [myColor(), ...PALETTE.filter((p) => p.toLowerCase() !== myColor().toLowerCase())]) {
    const b = document.createElement("button");
    b.className = `swatch${c === (state.color || myColor()) ? " on" : ""}`;
    b.style.setProperty("--c", c);
    b.title = c === myColor() ? "Ma couleur" : c;
    b.addEventListener("click", () => {
      state.color = c;
      renderTools();
    });
    sw.appendChild(b);
  }
  capture.className = `capture ${state.tool}${state.tool === "move" ? " off" : ""}`;
  $("view").querySelector(".kos-room-items")?.classList.toggle("movable", state.tool === "move");
  $("gif-panel").hidden = state.tool !== "gif";
  $("sizes").hidden = state.tool === "laser" || state.tool === "move" || state.tool === "eraser";
  $("shapes").hidden = state.tool !== "shape";
  $("shapes").querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.classList.toggle("on", b.dataset.shape === state.shape));
  renderHint();
}

function renderHint() {
  const hints: Record<Tool, string> = {
    pen: "Dessine sur le tableau : chaque participant le voit sur son stream.",
    shape: "Clique-glisse pour tracer la forme choisie. Maj : carré / cercle parfaits, lignes calées tous les 15°.",
    eraser: "Passe la gomme sur ce que tu veux effacer (traits, formes, textes, GIF de tout le monde).",
    laser: "Maintiens le clic pour pointer : rien n'est conservé.",
    text: "Clique où écrire, tape ton texte puis Entrée.",
    gif: state.gif ? "Clique sur le tableau pour poser le GIF choisi." : "Choisis un GIF ci-dessous, puis clique sur le tableau pour le poser.",
    move: "Glisse tes textes et GIF pour les déplacer. Clique un élément puis Suppr pour l'effacer.",
  };
  const people = myRoom ? participants(myRoom).map((a) => a.name).join(", ") : "";
  $("hint").textContent = `${hints[state.tool]}${people ? `  ·  Dans le salon : ${people}` : ""}`;
}

$("tools").addEventListener("click", (e) => {
  const tool = (e.target as HTMLElement).dataset.tool as Tool | undefined;
  if (!tool) return;
  state.tool = tool;
  state.selectedItem = null;
  markSelection();
  renderTools();
});
$("shapes").addEventListener("click", (e) => {
  const sh = (e.target as HTMLElement).closest("button")?.dataset.shape as Shape | undefined;
  if (sh) {
    state.shape = sh;
    renderTools();
  }
});
$("sizes").addEventListener("click", (e) => {
  const s = (e.target as HTMLElement).dataset.size;
  if (s !== undefined) {
    state.size = Number(s);
    renderTools();
  }
});
$("fades").addEventListener("click", (e) => {
  const f = (e.target as HTMLElement).dataset.fade;
  if (f !== undefined) {
    state.fade = Number(f);
    renderTools();
  }
});

const currentColor = () => state.color || myColor();

/** Rectangle de la scène, gardé pendant un geste (évite un recalcul de mise en page par point). */
let gestureRect: DOMRect | null = null;

function toBoard(e: PointerEvent | MouseEvent) {
  const r = gestureRect ?? stage.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(SCALE, Math.round(((e.clientX - r.left) / r.width) * SCALE))),
    y: Math.max(0, Math.min(SCALE, Math.round(((e.clientY - r.top) / r.height) * SCALE))),
  };
}

// --- Stylo ---

let drawing: { id: string; grp: string; points: number[]; flushTimer: ReturnType<typeof setTimeout> | null; tail: number[] } | null = null;

function localStroke(): Stroke | null {
  if (!drawing) return null;
  // La queue prédite (où le stylet va être) n'est qu'affichée, jamais envoyée.
  const points = drawing.tail.length ? [...drawing.points, ...drawing.tail] : drawing.points;
  return { id: drawing.id, by: me!, color: currentColor(), width: SIZES.pen[state.size], points, fade: state.fade, done: false };
}

/** Écart minimal entre deux points enregistrés, en pixels à l'écran : précis sans alourdir. */
const MIN_STEP_PX = 1.5;

function beginStroke(x: number, y: number, continueGroup = false) {
  const id = newStrokeId(myRoom!);
  const grp = continueGroup && drawing ? drawing.grp : id;
  drawing = { id, grp, points: [x, y], flushTimer: null, tail: [] };
  startStroke(myRoom!, id, { by: me!, color: currentColor(), width: SIZES.pen[state.size], points: [x, y], fade: state.fade, ...(grp !== id ? { grp } : {}) }).catch(() =>
    showError("Transmission refusée : rejoins d'abord ce salon."),
  );
  if (continueGroup && undoStack.length) undoStack[undoStack.length - 1].push(`strokes/${id}`);
  else undoStack.push([`strokes/${id}`]);
  view.setLocalStroke(localStroke());
}

function flushStroke() {
  if (!drawing) return;
  drawing.flushTimer = null;
  updateStroke(myRoom!, drawing.id, drawing.points).catch(() => {});
}

function addPoint(x: number, y: number) {
  if (!drawing) return;
  const p = drawing.points;
  const r = gestureRect ?? stage.getBoundingClientRect();
  const dx = ((x - p[p.length - 2]) / SCALE) * r.width, dy = ((y - p[p.length - 1]) / SCALE) * r.height;
  if (dx * dx + dy * dy < MIN_STEP_PX * MIN_STEP_PX) return;
  p.push(x, y);
  if (pointsLength(p) > MAX_POINTS_CHARS) {
    // Trait trop long : on termine ce segment et on enchaîne sur un nouveau, sans coupure visible.
    const last = p.slice(-2);
    finishStroke(myRoom!, drawing.id, p).catch(() => {});
    if (drawing.flushTimer) clearTimeout(drawing.flushTimer);
    beginStroke(last[0], last[1], true);
    return;
  }
  if (!drawing.flushTimer) drawing.flushTimer = setTimeout(flushStroke, 60);
}

function endStroke() {
  if (!drawing) return;
  if (drawing.flushTimer) clearTimeout(drawing.flushTimer);
  finishStroke(myRoom!, drawing.id, drawing.points).catch(() => {});
  drawing = null;
  // Le trait local reste affiché jusqu'à ce que le serveur renvoie la version finale.
  setTimeout(() => view.setLocalStroke(null), 150);
}

// --- Formes (flèche, ligne, rectangle, cercle) ---

let shaping: { id: string; points: number[]; timer: ReturnType<typeof setTimeout> | null } | null = null;

function shapeStroke(): Stroke | null {
  if (!shaping) return null;
  return { id: shaping.id, by: me!, color: currentColor(), width: SIZES.pen[state.size], points: shaping.points, fade: state.fade, done: false, shape: state.shape };
}

function beginShape(x: number, y: number) {
  const id = newStrokeId(myRoom!);
  shaping = { id, points: [x, y, x, y], timer: null };
  startStroke(myRoom!, id, { by: me!, color: currentColor(), width: SIZES.pen[state.size], points: shaping.points, fade: state.fade, shape: state.shape }).catch(() =>
    showError("Transmission refusée : rejoins d'abord ce salon."),
  );
  undoStack.push([`strokes/${id}`]);
  view.setLocalStroke(shapeStroke());
}

/**
 * Maj enfoncée : carré / cercle parfaits, lignes et flèches calées tous les 15°.
 * Calcul en pixels, la scène n'étant pas carrée en unités 0..10000.
 */
function constrain(x0: number, y0: number, x: number, y: number): [number, number] {
  const r = gestureRect ?? stage.getBoundingClientRect();
  const sx = r.width / SCALE, sy = r.height / SCALE;
  const dx = (x - x0) * sx, dy = (y - y0) * sy;
  let ex: number, ey: number;
  if (state.shape === "rect" || state.shape === "ellipse") {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    ex = Math.sign(dx || 1) * side;
    ey = Math.sign(dy || 1) * side;
  } else {
    const step = Math.PI / 12;
    const a = Math.round(Math.atan2(dy, dx) / step) * step;
    const len = Math.hypot(dx, dy);
    ex = Math.cos(a) * len;
    ey = Math.sin(a) * len;
  }
  const clamp = (v: number) => Math.max(0, Math.min(SCALE, Math.round(v)));
  return [clamp(x0 + ex / sx), clamp(y0 + ey / sy)];
}

let shiftDown = false;
let lastShapePos: [number, number] | null = null;

function moveShape(x: number, y: number) {
  if (!shaping) return;
  lastShapePos = [x, y];
  if (shiftDown) [x, y] = constrain(shaping.points[0], shaping.points[1], x, y);
  shaping.points = [shaping.points[0], shaping.points[1], x, y];
  view.setLocalStroke(shapeStroke());
  if (!shaping.timer)
    shaping.timer = setTimeout(() => {
      if (!shaping) return;
      shaping.timer = null;
      updateStroke(myRoom!, shaping.id, shaping.points).catch(() => {});
    }, 60);
}

function endShape() {
  if (!shaping) return;
  if (shaping.timer) clearTimeout(shaping.timer);
  const [x0, y0, x1, y1] = shaping.points;
  // Simple clic sans glisser : rien à annuler non plus.
  if (Math.abs(x1 - x0) + Math.abs(y1 - y0) < 60) undoStack.pop();
  // Simple clic sans glisser : on n'en garde rien.
  if (Math.abs(x1 - x0) + Math.abs(y1 - y0) < 60) removeContent(myRoom!, [`strokes/${shaping.id}`]).catch(() => {});
  else finishStroke(myRoom!, shaping.id, shaping.points).catch(() => {});
  shaping = null;
  setTimeout(() => view.setLocalStroke(null), 150);
}

// --- Fond du tableau ---

for (const b of BOARDS) {
  const o = document.createElement("option");
  o.value = b.id;
  o.textContent = `🗒 ${b.label}`;
  $("board").appendChild(o);
}
$("board").addEventListener("change", () => {
  if (!myRoom) return;
  setBoard(myRoom, $<HTMLSelectElement>("board").value as Board).catch(() => showError("Changement de fond refusé."));
});

// --- Gomme ---

let erasing = false;
const erased = new Set<string>();

function eraseAt(e: PointerEvent) {
  if (!myRoom) return;
  const r = stage.getBoundingClientRect();
  const px = e.clientX - r.left, py = e.clientY - r.top;
  const paths: string[] = [];
  for (const s of strokes.values()) {
    const path = `strokes/${s.id}`;
    if (!erased.has(path) && strokeHit(s, px, py, r.width, r.height, 10)) paths.push(path);
  }
  for (const it of items.values()) {
    const path = `items/${it.id}`;
    const box = view.itemElement(it.id)?.getBoundingClientRect();
    if (!erased.has(path) && box && e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom) paths.push(path);
  }
  if (!paths.length) return;
  // Un long trait découpé s'efface d'un coup, tous segments compris.
  const groups = new Set(paths.filter((p) => p.startsWith("strokes/")).map((p) => {
    const s = strokes.get(p.slice("strokes/".length));
    return s?.grp ?? s?.id;
  }));
  for (const s of strokes.values()) {
    const path = `strokes/${s.id}`;
    if (!erased.has(path) && !paths.includes(path) && groups.has(s.grp ?? s.id)) paths.push(path);
  }
  paths.forEach((p) => erased.add(p));
  removeContent(myRoom, paths).catch(() => showError("Effacement refusé."));
}

// --- Laser ---

let lasering = false;
let laserTimer: ReturnType<typeof setTimeout> | null = null;
let laserPos = { x: 0, y: 0 };

function sendLaser(on: boolean) {
  if (!myRoom) return;
  setCursor(myRoom, me!, { ...laserPos, on, color: currentColor(), name: myName() }).catch(() => {});
}

function moveLaser(x: number, y: number) {
  laserPos = { x, y };
  view.setLocalCursor(me!, { x, y, ts: serverNow(), on: true, color: currentColor(), name: myName() });
  if (!laserTimer) {
    laserTimer = setTimeout(() => {
      laserTimer = null;
      if (lasering) sendLaser(true);
    }, 40);
  }
}

// --- Texte ---

function openTextInput(x: number, y: number) {
  stage.querySelector(".text-input")?.remove();
  const input = document.createElement("input");
  input.className = "text-input";
  input.maxLength = 200;
  input.placeholder = "Écris puis Entrée";
  input.style.left = `${(x / SCALE) * 100}%`;
  input.style.top = `${(y / SCALE) * 100}%`;
  input.style.color = currentColor();
  stage.appendChild(input);
  setTimeout(() => input.focus(), 0);
  let done = false;
  const place = async () => {
    if (done) return;
    done = true;
    const text = input.value.trim();
    input.remove();
    if (!text || !myRoom) return;
    try {
      const id = await addItem(myRoom, { type: "text", by: me!, color: currentColor(), x, y, size: SIZES.text[state.size], text, fade: state.fade });
      undoStack.push([`items/${id}`]);
    } catch {
      showError("Texte refusé.");
    }
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") place();
    if (e.key === "Escape") {
      done = true;
      input.remove();
    }
    e.stopPropagation();
  });
  input.addEventListener("blur", place);
}

// --- GIF ---

const picker = mountGifPicker($("picker"), {
  me,
  keepSelection: true,
  onPick: (gif) => {
    state.gif = gif;
    renderHint();
  },
  onError: showError,
});

async function placeGif(x: number, y: number) {
  if (!state.gif || !myRoom) return showError("Choisis d'abord un GIF ci-dessous.");
  try {
    const id = await addItem(myRoom, { type: "gif", by: me!, color: currentColor(), x, y, size: SIZES.gif[state.size], url: state.gif.url, sticker: !!state.gif.sticker, fade: state.fade });
    undoStack.push([`items/${id}`]);
    pushRecent(state.gif);
    picker.refresh();
  } catch {
    showError("GIF refusé.");
  }
}

// --- Événements du tableau ---

capture.addEventListener("pointerdown", (e) => {
  if (!myRoom || e.button !== 0) return;
  gestureRect = stage.getBoundingClientRect();
  shiftDown = e.shiftKey;
  const { x, y } = toBoard(e);
  if (state.tool === "pen") {
    capture.setPointerCapture(e.pointerId);
    beginStroke(x, y);
  } else if (state.tool === "shape") {
    capture.setPointerCapture(e.pointerId);
    beginShape(x, y);
  } else if (state.tool === "eraser") {
    capture.setPointerCapture(e.pointerId);
    erasing = true;
    erased.clear();
    eraseAt(e);
  } else if (state.tool === "laser") {
    capture.setPointerCapture(e.pointerId);
    lasering = true;
    moveLaser(x, y);
    sendLaser(true);
  } else if (state.tool === "text") {
    e.preventDefault();
    openTextInput(x, y);
  } else if (state.tool === "gif") {
    placeGif(x, y);
  }
});

capture.addEventListener("pointermove", (e) => {
  if (!drawing && !shaping && !erasing && !lasering) return;
  shiftDown = e.shiftKey;
  const events = e.getCoalescedEvents?.() ?? [e];
  for (const ev of events.length ? events : [e]) {
    const { x, y } = toBoard(ev);
    if (drawing) addPoint(x, y);
    else if (shaping) moveShape(x, y);
    else if (erasing) eraseAt(ev);
    else if (lasering) moveLaser(x, y);
  }
  if (drawing) {
    // Prédiction du navigateur : le trait colle au stylet malgré la latence d'affichage.
    drawing.tail = (e.getPredictedEvents?.() ?? []).slice(0, 2).flatMap((ev) => {
      const p = toBoard(ev);
      return [p.x, p.y];
    });
    view.setLocalStroke(localStroke());
  }
});

// Maj pressée ou relâchée en plein tracé de forme : on recale tout de suite.
for (const type of ["keydown", "keyup"] as const)
  document.addEventListener(type, (e) => {
    if (e.key !== "Shift" || !shaping || !lastShapePos) return;
    shiftDown = type === "keydown";
    moveShape(...lastShapePos);
  });

const release = () => {
  gestureRect = null;
  lastShapePos = null;
  if (drawing) endStroke();
  if (shaping) endShape();
  erasing = false;
  if (lasering) {
    lasering = false;
    view.setLocalCursor(me!, null);
    sendLaser(false);
  }
};
capture.addEventListener("pointerup", release);
capture.addEventListener("pointercancel", release);

// --- Déplacer / sélectionner ---

function markSelection() {
  items.forEach((_, id) => view.itemElement(id)?.classList.toggle("selected", id === state.selectedItem));
}

$("view").addEventListener("pointerdown", (e) => {
  if (state.tool !== "move" || !myRoom) return;
  const el = (e.target as HTMLElement).closest<HTMLElement>(".kos-room-item");
  state.selectedItem = el?.dataset.id ?? null;
  markSelection();
  if (!el) return;
  const item = items.get(el.dataset.id!);
  if (!item || item.by !== me) return; // on ne déplace que ses propres éléments
  e.preventDefault();
  el.setPointerCapture(e.pointerId);
  let pos = { x: item.x, y: item.y };
  const onMove = (ev: PointerEvent) => {
    pos = toBoard(ev);
    el.style.left = `${(pos.x / SCALE) * 100}%`;
    el.style.top = `${(pos.y / SCALE) * 100}%`;
  };
  const onUp = () => {
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerup", onUp);
    moveItem(myRoom!, item.id, pos.x, pos.y).catch(() => showError("Déplacement refusé."));
  };
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
});

document.addEventListener("keydown", (e) => {
  if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
  if ((e.key === "Delete" || e.key === "Backspace") && state.selectedItem && myRoom) {
    removeContent(myRoom, [`items/${state.selectedItem}`]).catch(() => showError("Suppression refusée."));
    state.selectedItem = null;
  }
  if (e.key === "z" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    undo();
  }
});

// ---------- Actions ----------

function undo() {
  if (!myRoom) return;
  while (undoStack.length) {
    const alive = undoStack.pop()!.filter((path) => {
      const [kind, id] = path.split("/");
      return kind === "strokes" ? strokes.has(id) : items.has(id);
    });
    if (alive.length) {
      removeContent(myRoom, alive).catch(() => {});
      return;
    }
  }
}

$("undo").addEventListener("click", undo);
$("clear-mine").addEventListener("click", () => {
  if (!myRoom) return;
  const paths = [
    ...[...strokes.values()].filter((s) => s.by === me).map((s) => `strokes/${s.id}`),
    ...[...items.values()].filter((i) => i.by === me).map((i) => `items/${i.id}`),
  ];
  removeContent(myRoom, paths).catch(() => showError("Effacement refusé."));
});
armed($<HTMLButtonElement>("clear-all"), () => {
  if (!myRoom) return;
  const paths = [...[...strokes.keys()].map((id) => `strokes/${id}`), ...[...items.keys()].map((id) => `items/${id}`)];
  removeContent(myRoom, paths).catch(() => showError("Effacement refusé."));
});

// --- Partage d'écran au salon (WebRTC, membres du salon) ---

let share: ScreenShare | null = null;
let sharer: string | null = null;
const toStreams = $<HTMLInputElement>("screen-streams");
toStreams.addEventListener("change", () => {
  share?.setToStreams(toStreams.checked).catch(() => showError("Changement refusé."));
  renderShareButton();
});

function screenBadge(text: string | null) {
  let b = document.getElementById("screen-badge");
  if (!b) {
    b = document.createElement("span");
    b.id = "screen-badge";
    b.className = "screen-badge";
    $("stage").appendChild(b);
  }
  b.hidden = !text;
  b.textContent = text ?? "";
}

function showScreen(stream: MediaStream | null) {
  const v = $<HTMLVideoElement>("bg-video");
  v.srcObject = stream;
  v.hidden = !stream;
  if (stream) v.play().catch(() => {});
}

function renderShareButton() {
  const btn = $("screen-bg");
  const mine = !!share?.sharing;
  btn.textContent = mine ? "🖥 Arrêter le partage" : sharer ? "🖥 Partager à la place" : "🖥 Partager mon écran";
  btn.title = mine
    ? `Ton écran est envoyé aux membres du salon${toStreams.checked ? " et sur leurs streams" : ""}`
    : sharer
      ? `${actors[sharer]?.name || sharer} partage son écran : le tien le remplacera`
      : "Les membres du salon voient ton écran en fond (sur leurs streams aussi si la case est cochée)";
  const name = sharer ? actors[sharer]?.name || sharer : null;
  screenBadge(mine ? (toStreams.checked ? "🔴 Ton écran passe sur les streams du salon" : "🖥 Tu partages ton écran au salon") : name ? `🖥 Écran de ${name}` : null);
}

function setupShare(roomId: string | null) {
  share?.destroy();
  share = null;
  sharer = null;
  showScreen(null);
  if (roomId && me) {
    share = createScreenShare(roomId, me, {
      onRemote: (stream) => showScreen(stream),
      onSharer: (by) => {
        sharer = by;
        if (!by || by !== me) {
          if (!by) showScreen(null);
        }
        renderShareButton();
      },
      onError: (msg) => showError(msg),
    });
  }
  renderShareButton();
}

$("screen-bg").addEventListener("click", async () => {
  if (!share) return showError("Rejoins d'abord un salon.");
  if (share.sharing) {
    share.stop();
    showScreen(null);
    return renderShareButton();
  }
  try {
    const stream = await share.start(toStreams.checked);
    showScreen(stream); // aperçu local
    stream.getVideoTracks()[0]?.addEventListener("ended", () => {
      showScreen(null);
      renderShareButton();
    });
  } catch (err) {
    if (err instanceof Error && /navigateur/.test(err.message)) showError(err.message);
    /* sinon : annulé par l'utilisateur */
  }
  renderShareButton();
});

// ---------- Watch-party attachée au salon ----------
// Un salon n'affiche une vidéo que si on lui attache une watch-party
// (roomContent/{salon}/party). Elle sert alors de fond pour dessiner dessus,
// avec de quoi la mettre en pause pour toute la watch-party.

let parties: Record<string, PartyMeta> = {};
let myParty: string | null = null;
let roomParty: string | null = null;
let partyStop: (() => void) | null = null;
let roomPartyStop: (() => void) | null = null;

watchParties((data) => {
  parties = data;
  renderAttach();
  renderVideo();
});
watchMyParty(me, (party) => {
  myParty = party;
  renderVideo();
});

/** Appelé à chaque changement de salon. */
function followRoomParty(roomId: string | null) {
  roomPartyStop?.();
  roomPartyStop = roomId ? watchRoomParty(roomId, (p) => showParty(p)) : null;
  if (!roomId) showParty(null);
}

function showParty(party: string | null) {
  if (party === roomParty && partyStop) return;
  roomParty = party;
  partyStop?.();
  partyStop = null;
  video = null;
  stageVideo.setVideo(null);
  renderAttach();
  renderVideo();
  if (!party) return;
  partyStop = watchVideo(party, (v) => {
    video = v;
    stageVideo.setVideo(v, v ? { color: actors[v.by]?.color, name: actors[v.by]?.name || v.by } : undefined);
    renderVideo();
  });
}

function renderAttach() {
  const sel = $<HTMLSelectElement>("wp-attach");
  const list = Object.entries(parties).sort((a, b) => a[1].name.localeCompare(b[1].name));
  sel.replaceChildren();
  const none = document.createElement("option");
  none.value = "";
  none.textContent = "Aucune vidéo";
  sel.appendChild(none);
  for (const [id, p] of list) {
    const o = document.createElement("option");
    o.value = id;
    o.textContent = `📺 ${p.name}`;
    sel.appendChild(o);
  }
  sel.value = roomParty && parties[roomParty] ? roomParty : "";
}
$("wp-attach").addEventListener("change", async () => {
  if (!myRoom) return;
  const id = $<HTMLSelectElement>("wp-attach").value || null;
  try {
    await setRoomParty(myRoom, id);
    // Pour pouvoir la piloter (pause pour dessiner), on la rejoint aussi.
    if (id && myParty !== id) await joinParty(me, id);
  } catch {
    showError("Changement refusé.");
    renderAttach();
  }
});
$("wp-join").addEventListener("click", () => {
  if (roomParty) joinParty(me, roomParty).catch(() => showError("Impossible de rejoindre cette watch-party."));
});

function renderVideo() {
  const partyName = roomParty ? parties[roomParty]?.name : null;
  const joined = !!roomParty && myParty === roomParty;
  $("video-status").textContent = !roomParty
    ? "Aucun signal vidéo dans ce salon : branche une watch-party pour dessiner dessus."
    : video
      ? `${video.state === "playing" ? "▶" : "❚❚"} ${video.title || SOURCE_LABELS[sourceOf(video)]}`
      : `${partyName || "Watch-party"} · aucune vidéo pour l'instant`;
  const seekable = !!video && sourceOf(video) !== "twitch-clip";
  $("wp-ctl").hidden = !video || !joined;
  $("wp-join").hidden = !roomParty || joined;
  $("wp-play").textContent = !video ? "" : sourceOf(video) === "twitch-clip" ? "↻ Rejouer" : video.state === "playing" ? "⏸ Pause" : "▶ Lecture";
  $("wp-back").hidden = $("wp-fwd").hidden = !seekable;
  $("wp-opts").hidden = !video;
  $("video-view").hidden = !$<HTMLInputElement>("wp-show").checked;
}

const wpNow = () => (video ? expectedPosition(video, serverNow()) : 0);
const wpRefused = () => showError("Transmission refusée : rejoins d'abord cette watch-party.");
function wpControl(state: RoomVideo["state"], position: number) {
  if (!roomParty || !video || myParty !== roomParty) return;
  controlVideo(roomParty, state, position).catch(wpRefused);
}
$("wp-play").addEventListener("click", () => {
  if (!video) return;
  if (sourceOf(video) === "twitch-clip") return wpControl("playing", 0);
  wpControl(video.state === "playing" ? "paused" : "playing", wpNow());
});
$("wp-back").addEventListener("click", () => video && wpControl(video.state, wpNow() - 10));
$("wp-fwd").addEventListener("click", () => video && wpControl(video.state, wpNow() + 10));
$("wp-show").addEventListener("change", renderVideo);
// Pause automatique au premier trait : pour figer l'image et l'annoter.
capture.addEventListener("pointerdown", () => {
  if (!$<HTMLInputElement>("wp-autopause").checked || !video || video.state !== "playing") return;
  if (state.tool === "move" || sourceOf(video) === "twitch-clip") return;
  wpControl("paused", wpNow());
});
// L'aperçu reste muet ici ; le volume suit quand même celui du membre.
watchVolume(me, (v) => stageVideo.setVolume(v));

// ---------- Données en direct ----------

watchActors((data) => {
  actors = data;
  renderRooms();
  renderTools();
});
let roomsLoaded = false;

/** Salon rejoint ; s'il a été supprimé entre-temps, on le quitte proprement. */
function syncMyRoom() {
  let room = overlays[me!]?.room ?? null;
  if (room && roomsLoaded && !rooms[room]) {
    leaveRoom(me!, room).catch(() => {});
    room = null;
  }
  if (room !== myRoom) {
    myRoom = room;
    enterRoom(myRoom);
  }
  renderRooms();
  renderHint();
}

watchRooms((data) => {
  rooms = data;
  roomsLoaded = true;
  syncMyRoom();
});
onValue(ref(db, "relog/overlay"), (snap) => {
  overlays = snap.val() ?? {};
  syncMyRoom();
});

renderTools();
enterRoom(null);
