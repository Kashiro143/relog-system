import { ref, onValue, update, set, serverTimestamp, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";
import type { ChatMessage } from "../twitch/chat";

// Réactions du live : le chat (ou le téléphone de la Console agent) lance des
// emojis qui montent dans une petite zone de l'overlay puis s'effacent, avec
// un message à la manière des sponsors des manhwas (« L'observateur « Pseudo »
// éclate de rire. ») pour les commandes : on voit la réaction, pas le streamer.
// L'overlay lit le chat lui-même : rien n'est écrit dans la base pendant le live.
// Seuls les réglages du membre y sont : relog/reactions/{membre}.

export interface Reaction {
  id: string;
  emoji: string;
  label: string;
  commands: string[];
  /** Mots ou emojis qui, seuls dans un message, comptent comme cette réaction. */
  words: string[];
  /** Ce que fait l'observateur, au singulier (« éclate de rire »). */
  text: string;
  /** Le même au pluriel, pour « Pseudo et 3 autres observateurs éclatent de rire ». */
  plural: string;
}

export const REACTIONS: Reaction[] = [
  { id: "rire", emoji: "😂", label: "Rire", commands: ["!rire", "!lol", "!mdr"], words: ["😂", "🤣", "kekw", "lul", "omegalul", "lol", "mdr", "ptdr"], text: "éclate de rire", plural: "éclatent de rire" },
  { id: "choc", emoji: "😱", label: "Choc", commands: ["!choc", "!omg", "!wtf"], words: ["😱", "😮", "😳", "omg", "wtf", "d:"], text: "n'en croit pas ses yeux", plural: "n'en croient pas leurs yeux" },
  { id: "gg", emoji: "👏", label: "GG", commands: ["!gg", "!bravo"], words: ["👏", "gg", "ggwp", "clap"], text: "salue cette performance", plural: "saluent cette performance" },
  { id: "coeur", emoji: "💙", label: "Cœur", commands: ["!coeur", "!love", "!cœur"], words: ["❤️", "💙", "💜", "<3", "♥️"], text: "envoie sa bénédiction", plural: "envoient leur bénédiction" },
  { id: "peur", emoji: "😨", label: "Peur", commands: ["!peur"], words: ["😨", "😰", "monkas"], text: "retient son souffle", plural: "retiennent leur souffle" },
  { id: "rip", emoji: "💀", label: "RIP", commands: ["!rip", "!mort"], words: ["💀", "☠️", "rip", "f"], text: "se recueille en silence", plural: "se recueillent en silence" },
  { id: "feu", emoji: "🔥", label: "Feu", commands: ["!feu", "!hype"], words: ["🔥", "pog", "pogchamp", "poggers", "hype"], text: "s'enflamme", plural: "s'enflamment" },
];

export interface ReactionSettings {
  on: boolean;
  /** Afficher le pseudo dans les notifications (sinon « Un observateur inconnu »). */
  names: boolean;
  /** Notifications texte pour les commandes. */
  notify: boolean;
  /** Messages faits seulement d'emotes ou d'emojis : ils montent aussi. */
  emotes: boolean;
  /** Réactions du téléphone (Console agent). */
  phone: boolean;
  /** Dernier test demandé depuis le tableau de bord. */
  test?: { seq: number; kind: string; at: number };
}

export const DEFAULT_REACTIONS: ReactionSettings = { on: true, names: true, notify: true, emotes: true, phone: true };

export function watchReactionSettings(actor: string, cb: (s: ReactionSettings) => void): Unsubscribe {
  return onValue(ref(db, `relog/reactions/${actor}`), (snap) => cb({ ...DEFAULT_REACTIONS, ...(snap.val() ?? {}) }));
}

export function saveReactionSettings(actor: string, patch: Partial<Omit<ReactionSettings, "test">>) {
  return update(ref(db, `relog/reactions/${actor}`), patch);
}

export function testReaction(actor: string, kind: string) {
  return set(ref(db, `relog/reactions/${actor}/test`), { seq: Math.floor(Math.random() * 1e9), kind, at: serverTimestamp() });
}

/** Ce qu'un message du chat déclenche : rien, une commande (avec notification) ou des emotes qui montent. */
export type Detected =
  | { kind: "command"; reaction: Reaction; anonymous: boolean }
  | { kind: "float"; items: ({ emoji: string } | { emote: string })[] };

const EMOJI = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*/gu;

export function detect(m: ChatMessage): Detected | null {
  const text = m.text.trim();
  const low = text.toLowerCase();
  const first = low.split(/\s+/)[0];
  for (const r of REACTIONS)
    if (r.commands.includes(first)) {
      const rest = low.slice(first.length).trim();
      return { kind: "command", reaction: r, anonymous: /^(anon|anonyme)\b/.test(rest) };
    }

  // Message fait seulement d'emotes Twitch et/ou d'emojis : ils montent, sans notification.
  const items: ({ emoji: string } | { emote: string })[] = [];
  let leftover = "";
  // Les positions des emotes comptent en caractères Unicode sur le message brut.
  const chars = [...m.text];
  let i = 0;
  const emotes = m.emotes ?? [];
  for (const e of emotes) {
    leftover += chars.slice(i, e.start).join("");
    items.push({ emote: e.id });
    i = e.end + 1;
  }
  leftover += chars.slice(i).join("");
  for (const e of leftover.match(EMOJI) ?? []) items.push({ emoji: e });
  const rest = leftover.replace(EMOJI, "").trim();
  if (items.length && !rest) return { kind: "float", items: items.slice(0, 4) };

  // Un mot seul (« KEKW », « gg », « <3 ») : l'emoji de la réaction correspondante.
  if (!/\s/.test(low)) for (const r of REACTIONS) if (r.words.includes(low)) return { kind: "float", items: [{ emoji: r.emoji }] };
  return null;
}

/**
 * Message d'une réaction, en trois morceaux : avant le pseudo, le pseudo (mis en
 * valeur), après. `who` vide = observateur anonyme.
 */
export function reactionParts(r: Reaction, who: string, others = 0): [string, string, string] {
  const more = others > 0 ? ` et ${others} autre${others > 1 ? "s" : ""} observateur${others > 1 ? "s" : ""} ${r.plural}.` : "";
  if (!who) return [`Un observateur inconnu${more || ` ${r.text}.`}`, "", ""];
  if (more) return ["", `« ${who} »`, more];
  return ["L'observateur ", `« ${who} »`, ` ${r.text}.`];
}

export function reactionText(r: Reaction, who: string, others = 0) {
  return reactionParts(r, who, others).join("");
}
