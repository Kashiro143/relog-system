import { withMove, type LivingElement } from "./elements.ts";
import { cookieTtsProtocol, type Trigger } from "./model.ts";
import { MOVES, moveStateId, type MoveId } from "./moves.ts";
import { newBlock, type Block, type Scene } from "./recipe.ts";
import { normalizeTimeline, stepsToTimeline } from "./timeline.ts";

// Phrases « Quand… alors… » : un protocole dont la recette a une à trois actions
// simples. La recette reste la seule vérité ; ici, on la reconnaît, on la décrit
// et on la vérifie. Logique pure.

export type PhraseKind = "move" | "read" | "sound" | "scene" | "rain";
export type PhraseBlock = Extract<Block, { type: "element-react" | "speak" | "sound" | "scene" | "emote-rain" }>;

export const MAX_ACTIONS = 3;
export const PHRASE_KINDS: Record<PhraseKind, string> = {
  move: "un élément bouge",
  read: "le message est lu",
  sound: "un son se joue",
  scene: "une scène se joue",
  rain: "il pleut des emotes",
};

export interface PhraseNames {
  scenes: Record<string, Scene>;
  elements: Record<string, LivingElement>;
  sounds: { id: string; name: string }[];
}

const simple = (b: Block): b is PhraseBlock =>
  b.type === "element-react" || b.type === "sound" || b.type === "scene" || b.type === "emote-rain" || (b.type === "speak" && b.text.trim() === "{message}");

/** Les blocs si la recette est une phrase, sinon null (recette détaillée). */
export function phraseOf(recipe: Block[]): PhraseBlock[] | null {
  return recipe.length >= 1 && recipe.length <= MAX_ACTIONS && recipe.every(simple) ? (recipe as PhraseBlock[]) : null;
}

export function kindOf(b: PhraseBlock, scenes: Record<string, Scene>): PhraseKind {
  if (b.type === "element-react") return "move";
  if (b.type === "speak") return "read";
  if (b.type === "sound") return "sound";
  if (b.type === "emote-rain") return "rain";
  return scenes[b.scene] && readSceneOf(scenes[b.scene]) ? "read" : "scene";
}

export function newAction(kind: PhraseKind): PhraseBlock {
  const type = ({ move: "element-react", read: "speak", sound: "sound", scene: "scene", rain: "emote-rain" } as const)[kind];
  return newBlock(type) as PhraseBlock;
}

const readTimeline = (avatar: string, voice: string) =>
  normalizeTimeline(stepsToTimeline(cookieTtsProtocol("").steps.map((s) => (s.type === "avatar-in" ? { ...s, avatar } : s.type === "speak" ? { ...s, voice } : s))));

/** Scène « un cookie lit le message ». */
export const readScene = (id: string, avatar: string, voice: string): Scene => ({ id, name: "Cookie lit le message", timeline: readTimeline(avatar, voice) });

/** Son cookie et sa voix ; null si ce n'est pas (ou plus) la scène toute prête. */
export function readSceneOf(s: Scene): { avatar: string; voice: string } | null {
  if (s.loop) return null;
  const layer = s.timeline.layers.find((l) => l.kind === "avatar");
  const speak = s.timeline.actions.find((a) => a.type === "speak");
  if (!layer?.src || speak?.type !== "speak") return null;
  const found = { avatar: layer.src, voice: speak.voice };
  const same = JSON.stringify(normalizeTimeline(s.timeline)) === JSON.stringify(readTimeline(found.avatar, found.voice));
  return same ? found : null;
}

