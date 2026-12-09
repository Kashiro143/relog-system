import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { DEFAULT_BPM, loopLength, normalizeTimeline, type StagePlan, type Timeline } from "../protocols/timeline";
import { TimelineView } from "../protocols/timelineView";
import { grooveClock, type Tempo } from "../protocols/beats";
import { serverNow } from "./serverTime";
import { mediaUrl } from "../protocols/media";

// Mode du membre (une scène en boucle) sur l'overlay : relog/mode/{membre}.
// Dessiné sous la scène de la file, sur l'écran et sur chaque plan du Club.

interface ModeState {
  seq: number;
  on: boolean;
  ts: number;
  name?: string;
  tl?: unknown;
  tempo?: Tempo;
}

export function mountModeDisplay(root: HTMLElement, actorId: string, opts: { plan?: StagePlan } = {}): void {
  const plan = opts.plan ?? "ecran";
  const screen = plan === "ecran";
  root.style.pointerEvents = "none";
  const view = new TimelineView(root, { mediaUrl: (id) => mediaUrl(actorId, id), plan });
  let state: ModeState | null = null;
  let tl: Timeline | null = null;
  let seq = -1;
  let raf = 0;

  const frame = () => {
    raf = 0;
    const s = state;
    if (!s || !tl) return;
    const el = Math.max(0, serverNow() - s.ts);
    const t = el % loopLength(tl);
    const g = grooveClock(s.ts, tl.bpm ?? DEFAULT_BPM, tl.rhythm === "music" ? s.tempo : null, serverNow());
    view.render(t, { talking: false, caption: null, fx: screen, realMs: Math.max(0, g.realMs), bpm: g.bpm });
    raf = requestAnimationFrame(frame);
  };

  onValue(ref(db, `relog/mode/${actorId}`), (snap) => {
    const s = snap.val() as ModeState | null;
    if (!s?.on || !s.tl) {
      state = null;
      tl = null;
      seq = -1;
      view.clear();
      cancelAnimationFrame(raf);
      raf = 0;
      return;
    }
    if (s.seq !== seq) {
      seq = s.seq;
      tl = normalizeTimeline(s.tl);
      view.load(tl);
    }
    state = s;
    if (!raf) raf = requestAnimationFrame(frame);
  });
}
