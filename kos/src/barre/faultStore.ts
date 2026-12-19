import { ref, remove, runTransaction, serverTimestamp, set } from "firebase/database";
import { db } from "../firebase";
import { serverNow } from "../relog/serverTime";
import { barrePath, watchBarre } from "./data";
import { answerFault, closeFault, planFaults, type Fault, type FaultData } from "./faults";
import { normalizeBarre, type BarreState, type BugId } from "./model";

// Accès aux pannes, en vrai (Firebase) ou en démo (localStorage, deux onglets se répondent).

export interface FaultStore {
  watch(cb: (s: BarreState) => void): () => void;
  close(f: Fault): Promise<void>;
  answer(f: Fault, choice: number): Promise<void>;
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
    stopAll: () => remove(at("faults")),
    beat: () => set(at("defense/seen"), serverTimestamp()),
  };
}

export interface DemoFaultStore extends FaultStore {
  /** Lance un bug ; true si des pannes ont été créées (Défense ouverte). */
  fire(bug: BugId, user: string): boolean;
}

export function demoFaultStore(): DemoFaultStore {
  const KEY = "kos.barre.demo";
  const listeners = new Set<() => void>();
  type Raw = { seq?: number; faults?: Record<string, FaultData>; defense?: { seen: number } };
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
  return {
    watch(cb) {
      const l = () => cb(normalizeBarre(read()));
      listeners.add(l);
      l();
      return () => listeners.delete(l);
    },
    close: (f) => change(f, (cur) => closeFault(cur, f)),
    answer: (f, choice) => change(f, (cur) => answerFault(cur, f, choice)),
    stopAll: async () => write({ ...read(), faults: {} }),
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
