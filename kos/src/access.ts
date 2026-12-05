import { ref, onValue, set, remove, type Unsubscribe } from "firebase/database";
import { db } from "./firebase";

// Accès des membres aux modules (PokeMMO…) et aux outils du K-OS.
// registry/access = {
//   group:   { modules: { pokemmo: false }, tools: { knet: false } },   // réglage de tout le groupe
//   members: { Reindal: { tools: { knet: true } } }                     // exception pour un membre
// }
// Absent = autorisé. L'exception d'un membre l'emporte sur le réglage du groupe.
// Le propriétaire a toujours tout.

export type AccessKind = "modules" | "tools";

export interface AccessMap {
  group?: Partial<Record<AccessKind, Record<string, boolean>>>;
  members?: Record<string, Partial<Record<AccessKind, Record<string, boolean>>>>;
  /** Membre du propriétaire, publié pour que son overlay (sans connexion) ignore les verrous. */
  owner?: string;
}

/** Outils que le propriétaire peut ouvrir ou fermer. `page` = nom du fichier HTML. */
export const TOOLS: { id: string; label: string; icon: string; pages: string[] }[] = [
  { id: "gif", label: "GIF", icon: "💬", pages: ["relog"] },
  { id: "room", label: "Salons", icon: "🎨", pages: ["room"] },
  { id: "watch", label: "Watch-party", icon: "📺", pages: ["watch"] },
  { id: "knet", label: "K-NET", icon: "📡", pages: ["knet"] },
  { id: "bureau", label: "Bureau", icon: "🖥", pages: ["bureau"] },
  { id: "protocoles", label: "Protocoles", icon: "⚙", pages: ["protocoles"] },
  { id: "console", label: "Console agent", icon: "🛰", pages: ["console"] },
  { id: "directives", label: "Directives", icon: "📜", pages: ["directives"] },
  { id: "terminal", label: "Terminal", icon: "💻", pages: ["kashiro-terminal"] },
  { id: "disposition", label: "Disposition", icon: "🧭", pages: ["disposition"] },
];

export function toolOfPage(page: string) {
  return TOOLS.find((t) => t.pages.includes(page));
}

export function watchAccess(cb: (a: AccessMap) => void): Unsubscribe {
  return onValue(ref(db, "registry/access"), (s) => cb((s.val() as AccessMap) ?? {}));
}

/** Réglage du groupe (true par défaut). */
export function groupAllows(a: AccessMap, kind: AccessKind, id: string) {
  return a.group?.[kind]?.[id] !== false;
}

/** Exception du membre : true, false, ou undefined (suit le groupe). */
export function memberOverride(a: AccessMap, actor: string, kind: AccessKind, id: string): boolean | undefined {
  return a.members?.[actor]?.[kind]?.[id];
}

export function allowed(a: AccessMap, actor: string | null, kind: AccessKind, id: string, isOwner = false) {
  if (isOwner) return true;
  if (!actor) return false;
  const o = memberOverride(a, actor, kind, id);
  return o === undefined ? groupAllows(a, kind, id) : o;
}

export function setGroupAccess(kind: AccessKind, id: string, on: boolean) {
  // On n'enregistre que les refus : « absent » veut dire autorisé.
  return on ? remove(ref(db, `registry/access/group/${kind}/${id}`)) : set(ref(db, `registry/access/group/${kind}/${id}`), false);
}

export function publishOwnerActor(actor: string) {
  return set(ref(db, "registry/access/owner"), actor);
}

export function setMemberAccess(actor: string, kind: AccessKind, id: string, value: boolean | undefined) {
  const r = ref(db, `registry/access/members/${actor}/${kind}/${id}`);
  return value === undefined ? remove(r) : set(r, value);
}
