import type { Voix } from "./voix";
import { AVATARS } from "./model";
import { CLUB_SCENE, DEFAULT_BPM, EASES, KILL_IMPACT_MS, KILL_MS, killAt, loopSpan, normalizeTimeline, previewEnd, sample, setLoopMarks, smokeAt, upsertKey, type Ease, type Key, type Layer, type Pose, type Timeline, type TlAction } from "./timeline";
import { cameraToClubPose } from "./camera";
import { clubProps } from "./studioClub";
import { TimelineView, anchorY, fullScreen, layerHeight, layerWidth, smokeBox } from "./timelineView";
import { layerPose } from "./motions";
import { History } from "./history";
import { angleDelta, dragScale, duplicateAction, duplicateLayer, handlePoints, tickStep } from "./studioEdit";
import { SMOKE_MOTIONS, type SmokeMotion } from "./smoke";
import type { ObsClient } from "../obs/obsClient";
import { clampNum } from "./recipe";
import { ACTION_ICONS, actionFields, isExtraAction, type FieldContext } from "./actionFields";
import { mediaUrl, uploadMedia, type MediaMeta } from "./media";
import { playSound, stopAllSounds, type SoundMeta } from "./sounds";
import { playNukeBoom } from "./boomSynth";
import { RAIN_DEFAULTS } from "./rain";

// Studio : l'éditeur visuel d'une timeline. On place la tête de lecture, on
// glisse un élément sur l'écran, et une image clé est créée à cet instant
// (auto-clé). Poignées ou molette : taille et rotation. Chaque modification est
// une étape annulable (instantanés de la scène, history.ts).

export interface StudioOptions {
  title: string;
  timeline: Timeline;
  voices: () => Voix[];
  testText: () => string;
  /** loop : case « Boucle (mode) » de la scène. */
  onSave: (tl: Timeline, loop: boolean) => Promise<void>;
  /** Scène en boucle (mode) au moment d'ouvrir le studio. */
  loop?: boolean;
  /** loop : case « Boucle » cochée. Renvoie le message à afficher (sinon « Envoyé sur l'overlay »). */
  onTest: (tl: Timeline, loop: boolean) => string | void;
  /** Membre (pour ses images en ligne). */
  actor: string;
  media: () => MediaMeta[];
  sounds: () => SoundMeta[];
  onSoundAdded: (s: SoundMeta) => void;
  obs: () => ObsClient | null;
}

type Sel = { layer?: string; key?: Key; action?: string };

const STYLE = `
.studio { position: fixed; inset: 0; z-index: 2000; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; background: var(--bg-deep, #020652); color: var(--text-main, #eef2ff); font: 13px var(--font-ui, sans-serif); }
.studio[hidden] { display: none; }
.studio .st-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 10px 14px; background: #000; border-bottom: 1px solid var(--border-strong); }
.studio .st-head h2 { margin: 0 12px 0 0; font: 400 15px var(--font-display, sans-serif); letter-spacing: 2px; text-transform: uppercase; }
.studio .st-time { font: 600 14px var(--font-mono, monospace); color: var(--accent-neon); min-width: 92px; }
.studio .st-fb { margin-left: auto; font-size: 12px; color: var(--text-dim); }
.studio .st-main { display: grid; grid-template-columns: 210px minmax(0, 1fr) 270px; min-height: 0; }
.studio .st-side { padding: 12px; overflow-y: auto; display: grid; grid-auto-rows: max-content; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 10px; background: var(--panel-bg); border-right: 1px solid var(--border); }
.studio .st-props { border-right: 0; border-left: 1px solid var(--border); }
.studio .st-side h3 { margin: 6px 0 0; font: 400 11px var(--font-display, sans-serif); letter-spacing: 2px; color: var(--text-faint); text-transform: uppercase; }
.studio .st-side label { display: grid; gap: 3px; font-size: 12px; color: var(--text-dim); }
.studio .st-side label.row { display: flex; align-items: center; gap: 8px; }
.studio .st-side .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.studio .st-side input:not([type="checkbox"]), .studio .st-side select { width: 100%; min-width: 0; box-sizing: border-box; }
.studio .st-side .two > label { min-width: 0; }
.studio .st-layers { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; max-height: 30vh; overflow-y: auto; }
.studio .st-layer { display: flex; align-items: center; gap: 6px; padding: 6px 8px; background: var(--panel-bg-alt); border-left: 2px solid transparent; cursor: pointer; }
.studio .st-layer.on { border-left-color: var(--accent-neon); background: var(--accent-low); }
.studio .st-layer span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.studio .st-layer button { padding: 0 6px; min-height: 22px; font-size: 11px; }
.studio .st-center { position: relative; display: grid; place-items: center; padding: 14px 14px 34px; min-width: 0; min-height: 0; overflow: hidden; }
.studio .st-screen { position: relative; aspect-ratio: 16 / 9; overflow: hidden; outline: 1px solid var(--border-strong);
  background: repeating-conic-gradient(#11163a 0 25%, #0b0f2c 0 50%) 0 0 / 40px 40px; }
.studio .st-canvas { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; transform-origin: 0 0; }
.studio .st-hint { position: absolute; left: 14px; right: 14px; bottom: 10px; font-size: 11px; color: var(--text-faint); pointer-events: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.studio .st-tl { background: #000; border-top: 1px solid var(--border-strong); padding: 8px 14px 12px; user-select: none; }
.studio .st-tlbar { display: flex; gap: 8px; align-items: center; margin-bottom: 6px; font-size: 12px; color: var(--text-dim); }
.studio .st-tlbar input { width: 70px; }
.studio .st-tlbar input[type="checkbox"] { width: auto; }
.studio .st-tlbar .st-loopwarn { color: #ffb347; }
.studio .st-grid { display: grid; grid-template-columns: 150px minmax(0, 1fr); gap: 3px 8px; max-height: 34vh; overflow: auto; }
.studio .st-name { padding: 4px 8px; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text-dim); cursor: pointer; position: sticky; left: 0; z-index: 8; background: #000; }
.studio .st-name.ruler { top: 0; z-index: 10; }
.studio .st-name.on { color: #fff; }
.studio .st-track { position: relative; height: 26px; background: rgba(255, 255, 255, 0.04); }
.studio .st-track.ruler { height: 22px; cursor: ew-resize; background: #000; border-bottom: 1px solid var(--border); position: sticky; top: 0; z-index: 9; }
.studio .st-tick { position: absolute; top: 0; bottom: 0; right: 0; overflow: hidden; white-space: nowrap; border-left: 1px solid rgba(140, 165, 255, 0.25); font: 10px var(--font-mono, monospace); color: var(--text-faint); padding-left: 3px; }
.studio .st-bar { position: absolute; top: 11px; height: 4px; background: rgba(0, 212, 255, 0.35); pointer-events: none; }
.studio .st-key { position: absolute; top: 6px; width: 14px; height: 14px; margin-left: -7px; transform: rotate(45deg); background: var(--accent-neon); border: 2px solid #000; cursor: grab; }
.studio .st-key.on { background: #fff; box-shadow: 0 0 0 2px var(--accent-neon); }
.studio .st-act { position: absolute; top: 2px; height: 22px; margin-left: -2px; padding: 0 8px 0 6px; border-left: 3px solid var(--warn); background: rgba(255, 204, 51, 0.15); font-size: 11px; line-height: 22px; white-space: nowrap; cursor: grab; }
.studio .st-act.smoke { border-left-color: #c4cdf3; background: rgba(196, 205, 243, 0.15); }
.studio .st-act.on { outline: 1px solid #fff; }
.studio .st-act.smoke { overflow: hidden; text-overflow: ellipsis; box-sizing: border-box; min-width: 18px; }
.studio .st-res { position: absolute; right: 0; top: 0; bottom: 0; width: 7px; cursor: ew-resize; background: rgba(255, 255, 255, 0.35); }
.studio .st-zone { position: absolute; z-index: 45000; border: 3px dashed #c4cdf3; background: rgba(196, 205, 243, 0.08); pointer-events: auto; cursor: move; box-sizing: border-box; }
.studio .st-zone::before { content: "zone du fumigène"; position: absolute; left: 6px; top: 4px; font: 600 22px var(--font-ui, sans-serif); color: #c4cdf3; }
.studio .st-zone i { position: absolute; right: -10px; bottom: -10px; width: 20px; height: 20px; background: #c4cdf3; cursor: nwse-resize; }
.studio .st-avs { display: grid; gap: 2px; max-height: 140px; overflow-y: auto; padding: 4px; background: var(--panel-bg-alt); }
.studio [data-a="camview"].on { background: var(--accent-low); outline: 1px solid var(--accent-neon); }
.studio .st-loopband { position: absolute; top: 0; bottom: 0; background: rgba(255, 179, 71, 0.18); border-left: 2px solid #ffb347; border-right: 2px solid #ffb347; pointer-events: none; }
.studio .st-loopmark { position: absolute; top: 0; bottom: 0; width: 12px; margin-left: -6px; cursor: ew-resize; z-index: 6; }
.studio .st-loopmark::after { content: attr(data-l); position: absolute; top: -2px; left: 8px; font-size: 10px; color: #ffb347; white-space: nowrap; pointer-events: none; }
.studio .st-head-line { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: #ff5470; pointer-events: none; z-index: 5; }
.studio .st-adds { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; }
.studio .st-adds button { display: grid; justify-items: center; align-content: start; gap: 2px; padding: 6px 2px; min-height: 48px; font-size: 10.5px; line-height: 1.15; }
.studio .st-adds b { font-size: 16px; font-weight: 400; line-height: 1.2; }
.studio .st-menu { position: fixed; z-index: 20; display: grid; gap: 4px; padding: 6px; min-width: 190px; max-width: 280px; max-height: 50vh; overflow-y: auto; background: #000; border: 1px solid var(--accent-neon); }
.studio .st-menu button { text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.studio .st-handle { position: absolute; z-index: 2; width: 14px; height: 14px; margin: -7px 0 0 -7px; box-sizing: border-box; background: #fff; border: 2px solid #00d4ff; touch-action: none; }
.studio .st-handle[data-h="tl"], .studio .st-handle[data-h="br"] { cursor: nwse-resize; }
.studio .st-handle[data-h="tr"], .studio .st-handle[data-h="bl"] { cursor: nesw-resize; }
.studio .st-handle[data-h="rot"] { border-radius: 50%; cursor: grab; }
.studio .st-head button.off { opacity: 0.4; }
.studio .st-tlbar input[data-f="zoom"] { width: 110px; }
`;

