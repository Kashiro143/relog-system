import { ref, onValue, set, type Unsubscribe } from "firebase/database";
import { db } from "./firebase";
import type { Member } from "./auth";
import { allowed, publishOwnerActor, watchAccess, type AccessMap } from "./access";
import { seedChoice, toolState, type ToolChoice, type ToolId, type ToolState } from "./tools";

// Outils allumés par chaque membre : relog/prefs/{membre}/tools/{outil} = true/false.
// Lisible par tous (l'overlay OBS n'est pas connecté), modifiable par le membre seul.
// Le verrou du propriétaire (registry/access) l'emporte toujours.

export interface MyTools {
  state(id: ToolId): ToolState;
  /** state === "on" */
  active(id: ToolId): boolean;
}

const toolsRef = (actorId: string) => ref(db, `relog/prefs/${actorId}/tools`);

function combine(actorId: string | null, isOwner: boolean, choice: ToolChoice, access: AccessMap): MyTools {
  const state = (id: ToolId) => toolState(choice, id, allowed(access, actorId, "tools", id, isOwner), isOwner);
  return { state, active: (id) => state(id) === "on" };
}

/** Suit les outils de la personne connectée ; écrit son choix de départ s'il n'existe pas encore. */
export function watchMyTools(member: Member, cb: (t: MyTools) => void): () => void {
  const me = member.actorId;
  if (!me) {
    // Propriétaire pas encore relié à un membre : tout reste disponible.
    cb({ state: () => "on", active: () => true });
    return () => {};
  }
  let choice: ToolChoice | undefined;
  let access: AccessMap | undefined;
  let seeded = false;
  const emit = () => {
    if (choice === undefined || access === undefined) return;
    cb(combine(me, member.isOwner, choice, access));
  };
  const offChoice: Unsubscribe = onValue(toolsRef(me), (snap) => {
    const v = snap.val() as ToolChoice;
    // Valeur notée AVANT d'écrire la graine : l'écriture rappelle ce même écouteur
    // tout de suite (imbriqué), et sa valeur ne doit pas être écrasée ensuite.
    choice = v ?? null;
    emit();
    if (!v && !seeded) {
      seeded = true;
      // Première fois : propriétaire = tout allumé, membre = GIF + Salons.
      void set(toolsRef(me), seedChoice(member.isOwner));
    }
  });
  const offAccess = watchAccess((a) => {
    access = a;
    if (member.isOwner && a.owner !== me) void publishOwnerActor(me);
    emit();
  });
  return () => {
    offChoice();
    offAccess();
  };
}

export function setTool(actorId: string, id: ToolId, on: boolean): Promise<void> {
  return set(ref(db, `relog/prefs/${actorId}/tools/${id}`), on);
}

/** Pour l'overlay et le Bureau dans OBS (sans connexion) : outils actifs d'un membre. */
export function watchActorTools(actorId: string, cb: (active: (id: ToolId) => boolean) => void): () => void {
  let choice: ToolChoice | undefined;
  let access: AccessMap | undefined;
  const emit = () => {
    if (choice === undefined || access === undefined) return;
    const t = combine(actorId, access.owner === actorId, choice, access);
    cb(t.active);
  };
  const offChoice = onValue(toolsRef(actorId), (snap) => {
    choice = (snap.val() as ToolChoice) ?? null;
    emit();
  });
  const offAccess = watchAccess((a) => {
    access = a;
    emit();
  });
  return () => {
    offChoice();
    offAccess();
  };
}

