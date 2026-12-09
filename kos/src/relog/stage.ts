import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { AVATARS, avatarUrl } from "../protocols/model";
import { smokeLayer } from "../protocols/smoke";
import { clampToHold, normalizeTimeline, type StagePlan, type Timeline } from "../protocols/timeline";
import { TimelineView } from "../protocols/timelineView";
import { serverNow } from "./serverTime";
import { grooveClock, type Tempo } from "../protocols/beats";
import { DEFAULT_BPM } from "../protocols/timeline";
import { mediaUrl } from "../protocols/media";

// Scène des protocoles sur l'overlay (1920 × 1080) : l'avatar entre dans un
// fumigène, « parle » (bouche qui s'ouvre et se ferme) pendant la voix, puis
// repart. Les ordres viennent de relog/stage/{membre}, écrits par la page
// Protocoles du membre (ouverte dans Edge, qui lit la voix).

interface StageState {
  seq: number;
  phase: "in" | "speak" | "idle" | "out" | "timeline";
  /** Timeline jouée (phase « timeline »). */
  tl?: unknown;
  /** Reprise : instant timeline `from` à l'heure serveur `at`. */
  seg?: { from: number; at: number };
  /** Une voix est en cours : la timeline attend. */
  hold?: boolean;
  /** Heure serveur d'écriture. */
  ts?: number;
  /** Heure serveur du début de la scène (mouvements en boucle). */
  t0?: number;
  /** Tempo de la musique (scène en rythme « musique »). */
  tempo?: Tempo;
  avatar?: string;
  x?: number;
  y?: number;
  scale?: number;
  text?: string;
  who?: string;
  smoke?: boolean;
  caption?: boolean;
  flip?: boolean;
}

const STYLE = `
.kos-stage { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.kos-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 2; }
.kos-stage .av { position: absolute; transform-origin: 50% 100%; will-change: transform; }
.kos-stage .av img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.kos-stage .av.flip img { transform: scaleX(-1); }
.kos-stage .av img.talk { opacity: 0; }
.kos-stage .av.mouth img.talk { opacity: 1; }
.kos-stage .av.mouth img.idle { opacity: 0; }
.kos-stage .av.speaking { animation: kos-bob 0.42s ease-in-out infinite alternate; }
@keyframes kos-bob { from { transform: translateY(0) rotate(-0.6deg); } to { transform: translateY(-6px) rotate(0.6deg); } }
.kos-stage .cap { position: absolute; z-index: 3; max-width: 620px; padding: 14px 18px 12px; background: rgba(3, 8, 50, 0.92); color: #eef2ff; font: 600 26px/1.3 "Inter", "Segoe UI", sans-serif; opacity: 0; transform: translateY(10px); transition: opacity 0.25s, transform 0.25s; }
.kos-stage .cap::after { content: ""; position: absolute; inset: 5px -5px -5px 5px; border: 2px solid rgba(0, 212, 255, 0.75); border-left: 0; border-top: 0; }
.kos-stage .cap.on { opacity: 1; transform: none; }
.kos-stage .cap b { position: absolute; left: 0; top: -22px; background: #000; color: #fff; font: 400 13px "MADE Outer Sans Alt", "Michroma", sans-serif; letter-spacing: 3px; padding: 4px 12px; text-transform: uppercase; }
`;

