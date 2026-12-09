// Récompenses de points de chaîne : modèle pur (sans navigateur), testé par rewardsModel.test.ts.
// Conversion formulaire ⇄ API Helix, validation, traduction des erreurs.

/** Récompense telle que Helix la renvoie (champs utilisés par K-OS). */
export interface ApiReward {
  id: string;
  title: string;
  cost: number;
  prompt: string;
  is_enabled: boolean;
  is_paused: boolean;
  background_color: string;
  is_user_input_required: boolean;
  max_per_stream_setting: { is_enabled: boolean; max_per_stream: number };
  max_per_user_per_stream_setting: { is_enabled: boolean; max_per_user_per_stream: number };
  global_cooldown_setting: { is_enabled: boolean; global_cooldown_seconds: number };
  should_redemptions_skip_request_queue: boolean;
  image?: { url_1x: string } | null;
  default_image?: { url_1x: string } | null;
}

export interface RewardForm {
  title: string;
  cost: number;
  /** Le viewer doit écrire un texte. */
  input: boolean;
  prompt: string;
  color: string;
  enabled: boolean;
  paused: boolean;
  cooldownOn: boolean;
  /** Secondes. */
  cooldown: number;
  maxStreamOn: boolean;
  maxStream: number;
  maxUserOn: boolean;
  maxUser: number;
  /** Validée tout de suite, sans passer par la file de Twitch (pas de remboursement possible). */
  skipQueue: boolean;
}

export const LIMITS = { title: 45, prompt: 200, cost: 1_000_000_000, cooldown: 604_800 };

export const EMPTY_FORM: RewardForm = {
  title: "",
  cost: 100,
  input: false,
  prompt: "",
  color: "#9147ff",
  enabled: true,
  paused: false,
  cooldownOn: false,
  cooldown: 60,
  maxStreamOn: false,
  maxStream: 1,
  maxUserOn: false,
  maxUser: 1,
  skipQueue: false,
};

const atLeast1 = (n: number, fallback: number) => (Number.isFinite(n) && n >= 1 ? n : fallback);

export function fromApi(r: ApiReward): RewardForm {
  return {
    title: r.title,
    cost: r.cost,
    input: r.is_user_input_required,
    prompt: r.prompt ?? "",
    color: /^#[0-9a-f]{6}$/i.test(r.background_color) ? r.background_color.toLowerCase() : EMPTY_FORM.color,
    enabled: r.is_enabled,
    paused: r.is_paused,
    cooldownOn: r.global_cooldown_setting.is_enabled,
    cooldown: atLeast1(r.global_cooldown_setting.global_cooldown_seconds, EMPTY_FORM.cooldown),
    maxStreamOn: r.max_per_stream_setting.is_enabled,
    maxStream: atLeast1(r.max_per_stream_setting.max_per_stream, 1),
    maxUserOn: r.max_per_user_per_stream_setting.is_enabled,
    maxUser: atLeast1(r.max_per_user_per_stream_setting.max_per_user_per_stream, 1),
    skipQueue: r.should_redemptions_skip_request_queue,
  };
}

/**
 * Corps de POST (create) ou PATCH (update). Les réglages vont toujours par paires :
 * Twitch remet à false/0 la moitié d'une paire qu'on n'envoie pas.
 */
export function toBody(f: RewardForm, mode: "create" | "update"): Record<string, string | number | boolean> {
  const b: Record<string, string | number | boolean> = {
    title: f.title.trim(),
    cost: f.cost,
    is_user_input_required: f.input,
    background_color: f.color.toLowerCase(),
    is_enabled: f.enabled,
    is_global_cooldown_enabled: f.cooldownOn,
    global_cooldown_seconds: atLeast1(f.cooldown, 1),
    is_max_per_stream_enabled: f.maxStreamOn,
    max_per_stream: atLeast1(f.maxStream, 1),
    is_max_per_user_per_stream_enabled: f.maxUserOn,
    max_per_user_per_stream: atLeast1(f.maxUser, 1),
    should_redemptions_skip_request_queue: f.skipQueue,
  };
  if (f.prompt.trim()) b.prompt = f.prompt.trim();
  if (mode === "update") b.is_paused = f.paused;
  return b;
}

const whole = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

/** Premier problème du formulaire, en français, ou null. */
export function validate(f: RewardForm): string | null {
  const title = f.title.trim();
  if (!title) return "Donne un titre à la récompense.";
  if ([...title].length > LIMITS.title) return `Le titre fait ${LIMITS.title} caractères au plus.`;
  if (!whole(f.cost, 1, LIMITS.cost)) return "Le coût est un nombre entier de points, 1 au minimum.";
  if ([...f.prompt.trim()].length > LIMITS.prompt) return `La consigne fait ${LIMITS.prompt} caractères au plus.`;
  if (!/^#[0-9a-f]{6}$/i.test(f.color)) return "Choisis une couleur.";
  if (f.cooldownOn && !whole(f.cooldown, 1, LIMITS.cooldown)) return "Le délai est un nombre entier de secondes, de 1 à 604 800 (7 jours).";
  if (f.maxStreamOn && !whole(f.maxStream, 1, LIMITS.cost)) return "Le maximum par live est un nombre entier, 1 au minimum.";
  if (f.maxUserOn && !whole(f.maxUser, 1, LIMITS.cost)) return "Le maximum par viewer est un nombre entier, 1 au minimum.";
  return null;
}

/** Message d'erreur de Twitch, en français. */
export function explainError(status: number, message: string): string {
  const m = message || "";
  if (status === 401) return "Connexion Twitch expirée ou droit manquant : reconnecte Twitch dans Mon compte.";
  if (status === 403) {
    if (/partner|affiliate/i.test(m)) return "Ta chaîne doit être affiliée ou partenaire pour les récompenses.";
    return "Cette récompense n'a pas été créée par K-OS : Twitch refuse que K-OS la modifie.";
  }
  if (status === 404) return "Récompense introuvable : elle a peut-être été supprimée. Actualise.";
  if (status === 400) {
    if (/duplicate/i.test(m)) return "Ce titre est déjà pris par une autre récompense. Si c'est l'ancienne, supprime-la d'abord sur Twitch.";
    if (/too.?many|maximum|limit/i.test(m)) return "Ta chaîne a déjà 50 récompenses, le maximum de Twitch.";
    return `Twitch refuse : ${m || "réglage invalide"}.`;
  }
  if (status === 429) return "Trop de demandes à Twitch : réessaie dans un instant.";
  return "Twitch ne répond pas comme prévu : réessaie.";
}

export function splitRewards(all: ApiReward[], manageable: Set<string>): { mine: ApiReward[]; others: ApiReward[] } {
  return { mine: all.filter((r) => manageable.has(r.id)), others: all.filter((r) => !manageable.has(r.id)) };
}
