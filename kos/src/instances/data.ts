import { ref, onValue, onChildAdded, onChildRemoved, set, update, remove, serverTimestamp, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";
import { cleanSettings, type Act, type Claim, type InstSettings, type OpenInst, type QueueEntry, type Used } from "./model";

// Accès Firebase des Instances viewer. Arborescence décrite dans model.ts.

export const base = (actor: string) => `relog/instances/${actor}`;

export interface GifResult {
  url: string;
  preview: string;
  title: string;
}

function watch<T>(path: string, cb: (v: T) => void, fallback: T): Unsubscribe {
  return onValue(
    ref(db, path),
    (s) => cb((s.val() as T) ?? fallback),
    () => cb(fallback),
  );
}

const list = <T>(v: T[] | Record<string, T> | null | undefined): T[] => (v ? Object.values(v).filter(Boolean) : []);

// ---------- Lecture publique (overlay, viewer) ----------

export const watchSettings = (actor: string, cb: (s: InstSettings) => void) =>
  watch<Partial<InstSettings> | null>(`${base(actor)}/settings`, (s) => cb(cleanSettings(s)), null);
export const watchOpen = (actor: string, cb: (o: Record<string, OpenInst>) => void) => watch(`${base(actor)}/open`, cb, {});
export const watchQueue = (actor: string, cb: (q: Record<string, QueueEntry>) => void) => watch(`${base(actor)}/queue`, cb, {});
export const watchGuard = (actor: string, cb: (at: number) => void) => watch(`${base(actor)}/guard`, cb, 0);
export const watchKill = (actor: string, cb: (at: number) => void) => watch<{ at?: number } | null>(`${base(actor)}/kill`, (k) => cb(k?.at ?? 0), null);

/** Nouvelles actions des viewers, à partir de maintenant (`since` = heure serveur). */
export function watchNewActs(actor: string, since: number, cb: (uid: string, a: Act) => void): Unsubscribe {
  // Un écouteur par viewer ; retiré quand ses actions sont effacées (fin d'instance),
  // sinon un viewer qui revient serait écouté deux fois (projectiles en double).
  const subs = new Map<string, Unsubscribe>();
  const actsRef = ref(db, `${base(actor)}/acts`);
  const offAdd = onChildAdded(actsRef, (userSnap) => {
    const uid = userSnap.key!;
    subs.get(uid)?.();
    subs.set(
      uid,
      onChildAdded(ref(db, `${base(actor)}/acts/${uid}`), (s) => {
        const a = s.val() as Act | null;
        if (a && a.at >= since) cb(uid, a);
      }),
    );
  });
  const offRemove = onChildRemoved(actsRef, (userSnap) => {
    subs.get(userSnap.key!)?.();
    subs.delete(userSnap.key!);
  });
  return () => {
    offAdd();
    offRemove();
    subs.forEach((o) => o());
    subs.clear();
  };
}

// ---------- Viewer (sous son identifiant anonyme) ----------

export interface Mine {
  claim: Claim | null;
  open: OpenInst | null;
  queuePos: number;
  used: Used;
  results: GifResult[] | null;
  searchN: number;
  banned: boolean;
}

export function watchMine(actor: string, uid: string, cb: (m: Mine) => void): Unsubscribe {
  const m: Mine = { claim: null, open: null, queuePos: 0, used: {}, results: null, searchN: 0, banned: false };
  const emit = () => cb({ ...m });
  const b = base(actor);
  const offs = [
    watch<Claim | null>(`${b}/claims/${uid}`, (c) => ((m.claim = c), emit()), null),
    watch<OpenInst | null>(`${b}/open/${uid}`, (o) => ((m.open = o), emit()), null),
    watch<Record<string, QueueEntry>>(`${b}/queue`, (q) => {
      const order = Object.entries(q).sort((x, y) => x[1].at - y[1].at).map(([k]) => k);
      m.queuePos = order.indexOf(uid) + 1;
      emit();
    }, {}),
    watch<Used>(`${b}/used/${uid}`, (u) => ((m.used = u), emit()), {}),
    watch<GifResult[] | Record<string, GifResult> | null>(`${b}/results/${uid}`, (r) => ((m.results = r ? list(r) : null), emit()), null),
    watch<{ n?: number } | null>(`${b}/search/${uid}`, (s) => ((m.searchN = s?.n ?? 0), emit()), null),
    watch<boolean | null>(`${b}/banned/${uid}`, (v) => ((m.banned = !!v), emit()), null),
  ];
  return () => offs.forEach((o) => o());
}

export const claim = (actor: string, uid: string, code: string) => set(ref(db, `${base(actor)}/claims/${uid}`), { code, at: serverTimestamp() });
export const leave = (actor: string, uid: string) =>
  Promise.all([remove(ref(db, `${base(actor)}/claims/${uid}`)), set(ref(db, `${base(actor)}/leave/${uid}`), serverTimestamp())]).then(() => {});

// Chaque action a pour clé son compteur (t3, g1, c1) et part avec lui dans la
// même écriture : les règles n'acceptent qu'une action par type et par écriture.

/** Projectile : l'action, used/throws et used/last partent ensemble. */
export function sendThrow(actor: string, uid: string, item: string, used: Used, x?: number, y?: number) {
  const n = (used.throws ?? 0) + 1;
  const a: Record<string, unknown> = { k: "throw", item, at: serverTimestamp() };
  if (x !== undefined && y !== undefined) Object.assign(a, { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) });
  return update(ref(db, base(actor)), { [`acts/${uid}/t${n}`]: a, [`used/${uid}/throws`]: n, [`used/${uid}/last`]: serverTimestamp() });
}