function injectStyleOnce() {
  if (document.getElementById("studio-style")) return;
  const s = document.createElement("style");
  s.id = "studio-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

const fmt = (ms: number) => `${(ms / 1000).toFixed(2).padStart(5, "0")} s`;
const uid = () => Math.random().toString(36).slice(2, 8);

export function openStudio(opts: StudioOptions) {
  injectStyleOnce();
  const tl: Timeline = normalizeTimeline(structuredClone(opts.timeline));
  let t = 0;
  let sel: Sel = {};
  let playing = false;

  const root = document.createElement("div");
  root.className = "studio";
  root.innerHTML = `
    <div class="st-head">
      <h2></h2>
      <button class="btn-sm" data-a="play">▶ Lecture</button>
      <button class="btn-sm" data-a="start" title="Revenir au début">⏮</button>
      <span class="st-time"></span>
      <button class="btn-sm" data-a="undo" title="Annuler (Ctrl + Z)" aria-label="Annuler">↶</button>
      <button class="btn-sm" data-a="redo" title="Rétablir (Ctrl + Y)" aria-label="Rétablir">↷</button>
      <button class="btn-sm" data-a="dup" title="Copier l'élément ou l'action choisie (Ctrl + D)">⧉ Dupliquer</button>
      <button class="btn-sm" data-a="camview" title="Montre l'aperçu cadré comme le live">🎥 Voir par la caméra</button>
      <button class="btn-sm" data-a="test" title="Joue la timeline sur ton overlay OBS">📺 Tester sur l'overlay</button>
      <span class="st-fb" aria-live="polite"></span>
      <button class="primary btn-sm" data-a="save">Enregistrer</button>
      <button class="btn-sm" data-a="close">Fermer</button>
    </div>
    <div class="st-main">
      <aside class="st-side">
        <h3 title="Le dernier de la liste est devant les autres">Éléments</h3>
        <div class="st-layers"></div>
        <h3>+ Élément</h3>
        <div class="st-adds">
          <button class="btn-sm" data-a="add-avatar" title="Un cookie (à changer dans ses propriétés)"><b>🍪</b>Avatar</button>
          <button class="btn-sm" data-a="add-text"><b>🔤</b>Texte</button>
          <button class="btn-sm" data-a="add-image" title="Image ou GIF : PNG, JPEG, GIF ou WebP, 2 Mo maximum"><b>🖼</b>Image</button>
          <button class="btn-sm" data-a="add-crowd" title="Beaucoup de cookies qui dansent"><b>👥</b>Foule</button>
          <button class="btn-sm" data-a="add-light" title="Faisceau, spot, voile, noir, flash"><b>💡</b>Lumière</button>
          <button class="btn-sm" data-a="add-camera" title="Cadre qui filme la scène K-OS Club"><b>🎥</b>Caméra</button>
          <button class="btn-sm" data-a="add-obsrc" title="Une source OBS (ton vtuber…) à animer"><b>🖥</b>Source OBS</button>
        </div>
        <input type="file" data-f="image-file" accept="image/png,image/jpeg,image/gif,image/webp" hidden />
        <h3>+ Action</h3>
        <div class="st-adds">
          <button class="btn-sm" data-a="add-speak" title="Lire un texte (TTS)"><b>🗣</b>Parler</button>
          <button class="btn-sm" data-a="add-sound"><b>🔊</b>Son</button>
          <button class="btn-sm" data-a="add-smoke"><b>💨</b>Fumigène</button>
          <button class="btn-sm" data-a="add-rain" title="Pluie d'emotes sur l'overlay écran"><b>🌧</b>Pluie</button>
          <button class="btn-sm" data-a="add-kill" title="Effet du redeem Tir (bandeau ou tir surchargé)"><b>🎯</b>Kill</button>
          <button class="btn-sm" data-a="add-terminal" title="Message dans le Terminal de l'overlay"><b>⌨</b>Terminal</button>
          <button class="btn-sm" data-a="add-obs" title="Changer de scène, afficher une source, activer un filtre"><b>🎬</b>OBS</button>
        </div>
      </aside>
      <div class="st-center">
        <div class="st-screen"><div class="st-canvas"></div></div>
        <div class="st-hint">Glisser = déplacer · carrés = taille · rond = rotation · flèches = 1 px (Maj : 10) · Suppr = effacer · Ctrl + Z = annuler · Espace = lecture</div>
      </div>
      <aside class="st-side st-props"></aside>
    </div>
    <div class="st-tl">
      <div class="st-tlbar">Durée <input type="number" min="0.5" max="120" step="0.5" data-f="length" /> s · Tempo <input type="number" min="60" max="200" step="1" data-f="bpm" title="Battements par minute des mouvements en boucle" /> BPM · Rythme <select data-f="rhythm" title="Musique : les mouvements suivent le tempo de ta musique (carte Musique de la page Protocoles)"><option value="bpm">tempo fixe</option><option value="music">musique</option></select> · <label title="Une scène en boucle devient un mode : elle tourne en continu à côté de la file"><input type="checkbox" data-f="loop" /> Boucle (mode)</label> <span class="st-loopparts" hidden title="Entrée : jouée une fois quand le mode s'allume. Sortie : jouée une fois quand tu l'éteins. Glisse les repères orange sur la règle.">· <label><input type="checkbox" data-f="intro" /> Entrée</label> <label><input type="checkbox" data-f="outro" /> Sortie</label></span> <span class="st-loopwarn" hidden>La parole est ignorée dans un mode.</span> <label class="row push" style="margin-left:auto" title="Ctrl + molette sur la timeline">Zoom <input type="range" data-f="zoom" min="1" max="20" step="0.5" value="1" /></label></div>
      <div class="st-grid"></div>
    </div>`;
  document.body.appendChild(root);
  document.body.style.overflow = "hidden";

  const q = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector(s) as T;
  q("h2").textContent = `Studio · ${opts.title}`;
  const fbEl = q(".st-fb");
  const screen = q(".st-screen");
  const canvas = q(".st-canvas");
  const view = new TimelineView(canvas, { editable: true, mediaUrl: (id) => mediaUrl(opts.actor, id) });
  const grid = q(".st-grid");
  const props = q(".st-props");
  const lengthInp = q<HTMLInputElement>('[data-f="length"]');

  function feedback(text: string) {
    fbEl.textContent = text;
    setTimeout(() => fbEl.textContent === text && (fbEl.textContent = ""), 3000);
  }

  // ---------- Échelle de l'écran ----------
  let scale = 0.5;
  const center = q(".st-center");
  /** L'écran tient entier dans la place libre, quelle que soit la hauteur de la timeline. */
  const fit = () => {
    const w = Math.max(160, Math.min(center.clientWidth - 28, ((center.clientHeight - 48) * 16) / 9));
    screen.style.width = `${w}px`;
    scale = w / 1920;
    canvas.style.transform = `scale(${scale})`;
    renderHandles();
  };
  new ResizeObserver(fit).observe(center);

  const layerById = (id?: string) => tl.layers.find((l) => l.id === id);
  const actionById = (id?: string) => tl.actions.find((a) => a.id === id);
  const span = () => tl.length + 1000;
  const changed = () => {
    tl.length = Math.max(tl.length, ...tl.actions.map((a) => a.t), ...tl.layers.flatMap((l) => l.keys.map((k) => k.t)));
    touch();
  };

  // ---------- Annuler / rétablir ----------
  // Une étape se ferme au relâchement de la souris ou après 400 ms de calme :
  // un glissement ou une série de flèches ne font qu'une étape.
  let pointerDown = false;
  let stepTimer: ReturnType<typeof setTimeout> | undefined;
  const snapshot = () => JSON.stringify({ tl, loop: loopInp.checked });
  function commitStep() {
    clearTimeout(stepTimer);
    if (pointerDown) return;
    history.commit(snapshot());
    q('[data-a="undo"]').classList.toggle("off", !history.canUndo);
    q('[data-a="redo"]').classList.toggle("off", !history.canRedo);
  }
  function touch() {
    clearTimeout(stepTimer);
    stepTimer = setTimeout(commitStep, 400);
  }
  function travel(way: "undo" | "redo") {
    if (pointerDown) return;
    commitStep();
    const s = history[way]();
    if (s === null) return feedback(way === "undo" ? "Rien à annuler." : "Rien à rétablir.");
    stop();
    const st = JSON.parse(s) as { tl: Timeline; loop: boolean };
    const keyT = sel.key?.t;
    for (const k of Object.keys(tl)) delete (tl as unknown as Record<string, unknown>)[k];
    Object.assign(tl, st.tl);
    loopInp.checked = st.loop;
    const l = layerById(sel.layer);
    sel = l ? { layer: l.id, key: l.keys.find((k) => k.t === keyT) } : actionById(sel.action) ? { action: sel.action } : {};
    t = Math.min(t, tl.length);
    rebuild();
    commitStep();
  }
  const FIELD = "input, select, textarea";
  root.addEventListener(
    "pointerdown",
    (ev) => {
      const el = ev.target as HTMLElement;
      const focused = document.activeElement;
      // Quitter le champ en cours : sa valeur est appliquée, et les raccourcis visent à nouveau la scène.
      if (!el.closest(FIELD) && focused instanceof HTMLElement && focused.matches(FIELD)) focused.blur();
      if (menu && !menu.contains(el)) closeMenu();
      commitStep();
      // Liste et couleur ouvrent une fenêtre du système : le relâchement n'arrive pas toujours.
      pointerDown = !el.closest('select, input[type="color"]');
    },
    true,
  );
  const onPointerUp = () => {
    if (!pointerDown) return;
    pointerDown = false;
    touch();
  };
  const onPointerMove = (ev: PointerEvent) => ev.buttons === 0 && onPointerUp();
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
  window.addEventListener("pointermove", onPointerMove);

  function duplicate() {
    if (sel.action) {
      const a = duplicateAction(tl, sel.action, `a${uid()}`);
      if (!a) return;
      changed();
      select({ action: a.id });
      return feedback("Action copiée ✓");
    }
    const l = layerById(sel.layer);
    if (!l) return feedback("Choisis d'abord un élément.");
    const c = duplicateLayer(tl, l.id, `l${uid()}`);
    if (!c) return feedback("Une seule caméra par scène.");
    sel = { layer: c.id };
    changed();
    rebuild();
    feedback(c.kind === "obs" ? "Copie prête : choisis sa source OBS." : `« ${c.name} » créé ✓`);
  }

  // ---------- Rendu ----------
  let camView = false;
  /** Temps réel de l'aperçu en boucle : les mouvements en boucle ne sautent pas quand la scène repart à 0. */
  let loopReal: number | null = null;
  function renderScreen(fx = false, talking = false) {
    const cam = tl.layers.find((l) => l.kind === "camera");
    const cp = camView && cam ? sample(cam, t) : null;
    view.setClubPose(cp ? cameraToClubPose(cp) : null);
    view.render(t, { talking, fx, caption: talking ? { who: "Test", text: opts.testText() } : null, ...(loopReal !== null ? { realMs: loopReal } : {}) });
    for (const l of tl.layers) view.layerEl(l.id)?.classList.toggle("sel", sel.layer === l.id);
    q(".st-time").textContent = fmt(t);
    renderZone();
    renderHandles();
    if (playing && zoom > 1) followHead();
    const head = grid.querySelectorAll<HTMLElement>(".st-head-line");
    head.forEach((h) => (h.style.left = `${(t / span()) * 100}%`));
  }

  // Cadre de la zone libre du fumigène sélectionné (déplaçable à la souris).
  const zone = document.createElement("div");
  zone.className = "st-zone";
  zone.innerHTML = "<i></i>";
  canvas.appendChild(zone);
  function renderZone() {
    const a = actionById(sel.action);
    if (!a || a.type !== "smoke" || a.layer) {
      zone.style.display = "none";
      return;
    }
    const b = smokeBox(tl, a);
    Object.assign(zone.style, { display: "", left: `${b.left}px`, top: `${b.top}px`, width: `${b.right - b.left}px`, height: `${b.bottom - b.top}px` });
  }
  zone.addEventListener("pointerdown", (ev) => {
    const a = actionById(sel.action);
    if (!a || a.type !== "smoke") return;
    ev.preventDefault();
    ev.stopPropagation();
    const resize = (ev.target as HTMLElement).tagName === "I";
    const sx = ev.clientX;
    const sy = ev.clientY;
    const start = { x: a.x, y: a.y, w: a.w, h: a.h };
    zone.setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent) => {
      const dx = (e.clientX - sx) / scale;
      const dy = (e.clientY - sy) / scale;
      if (resize) {
        // Le coin bas-droit s'étire, le coin haut-gauche reste en place.
        a.w = Math.max(40, Math.round(start.w + dx));
        a.h = Math.max(40, Math.round(start.h + dy));
        a.x = Math.round(start.x - start.w / 2 + a.w / 2);
        a.y = Math.round(start.y - start.h / 2 + a.h / 2);
      } else {
        a.x = Math.round(start.x + dx);
        a.y = Math.round(start.y + dy);
      }
      changed();
      renderZone();
    };
    const up = () => {
      zone.removeEventListener("pointermove", move);
      zone.removeEventListener("pointerup", up);
      renderProps();
    };
    zone.addEventListener("pointermove", move);
    zone.addEventListener("pointerup", up);
  });

  // ---------- Poignées (taille aux coins, rotation en haut) ----------
  const handles = (["tl", "tr", "br", "bl", "rot"] as const).map((id) => {
    const el = document.createElement("div");
    el.className = "st-handle";
    el.dataset.h = id;
    el.title = id === "rot" ? "Tourner (Maj : pas de 15°)" : "Agrandir / réduire";
    el.addEventListener("pointerdown", (ev) => dragHandle(ev, el, id === "rot"));
    screen.appendChild(el);
    return { id, el };
  });
  function renderHandles() {
    const l = layerById(sel.layer);
    const usable = l && !playing && !camView && (l.kind === "camera" || !fullScreen(l));
    const p = usable ? (l.kind === "crowd" || l.kind === "camera" ? sample(l, t) : layerPose(l, t, t, tl.bpm ?? DEFAULT_BPM)) : null;
    if (!l || !p) {
      for (const h of handles) h.el.style.display = "none";
      return;
    }
    const size = p.scale * scale;
    const pts = handlePoints({ x: p.x * scale, y: p.y * scale, w: layerWidth(l) * size, h: layerHeight(l) * size, rot: p.rot, anchorY: anchorY(l) }, { w: 1920 * scale, h: 1080 * scale });
    for (const h of handles) Object.assign(h.el.style, { display: "", left: `${pts[h.id].x}px`, top: `${pts[h.id].y}px` });
  }
  function dragHandle(ev: PointerEvent, el: HTMLElement, rotate: boolean) {
    const l = layerById(sel.layer);
    const start = l && sample(l, t);
    if (!l || !start) return;
    ev.preventDefault();
    ev.stopPropagation();
    el.setPointerCapture(ev.pointerId);
    const r = screen.getBoundingClientRect();
    const cx = r.left + start.x * scale;
    const cy = r.top + start.y * scale;
    const dist = (e: PointerEvent) => Math.hypot(e.clientX - cx, e.clientY - cy);
    const angle = (e: PointerEvent) => (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
    const d0 = dist(ev);
    let last = angle(ev);
    let turned = 0;
    const move = (e: PointerEvent) => {
      if (rotate) {
        const a = angle(e);
        turned += angleDelta(last, a);
        last = a;
        const rot = start.rot + turned;
        sel.key = upsertKey(l, t, { rot: e.shiftKey ? Math.round(rot / 15) * 15 : Math.round(rot) });
      } else sel.key = upsertKey(l, t, { scale: dragScale(start.scale, d0, dist(e)) });
      changed();
      renderScreen();
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      renderTimeline();
      renderProps();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }

  function rebuild() {
    view.load(tl);
    renderLayers();
    renderTimeline();
    renderProps();
    renderScreen();
  }

  function renderLayers() {
    const box = q(".st-layers");
    box.replaceChildren();
    tl.layers.forEach((l, i) => {
      const row = document.createElement("div");
      row.className = `st-layer${sel.layer === l.id ? " on" : ""}`;
      const name = document.createElement("span");
      name.textContent = l.name;
      row.appendChild(name);
      const mk = (label: string, title: string, fn: () => void, dis = false) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn-sm";
        b.textContent = label;
        b.title = title;
        b.disabled = dis;
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          fn();
          changed();
          rebuild();
        });
        row.appendChild(b);
      };
      mk("↑", "Mettre derrière", () => ([tl.layers[i - 1], tl.layers[i]] = [tl.layers[i], tl.layers[i - 1]]), i === 0);
      mk("↓", "Mettre devant", () => ([tl.layers[i + 1], tl.layers[i]] = [tl.layers[i], tl.layers[i + 1]]), i === tl.layers.length - 1);
      mk("✕", "Supprimer l'élément", () => {
        tl.layers.splice(i, 1);
        tl.actions = tl.actions.filter((a) => a.type !== "smoke" || a.layer !== l.id);
        sel = {};
      });
      row.addEventListener("click", () => select({ layer: l.id }));
      box.appendChild(row);
    });
    if (!tl.layers.length) box.innerHTML = `<span class="hint">Aucun élément : ajoute-en un ci-dessous.</span>`;
  }

  // ---------- Timeline (pistes) ----------
  /** Colonne des noms, espace de 8 px compris. */
  const NAME_W = 150;
  let zoom = 1;
  const trackWidth = () => Math.max(1, (grid.clientWidth - NAME_W) * zoom);
  const timeX = (ms: number) => NAME_W + (ms / span()) * trackWidth();
  const zoomInp = q<HTMLInputElement>('[data-f="zoom"]');
  /** Change le zoom en gardant en place le moment at (défaut : tête de lecture). */
  function setZoom(z: number, at = t) {
    const offset = Math.max(NAME_W, Math.min(grid.clientWidth, timeX(at) - grid.scrollLeft));
    zoom = Math.max(1, Math.min(20, z));
    zoomInp.value = String(zoom);
    renderTimeline();
    grid.scrollLeft = timeX(at) - offset;
  }
  zoomInp.addEventListener("input", () => setZoom(Number(zoomInp.value)));
  grid.addEventListener(
    "wheel",
    (ev) => {
      if (!ev.ctrlKey) return;
      ev.preventDefault();
      const x = ev.clientX - grid.getBoundingClientRect().left + grid.scrollLeft - NAME_W;
      setZoom(zoom * (ev.deltaY < 0 ? 1.25 : 0.8), Math.max(0, (x / trackWidth()) * span()));
    },
    { passive: false },
  );
  function followHead() {
    const x = timeX(t);
    if (x < grid.scrollLeft + NAME_W || x > grid.scrollLeft + grid.clientWidth - 24) grid.scrollLeft = x - NAME_W - 40;
  }
  function timeToPct(ms: number) {
    return `${(ms / span()) * 100}%`;
  }
  function trackTime(track: HTMLElement, clientX: number, snap: boolean) {
    const r = track.getBoundingClientRect();
    let ms = Math.max(0, ((clientX - r.left) / r.width) * span());
    if (snap) ms = Math.round(ms / 50) * 50;
    return Math.round(ms);
  }

  /** Glisser horizontal générique (losanges, actions, règle). */
  function dragX(el: HTMLElement, track: HTMLElement, onMove: (ms: number, ev: PointerEvent) => void, onEnd?: () => void) {
    el.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      el.setPointerCapture(ev.pointerId);
      const move = (e: PointerEvent) => onMove(trackTime(track, e.clientX, !e.shiftKey), e);
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        onEnd?.();
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      onMove(trackTime(track, ev.clientX, !ev.shiftKey), ev);
    });
  }

  function renderTimeline() {
    lengthInp.value = String(Math.round(tl.length / 100) / 10);
    bpmInp.value = String(tl.bpm ?? DEFAULT_BPM);
    rhythmSel.value = tl.rhythm ?? "bpm";
    loopWarn.hidden = !(loopInp.checked && tl.actions.some((a) => a.type === "speak"));
    loopParts.hidden = !loopInp.checked;
    introInp.checked = tl.loopStart !== undefined;
    outroInp.checked = tl.loopEnd !== undefined;
    const scroll = { left: grid.scrollLeft, top: grid.scrollTop };
    grid.style.gridTemplateColumns = `${NAME_W - 8}px calc((100% - ${NAME_W}px) * ${zoom})`;
    grid.replaceChildren();
    const addRow = (label: string, on: boolean, onName: (() => void) | null, cls = "") => {
      const name = document.createElement("div");
      name.className = `st-name${on ? " on" : ""}${cls ? ` ${cls}` : ""}`;
      name.textContent = label;
      if (onName) name.addEventListener("click", onName);
      const track = document.createElement("div");
      track.className = `st-track ${cls}`.trim();
      const head = document.createElement("div");
      head.className = "st-head-line";
      track.appendChild(head);
      grid.append(name, track);
      return track;
    };

    // Règle graduée : cliquer / glisser = déplacer la tête de lecture.
    const ruler = addRow("", false, null, "ruler");
    const stepMs = tickStep(span(), trackWidth());
    for (let ms = 0; ms < span(); ms += stepMs) {
      const tick = document.createElement("div");
      tick.className = "st-tick";
      tick.style.left = timeToPct(ms);
      tick.textContent = `${ms / 1000}s`;
      ruler.appendChild(tick);
    }
    dragX(ruler, ruler, (ms) => {
      stop();
      t = Math.min(ms, tl.length);
      renderScreen();
    });
    // Mode : la partie qui boucle (orange), entre l'entrée et la sortie.
    if (loopInp.checked && (tl.loopStart !== undefined || tl.loopEnd !== undefined)) {
      const sp = loopSpan(tl);
      const band = document.createElement("div");
      band.className = "st-loopband";
      band.style.left = timeToPct(sp.start);
      band.style.width = `calc(${timeToPct(sp.end)} - ${timeToPct(sp.start)})`;
      ruler.appendChild(band);
      const mark = (which: "start" | "end", at: number, label: string) => {
        const m = document.createElement("div");
        m.className = "st-loopmark";
        m.dataset.l = label;
        m.style.left = timeToPct(at);
        m.title = which === "start" ? "Début de la boucle : avant, l'entrée (jouée une fois)" : "Fin de la boucle : après, la sortie (jouée quand tu éteins)";
        ruler.appendChild(m);
        dragX(
          m,
          ruler,
          (ms) => {
            setLoopMarks(tl, which === "start" ? Math.max(1, ms) : tl.loopStart, which === "end" ? Math.min(tl.length - 1, ms) : tl.loopEnd);
            touch();
            const sp2 = loopSpan(tl);
            band.style.left = timeToPct(sp2.start);
            band.style.width = `calc(${timeToPct(sp2.end)} - ${timeToPct(sp2.start)})`;
            m.style.left = timeToPct(which === "start" ? sp2.start : sp2.end);
          },
          () => renderTimeline(),
        );
      };
      if (tl.loopStart !== undefined) mark("start", sp.start, "boucle ▸");
      if (tl.loopEnd !== undefined) mark("end", sp.end, "◂ sortie");
    }

    for (const l of tl.layers) {
      const track = addRow(l.name, sel.layer === l.id, () => select({ layer: l.id }));
      if (l.keys.length) {
        const bar = document.createElement("div");
        bar.className = "st-bar";
        bar.style.left = timeToPct(l.keys[0].t);
        bar.style.right = "0";
        track.appendChild(bar);
      }
      for (const k of l.keys) {
        let grab: number | null = null;
        const d = document.createElement("div");
        d.className = `st-key${sel.key === k ? " on" : ""}`;
        d.style.left = timeToPct(k.t);
        d.title = `Image clé · ${fmt(k.t)} · ${EASES[k.ease]}`;
        dragX(
          d,
          track,
          (ms) => {
            if (sel.key !== k) select({ layer: l.id, key: k }, false);
            if (grab === null) grab = ms - k.t;
            ms = Math.max(0, ms - grab);
            k.t = ms;
            t = ms;
            d.style.left = timeToPct(ms);
            l.keys.sort((a, b) => a.t - b.t);
            changed();
            renderScreen();
          },
          () => {
            grab = null;
            renderTimeline();
            renderProps();
          },
        );
        track.appendChild(d);
      }
      // Clic sur la piste vide = aller à ce moment et sélectionner l'élément.
      track.addEventListener("pointerdown", (ev) => {
        if (ev.target !== track) return;
        stop();
        t = Math.min(trackTime(track, ev.clientX, !ev.shiftKey), tl.length);
        select({ layer: l.id });
      });
    }

    const acts = addRow("Actions", false, null);
    // Actions qui se chevauchent : rangées sur plusieurs lignes.
    const laneEnd: number[] = [];
    const laneOf = new Map<string, number>();
    for (const a of tl.actions) {
      const end = a.t + (a.type === "smoke" ? a.dur : a.type === "kill" ? KILL_MS[a.variant] : (span() * 0.09) / zoom);
      let lane = laneEnd.findIndex((e) => e <= a.t);
      if (lane < 0) lane = laneEnd.push(0) - 1;
      laneEnd[lane] = end;
      laneOf.set(a.id, lane);
    }
    acts.style.height = `${Math.max(1, laneEnd.length) * 26}px`;
    for (const a of tl.actions) {
      let grab: number | null = null;
      const d = document.createElement("div");
      d.className = `st-act ${a.type}${sel.action === a.id ? " on" : ""}`;
      d.style.left = timeToPct(a.t);
      d.style.top = `${2 + (laneOf.get(a.id) ?? 0) * 26}px`;
      d.textContent = a.type === "sound" && a.name ? `🔊 ${a.name}` : ACTION_ICONS[a.type];
      if (a.type === "kill") {
        d.style.width = `${(KILL_MS[a.variant] / span()) * 100}%`;
        d.title = a.variant === "surcharge" ? "Kill surchargé · impact à 3,6 s" : "Kill · bandeau";
      }
      if (a.type === "smoke") {
        // Barre aussi longue que la fumée ; la poignée de droite règle la durée.
        d.style.width = `${(a.dur / span()) * 100}%`;
        d.title = `Fumigène · ${fmt(a.dur)}`;
        const res = document.createElement("span");
        res.className = "st-res";
        res.title = "Glisser pour changer la durée";
        dragX(
          res,
          acts,
          (ms) => {
            if (sel.action !== a.id) select({ action: a.id }, false);
            a.dur = Math.max(200, Math.min(20000, ms - a.t));
            d.style.width = `${(a.dur / span()) * 100}%`;
            changed();
          },
          () => renderProps(),
        );
        d.appendChild(res);
      }
      dragX(
        d,
        acts,
        (ms) => {
          if (sel.action !== a.id) select({ action: a.id }, false);
          if (grab === null) grab = ms - a.t;
          ms = Math.max(0, ms - grab);
          a.t = ms;
          t = ms;
          d.style.left = timeToPct(ms);
          changed();
          renderScreen();
        },
        () => {
          grab = null;
          tl.actions.sort((x, y) => x.t - y.t);
          renderTimeline();
          renderProps();
        },
      );
      acts.appendChild(d);
    }
    grid.scrollTo(scroll);
    renderScreen();
  }

  const bpmInp = q<HTMLInputElement>('[data-f="bpm"]');
  const rhythmSel = q<HTMLSelectElement>('[data-f="rhythm"]');
  const loopInp = q<HTMLInputElement>('[data-f="loop"]');
  const loopWarn = q(".st-loopwarn");
  loopInp.checked = opts.loop === true;
  const loopParts = q(".st-loopparts");
  const introInp = q<HTMLInputElement>('[data-f="intro"]');
  const outroInp = q<HTMLInputElement>('[data-f="outro"]');
  // Par défaut : entrée sur le premier quart, sortie sur le dernier (à régler en glissant les repères).
  introInp.addEventListener("change", () => {
    setLoopMarks(tl, introInp.checked ? Math.round(tl.length / 4) : undefined, tl.loopEnd);
    touch();
    renderTimeline();
  });
  outroInp.addEventListener("change", () => {
    setLoopMarks(tl, tl.loopStart, outroInp.checked ? Math.round((tl.length * 3) / 4) : undefined);
    touch();
    renderTimeline();
  });
  rhythmSel.addEventListener("change", () => {
    if (rhythmSel.value === "music") tl.rhythm = "music";
    else delete tl.rhythm;
    touch();
  });
  loopInp.addEventListener("change", () => {
    touch();
    renderTimeline();
  });
  bpmInp.addEventListener("change", () => {
    const v = Number(bpmInp.value);
    tl.bpm = Math.round(Math.max(60, Math.min(200, Number.isFinite(v) && bpmInp.value !== "" ? v : (tl.bpm ?? DEFAULT_BPM))));
    bpmInp.value = String(tl.bpm);
    touch();
    renderScreen();
  });
  lengthInp.addEventListener("change", () => {
    const v = Math.max(0.5, Math.min(120, Number(lengthInp.value) || 1));
    const end = Math.max(0, ...tl.actions.map((a) => a.t), ...tl.layers.flatMap((l) => l.keys.map((k) => k.t)));
    tl.length = Math.max(Math.round(v * 1000), end);
    if (tl.loopStart !== undefined || tl.loopEnd !== undefined) setLoopMarks(tl, tl.loopStart, tl.loopEnd);
    touch();
    t = Math.min(t, tl.length);
    renderTimeline();
  });

  // ---------- Propriétés ----------
  function field(label: string, value: string | number, onInput: (v: string) => void, type = "number", attrs: Record<string, string> = {}) {
    const l = document.createElement("label");
    l.textContent = label;
    const inp = document.createElement("input");
    inp.type = type;
    for (const [k, v] of Object.entries(attrs)) inp.setAttribute(k, v);
    inp.value = String(value);
    inp.addEventListener("input", () => {
      onInput(inp.value);
      changed();
      renderScreen();
    });
    inp.addEventListener("change", () => {
      renderTimeline();
      renderLayers();
    });
    l.appendChild(inp);
    return l;
  }
  function checkbox(label: string, value: boolean, onChange: (v: boolean) => void) {
    const l = document.createElement("label");
    l.className = "row";
    const inp = document.createElement("input");
    inp.type = "checkbox";
    inp.checked = value;
    inp.addEventListener("change", () => {
      onChange(inp.checked);
      changed();
      rebuild();
    });
    l.append(inp, label);
    return l;
  }
  function select_(label: string, options: [string, string][], value: string, onChange: (v: string) => void) {
    const l = document.createElement("label");
    l.textContent = label;
    const s = document.createElement("select");
    for (const [v, txt] of options) s.appendChild(new Option(txt, v));
    if (![...s.options].some((o) => o.value === value)) s.appendChild(new Option(value, value));
    s.value = value;
    s.addEventListener("change", () => {
      onChange(s.value);
      changed();
      rebuild();
    });
    l.appendChild(s);
    return l;
  }
  const h3 = (text: string) => {
    const h = document.createElement("h3");
    h.textContent = text;
    return h;
  };
  const two = (...els: HTMLElement[]) => {
    const d = document.createElement("div");
    d.className = "two";
    d.append(...els);
    return d;
  };

  function renderProps() {
    props.replaceChildren();
    const a = actionById(sel.action);
    if (a) return actionProps(a);
    const l = layerById(sel.layer);
    if (!l) {
      props.innerHTML = `<h3>Propriétés</h3><p class="hint">Clique un élément sur l'écran ou dans la liste. Place la tête de lecture sur la timeline puis glisse l'élément : une image clé (◆) est créée à cet instant.</p>`;
      return;
    }
    props.append(h3("Élément"), field("Nom", l.name, (v) => (l.name = v.slice(0, 40)), "text"));
    if (l.kind === "avatar") props.append(select_("Avatar", Object.entries(AVATARS).map(([id, av]) => [id, av.label]), l.src ?? "cookie-sub", (v) => (l.src = v)));
    else if (l.kind === "image")
      props.append(
        select_("Image", opts.media().map((m) => [m.id, m.name] as [string, string]), l.src ?? "", (v) => {
          const m = opts.media().find((x) => x.id === v);
          l.src = v;
          if (m) l.ratio = m.h / m.w;
        }),
      );
    else if (l.kind === "text") props.append(field("Texte ({message}, {pseudo})", l.text ?? "", (v) => (l.text = v.slice(0, 300)), "text"), field("Couleur", l.color ?? "#ffffff", (v) => (l.color = v), "color"));
    const sized = l.kind === "avatar" || l.kind === "image" || l.kind === "text" || l.kind === "crowd" || l.kind === "obs" || (l.kind === "light" && l.light?.type === "spot");
    if (sized) props.append(field("Largeur de base (px)", Math.round(l.width), (v) => (l.width = Math.max(20, Math.min(3000, Number(v) || 100))), "number", { min: "20", max: "3000" }));
    if (l.kind === "avatar" || l.kind === "image" || l.kind === "text") props.append(checkbox("miroir", !!l.flip, (v) => (l.flip = v)), checkbox("parle pendant la voix", !!l.talk, (v) => (l.talk = v)));
    props.append(...clubProps(l, { t: () => t, tl, obs: opts.obs, changed, rebuild, feedback, field: fieldCtx }));

    const k = sel.key && l.keys.includes(sel.key) ? sel.key : l.keys.find((q) => Math.abs(q.t - t) <= 20);
    props.append(h3(k ? `Image clé · ${fmt(k.t)}` : "Image clé"));
    if (!k) {
      const p = document.createElement("p");
      p.className = "hint";
      p.textContent = l.keys.length ? "Pas d'image clé à cet instant : déplace l'élément ou clique « + Image clé »." : "Cet élément n'a pas encore d'image clé : il n'apparaîtra pas. Glisse-le sur l'écran.";
      const b = document.createElement("button");
      b.className = "btn-sm";
      b.type = "button";
      b.textContent = "+ Image clé ici";
      b.addEventListener("click", () => {
        sel.key = upsertKey(l, t, {});
        changed();
        rebuild();
      });
      props.append(p, b);
      return;
    }
    const set = (key: keyof Key) => (v: string) => ((k as any)[key] = Number(v) || 0);
    props.append(
      two(field("x", Math.round(k.x), set("x")), field("y", Math.round(k.y), set("y"))),
      two(field("taille", k.scale, (v) => (k.scale = Math.max(0.01, Number(v) || 1)), "number", { step: "0.05" }), field("rotation °", Math.round(k.rot), set("rot"))),
      field("opacité", k.opacity, (v) => (k.opacity = Math.max(0, Math.min(1, Number(v)))), "range", l.kind === "obs" || l.kind === "camera" ? { min: "0", max: "1", step: "0.05", disabled: "", title: "Pas envoyée à OBS" } : { min: "0", max: "1", step: "0.05" }),
      field("moment (ms)", k.t, (v) => {
        k.t = Math.max(0, Math.round(Number(v) || 0));
        l.keys.sort((x, y) => x.t - y.t);
        t = k.t;
      }),
      select_("Vers la clé suivante", Object.entries(EASES) as [Ease, string][], k.ease, (v) => (k.ease = v as Ease)),
    );
    const del = document.createElement("button");
    del.className = "btn-sm danger";
    del.type = "button";
    del.textContent = "Supprimer cette image clé";
    del.addEventListener("click", () => deleteSelected());
    props.append(del);
  }

  const fieldCtx: FieldContext = {
    sounds: opts.sounds,
    onSoundAdded: (s) => opts.onSoundAdded(s),
    obs: opts.obs,
    onChange: () => {
      changed();
      renderTimelineSoon();
    },
    feedback,
  };
  let tlTimer: ReturnType<typeof setTimeout> | undefined;
  const renderTimelineSoon = () => {
    clearTimeout(tlTimer);
    tlTimer = setTimeout(renderTimeline, 300);
  };

  function actionProps(a: TlAction) {
    props.append(h3(`${ACTION_ICONS[a.type]} · ${fmt(a.t)}`));
    if (isExtraAction(a)) {
      props.append(...actionFields(a, fieldCtx));
      if (a.type.startsWith("obs-") && !opts.obs()?.connected) {
        const p = document.createElement("p");
        p.className = "hint";
        p.textContent = "Connecte OBS sur la page Protocoles pour choisir dans des listes. Sans connexion, tape le nom exact.";
        props.append(p);
      }
      if (a.type === "terminal" || a.type.startsWith("obs-")) {
        const p = document.createElement("p");
        p.className = "hint";
        p.textContent = "Joué seulement en vrai (bouton « Tester sur l'overlay »), pas dans l'aperçu.";
        props.append(p);
      }
    } else if (a.type === "speak") {
      props.append(field("Texte ({message}, {pseudo})", a.text, (v) => (a.text = v.slice(0, 500)), "text"));
      const voices = opts.voices();
      props.append(select_("Voix", (voices.length ? voices.map((v) => v.name) : [a.voice]).map((n) => [n, n.replace(/^Microsoft /, "")]), a.voice, (v) => (a.voice = v)));
      props.append(two(field("vitesse", a.rate, (v) => (a.rate = clampNum(String(v), 0.5, 2, 1)), "number", { step: "0.1", min: "0.5", max: "2" }), field("hauteur", a.pitch, (v) => (a.pitch = clampNum(String(v), 0, 2, 1)), "number", { step: "0.1", min: "0", max: "2" })));
      props.append(checkbox("bulle de texte", a.caption, (v) => (a.caption = v)));
      const p = document.createElement("p");
      p.className = "hint";
      p.textContent = "La timeline s'arrête ici pendant la voix, puis reprend. Dans l'aperçu, la voix est remplacée par 2 s de bouche qui bouge.";
      props.append(p);
    } else if (a.type === "smoke") {
      props.append(select_("Où", [["", "Zone libre (cadre à placer)"], ...tl.layers.map((l) => [l.id, `Sur « ${l.name} »`] as [string, string])], a.layer ?? "", (v) => (a.layer = v || undefined)));
      if (!a.layer) {
        const hint = document.createElement("p");
        hint.className = "hint";
        hint.textContent = "Glisse le cadre pointillé sur l'écran ; le carré du coin change sa taille.";
        props.append(hint, two(field("x", Math.round(a.x), (v) => (a.x = Number(v) || 0)), field("y", Math.round(a.y), (v) => (a.y = Number(v) || 0))), two(field("largeur", Math.round(a.w), (v) => (a.w = Math.max(40, Number(v) || 40))), field("hauteur", Math.round(a.h), (v) => (a.h = Math.max(40, Number(v) || 40)))));
      }
      props.append(
        field("durée (ms)", a.dur, (v) => (a.dur = Math.max(200, Math.min(20000, Number(v) || 1600))), "number", { min: "200", max: "20000", step: "100" }),
        field("quantité", a.density, (v) => (a.density = Number(v)), "range", { min: "0.1", max: "3", step: "0.1" }),
        field("taille des nuages", a.size, (v) => (a.size = Number(v)), "range", { min: "0.2", max: "4", step: "0.1" }),
        field("opacité", a.opacity, (v) => (a.opacity = Number(v)), "range", { min: "0.05", max: "1", step: "0.05" }),
        two(field("couleur", a.color, (v) => (a.color = v), "color"), select_("mouvement", Object.entries(SMOKE_MOTIONS) as [SmokeMotion, string][], a.motion, (v) => (a.motion = v as SmokeMotion))),
      );
      const tryB = document.createElement("button");
      tryB.className = "btn-sm";
      tryB.type = "button";
      tryB.textContent = "💨 Essayer";
      tryB.addEventListener("click", () => {
        view.clearSmoke();
        view.puff(a);
      });
      props.append(tryB);
    }
    if (a.type === "emote-rain") {
      props.append(
        field("Emote (nom ; vide = celle du spam)", a.emote, (v) => (a.emote = v.trim().slice(0, 64)), "text"),
        field("quantité", a.count, (v) => (a.count = Math.round(clampNum(String(v), 1, 150, 30))), "number", { min: "1", max: "150", step: "1" }),
        field("durée (s)", a.durationMs / 1000, (v) => (a.durationMs = Math.round(clampNum(String(v), 1, 15, 4) * 1000)), "number", { min: "1", max: "15", step: "0.5" }),
        field("taille", a.size, (v) => (a.size = clampNum(String(v), 0.5, 3, 1)), "number", { min: "0.5", max: "3", step: "0.1" }),
      );
      const p = document.createElement("p");
      p.className = "hint";
      p.textContent = "Tombe sur l'overlay écran, seulement en vrai (bouton « Tester sur l'overlay »). Une emote nommée doit être passée une fois dans le chat.";
      props.append(p);
    }
    if (a.type === "kill") {
      props.append(
        select_("Effet", [["feed", "Bandeau (Tir)"], ["surcharge", "Tir surchargé"]], a.variant, (v) => (a.variant = v === "surcharge" ? "surcharge" : "feed")),
        field("Tireur", a.shooter, (v) => (a.shooter = v.slice(0, 120)), "text"),
        field("Cible", a.target, (v) => (a.target = v.slice(0, 120)), "text"),
        field("Cri (surchargé)", a.cry, (v) => (a.cry = v.slice(0, 80)), "text"),
        field("durée affichée (s)", a.duration, (v) => (a.duration = Math.max(1, Math.min(1209600, Math.round(Number(v) || 5)))), "number", { min: "1", step: "1" }),
      );
      // Son de l'impact : même sélecteur que l'action « son » (sans « attendre »).
      const k = a;
      const snd = { type: "sound" as const, get sound() { return k.sound; }, set sound(v: string) { k.sound = v; }, get name() { return k.name; }, set name(v: string) { k.name = v; }, get volume() { return k.volume; }, set volume(v: number) { k.volume = v; }, wait: false };
      props.append(...actionFields(snd, fieldCtx).slice(0, -1));
      const hint = document.createElement("p");
      hint.className = "hint";
      hint.textContent = "Sans son choisi : explosion « Nucléaire » pour le tir surchargé, rien pour le bandeau. {tireur}, {cible} et {cri} sont remplis au lancement.";
      const tryB = document.createElement("button");
      tryB.className = "btn-sm";
      tryB.type = "button";
      tryB.textContent = "🎯 Essayer";
      tryB.addEventListener("click", () => {
        stop();
        t = a.t;
        play();
      });
      props.append(hint, tryB);
    }
    props.append(field("moment (ms)", a.t, (v) => ((a.t = Math.max(0, Math.round(Number(v) || 0))), (t = a.t))));
    const del = document.createElement("button");
    del.className = "btn-sm danger";
    del.type = "button";
    del.textContent = "Supprimer l'action";
    del.addEventListener("click", () => deleteSelected());
    props.append(del);
  }

  function select(s: Sel, full = true) {
    sel = s;
    if (s.key) t = s.key.t;
    if (s.action) t = actionById(s.action)?.t ?? t;
    if (full) {
      renderLayers();
      renderTimeline();
    }
    renderProps();
    renderScreen();
  }

  function deleteSelected() {
    const l = layerById(sel.layer);
    if (sel.action) {
      tl.actions = tl.actions.filter((a) => a.id !== sel.action);
      sel = {};
    } else if (l && sel.key) {
      l.keys = l.keys.filter((k) => k !== sel.key);
      sel = { layer: l.id };
    } else return;
    changed();
    rebuild();
  }

  // ---------- Glisser sur l'écran (auto-clé) ----------
  screen.addEventListener("pointerdown", (ev) => {
    const el = (ev.target as HTMLElement).closest<HTMLElement>(".tl-el");
    const l = layerById(el?.dataset.id);
    if (!el || !l) {
      select({});
      return;
    }
    ev.preventDefault();
    stop();
    const start = sample(l, t) ?? l.keys[0];
    if (!start) return;
    const sx = ev.clientX;
    const sy = ev.clientY;
    let key: Key | null = null;
    sel = { layer: l.id };
    el.setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent) => {
      let dx = (e.clientX - sx) / scale;
      let dy = (e.clientY - sy) / scale;
      if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
      key = upsertKey(l, t, { x: Math.round(start.x + dx), y: Math.round(start.y + dy) });
      sel.key = key;
      changed();
      renderScreen();
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      renderLayers();
      renderTimeline();
      renderProps();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    renderLayers();
    renderProps();
    renderScreen();
  });

  screen.addEventListener(
    "wheel",
    (ev) => {
      const l = layerById(sel.layer);
      if (!l) return;
      ev.preventDefault();
      const p = sample(l, t) ?? l.keys[0];
      if (!p) return;
      const up = ev.deltaY < 0;
      sel.key = ev.altKey ? upsertKey(l, t, { rot: Math.round(p.rot + (up ? 5 : -5)) }) : upsertKey(l, t, { scale: Math.max(0.05, Math.round(p.scale * (up ? 1.05 : 1 / 1.05) * 100) / 100) });
      changed();
      renderScreen();
      renderPropsSoon();
    },
    { passive: false },
  );
  let propsTimer: ReturnType<typeof setTimeout> | undefined;
  const renderPropsSoon = () => {
    clearTimeout(propsTimer);
    propsTimer = setTimeout(() => {
      renderProps();
      renderTimeline();
    }, 150);
  };

  // ---------- Ajouter ----------
  function addLayer(l: Layer, pose: Pose = { x: 960, y: 600, scale: 1, rot: 0, opacity: 1 }, at = t) {
    upsertKey(l, at, pose);
    tl.layers.push(l);
    changed();
    select({ layer: l.id, key: l.keys[0] });
    rebuild();
  }
  const on = (a: string, fn: () => void) => q(`[data-a="${a}"]`).addEventListener("click", fn);
  on("undo", () => travel("undo"));
  on("redo", () => travel("redo"));
  on("dup", duplicate);
  // Petit menu à côté d'un bouton (images, actions OBS).
  let menu: HTMLElement | null = null;
  function closeMenu() {
    menu?.remove();
    menu = null;
  }
  function openMenu(anchor: HTMLElement, items: [string, () => void][]) {
    closeMenu();
    const m = document.createElement("div");
    m.className = "st-menu";
    for (const [text, fn] of items) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn-sm";
      b.textContent = text;
      b.addEventListener("click", () => {
        closeMenu();
        fn();
      });
      m.appendChild(b);
    }
    root.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.left = `${r.left}px`;
    m.style.top = `${Math.max(8, Math.min(r.bottom + 4, window.innerHeight - m.offsetHeight - 8))}px`;
    menu = m;
    m.querySelector("button")?.focus();
  }
  on("add-avatar", () => {
    const src = "cookie-sub";
    addLayer({ id: `l${uid()}`, name: AVATARS[src]?.label ?? "Avatar", kind: "avatar", src, width: 784, flip: true, talk: true, keys: [] });
  });
  on("add-text", () => addLayer({ id: `l${uid()}`, name: "Texte", kind: "text", text: "{message}", width: 900, keys: [] }));
  on("add-speak", () => {
    const voice = opts.voices().find((v) => /Henri/.test(v.name))?.name ?? "Microsoft Henri Online (Natural) - French (France)";
    const a: TlAction = { id: `a${uid()}`, t, type: "speak", text: "{message}", voice, rate: 1, pitch: 1, caption: true };
    tl.actions.push(a);
    tl.actions.sort((x, y) => x.t - y.t);
    changed();
    select({ action: a.id });
  });
  const pushAction = (a: TlAction) => {
    tl.actions.push(a);
    tl.actions.sort((x, y) => x.t - y.t);
    changed();
    select({ action: a.id });
  };
  const addImage = (m: MediaMeta) =>
    addLayer({ id: `l${uid()}`, name: m.name, kind: "image", src: m.id, ratio: m.h / m.w, width: Math.min(m.w, 800), keys: [] });
  const imageFile = q<HTMLInputElement>('[data-f="image-file"]');
  on("add-image", () => {
    const list = opts.media();
    if (!list.length) return imageFile.click();
    openMenu(q('[data-a="add-image"]'), [["⬆ Importer une image…", () => imageFile.click()], ...list.map((m): [string, () => void] => [m.name, () => addImage(m)])]);
  });
  imageFile.addEventListener("change", async () => {
    const f = imageFile.files?.[0];
    imageFile.value = "";
    if (!f) return;
    feedback("Envoi de l'image…");
    try {
      const m = await uploadMedia(opts.actor, f);
      feedback(`Image « ${m.name} » importée ✓`);
      addImage(m);
    } catch (e) {
      feedback((e as Error).message);
    }
  });
  on("add-crowd", () =>
    addLayer(
      { id: `l${uid()}`, name: "Foule", kind: "crowd", width: 1600, plan: "fond", groove: { kind: "jump", amount: 1, mult: 1 }, crowd: { avatars: [], count: 12, rows: 2, spread: 0.5, seed: Math.floor(Math.random() * 1e6), mirror: true }, keys: [] },
      { x: 960, y: 780, scale: 1, rot: 0, opacity: 1 },
    ),
  );
  on("add-light", () =>
    addLayer(
      { id: `l${uid()}`, name: "Faisceau", kind: "light", width: 600, plan: "devant", groove: { kind: "sway", amount: 1.5, mult: 0.5 }, light: { type: "beam", color: "#00d4ff", intensity: 0.8, spread: 25, length: 1100 }, keys: [] },
      { x: 480, y: 0, scale: 1, rot: 0, opacity: 1 },
    ),
  );
  on("add-obsrc", () =>
    addLayer({ id: `l${uid()}`, name: "Source OBS", kind: "obs", width: 600, ratio: 9 / 16, obs: { scene: "", source: "", keep: false }, keys: [] }, { x: 960, y: 540, scale: 1, rot: 0, opacity: 1 }),
  );
  on("add-camera", () => {
    if (tl.layers.some((l) => l.kind === "camera")) return feedback("Il y a déjà une caméra dans cette scène.");
    const cam: Layer = { id: `l${uid()}`, name: "Caméra", kind: "camera", width: 1920, camera: { source: CLUB_SCENE }, keys: [] };
    addLayer(cam, { x: 960, y: 540, scale: 1, rot: 0, opacity: 1 }, 0);
    cam.keys[0].ease = "step";
  });
  on("camview", () => {
    camView = !camView;
    q('[data-a="camview"]').classList.toggle("on", camView);
    if (camView && !tl.layers.some((l) => l.kind === "camera")) feedback("Ajoute d'abord une caméra.");
    renderScreen();
  });
  on("add-sound", () => pushAction({ id: `a${uid()}`, t, type: "sound", sound: "", name: "", volume: 1, wait: false }));
  on("add-terminal", () => pushAction({ id: `a${uid()}`, t, type: "terminal", text: "{pseudo} : {message}", raid: false, dur: 8000 }));
  on("add-obs", () =>
    openMenu(q('[data-a="add-obs"]'), [
      ["Changer de scène", () => pushAction({ id: `a${uid()}`, t, type: "obs-scene", scene: "" })],
      ["Afficher / masquer une source", () => pushAction({ id: `a${uid()}`, t, type: "obs-source", scene: "", source: "", mode: "toggle" })],
      ["Activer / couper un filtre", () => pushAction({ id: `a${uid()}`, t, type: "obs-filter", source: "", filter: "", mode: "toggle" })],
    ]),
  );
  on("add-kill", () => {
    const a = killAt(`a${uid()}`, t, "feed");
    tl.actions.push(a);
    tl.actions.sort((x, y) => x.t - y.t);
    tl.length = Math.max(tl.length, a.t + KILL_MS.feed);
    changed();
    select({ action: a.id });
  });
  on("add-rain", () => pushAction({ id: `a${uid()}`, t, type: "emote-rain", ...RAIN_DEFAULTS }));
  on("add-smoke", () => {
    const a = smokeAt(`a${uid()}`, t, sel.layer ?? tl.layers[0]?.id);
    tl.actions.push(a);
    tl.actions.sort((x, y) => x.t - y.t);
    changed();
    select({ action: a.id });
  });

  // ---------- Lecture d'aperçu ----------
  let raf = 0;
  let playFrom = 0;
  function play() {
    if (t >= tl.length) t = 0;
    playFrom = t;
    playing = true;
    q('[data-a="play"]').textContent = "⏸ Pause";
    let last = performance.now();
    let holding: "" | "speak" | "sound" = "";
    const done = new Set<string>();
    const tick = (now: number) => {
      if (!playing) return;
      if (holding) {
        renderScreen(true, holding === "speak");
        raf = requestAnimationFrame(tick);
        last = now;
        return;
      }
      const next = t + (now - last);
      last = now;
      let stopAt = Math.min(next, tl.length);
      for (const a of tl.actions) {
        // Kill : son (ou explosion de secours) à l'impact, comme en vrai.
        if (a.type === "kill") {
          const at = a.t + (a.variant === "surcharge" ? KILL_IMPACT_MS : 0);
          const key = `${a.id}:impact`;
          if (!done.has(key) && at >= t - 1 && at <= stopAt) {
            done.add(key);
            if (a.sound) playSound(a.sound, a.volume);
            else if (a.variant === "surcharge") playNukeBoom(a.volume);
          }
        }
        if (done.has(a.id) || a.t < t - 1 || a.t > stopAt) continue;
        done.add(a.id);
        if (a.type === "speak") {
          // Voix simulée : 2 s de bouche qui bouge.
          holding = "speak";
          stopAt = a.t;
          setTimeout(() => (holding = ""), 2000);
          break;
        }
        if (a.type === "sound" && a.sound) {
          const p = playSound(a.sound, a.volume);
          if (a.wait) {
            holding = "sound";
            stopAt = a.t;
            p.then(() => (holding = ""));
            break;
          }
        }
      }
      // Boucle (mode) cochée : l'aperçu tourne en continu, comme en vrai.
      // Lancé dans la sortie : on la joue jusqu'au bout ; sinon on boucle entre les repères.
      const sp = loopSpan(tl);
      const looping = loopInp.checked && !(playFrom >= sp.end && sp.outro > 0);
      const end = previewEnd(stopAt, looping ? sp.end : tl.length, looping, sp.start);
      if (end.wrapped) done.clear();
      if (loopInp.checked) loopReal = (loopReal ?? t) + (stopAt - t);
      t = end.t;
      renderScreen(true, false);
      if (end.stop) return stop(false);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function stop(cutSounds = true) {
    if (!playing) return;
    playing = false;
    loopReal = null;
    if (cutSounds) stopAllSounds();
    cancelAnimationFrame(raf);
    q('[data-a="play"]').textContent = "▶ Lecture";
    renderScreen();
    renderProps();
  }
  on("play", () => (playing ? stop() : play()));
  on("start", () => {
    stop();
    t = 0;
    renderScreen();
    renderProps();
  });

  // ---------- Clavier ----------
  const onKey = (ev: KeyboardEvent) => {
    const tag = (ev.target as HTMLElement).tagName;
    if (menu && ev.key === "Escape") return closeMenu();
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
      // Dans un champ de texte, Ctrl + Z annule la frappe (navigateur).
      const typing = tag === "TEXTAREA" || (tag === "INPUT" && !["checkbox", "range", "color", "file"].includes((ev.target as HTMLInputElement).type));
      const k = ev.key.toLowerCase();
      if (k === "d") duplicate();
      else if (typing) return;
      else if (k === "z") travel(ev.shiftKey ? "redo" : "undo");
      else if (k === "y") travel("redo");
      else return;
      ev.preventDefault();
      return;
    }
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    if (ev.key === " ") {
      ev.preventDefault();
      playing ? stop() : play();
    } else if (ev.key === "Delete" || ev.key === "Backspace") {
      ev.preventDefault();
      deleteSelected();
    } else if (ev.key.startsWith("Arrow")) {
      const l = layerById(sel.layer);
      const p = l && (sample(l, t) ?? l.keys[0]);
      if (!l || !p) return;
      ev.preventDefault();
      const d = ev.shiftKey ? 10 : 1;
      const dx = ev.key === "ArrowLeft" ? -d : ev.key === "ArrowRight" ? d : 0;
      const dy = ev.key === "ArrowUp" ? -d : ev.key === "ArrowDown" ? d : 0;
      sel.key = upsertKey(l, t, { x: p.x + dx, y: p.y + dy });
      changed();
      renderScreen();
      renderPropsSoon();
    } else if (ev.key === "Escape") close();
  };
  document.addEventListener("keydown", onKey);

  // ---------- Enregistrer / tester / fermer ----------
  on("save", async () => {
    try {
      const sent = snapshot();
      await opts.onSave(structuredClone(tl), loopInp.checked);
      saved = sent;
      feedback("Enregistré ✓");
    } catch {
      feedback("Enregistrement refusé.");
    }
  });
  on("test", () => {
    feedback(opts.onTest(structuredClone(tl), loopInp.checked) || "Envoyé sur l'overlay ▶");
  });
  function close() {
    if (snapshot() !== saved && !confirm("Fermer sans enregistrer les changements ?")) return;
    stop();
    clearTimeout(stepTimer);
    document.removeEventListener("keydown", onKey);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    window.removeEventListener("pointermove", onPointerMove);
    document.body.style.overflow = "";
    root.remove();
  }
  on("close", close);

  const history = new History(snapshot());
  /** Dernier état enregistré. */
  let saved = snapshot();
  fit();
  rebuild();
  commitStep();
}
