import { ref, onValue, update, remove, get, set, runTransaction, increment, serverTimestamp, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";
import { serverNow } from "../relog/serverTime";
import { DEFAULT_SETTINGS, type Kind, type Live, type Notice, type Proposal, type Rule, type Settings, type Stats } from "./model";

// Accès Firebase des Directives. Voir model.ts pour l'arborescence.

const base = (actor: string) => `relog/directives/${actor}`;

function watch<T>(path: string, cb: (v: T) => void, fallback: T): Unsubscribe {
  return onValue(
    ref(db, path),
    (s) => cb((s.val() as T) ?? fallback),
    () => cb(fallback),
  );
}

// ---------- Lecture publique (overlay) ----------

export const watchLive = (a: string, cb: (l: Live | null) => void) => watch<Live | null>(`${base(a)}/live`, cb, null);
export const watchRules = (a: string, cb: (r: Record<string, Rule>) => void) => watch<Record<string, Rule>>(`${base(a)}/rules`, cb, {});
export const watchStats = (a: string, cb: (s: Stats) => void) =>
  watch<Partial<Stats> | null>(`${base(a)}/stats`, (s) => cb({ n: 0, won: 0, lost: 0, ...(s ?? {}) }), null);
export const watchNotice = (a: string, cb: (n: Notice | null) => void) => watch<Notice | null>(`${base(a)}/notice`, cb, null);

// ---------- Membre ----------

export const watchSettings = (a: string, cb: (s: Settings) => void) =>
  watch<Partial<Settings> | null>(`${base(a)}/settings`, (s) => cb({ ...DEFAULT_SETTINGS, ...(s ?? {}) }), null);
export const saveSettings = (a: string, patch: Record<string, string | number | boolean | null>) => update(ref(db, `${base(a)}/settings`), patch);

export const watchInbox = (a: string, cb: (i: Record<string, Proposal>) => void) => watch<Record<string, Proposal>>(`${base(a)}/inbox`, cb, {});
/** `id` = identifiant Twitch du message : deux fenêtres ouvertes n'enregistrent qu'une proposition. */
export const addProposal = (a: string, id: string, p: Omit<Proposal, "at">) => set(ref(db, `${base(a)}/inbox/${id}`), { ...p, at: serverTimestamp() });
export const dropProposal = (a: string, id: string) => remove(ref(db, `${base(a)}/inbox/${id}`));

export interface DefiInput {
  text: string;
  by?: string;
  minutes: number;
  reward?: string;
  fail?: string;
  onZero: "won" | "lost";
}

/** Lance un défi. Refuse s'il y en a déjà un en cours. */
export async function startDefi(a: string, id: string, d: DefiInput) {
  const n = (Number((await get(ref(db, `${base(a)}/stats/n`))).val()) || 0) + 1;
  const startedAt = Math.round(serverNow());
  const live: Live = { id, n, text: d.text, startedAt, onZero: d.onZero, state: "live" };
  if (d.by) live.by = d.by;
  if (d.reward) live.reward = d.reward;
  if (d.fail) live.fail = d.fail;
  if (d.minutes > 0) live.endsAt = startedAt + d.minutes * 60000;
  const r = await runTransaction(ref(db, `${base(a)}/live`), (cur: Live | null) => (cur?.state === "live" ? undefined : live));
  if (!r.committed) throw new Error("un défi est déjà en cours");
  await update(ref(db, base(a)), { [`inbox/${id}`]: null, "stats/n": n });
}

/** Termine le défi `id`. Sans effet s'il est déjà terminé (clic et chrono en même temps). */
export async function endDefi(a: string, id: string, state: "won" | "lost") {
  const r = await runTransaction(ref(db, `${base(a)}/live`), (cur: Live | null) => {
    if (cur === null) return null;
    if (cur.id !== id || cur.state !== "live") return undefined;
    return { ...cur, state, endedAt: Math.round(serverNow()) };
  });
  if (r.committed && r.snapshot.exists()) await update(ref(db, `${base(a)}/stats`), { [state]: increment(1) });
}

/** Annule le défi : ni réussi ni échoué. Son numéro resservira. */
export const cancelDefi = (a: string, n: number) => update(ref(db, base(a)), { live: null, "stats/n": Math.max(0, n - 1) });

export const addMinutes = (a: string, endsAt: number, min: number) => update(ref(db, `${base(a)}/live`), { endsAt: endsAt + min * 60000 });

export function addRule(a: string, id: string, r: { text: string; by?: string; minutes: number }) {
  const at = Math.round(serverNow());
  const rule: Rule = { text: r.text, at };
  if (r.by) rule.by = r.by;
  if (r.minutes > 0) rule.endsAt = at + r.minutes * 60000;
  return update(ref(db, base(a)), { [`rules/${id}`]: rule, [`inbox/${id}`]: null });
}
export const dropRule = (a: string, id: string) => remove(ref(db, `${base(a)}/rules/${id}`));

/** Refuse et l'annonce sur l'overlay. */
export const refusePublicly = (a: string, id: string, p: { kind: Kind; text: string; by: string }) =>
  update(ref(db, base(a)), { [`inbox/${id}`]: null, notice: { kind: p.kind, text: p.text, by: p.by, at: serverTimestamp() } });
