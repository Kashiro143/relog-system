import { elementClock, anchorOf, stateMs, type PublicElement } from "../protocols/elements";
import { watchLive } from "../protocols/elementStore";
import { AVATARS, avatarUrl } from "../protocols/model";
import { DEFAULT_BPM, type Timeline } from "../protocols/timeline";
import { TimelineView } from "../protocols/timelineView";
import { grooveClock } from "../protocols/beats";
import { mediaUrl } from "../protocols/media";
import { serverNow } from "./serverTime";

// Éléments vivants sur l'overlay : relog/elements/{membre}. L'overlay calcule
// seul l'état à montrer. Chaque élément a deux vues : la prochaine image se
// prépare dans la vue cachée, puis les deux s'échangent dans la même image
// (ni clignotement, ni deux états à la fois).

/** Au-delà, on change d'état même si une image n'est pas arrivée. */
const MAX_LOAD_MS = 1000;
/** Au-delà, un état est pris en cours de route (overlay rechargé) : son début n'est pas rejoué. */
const FRESH_MS = MAX_LOAD_MS + 500;

interface Face {
  root: HTMLElement;
  view: TimelineView;
  key: string;
  tl: Timeline | null;
}
interface Shown {
  el: PublicElement;
  box: HTMLElement;
  front: Face;
  back: Face;
  /** État en préparation dans la vue cachée. */
  loading: string;
  /** Numéro de la préparation : une ancienne qui finit en retard ne compte pas. */
  load: number;
  ready: boolean;
  /** Depuis quand l'image affichée n'est plus la bonne (0 = à jour). */
  late: number;
  /** Change quand l'élément est modifié (pas quand il réagit). */
  def: string;
  /** Départ du balancement : gardé d'un état à l'autre. */
  born: number;
}

export interface ElementDisplayOptions {
  /** Remplacés dans la page d'essai (sans connexion). */
  source?: typeof watchLive;
  media?: (id: string) => Promise<string>;
}

export function mountElementDisplay(root: HTMLElement, actorId: string, opts: ElementDisplayOptions = {}): void {
  const media = opts.media ?? ((id: string) => mediaUrl(actorId, id));
  const shown = new Map<string, Shown>();
  let raf = 0;
  root.style.pointerEvents = "none";

  const face = (box: HTMLElement): Face => {
    const r = document.createElement("div");
    r.style.cssText = "position:absolute;inset:0;isolation:isolate;visibility:hidden;overflow:visible";
    box.appendChild(r);
    const view = new TimelineView(r, { mediaUrl: media, plan: "all" });
    // La fumée finit de se dissiper même quand sa vue vient d'être cachée.
    for (const c of r.querySelectorAll("canvas")) c.style.visibility = "visible";
    return { root: r, view, key: "", tl: null };
  };

  /** Images d'un état chargées et décodées ; une image absente compte comme prête. */
  async function images(tl: Timeline, from: ParentNode) {
    await Promise.all(tl.layers.map((l) => (l.kind === "image" && l.src ? media(l.src).catch(() => "") : "")));
    await Promise.resolve();
    await Promise.all([...from.querySelectorAll("img")].map((i) => (i.getAttribute("src") ? i.decode().catch(() => {}) : undefined)));
  }

  /** Charge d'avance les images de tous les états. */
  function preload(e: PublicElement) {
    const fetchImage = (src: string) => {
      if (src) new Image().src = src;
    };
    for (const s of e.states)
      for (const l of s.tl.layers) {
        if (l.kind === "image" && l.src) void media(l.src).then(fetchImage, () => {});
        else if (l.kind === "avatar") for (const a of [AVATARS[l.src ?? ""] ?? AVATARS["cookie-sub"]]) fetchImage(avatarUrl(a.idle));
      }
  }

  function prepare(s: Shown, key: string, state: string) {
    s.loading = key;
    s.ready = false;
    const n = ++s.load;
    const raw = s.el.states.find((x) => x.id === state)!.tl;
    const texts = s.el.reaction?.state === state ? s.el.reaction.texts : undefined;
    const tl: Timeline = { ...raw, layers: raw.layers.map((l, i) => (texts && Object.hasOwn(texts, `i${i}`) ? { ...l, text: texts[`i${i}`] } : l)) };
    s.back.tl = tl;
    s.back.key = key;
    s.back.view.load(tl);
    const done = () => {
      if (s.load === n) s.ready = true;
    };
    void images(tl, s.back.root).then(done, done);
  }

  function draw(s: Shown, f: Face, t: number, now: number) {
    if (!f.tl) return;
    const g = grooveClock(s.born, f.tl.bpm ?? DEFAULT_BPM, null, now);
    f.view.render(t, { talking: false, caption: null, fx: true, realMs: Math.max(0, g.realMs), bpm: g.bpm });
  }

  function step(s: Shown, now: number) {
    const c = elementClock(s.el, now);
    if (!c) {
      s.front.root.style.visibility = "hidden";
      return;
    }
    const r = s.el.reaction;
    const key = `${s.def}|${c.state}|${r && r.state === c.state ? `${r.seq}|${r.ts}` : ""}`;
    if (key !== s.front.key) {
      const at = performance.now();
      s.late ||= at;
      if (s.loading !== key) prepare(s, key, c.state);
      // Limite comptée depuis le premier retard : des états courts ne la repoussent pas.
      if (s.ready || at - s.late >= MAX_LOAD_MS) {
        // État tout juste commencé : on repasse par son début, pour les fumigènes lancés pendant le chargement.
        if (c.since <= FRESH_MS) for (const t of [1, 0]) draw(s, s.back, t, now);
        draw(s, s.back, c.t, now);
        s.back.root.style.visibility = "visible";
        s.front.root.style.visibility = "hidden";
        [s.front, s.back] = [s.back, s.front];
        s.back.view.clear();
        s.back.key = "";
        s.back.tl = null;
        s.loading = "";
        s.late = 0;
        return;
      }
      // L'ancien état reste sur sa dernière image en attendant.
      if (s.front.tl) draw(s, s.front, stateMs(s.front.tl), now);
      return;
    }
    s.loading = "";
    s.late = 0;
    draw(s, s.front, c.t, now);
  }

  const frame = () => {
    raf = 0;
    const now = serverNow();
    for (const s of shown.values()) step(s, now);
    if (shown.size) raf = requestAnimationFrame(frame);
  };

  (opts.source ?? watchLive)(actorId, (live) => {
    for (const [id, s] of shown)
      if (!live[id]) {
        s.front.view.clear();
        s.back.view.clear();
        s.box.remove();
        shown.delete(id);
      }
    for (const [id, e] of Object.entries(live)) {
      const def = JSON.stringify([e.seed, e.states]);
      let s = shown.get(id);
      if (!s) {
        const box = document.createElement("div");
        box.dataset.element = id;
        box.style.cssText = "position:absolute;inset:0";
        root.appendChild(box);
        s = { el: e, box, front: face(box), back: face(box), loading: "", load: 0, ready: false, late: 0, def: "", born: e.ts };
        shown.set(id, s);
      }
      s.el = e;
      if (s.def !== def) {
        s.def = def;
        preload(e);
      }
      const a = anchorOf(e);
      s.box.style.transformOrigin = `${a.x}px ${a.y}px`;
      s.box.style.transform = `translate(${e.x}px, ${e.y}px) scale(${e.scale})`;
    }
    if (shown.size && !raf) raf = requestAnimationFrame(frame);
  });
}