function injectStyleOnce() {
  if (document.getElementById("kos-stage-style")) return;
  const s = document.createElement("style");
  s.id = "kos-stage-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

/**
 * plan : overlay « fond » ou « devant » du Club (?plan=…) — seulement les
 * éléments de ce plan, sans l'ancien avatar ni la bulle. Sans plan : écran.
 */
export function mountStage(root: HTMLElement, actorId: string, opts: { plan?: StagePlan } = {}) {
  const plan = opts.plan ?? "ecran";
  const screen = plan === "ecran";
  injectStyleOnce();
  root.classList.add("kos-stage");
  const canvas = document.createElement("canvas");
  root.appendChild(canvas);
  const smoke = smokeLayer(canvas);
  const SIZE = 1425; // taille des images de cookie

  let el: HTMLElement | null = null;
  let cap: HTMLElement | null = null;
  let current: StageState | null = null;
  let mouthTimer: ReturnType<typeof setTimeout> | undefined;
  let anim: Animation | null = null;

  const geom = (s: StageState) => {
    const sc = s.scale ?? 0.55;
    const w = SIZE * sc;
    return { x: s.x ?? 63, y: s.y ?? 790, w };
  };

  /** Partie de l'image occupée par le cookie (le reste est transparent). */
  const BODY = { l: 0.14, t: 0.08, r: 0.84, b: 0.95 };
  function puffOn(s: StageState) {
    const { x, y, w } = geom(s);
    const l = s.flip === false ? BODY.l : 1 - BODY.r;
    const r = s.flip === false ? BODY.r : 1 - BODY.l;
    const top = Math.max(0, y + w * BODY.t);
    const bottom = Math.min(1080, y + w * BODY.b);
    if (bottom - top < 40) return;
    smoke.puff(x + w * l, top, x + w * r, bottom);
  }

  function stopMouth() {
    clearTimeout(mouthTimer);
    el?.classList.remove("mouth", "speaking");
  }
  function startMouth() {
    if (!el) return;
    el.classList.add("speaking");
    // Bouche qui s'ouvre et se ferme à un rythme de syllabes, un peu irrégulier.
    const flap = () => {
      el?.classList.toggle("mouth");
      mouthTimer = setTimeout(flap, 85 + Math.random() * 120);
    };
    flap();
  }

  function enter(s: StageState) {
    exitNow();
    const av = AVATARS[s.avatar ?? ""] ?? AVATARS["cookie-sub"];
    const { x, y, w } = geom(s);
    el = document.createElement("div");
    el.className = s.flip === false ? "av" : "av flip";
    Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${w}px` });
    el.innerHTML = `<img class="idle" alt="" /><img class="talk" alt="" />`;
    el.querySelector<HTMLImageElement>(".idle")!.src = avatarUrl(av.idle);
    el.querySelector<HTMLImageElement>(".talk")!.src = avatarUrl(av.talk);
    root.appendChild(el);
    // Entrée depuis le bas de l'écran (comme le Move Source de SAMMI).
    anim = el.animate(
      [
        { transform: `translateY(${1080 - y + 40}px) scale(0.9)` },
        { transform: "translateY(-18px) scale(1.03)", offset: 0.75 },
        { transform: "translateY(0) scale(1)" },
      ],
      { duration: 750, easing: "cubic-bezier(.2,.8,.3,1)", fill: "both" },
    );
    if (s.smoke) puffOn(s);
    cap = document.createElement("div");
    cap.className = "cap";
    cap.innerHTML = `<b></b><span></span>`;
    Object.assign(cap.style, { left: `${Math.min(1920 - 660, x + w * 0.82)}px`, top: `${Math.max(40, y + w * 0.1)}px` });
    root.appendChild(cap);
  }

  function leave(s: StageState) {
    stopMouth();
    cap?.classList.remove("on");
    if (!el) return;
    const { y } = geom(s);
    if (s.smoke) puffOn(s);
    anim?.cancel();
    anim = el.animate([{ transform: "translateY(0)" }, { transform: `translateY(${1080 - y + 60}px) scale(0.92)` }], {
      duration: 650,
      easing: "cubic-bezier(.5,0,.8,.4)",
      fill: "forwards",
    });
  }

  function exitNow() {
    stopMouth();
    el?.remove();
    cap?.remove();
    el = null;
    cap = null;
  }

  // ----- Timelines (tous les protocoles passent par là désormais) -----
  const tlRoot = document.createElement("div");
  tlRoot.style.cssText = "position:absolute;inset:0";
  root.appendChild(tlRoot);
  const view = new TimelineView(tlRoot, { mediaUrl: (id) => mediaUrl(actorId, id), plan });
  let tlSeq = -1;
  let tl: Timeline | null = null;
  let tlState: StageState | null = null;
  let raf = 0;

  const frame = () => {
    raf = 0;
    const s = tlState;
    if (!s || !tl) return;
    const seg = s.seg ?? { from: 0, at: serverNow() };
    const t = clampToHold(tl, seg.from, seg.from + Math.max(0, serverNow() - seg.at), !!s.hold);
    const g = grooveClock(s.t0 ?? s.ts ?? seg.at, tl.bpm ?? DEFAULT_BPM, tl.rhythm === "music" ? s.tempo : null, serverNow());
    view.render(t, { talking: !!s.hold, caption: screen && s.hold && s.caption ? { who: s.who ?? "", text: s.text ?? "" } : null, fx: screen, realMs: Math.max(0, g.realMs), bpm: g.bpm });
    raf = requestAnimationFrame(frame);
  };

  function applyTimeline(s: StageState | null) {
    if (!s || s.phase !== "timeline") {
      if (tl) view.clear();
      tl = null;
      tlState = null;
      tlSeq = -1;
      cancelAnimationFrame(raf);
      raf = 0;
      return;
    }
    if (s.seq !== tlSeq) {
      exitNow();
      tlSeq = s.seq;
      tl = normalizeTimeline(s.tl);
      view.load(tl);
    }
    tlState = s;
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function apply(s: StageState | null) {
    applyTimeline(s);
    if (s?.phase === "timeline" || !screen) return;
    if (!s) {
      if (el && current?.phase !== "out") leave({ ...(current ?? { seq: 0, phase: "out" }), phase: "out", smoke: true });
      setTimeout(() => !current && exitNow(), 700);
      current = null;
      return;
    }
    const isNew = !current || s.seq !== current.seq;
    if (isNew && (s.phase === "in" || s.phase === "speak")) enter(s);
    if (s.phase === "speak") {
      if (!el) enter(s);
      if (cap && s.caption && s.text) {
        cap.querySelector("b")!.textContent = s.who || "Transmission";
        cap.querySelector("span")!.textContent = s.text;
        cap.classList.add("on");
      }
      stopMouth();
      startMouth();
    } else if (s.phase === "idle") {
      stopMouth();
      cap?.classList.remove("on");
    } else if (s.phase === "out" && current?.phase !== "out") leave(s);
    current = s;
  }

  onValue(ref(db, `relog/stage/${actorId}`), (snap) => apply(snap.val() as StageState | null));
  return { apply };
}
