import { ref, onValue, set, update, remove, serverTimestamp, onDisconnect, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";
import { DEFAULT_DISPLAY, type Agent, type Answer, type BoardRow, type Display, type Guess, type Mission, type Results, type Tap } from "./model";

// Accès Firebase de la Console agent. Voir model.ts pour l'arborescence.

export const base = (actor: string) => `relog/console/${actor}`;

function watch<T>(path: string, cb: (v: T) => void, fallback: T): Unsubscribe {
  return onValue(
    ref(db, path),
    (s) => cb((s.val() as T) ?? fallback),
    () => cb(fallback),
  );
}

// ---------- Lecture publique (overlay, page agent) ----------

export const watchMission = (actor: string, cb: (m: Mission | null) => void) => watch<Mission | null>(`${base(actor)}/mission`, cb, null);
export const watchDisplay = (actor: string, cb: (d: Display) => void) =>
  watch<Partial<Display> | null>(`${base(actor)}/display`, (d) => cb({ ...DEFAULT_DISPLAY, ...(d ?? {}) }), null);
export const watchResults = (actor: string, cb: (r: Results | null) => void) => watch<Results | null>(`${base(actor)}/results`, cb, null);
export const watchBoard = (actor: string, cb: (b: BoardRow[]) => void) =>
  watch<BoardRow[] | Record<string, BoardRow> | null>(`${base(actor)}/board`, (b) => cb(b ? Object.values(b) : []), null);
export const watchNodes = (actor: string, cb: (n: Record<string, number>) => void) => watch(`${base(actor)}/nodes`, cb, {});
export const watchMood = (actor: string, cb: (m: Record<string, { r: number; at: number }>) => void) => watch(`${base(actor)}/mood`, cb, {});
export const watchTaps = (actor: string, mid: string, cb: (t: Record<string, Tap>) => void) => watch(`${base(actor)}/taps/${mid}`, cb, {});

// ---------- Agent (sous son identifiant anonyme) ----------

export const watchMyAgent = (actor: string, uid: string, cb: (a: Agent | null) => void) => watch<Agent | null>(`${base(actor)}/agents/${uid}`, cb, null);
export const watchBanned = (actor: string, uid: string, cb: (b: boolean) => void) => watch<boolean | null>(`${base(actor)}/banned/${uid}`, (v) => cb(!!v), null);
export const watchMyAnswer = (actor: string, mid: string, uid: string, cb: (a: Answer | null) => void) => watch<Answer | null>(`${base(actor)}/answers/${mid}/${uid}`, cb, null);
export const watchMyGuess = (actor: string, mid: string, uid: string, cb: (g: Guess | null) => void) => watch<Guess | null>(`${base(actor)}/guesses/${mid}/${uid}`, cb, null);
export const watchMyFeedback = (actor: string, mid: string, uid: string, cb: (f: string | null) => void) => watch<string | null>(`${base(actor)}/feedback/${mid}/${uid}`, cb, null);
export const watchMyPts = (actor: string, uid: string, cb: (p: Record<string, number>) => void) => watch(`${base(actor)}/pts/${uid}`, cb, {});

export function saveAgent(actor: string, uid: string, name: string, num: number) {
  return set(ref(db, `${base(actor)}/agents/${uid}`), { name, num, at: serverTimestamp() });
}

/** « Je suis là » : le nœud reste allumé tant que la page est ouverte. */
export async function ping(actor: string, uid: string) {
  const r = ref(db, `${base(actor)}/nodes/${uid}`);
  await set(r, serverTimestamp());
  await onDisconnect(r).remove();
}

export const unping = (actor: string, uid: string) => remove(ref(db, `${base(actor)}/nodes/${uid}`));

export const react = (actor: string, uid: string, r: number) => set(ref(db, `${base(actor)}/mood/${uid}`), { r, at: serverTimestamp() });

export const answer = (actor: string, mid: string, uid: string, c: number) => set(ref(db, `${base(actor)}/answers/${mid}/${uid}`), { c, at: serverTimestamp() });

export const sendTaps = (actor: string, mid: string, uid: string, n: number) => set(ref(db, `${base(actor)}/taps/${mid}/${uid}`), { n, at: serverTimestamp() });

export function sendGuess(actor: string, mid: string, uid: string, prev: Guess | null, g: string) {
  return set(ref(db, `${base(actor)}/guesses/${mid}/${uid}`), { g, h: (prev?.h ?? "") + g, n: (prev?.n ?? 0) + 1, at: serverTimestamp() });
}

/** « Me retirer » : efface tout ce que l'agent a écrit sous ce membre. */
export async function forgetMe(actor: string, uid: string, mid: string | null) {
  const b = base(actor);
  const paths = [`agents/${uid}`, `nodes/${uid}`, `mood/${uid}`, `pts/${uid}`];
  if (mid) paths.push(`answers/${mid}/${uid}`, `taps/${mid}/${uid}`, `guesses/${mid}/${uid}`, `feedback/${mid}/${uid}`);
  await Promise.all(paths.map((p) => onDisconnect(ref(db, `${b}/${p}`)).cancel().catch(() => {})));
  // Une écriture par chemin : les règles n'accordent l'effacement que nœud par nœud.
  // Pendant un quiz ou un casse-code, la réponse en cours ne s'efface pas (sinon on
  // pourrait rejouer) : elle part au lancement de la mission suivante.
  const done = await Promise.allSettled(paths.map((p) => remove(ref(db, `${b}/${p}`))));
  if (done.slice(0, 4).some((d) => d.status === "rejected")) throw new Error("effacement incomplet");
  return done.some((d) => d.status === "rejected") ? "kept-live" : "all";
}

// ---------- Membre (dock) ----------

export interface ConsoleAll {
  mission?: Mission;
  display?: Partial<Display>;
  secret?: { mid: string; correct?: number; code?: string };
  results?: Results;
  board?: BoardRow[];
  pts?: Record<string, Record<string, number>>;
  agents?: Record<string, Agent>;
  banned?: Record<string, boolean>;
  nodes?: Record<string, number>;
  mood?: Record<string, { r: number; at: number }>;
  answers?: Record<string, Record<string, Answer>>;
  taps?: Record<string, Record<string, Tap>>;
  guesses?: Record<string, Record<string, Guess>>;
  feedback?: Record<string, Record<string, string>>;
}

export const watchAll = (actor: string, cb: (all: ConsoleAll) => void) => watch<ConsoleAll>(base(actor), cb, {});

export const saveDisplay = (actor: string, patch: Partial<Display>) => update(ref(db, `${base(actor)}/display`), patch);

/** Lance une mission : efface les réponses de la précédente. */
export function launch(actor: string, mission: Omit<Mission, "startedAt" | "state">, secret: { correct?: number; code?: string }) {
  const m: Record<string, unknown> = { ...mission, state: "live", startedAt: serverTimestamp() };
  const s: Record<string, unknown> = { mid: mission.id, ...secret };
  return update(ref(db, base(actor)), {
    mission: m,
    secret: s,
    results: { mid: mission.id, total: 0 },
    answers: null,
    taps: null,
    guesses: null,
    feedback: null,
  });
}

export const patchMission = (actor: string, patch: Partial<Mission>) => update(ref(db, `${base(actor)}/mission`), patch);
export const clearMission = (actor: string) =>
  update(ref(db, base(actor)), { mission: null, secret: null, results: null, answers: null, taps: null, guesses: null, feedback: null });
export const writeResults = (actor: string, r: Results) => set(ref(db, `${base(actor)}/results`), r);
export const writeBoard = (actor: string, b: BoardRow[]) => set(ref(db, `${base(actor)}/board`), b.length ? b : null);
export const writePts = (actor: string, mid: string, per: Record<string, number>) =>
  update(ref(db, `${base(actor)}/pts`), Object.fromEntries(Object.entries(per).map(([uid, p]) => [`${uid}/${mid}`, p])));
export const writeFeedback = (actor: string, mid: string, uid: string, f: string) => set(ref(db, `${base(actor)}/feedback/${mid}/${uid}`), f);
export const resetBoard = (actor: string) => update(ref(db, base(actor)), { pts: null, board: null });
export const setBanned = (actor: string, uid: string, on: boolean) =>
  on ? update(ref(db, base(actor)), { [`banned/${uid}`]: true, [`agents/${uid}`]: null, [`pts/${uid}`]: null }) : remove(ref(db, `${base(actor)}/banned/${uid}`));
