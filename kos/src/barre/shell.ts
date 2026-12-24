import { emitTo, listen } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { primaryMonitor } from "@tauri-apps/api/window";
import { secondsLeft, type Fault } from "./faults";
import type { FaultStore } from "./faultStore";
import { SIZE, labelOf, logicalArea, placeWindow, planWindows, type Area, type FaultState } from "./shellWindows";

// K-OS Défense dans la coque Tauri : une vraie fenêtre Windows par panne. Cette
// page reste seule reliée à Firebase ; les fenêtres affichent l'état qu'elle
// envoie et lui rendent les clics. Les fenêtres restées d'un chargement
// précédent sont détruites par la coque (main.rs).

/** Une fenêtre qui ne répond pas après ce délai est abandonnée : la panne passe dans la page. Court, car il n'y a que 15 s pour réparer. */
const READY_MS = 3_000;

interface Win {
  f: Fault;
  ready: boolean;
  busy: boolean;
  error: string;
  at: Area | null;
  win: WebviewWindow | null;
}

export function createShell(store: Pick<FaultStore, "close" | "answer">, now: () => number, changed: () => void) {
  const wins = new Map<string, Win>();
  const failed = new Set<string>();

  const send = (label: string, w: Win) => {
    const state: FaultState = { f: w.f, left: secondsLeft(w.f, now()), busy: w.busy, error: w.error };
    return emitTo(label, "fault:state", state);
  };
  const giveUp = (label: string, why: unknown) => {
    const w = wins.get(label);
    if (!w) return;
    console.warn(label, why);
    wins.delete(label);
    failed.add(label);
    void w.win?.destroy().catch(() => {});
    changed();
  };

  async function open(f: Fault) {
    const label = labelOf(f);
    const w: Win = { f, ready: false, busy: false, error: "", at: null, win: null };
    wins.set(label, w);
    try {
      await listening;
      const monitor = await primaryMonitor();
      // Réparée pendant l'attente : rien à ouvrir.
      if (wins.get(label) !== w) return;
      const area = monitor ? logicalArea({ ...monitor.workArea, scaleFactor: monitor.scaleFactor }) : { x: 0, y: 0, w: 1280, h: 680 };
      w.at = placeWindow(f.kind, area, [...wins.values()].flatMap((o) => (o.at ? [o.at] : [])));
      w.win = new WebviewWindow(label, {
        url: new URL("defense-fault.html", location.href).href,
        title: "K-OS Défense",
        x: w.at.x,
        y: w.at.y,
        width: SIZE[f.kind].w,
        height: SIZE[f.kind].h,
        decorations: false,
        shadow: false,
        resizable: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        // Le jeu garde le clavier, même après un clic dans la fenêtre.
        focus: false,
        focusable: false,
        visible: false,
        backgroundColor: "#030728",
      });
      void w.win.once("tauri://error", (e) => giveUp(label, e.payload));
      // Fermée autrement que par une réparation : la panne doit rester réparable.
      void w.win.once("tauri://destroyed", () => giveUp(label, "fenêtre fermée"));
      setTimeout(() => wins.get(label) === w && !w.ready && giveUp(label, "pas de réponse"), READY_MS);
    } catch (e) {
      giveUp(label, e);
    }
  }

  async function act(label: string, run: (f: Fault) => Promise<void>) {
    const w = wins.get(label);
    if (!w || w.busy) return;
    w.busy = true;
    w.error = "";
    void send(label, w);
    try {
      await run(w.f);
    } catch (e) {
      w.error = `Réparation non envoyée : ${(e as Error).message}. Réessaie.`;
    }
    w.busy = false;
    if (wins.get(label) === w) void send(label, w);
  }

  const listening = Promise.all([
    listen<{ label: string }>("fault:ready", async ({ payload: { label } }) => {
      const w = wins.get(label);
      if (!w || w.ready) return;
      w.ready = true;
      try {
        await send(label, w);
        await w.win?.show();
      } catch (e) {
        giveUp(label, e);
      }
    }),
    listen<{ label: string }>("fault:close", ({ payload }) => act(payload.label, (f) => store.close(f))),
    listen<{ label: string; picks: number[] }>("fault:answer", ({ payload }) => act(payload.label, (f) => store.answer(f, payload.picks))),
  ]);

  return {
    /** Met les fenêtres à jour ; rend les pannes à afficher dans la page. */
    sync(live: Fault[]): Fault[] {
      const labels = new Set(live.map(labelOf));
      for (const l of failed) if (!labels.has(l)) failed.delete(l);
      const plan = planWindows(new Set(wins.keys()), failed, live);
      for (const label of plan.close) {
        const w = wins.get(label)!;
        wins.delete(label);
        void w.win?.destroy().catch(() => {});
      }
      for (const f of live) {
        const w = wins.get(labelOf(f));
        if (!w) continue;
        w.f = f;
        if (w.ready) void send(labelOf(f), w);
      }
      plan.open.forEach((f) => void open(f));
      return plan.inPage;
    },
  };
}