const orList = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} ou ${l[l.length - 1]}` : (l[0] ?? ""));
const command = (t: Trigger) => (t.kind === "command" ? t.command.trim() : "");
const noCommand = (c: string) => !c || c === "!";

/** Ce qui déclenche, sans « Quand » ; "" = à choisir. */
function cause(t: Trigger): string {
  switch (t.kind) {
    case "command":
      return noCommand(command(t)) ? "" : `on tape ${command(t)}`;
    case "reward":
      return t.rewardId ? `on utilise « ${t.label || "la récompense"} »` : "";
    case "event": {
      const l = [t.sub && "un abonnement", t.gift && "un cadeau", t.raid && "un raid"].filter((x): x is string => !!x);
      return l.length ? `${orList(l)} arrive` : "";
    }
    case "emote-spam":
      return `${t.emote || "une emote"} est spammée`;
    case "users":
      return t.users.length ? `${orList(t.users)} parle` : "";
  }
}
export const whenText = (t: Trigger) => (cause(t) ? `Quand ${cause(t)}` : "Quand… (à choisir)");

const baseMove = (state: string) => (Object.keys(MOVES) as MoveId[]).find((m) => moveStateId(m) === state);

/** Nom du mouvement : celui de l'élément, ou un mouvement de base pas encore ajouté ; null = supprimé. */
export function moveName(e: LivingElement, state: string): string | null {
  const own = e.states.find((s) => s.id === state && s.kind === "reaction");
  const base = baseMove(state);
  return own?.name ?? (base ? MOVES[base] : null);
}

const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function actionText(b: PhraseBlock, n: PhraseNames): string {
  switch (b.type) {
    case "element-react": {
      if (!b.element) return "élément à choisir";
      const e = n.elements[b.element];
      if (!e) return "élément supprimé";
      if (!b.state) return `${e.name} : mouvement à choisir`;
      const m = moveName(e, b.state);
      return m === null ? `${e.name} : mouvement supprimé` : `${e.name} : ${baseMove(b.state) ? low(m) : m}`;
    }
    case "speak":
      return "le message est lu";
    case "sound": {
      if (!b.sound) return "son à choisir";
      const s = n.sounds.find((x) => x.id === b.sound);
      return s ? `son « ${s.name} »` : `son « ${b.name || "sans nom"} » introuvable`;
    }
    case "scene":
      if (!b.scene) return "scène à choisir";
      if (!n.scenes[b.scene]) return "scène supprimée";
      return kindOf(b, n.scenes) === "read" ? "le message est lu" : `scène « ${n.scenes[b.scene].name} »`;
    case "emote-rain":
      return b.emote ? `pluie de ${b.emote}` : "pluie d'emotes";
  }
}
export const thenText = (blocks: PhraseBlock[], n: PhraseNames) => blocks.map((b) => actionText(b, n)).join(" + ");

export function phraseName(t: Trigger, blocks: PhraseBlock[], n: PhraseNames): string {
  const what = t.kind === "command" ? command(t) : t.kind === "reward" ? t.label : low(cause(t));
  return `${what || "Réaction"} → ${thenText(blocks, n)}`.slice(0, 40).trim();
}

/**
 * Premier oubli : « when » ou l'indice de l'action ; null = complet. `saved` : phrase enregistrée,
 * ses mouvements tout prêts doivent être sur l'élément (sinon, ils le seront en enregistrant).
 */
export function missing(t: Trigger, blocks: PhraseBlock[], n: PhraseNames, saved = false): { at: "when" | number; text: string } | null {
  if (!cause(t)) {
    const text = {
      command: "Écris la commande, par exemple !danse.",
      reward: "Choisis la récompense.",
      event: "Coche au moins une case : abonnement, cadeau ou raid.",
      users: "Écris au moins un pseudo.",
      "emote-spam": "",
    }[t.kind];
    return { at: "when", text };
  }
  if (!blocks.length) return { at: 0, text: "Choisis ce qui se passe." };
  for (const [at, b] of blocks.entries()) {
    if (b.type === "element-react") {
      const e = n.elements[b.element];
      if (!e) return { at, text: b.element ? "Cet élément a été supprimé : choisis-en un autre." : "Choisis l'élément qui bouge." };
      if (!b.state || moveName(e, b.state) === null) return { at, text: b.state ? "Ce mouvement a été supprimé : choisis-en un autre." : "Choisis le mouvement." };
      if (saved && !e.states.some((s) => s.id === b.state)) return { at, text: `« ${moveName(e, b.state)} » a été retiré de « ${e.name} » : ouvre « Modifier » puis enregistre pour le remettre.` };
    }
    if (b.type === "sound" && !n.sounds.some((s) => s.id === b.sound)) return { at, text: b.sound ? "Ce son n'est pas sur ce PC : choisis-en un autre." : "Choisis le son." };
    if (b.type === "scene" && !n.scenes[b.scene]) return { at, text: b.scene ? "Cette scène a été supprimée : choisis-en une autre." : "Choisis la scène." };
  }
  return null;
}

/** Délai de départ (s) d'une nouvelle phrase. */
export const defaultCooldown = (kind: Trigger["kind"]): number => (kind === "command" ? 5 : kind === "emote-spam" ? 60 : 0);


/** Éléments à enregistrer parce qu'un mouvement de base utilisé leur manque ; ou le nom de celui qui est plein. */
export function elementsWithMoves(blocks: Block[], elements: Record<string, LivingElement>): { changed: LivingElement[] } | { full: string } {
  const changed = new Map<string, LivingElement>();
  for (const b of blocks) {
    const m = b.type === "element-react" ? baseMove(b.state) : undefined;
    if (b.type !== "element-react" || !m) continue;
    const e = changed.get(b.element) ?? elements[b.element];
    if (!e) continue;
    const next = withMove(e, m);
    if (!next) return { full: e.name };
    if (next !== e) changed.set(e.id, next);
  }
  return { changed: [...changed.values()] };
}

/** Une recette joue-t-elle ce mouvement (sous-listes comprises) ? */
export function usesState(recipe: Block[], element: string, state: string): boolean {
  const walk = (v: unknown): boolean => {
    if (!v || typeof v !== "object") return false;
    const o = v as Record<string, unknown>;
    return (o.type === "element-react" && o.element === element && o.state === state) || Object.values(o).some(walk);
  };
  return walk(recipe);
}

/** Change qui lit le message : `avatar` vide = voix seule. `scene` = scène à enregistrer avec la phrase. */
export function readAction(b: PhraseBlock, avatar: string, voice: string, o: { scenes: Record<string, Scene>; newId: string; shared: boolean }): { block: PhraseBlock; scene?: Scene } {
  if (!avatar) return { block: { ...(b.type === "speak" ? b : (newAction("read") as Extract<Block, { type: "speak" }>)), voice } };
  const own = b.type === "scene" && !o.shared && kindOf(b, o.scenes) === "read";
  const id = own ? b.scene : o.newId;
  return { block: { type: "scene", scene: id, wait: b.type === "scene" ? b.wait : true }, scene: { ...readScene(id, avatar, voice), ...(own ? { name: o.scenes[id].name } : {}) } };
}