export function sendGif(actor: string, uid: string, index: number, used: Used) {
  const n = (used.gif ?? 0) + 1;
  return update(ref(db, base(actor)), { [`acts/${uid}/g${n}`]: { k: "gif", item: String(index), at: serverTimestamp() }, [`used/${uid}/gif`]: n });
}

export function sendClip(actor: string, uid: string, clipId: string, used: Used) {
  const n = (used.clip ?? 0) + 1;
  return update(ref(db, base(actor)), {
    [`acts/${uid}/c${n}`]: { k: "clip", item: clipId, at: serverTimestamp() },
    [`used/${uid}/clip`]: n,
    // Le fichier du clip n'est lisible que 30 s après ce signal (les règles le vérifient).
    [`playing/${clipId}`]: serverTimestamp(),
  });
}

export const askSearch = (actor: string, uid: string, q: string, n: number) => set(ref(db, `${base(actor)}/search/${uid}`), { q, n: n + 1, at: serverTimestamp() });

// ---------- Membre (gardien et dock) ----------

export interface InstAll {
  settings?: Partial<InstSettings>;
  guard?: number;
  kill?: { at: number };
  claims?: Record<string, Claim>;
  open?: Record<string, OpenInst>;
  queue?: Record<string, QueueEntry>;
  used?: Record<string, Used>;
  search?: Record<string, { q: string; n: number; at: number }>;
  leave?: Record<string, number>;
  banned?: Record<string, boolean>;
  bannedLogins?: Record<string, boolean>;
}

/** Tout sauf la bibliothèque de clips (lourde) et les actions. */
export function watchAllInst(actor: string, cb: (all: InstAll) => void): Unsubscribe {
  const all: InstAll = {};
  const keys = ["settings", "guard", "kill", "claims", "open", "queue", "used", "search", "leave", "banned", "bannedLogins"] as const;
  const offs = keys.map((k) => watch(`${base(actor)}/${k}`, (v) => ((all[k] = v as never), cb({ ...all })), null));
  return () => offs.forEach((o) => o());
}

export const saveSettings = (actor: string, patch: Partial<InstSettings>) => update(ref(db, `${base(actor)}/settings`), patch);

export const openInst = (actor: string, uid: string, inst: OpenInst) =>
  update(ref(db, base(actor)), { [`open/${uid}`]: inst, [`claims/${uid}`]: null, [`queue/${uid}`]: null });

export const extendInst = (actor: string, uid: string, until: number) => set(ref(db, `${base(actor)}/open/${uid}/until`), until);

export const enqueue = (actor: string, uid: string, e: QueueEntry) => update(ref(db, base(actor)), { [`queue/${uid}`]: e, [`claims/${uid}`]: null });

export const closeInst = (actor: string, uid: string) =>
  update(ref(db, base(actor)), Object.fromEntries(["open", "queue", "used", "acts", "search", "results", "leave", "claims"].map((k) => [`${k}/${uid}`, null])));

export const writeResults = (actor: string, uid: string, r: GifResult[]) => set(ref(db, `${base(actor)}/results/${uid}`), r.length ? r : null);
export const clearClaim = (actor: string, uid: string) => remove(ref(db, `${base(actor)}/claims/${uid}`));

export const heartbeat = (actor: string) => set(ref(db, `${base(actor)}/guard`), serverTimestamp());

/** « Tout couper » : outil éteint, tout fermé, l'overlay vide l'écran. */
export const killAll = (actor: string) =>
  update(ref(db, base(actor)), {
    "settings/on": false,
    kill: { at: serverTimestamp() },
    open: null,
    queue: null,
    used: null,
    acts: null,
    playing: null,
    search: null,
    results: null,
    leave: null,
  });

export function setBan(actor: string, uid: string | null, login: string | null, on: boolean) {
  const u: Record<string, unknown> = {};
  if (uid) u[`banned/${uid}`] = on ? true : null;
  if (login) u[`bannedLogins/${login.toLowerCase()}`] = on ? true : null;
  return update(ref(db, base(actor)), u);
}
