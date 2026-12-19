import { onValue, push, ref, remove, serverTimestamp, set, update, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";
import { normalizeElement, parsePublicElement, type LivingElement, type PublicElement, type Reaction } from "./elements";

// Éléments vivants d'un membre :
//   relog/protocols/{membre}/elements/{id} = { name, x, y, scale, states } (privé)
//   relog/elements/{membre}/{id} = ceux qui sont à l'écran, lus par l'overlay (public)

const mine = (actor: string, id = "") => `relog/protocols/${actor}/elements${id && `/${id}`}`;
const live = (actor: string, id = "") => `relog/elements/${actor}${id && `/${id}`}`;
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export function watchElements(actor: string, cb: (e: Record<string, LivingElement>) => void): Unsubscribe {
  return onValue(
    ref(db, mine(actor)),
    (snap) => cb(Object.fromEntries(Object.entries((snap.val() ?? {}) as Record<string, unknown>).map(([id, e]) => [id, normalizeElement(id, e)]))),
    () => cb({}),
  );
}
export const saveElement = (actor: string, e: LivingElement) => set(ref(db, mine(actor, e.id)), plain({ name: e.name, x: e.x, y: e.y, scale: e.scale, states: e.states }));
export const deleteElement = (actor: string, id: string) => remove(ref(db, mine(actor, id)));
export const newElementId = (actor: string) => push(ref(db, mine(actor))).key!;

/** Éléments à l'écran. */
export function watchLive(actor: string, cb: (e: Record<string, PublicElement>) => void): Unsubscribe {
  return onValue(
    ref(db, live(actor)),
    (snap) => {
      const out: Record<string, PublicElement> = {};
      for (const [id, raw] of Object.entries((snap.val() ?? {}) as Record<string, unknown>)) {
        const e = parsePublicElement(raw);
        if (e) out[id] = e;
      }
      cb(out);
    },
    () => cb({}),
  );
}
/** Avec `ts` : mise à jour d'un élément déjà là (la réaction en cours est gardée) ; sans : il arrive maintenant. */
export function publishElement(actor: string, id: string, p: Omit<PublicElement, "ts" | "reaction">, ts?: number): Promise<void> {
  const r = ref(db, live(actor, id));
  return ts === undefined ? set(r, { ...plain(p), ts: serverTimestamp() }) : update(r, { ...plain(p), ts });
}
/** null : remise au repos (la réaction est effacée, les repos repartent maintenant). */
export function publishReaction(actor: string, id: string, r: Omit<Reaction, "ts"> | null): Promise<void> {
  return r ? set(ref(db, `${live(actor, id)}/reaction`), { ...plain(r), ts: serverTimestamp() }) : update(ref(db, live(actor, id)), { reaction: null, ts: serverTimestamp() });
}
export const unpublishElement = (actor: string, id: string) => remove(ref(db, live(actor, id)));
