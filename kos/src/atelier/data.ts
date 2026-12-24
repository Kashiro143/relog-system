import { get, onValue, ref, serverTimestamp, set, update } from "firebase/database";
import { db } from "../firebase";
import { serverNow } from "../relog/serverTime";
import { normalizeDrafts, normalizePending, normalizePool, normalizeSettings, normalizeStatus, type AtelierSettings, type Draft, type Pending, type Pool, type Status, type ViewerAd } from "./model";

// Accès à l'Atelier, en vrai (Firebase) ou en démo (localStorage, deux onglets
// se répondent). Tout ce qui est lu passe par les normalize… du modèle.

export interface Mine {
  draft: Draft | null;
  status: Status | null;
  banned: boolean;
}
export interface Bans {
  banned: Record<string, boolean>;
  bannedLogins: Record<string, boolean>;
}

export interface AtelierStore {
  watchSettings(cb: (s: AtelierSettings) => void): () => void;
  watchPool(cb: (p: Pool) => void): () => void;
  // Viewer
  /** Appelé seulement quand tout est lu : la page ne montre jamais une étape fausse. */
  watchMine(uid: string, cb: (m: Mine) => void): () => void;
  /** L'heure est celle du serveur. */
  saveDraft(uid: string, code: string, ad: ViewerAd): Promise<void>;
  // Kashiro
  watchPending(cb: (p: Record<string, Pending>) => void): () => void;
  watchPlay(cb: (p: Record<string, number>) => void): () => void;
  readDrafts(): Promise<Record<string, Draft>>;
  /** Viewers bloqués : la liste des Instances. */
  readBans(): Promise<Bans>;
  /** Tout d'un seul coup : chemins relatifs, null supprime. */
  patch(p: Record<string, unknown>): Promise<void>;
}

const numbers = (raw: unknown): Record<string, number> => Object.fromEntries(Object.entries((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === "number"));

/** Réunit les trois lectures du viewer. */
function gather(cb: (m: Mine) => void) {
  const m: Partial<Mine> = {};
  return (part: Partial<Mine>) => {
    Object.assign(m, part);
    if ("draft" in m && "status" in m && "banned" in m) cb({ ...(m as Mine) });
  };
}

export function firebaseAtelier(actor: string): AtelierStore {
  const base = `relog/atelier/${actor}`;
  const inst = `relog/instances/${actor}`;
  const at = (path: string) => ref(db, path);
  const watch = <T>(path: string, read: (raw: unknown) => T, cb: (v: T) => void) =>
    onValue(at(path), (s) => cb(read(s.val())), (e) => console.warn("atelier", path, e.message));
  return {
    watchSettings: (cb) => watch(`${base}/settings`, normalizeSettings, cb),
    watchPool: (cb) => watch(`${base}/pool`, normalizePool, cb),
    watchMine(uid, cb) {
      const got = gather(cb);
      const offs = [
        watch(`${base}/drafts/${uid}`, (r) => normalizeDrafts({ [uid]: r })[uid] ?? null, (draft) => got({ draft })),
        watch(`${base}/status/${uid}`, normalizeStatus, (status) => got({ status })),
        watch(`${inst}/banned/${uid}`, (r) => r === true, (banned) => got({ banned })),
      ];
      return () => offs.forEach((o) => o());
    },
    saveDraft: (uid, code, ad) => set(at(`${base}/drafts/${uid}`), { code, at: serverTimestamp(), ad }),
    watchPending: (cb) => watch(`${base}/pending`, normalizePending, cb),
    watchPlay: (cb) => watch(`${base}/play`, numbers, cb),
    readDrafts: async () => normalizeDrafts((await get(at(`${base}/drafts`))).val()),
    async readBans() {
      const [banned, bannedLogins] = await Promise.all([get(at(`${inst}/banned`)), get(at(`${inst}/bannedLogins`))]);
      return { banned: banned.val() ?? {}, bannedLogins: bannedLogins.val() ?? {} };
    },
    patch: (p) => update(at(base), p),
  };
}

const DEMO_KEY = "kos.atelier.demo";

export function demoAtelier(): AtelierStore {
  type Raw = Record<string, any>;
  const listeners = new Set<() => void>();
  const read = (): Raw => {
    try {
      return JSON.parse(localStorage.getItem(DEMO_KEY) ?? "{}") ?? {};
    } catch {
      return {};
    }
  };
  addEventListener("storage", (e) => e.key === DEMO_KEY && listeners.forEach((l) => l()));
  const watch = (cb: (r: Raw) => void) => {
    const l = () => cb(read());
    listeners.add(l);
    l();
    return () => void listeners.delete(l);
  };
  // Même forme d'écriture que Firebase : chemins à « / », null supprime.
  const patch = async (p: Record<string, unknown>) => {
    const r = read();
    for (const [path, v] of Object.entries(p)) {
      const keys = path.split("/");
      const last = keys.pop()!;
      let o = r;
      for (const k of keys) o = o[k] ??= {};
      if (v === null) delete o[last];
      else o[last] = v;
    }
    localStorage.setItem(DEMO_KEY, JSON.stringify(r));
    listeners.forEach((l) => l());
  };
  return {
    watchSettings: (cb) => watch((r) => cb(normalizeSettings(r.settings))),
    watchPool: (cb) => watch((r) => cb(normalizePool(r.pool))),
    watchMine: (uid, cb) => watch((r) => cb({ draft: normalizeDrafts(r.drafts)[uid] ?? null, status: normalizeStatus(r.status?.[uid]), banned: r.banned?.[uid] === true })),
    async saveDraft(uid, code, ad) {
      const r = read();
      if (!r.settings?.on || r.banned?.[uid] || r.status?.[uid]?.state === "pending") throw new Error("refusé");
      await patch({ [`drafts/${uid}`]: { code, at: serverNow(), ad } });
    },
    watchPending: (cb) => watch((r) => cb(normalizePending(r.pending))),
    watchPlay: (cb) => watch((r) => cb(numbers(r.play))),
    readDrafts: async () => normalizeDrafts(read().drafts),
    readBans: async () => ({ banned: read().banned ?? {}, bannedLogins: read().bannedLogins ?? {} }),
    patch,
  };
}
