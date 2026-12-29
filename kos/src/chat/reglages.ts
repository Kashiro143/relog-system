// Réglages du chat par-dessus le jeu. Logique pure (reglages.test.ts) ; ils restent sur ce PC.

export interface ReglagesChat {
  on: boolean;
  /** Au format de Tauri, ex. « Ctrl+Alt+Numpad1 ». */
  raccourci: string;
  taille: "petite" | "moyenne" | "grande";
  /** Secondes avant d'effacer un message en mode Jeu ; 0 : jamais. */
  effacer: 0 | 30;
  son: "tous" | "mentions" | "aucun";
  /** De 0 à 100. */
  volume: number;
  /** Identifiants de connexion masqués, en minuscules. */
  bots: string[];
}
export const DEFAUT: ReglagesChat = {
  on: false,
  raccourci: "Ctrl+Alt+Numpad1",
  taille: "moyenne",
  effacer: 30,
  son: "tous",
  volume: 50,
  bots: ["nightbot", "streamelements", "streamlabs", "moobot", "fossabot", "wizebot", "soundalerts", "sery_bot", "commanderroot"],
};

export const loginDe = (v: string) => v.trim().replace(/^@/, "").toLowerCase();
const parmi = <T>(v: unknown, l: readonly T[], def: T): T => (l.includes(v as T) ? (v as T) : def);

export function normaliser(brut: unknown): ReglagesChat {
  const r = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  return {
    on: r.on === true,
    raccourci: typeof r.raccourci === "string" && r.raccourci ? r.raccourci : DEFAUT.raccourci,
    taille: parmi(r.taille, ["petite", "moyenne", "grande"] as const, DEFAUT.taille),
    effacer: parmi(r.effacer, [0, 30] as const, DEFAUT.effacer),
    son: parmi(r.son, ["tous", "mentions", "aucun"] as const, DEFAUT.son),
    volume: typeof r.volume === "number" && Number.isFinite(r.volume) ? Math.round(Math.max(0, Math.min(100, r.volume))) : DEFAUT.volume,
    bots: Array.isArray(r.bots) ? [...new Set(r.bots.filter((b) => typeof b === "string").map(loginDe).filter(Boolean))] : [...DEFAUT.bots],
  };
}

export interface Chaine {
  login: string;
  /** Ce qui compte comme une mention. */
  noms: string[];
}
export const CLE_REGLAGES = "kos.chat";
export const CLE_CHAINE = "kos.chat.chaine";

function lire(cle: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(cle) ?? "null");
  } catch {
    return null;
  }
}
export const lireReglages = () => normaliser(lire(CLE_REGLAGES));
export const garderReglages = (r: ReglagesChat) => localStorage.setItem(CLE_REGLAGES, JSON.stringify(r));
export function lireChaine(): Chaine | null {
  const c = lire(CLE_CHAINE) as Partial<Chaine> | null;
  return c && typeof c.login === "string" && c.login ? { login: c.login, noms: Array.isArray(c.noms) ? c.noms.filter((n) => typeof n === "string") : [c.login] } : null;
}
export function garderChaine(c: Chaine | null) {
  if (c) localStorage.setItem(CLE_CHAINE, JSON.stringify(c));
  else localStorage.removeItem(CLE_CHAINE);
}

/** Le message cite un de ces noms, en mot entier. */
export function cite(texte: string, noms: string[]): boolean {
  return noms.some((n) => n && new RegExp(`(?<![\\p{L}\\p{N}_])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "iu").test(texte));
}

// ---------- Couleur des pseudos ----------

const rvb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Luminance relative (WCAG), de 0 à 1. */
export function luminance(hex: string): number {
  const [r, v, b] = rvb(hex).map((x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * v + 0.0722 * b;
}
const PALETTE = ["#ff8ad1", "#7fd4ff", "#ffd166", "#8dffbf", "#c9a7ff", "#ffab7a"];

/** La couleur choisie sur Twitch, éclaircie si elle se lit mal sur un jeu. */
export function couleurLisible(hex: string | undefined, login: string): string {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return PALETTE[[...login].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];
  let c = hex;
  for (let blanc = 0.1; luminance(c) < 0.3 && blanc <= 1; blanc += 0.1) c = "#" + rvb(hex).map((x) => Math.round(x + (255 - x) * blanc).toString(16).padStart(2, "0")).join("");
  return c;
}

// ---------- Raccourci ----------

const PAVE: Record<string, string> = { Add: "+", Subtract: "−", Multiply: "×", Divide: "÷", Decimal: "point" };

/** Combinaison acceptée, ou null. Ctrl+Alt vaut AltGr sous Windows : on ne prend pas les touches qui écrivent. */
export function raccourciDe(e: Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">): string | null {
  const libre = /^(Numpad([0-9]|Add|Subtract|Multiply|Divide|Decimal)|F([1-9]|1[0-9]|2[0-4]))$/.test(e.code);
  if (!libre || e.metaKey || (!e.ctrlKey && !e.altKey)) return null;
  // Maj change un chiffre du pavé en flèche : le raccourci ne partirait jamais.
  if (e.shiftKey && /^Numpad([0-9]|Decimal)$/.test(e.code)) return null;
  // Alt+F4 ferme les fenêtres.
  if (e.code === "F4" && e.altKey) return null;
  return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.code].filter(Boolean).join("+");
}

export const raccourciEnClair = (r: string) =>
  r.split("+").map((t) => (t === "Shift" ? "Maj" : t.startsWith("Numpad") ? `${PAVE[t.slice(6)] ?? t.slice(6)} (pavé numérique)` : t)).join(" + ");
