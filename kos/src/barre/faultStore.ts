import { ref, runTransaction, serverTimestamp, set } from "firebase/database";
import { db } from "../firebase";
import { serverNow } from "../relog/serverTime";
import { barrePath, saveBarre, watchBarre } from "./data";
import { PROJECTILE_BUTTON, answerFault, attackOf, closeFault, hasFaultsOf, planFaults, type Fault, type FaultData } from "./faults";
import { EPREUVE_ID, push, seqOf } from "./epreuve";
import { EpreuveDriver } from "./epreuveDriver";
import { FaultDriver } from "./faultDriver";
import { IntrusionDriver, STAMP, type Patch } from "./intrusion";
import { isDouble, lasting, type Span } from "./variants";
import { normalizeBarre, type BarreState, type BugId } from "./model";

// Accès aux pannes, en vrai (Firebase) ou en démo (localStorage, deux onglets se répondent).

export interface FaultStore {
  watch(cb: (s: BarreState) => void): () => void;
  /** Répare une panne. Pour une épreuve : un clic sur « Délester » ou « Recharger ». */
  close(f: Fault): Promise<void>;
  answer(f: Fault, picks: number[]): Promise<void>;
  /** Efface les pannes, l'épreuve, l'intrusion et les effets en cours ; la source coupe aussi ce qu'elle joue. */
  stopAll(): Promise<void>;
  /** Signale que K-OS Défense est ouverte. */
  beat(): Promise<void>;
}

/** Redresser la barre : seulement celle que ce projectile a tordue. */
const straighten = (cur: Span | null, f: Fault) => (cur && cur.until === f.until ? null : undefined);
const straightens = (f: Fault) => f.kind === "bouton" && f.n === PROJECTILE_BUTTON;

/** watch() doit être actif : une transaction part de l'état déjà reçu. */
export function firebaseFaultStore(actorId: string): FaultStore {
  const at = (path: string) => ref(db, `${barrePath(actorId)}/${path}`);
  const change = async (f: Fault, fn: (cur: FaultData | null) => FaultData | null | undefined) => {
    await runTransaction(at(`faults/${f.id}`), fn);
  };
  return {
    watch: (cb) => watchBarre(actorId, cb),
    async close(f) {
      if (f.id === EPREUVE_ID) {
        // L'heure du clic, pas celle de la réponse du serveur.
        const now = serverNow();
        return void (await runTransaction(at("epreuve"), (cur) => push(cur, seqOf(f), now)));
      }
      if (straightens(f)) await runTransaction(at("effets/travers"), (cur) => straighten(cur, f));
      await change(f, (cur) => closeFault(cur, f));
    },
    answer: (f, picks) => change(f, (cur) => answerFault(cur, f, picks)),
    stopAll: () => saveBarre(actorId, { faults: null, intrusion: null, epreuve: null, effets: { stop: serverTimestamp() } }),
    beat: () => set(at("defense/seen"), serverTimestamp()),
  };
}

export interface DemoFaultStore extends FaultStore {
  /** Lance un bug. `faults` : ses pannes remplacent l'effet (Défense ouverte). */
  fire(bug: BugId, user: string, variant: number, made?: Parameters<typeof planFaults>[9]): { faults: boolean; double: boolean; attack: string };
  /** Écrit dans l'état, chemins à « / ». */
  patch(p: Patch): Promise<void>;
  raw(): unknown;
  driver: IntrusionDriver;
  faultDriver: FaultDriver;
  epreuveDriver: EpreuveDriver;
}

export function demoFaultStore(): DemoFaultStore {
  const KEY = "kos.barre.demo";
  const listeners = new Set<() => void>();
  type Raw = { seq?: number; event?: unknown; faults?: Record<string, FaultData>; intrusion?: unknown; epreuve?: unknown; effets?: unknown; defense?: { seen: number } };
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
    epreuveDriver: new EpreuveDriver({ world: () => normalizeBarre(read()), now: serverNow, nextSeq, write: patch }),
    faultDriver: new FaultDriver({ world: () => normalizeBarre(read()), now: serverNow, write: patch }),
    driver: new IntrusionDriver({ world: () => normalizeBarre(read()), now: serverNow, nextSeq, chatReady: () => true, write: patch }),
    watch(cb) {
      const l = () => cb(normalizeBarre(read()));
      listeners.add(l);
      l();
      return () => listeners.delete(l);
    },
    async close(f) {
      if (f.id === EPREUVE_ID) {
        const next = push(normalizeBarre(read()).epreuve ?? null, seqOf(f), serverNow());
        return next && write({ ...read(), epreuve: next });
      }
      if (straightens(f) && straighten(normalizeBarre(read()).effets.travers ?? null, f) === null) await patch({ "effets/travers": null });
      await change(f, (cur) => closeFault(cur, f));
    },
    answer: (f, picks) => change(f, (cur) => answerFault(cur, f, picks)),
    stopAll: async () => write({ ...read(), faults: {}, intrusion: undefined, epreuve: undefined, effets: { stop: serverNow() } }),
    beat: async () => write({ ...read(), defense: { seen: serverNow() } }),
    raw: read,
    patch,
    fire(bug, user, variant, made) {
      const r = read();
      const seq = (r.seq ?? 0) + 1;
      const now = serverNow();
      const s = normalizeBarre(r);
      const double = isDouble(s.effets, now);
      const plan = planFaults(bug, user, seq, s, now, Math.random, false, variant, double, made);
      const added = Object.fromEntries(Object.entries(plan).map(([id, f]) => [id, { ...f, at: now }]));
      write({ ...r, seq, faults: { ...r.faults, ...added } });
      void patch(lasting(bug, variant, now, double));
      return { double, faults: hasFaultsOf(normalizeBarre(read()).faults, seq), attack: attackOf(seq) };
    },
  };
}
