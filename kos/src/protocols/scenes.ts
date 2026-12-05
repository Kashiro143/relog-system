import { ref, onValue, set, update, remove, push, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";
import { normalizeScene, type Scene, type VarDef } from "./recipe";

// Bibliothèque de scènes et variables d'un membre (privées) :
//   relog/protocols/{membre}/scenes/{id} = { name, timeline, loop? }
//   relog/protocols/{membre}/vars/{nom}  = { initial, value, persist }

const base = (actor: string) => `relog/protocols/${actor}`;
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export function watchScenes(actor: string, cb: (s: Record<string, Scene>) => void): Unsubscribe {
  return onValue(
    ref(db, `${base(actor)}/scenes`),
    (snap) => {
      const raw = (snap.val() ?? {}) as Record<string, unknown>;
      const out: Record<string, Scene> = {};
      for (const [id, s] of Object.entries(raw)) out[id] = normalizeScene(id, s);
      cb(out);
    },
    () => cb({}),
  );
}

export const saveScene = (actor: string, s: Scene) => set(ref(db, `${base(actor)}/scenes/${s.id}`), plain({ name: s.name, timeline: s.timeline, ...(s.loop ? { loop: true } : {}) }));
export const deleteScene = (actor: string, id: string) => remove(ref(db, `${base(actor)}/scenes/${id}`));
export const newSceneId = (actor: string) => push(ref(db, `${base(actor)}/scenes`)).key!;

function cleanVar(raw: unknown): VarDef {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const val = (v: unknown) => (typeof v === "number" || typeof v === "string" ? v : 0);
  return { initial: val(r.initial), value: val(r.value ?? r.initial), persist: r.persist === true };
}

export function watchVars(actor: string, cb: (v: Record<string, VarDef>) => void): Unsubscribe {
  return onValue(
    ref(db, `${base(actor)}/vars`),
    (snap) => {
      const raw = (snap.val() ?? {}) as Record<string, unknown>;
      const out: Record<string, VarDef> = {};
      for (const [k, v] of Object.entries(raw)) out[k] = cleanVar(v);
      cb(out);
    },
    () => cb({}),
  );
}

export const saveVar = (actor: string, name: string, v: VarDef) => set(ref(db, `${base(actor)}/vars/${name}`), v);
export const deleteVar = (actor: string, name: string) => remove(ref(db, `${base(actor)}/vars/${name}`));

/** Change la valeur ; crée la variable (non gardée, départ 0) si elle n'existe pas. */
export function setVarValue(actor: string, name: string, value: number | string, exists: boolean) {
  if (exists) return update(ref(db, `${base(actor)}/vars/${name}`), { value });
  return set(ref(db, `${base(actor)}/vars/${name}`), { initial: 0, value, persist: false });
}
