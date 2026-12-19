import { ref, runTransaction, serverTimestamp, set } from "firebase/database";
import { db } from "../firebase";
import { serverNow } from "../relog/serverTime";
import { barrePath, saveBarre, watchBarre } from "./data";
import { answerFault, closeFault, planFaults, type Fault, type FaultData } from "./faults";
import { IntrusionDriver, STAMP, type Patch } from "./intrusion";
import { normalizeBarre, type BarreState, type BugId } from "./model";

// Accès aux pannes, en vrai (Firebase) ou en démo (localStorage, deux onglets se répondent).

export interface FaultStore {
  watch(cb: (s: BarreState) => void): () => void;
  close(f: Fault): Promise<void>;
  answer(f: Fault, choice: number): Promise<void>;
  /** Efface toutes les pannes et l'intrusion en cours. */
  stopAll(): Promise<void>;
  /** Signale que K-OS Défense est ouverte. */
  beat(): Promise<void>;
}

/** watch() doit être actif : une transaction part de l'état déjà reçu. */
export function firebaseFaultStore(actorId: string): FaultStore {
  const at = (path: string) => ref(db, `${barrePath(actorId)}/${path}`);
  const change = async (f: Fault, fn: (cur: FaultData | null) => FaultData | null | undefined) => {
    await runTransaction(at(`faults/${f.id}`), fn);
  };
  return {
    watch: (cb) => watchBarre(actorId, cb),
    close: (f) => change(f, (cur) => closeFault(cur, f)),
    answer: (f, choice) => change(f, (cur) => answerFault(cur, f, choice)),
    stopAll: () => saveBarre(actorId, { faults: null, intrusion: null }),
    beat: () => set(at("defense/seen"), serverTimestamp()),
  };
}

export interface DemoFaultStore extends FaultStore {
  /** Lance un bug ; true si des pannes ont été créées (Défense ouverte). */
  fire(bug: BugId, user: string): boolean;
  driver: IntrusionDriver;
}

export function demoFaultStore(): DemoFaultStore {
  const KEY = "kos.barre.demo";
  const listeners = new Set<() => void>();
  type Raw = { seq?: number; event?: unknown; faults?: Record<string, FaultData>; intrusion?: unknown; defense?: { seen: number } };
  const read = (): Raw => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
    } catch {
      return {};
    }
  };
  const write = (r: Raw) => {
    localStorage.setItem(KEY, JSON.stringify(r));
    listeners.forEach((l) => l());
  };
  addEventListener("storage", (e) => e.key === KEY && listeners.forEach((l) => l()));
  const change = async (f: Fault, fn: (cur: FaultData | null) => FaultData | null | undefined) => {
    const r = read();
    const next = fn(r.faults?.[f.id] ?? null);
    if (next === undefined) return;
    const faults = { ...r.faults };
    if (next) faults[f.id] = next;
    else delete faults[f.id];
    write({ ...r, faults });
  };
  // Même forme d'écriture que Firebase : chemins à « / », null supprime, STAMP est l'heure.
  const stamp = (v: unknown, now: number): unknown =>
    v && typeof v === "object" ? (v === STAMP ? now : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stamp(x, now)]))) : v;
  const patch = async (p: Patch) => {
    const r = read();
    for (const [path, v] of Object.entries(p)) {
      const keys = path.split("/");
      const last = keys.pop()!;
      let o = r as Record<string, any>;
      for (const k of keys) o = o[k] ??= {};
      if (v === null) delete o[last];
      else o[last] = stamp(v, serverNow());
    }
    write(r);
  };
  const nextSeq = () => {
    const r = read();
    const seq = (r.seq ?? 0) + 1;
    write({ ...r, seq });
    return seq;
  };
  return {
    driver: new IntrusionDriver({ world: () => normalizeBarre(read()), now: serverNow, nextSeq, chatReady: () => true, write: patch }),
    watch(cb) {
      const l = () => cb(normalizeBarre(read()));
      listeners.add(l);
      l();
      return () => listeners.delete(l);
    },
    close: (f) => change(f, (cur) => closeFault(cur, f)),
    answer: (f, choice) => change(f, (cur) => answerFault(cur, f, choice)),
    stopAll: async () => write({ ...read(), faults: {}, intrusion: undefined }),
    beat: async () => write({ ...read(), defense: { seen: serverNow() } }),
    fire(bug, user) {
      const r = read();
      const seq = (r.seq ?? 0) + 1;
      const now = serverNow();
      const plan = planFaults(bug, user, seq, normalizeBarre(r), now);
      const added = Object.fromEntries(Object.entries(plan).map(([id, f]) => [id, { ...f, at: now }]));
      write({ ...r, seq, faults: { ...r.faults, ...added } });
      return Object.keys(added).length > 0;
    },
  };
}
