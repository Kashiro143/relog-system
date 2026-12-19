import { appUrl } from "../appUrl.ts";
import type { ObsFilterFields, ObsSceneFields, ObsSourceFields, SoundFields, TerminalFields } from "./timeline";
import { fillText, type Block, type Scene } from "./recipe.ts";
import { killAt, normalizeTimeline } from "./timeline.ts";
export type { Block, Scene } from "./recipe.ts";
import type { SpamRule } from "./emoteSpam.ts";
import type { EventRule } from "./eventTrigger.ts";

// Protocoles : les automatisations du K-OS (l'équivalent des boutons SAMMI).
// Un protocole = un déclencheur + une suite d'étapes exécutées dans l'ordre.
// Ils sont privés à chaque membre : relog/protocols/{membre}/{id}.

export type Trigger =
  /** Récompense de points de chaîne AVEC texte (repérée par son identifiant). */
  | { kind: "reward"; rewardId: string; label: string }
  /** Commande tapée dans le chat, ex. « !tts ». */
  | { kind: "command"; command: string; who: Who }
  /** Tous les messages de certaines personnes (ex. lire Ximieart). */
  | { kind: "users"; users: string[] }
  /** La même emote envoyée par assez de personnes différentes en peu de temps. */
  | ({ kind: "emote-spam" } & SpamRule)
  /** Abonnement, abonnement offert ou raid (lus dans le chat). */
  | ({ kind: "event" } & EventRule);

/** Qui a le droit de lancer une commande. */
export type Who = "all" | "subs" | "vip" | "mods" | "broadcaster";

export type Step =
  /** Fait apparaître un avatar à l'écran (avec fumigène). */
  | { type: "avatar-in"; avatar: string; x: number; y: number; scale: number; smoke: boolean; /** Miroir gauche/droite (absent = oui). */ flip?: boolean }
  /** Lit un texte en TTS ; l'avatar à l'écran parle pendant ce temps. */
  | { type: "speak"; text: string; voice: string; rate: number; pitch: number; caption: boolean }
  /** Fait repartir l'avatar (avec fumigène). */
  | { type: "avatar-out"; smoke: boolean }
  /** Pause. */
  | { type: "wait"; ms: number }
  /** Jouer un son importé. */
  | ({ type: "sound" } & SoundFields)
  /** Message dans le Terminal de l'overlay. */
  | ({ type: "terminal" } & TerminalFields)
  /** OBS : changer de scène, afficher/masquer une source, activer un filtre. */
  | ({ type: "obs-scene" } & ObsSceneFields)
  | ({ type: "obs-source" } & ObsSourceFields)
  | ({ type: "obs-filter" } & ObsFilterFields);

export interface Protocol {
  id: string;
  name: string;
  enabled: boolean;
  trigger: Trigger;
  steps: Step[];
  /** Délai minimal entre deux déclenchements (s). */
  cooldown: number;
  /** Longueur maximale du message lu (caractères). */
  maxChars: number;
  /** « steps » (liste simple, par défaut) ou « timeline » (studio). */
  mode?: "steps" | "timeline";
  /** Timeline du studio (mode « timeline »). */
  timeline?: unknown;
  /** Recette en blocs (Protocoles 2). Absente = ancien protocole, converti à la lecture. */
  recipe?: Block[];
  /** 2 = enregistré au format recette (une recette vide reste vide). */
  format?: 2;
}

/** Avatars disponibles : image bouche fermée + bouche ouverte (1425 × 1425). */
export const AVATARS: Record<string, { label: string; idle: string; talk: string }> = {
  "cookie-sub": { label: "Cookie (abonné)", idle: "assets/cookie/cookie_tss_sub.png", talk: "assets/cookie/cookie_tss_sub_parle.png" },
  "cookie-girly": { label: "Cookie girly", idle: "assets/cookie/cookie_tss_girly.png", talk: "assets/cookie/cookie_tss_girly_parle.png" },
  "cookie-base": { label: "Cookie classique", idle: "assets/cookie/cookie_tss_base.png", talk: "assets/cookie/cookie_tss_parle.png" },
};
export const avatarUrl = (path: string) => appUrl(path);

export const DEFAULT_VOICE = "Microsoft Henri Online (Natural) - French (France)";

/** Le Cookie TTS tel qu'il était dans SAMMI : fumigène, entrée, voix Henri, sortie. */
export function cookieTtsProtocol(id: string): Protocol {
  return {
    id,
    name: "Cookie TTS",
    enabled: true,
    trigger: { kind: "reward", rewardId: "", label: "Cookie TTS" },
    steps: [
      { type: "avatar-in", avatar: "cookie-sub", x: 63, y: 790, scale: 0.55, smoke: true, flip: true },
      { type: "wait", ms: 700 },
      { type: "speak", text: "{message}", voice: DEFAULT_VOICE, rate: 1, pitch: 1, caption: true },
      { type: "wait", ms: 500 },
      { type: "avatar-out", smoke: true },
    ],
    cooldown: 0,
    maxChars: 250,
  };
}

/** Redeem « Tir » (feed) ou « Tir surchargé » : timeout Twitch, puis kill effect. */
export function tirTemplate(id: string, variant: "feed" | "surcharge"): { protocol: Protocol; scene: Scene } {
  const surcharge = variant === "surcharge";
  const sceneId = `${id}-kill`;
  const actions = [killAt("k", 0, variant)];
  if (surcharge) actions.push({ id: "v", t: 800, type: "speak", text: "{cri}", voice: DEFAULT_VOICE, rate: 0.8, pitch: 0.6, caption: false });
  const scene: Scene = { id: sceneId, name: surcharge ? "Kill · surchargé" : "Kill · feed", timeline: normalizeTimeline({ actions }) };
  const label = surcharge ? "Tir surchargé" : "Tir";
  const protocol: Protocol = {
    id,
    name: label,
    enabled: true,
    trigger: { kind: "reward", rewardId: "", label },
    steps: [],
    cooldown: 0,
    maxChars: 250,
    recipe: [
      { type: "timeout", duration: surcharge ? 30 : 5, impact: surcharge ? 5 : 0, reason: "Tir K-OS de {tireur}", onFail: [] },
      { type: "scene", scene: sceneId, wait: true },
    ],
    format: 2,
  };
  return { protocol, scene };
}

/** Le bouton « TTS » de SAMMI : !tts (toi seul) et les messages de Ximieart. */
export function ttsCommandProtocol(id: string): Protocol {
  return {
    id,
    name: "TTS du chat",
    enabled: true,
    trigger: { kind: "command", command: "!tts", who: "broadcaster" },
    steps: [{ type: "speak", text: "{message}", voice: DEFAULT_VOICE, rate: 1, pitch: 1, caption: false }],
    cooldown: 0,
    maxChars: 250,
  };
}

export const STEP_LABELS: Record<Step["type"], string> = {
  "avatar-in": "Faire apparaître un avatar",
  speak: "Parler (TTS)",
  "avatar-out": "Faire partir l'avatar",
  wait: "Attendre",
  sound: "Jouer un son",
  terminal: "Message Terminal",
  "obs-scene": "OBS : changer de scène",
  "obs-source": "OBS : afficher / masquer une source",
  "obs-filter": "OBS : activer / couper un filtre",
};

export function newStep(type: Step["type"]): Step {
  switch (type) {
    case "avatar-in":
      return { type, avatar: "cookie-sub", x: 63, y: 790, scale: 0.55, smoke: true, flip: true };
    case "speak":
      return { type, text: "{message}", voice: DEFAULT_VOICE, rate: 1, pitch: 1, caption: true };
    case "avatar-out":
      return { type, smoke: true };
    case "wait":
      return { type, ms: 1000 };
    case "sound":
      return { type, sound: "", name: "", volume: 1, wait: false };
    case "terminal":
      return { type, text: "{pseudo} : {message}", raid: false, dur: 8000 };
    case "obs-scene":
      return { type, scene: "" };
    case "obs-source":
      return { type, scene: "", source: "", mode: "toggle" };
    case "obs-filter":
      return { type, source: "", filter: "", mode: "toggle" };
  }
}

/** Remplit un texte à trous : {message}, {pseudo}. */
export function fill(template: string, vars: { message: string; user: string }) {
  return fillText(template, { ...vars, vars: {} });
}
