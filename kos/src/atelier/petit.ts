import { BLUE_CAUSES, MAJ_NOTES, PATCHES, POPUP_LINES, QUESTIONS, SCAN_LINES } from "../barre/bugContent.ts";
import { cleanText, textProblem } from "./texte.ts";

// Les petits textes de l'Atelier : message de pop-up, note de mise à jour, cause
// d'écran bleu, question de captcha, fichiers d'un scan. Logique pure (petit.test.ts).

export type PetitType = "popup" | "maj" | "bleu" | "captcha" | "scan";
export interface Petit {
  type: PetitType;
  text: string;
  /** Captcha seulement. */
  choices?: [string, string, string];
  good?: 0 | 1 | 2;
  /** Facultatif : autres messages, notes, fichiers, ou modules de l'écran bleu (MORE). */
  more?: string[];
  /** Mise à jour : lignes de chargement. */
  loads?: string[];
  /** Mise à jour : effet sur la barre, numéro dans PATCHES. */
  patch?: number;
}
export const PETIT_MAX: Record<PetitType, number> = { popup: 60, maj: 60, bleu: 70, captcha: 80, scan: 40 };
export const CHOICE_MAX = 30;
/** Textes facultatifs : combien, et leur longueur. */
export const MORE: Record<PetitType, { n: number; max: number }> = { popup: { n: 2, max: 60 }, maj: { n: 2, max: 60 }, bleu: { n: 4, max: 20 }, captcha: { n: 0, max: 0 }, scan: { n: 4, max: 40 } };
export const LOADS = { n: 3, max: 36 };

const MISSING: Record<PetitType, string> = { popup: "Écris ton message.", maj: "Écris ta note.", bleu: "Écris la cause.", captcha: "Écris la question.", scan: "Écris un fichier." };

const list = (raw: unknown, { n, max }: { n: number; max: number }) =>
  Object.values((raw && typeof raw === "object" ? raw : {}) as object)
    .map((t) => cleanText(t, max))
    .filter(Boolean)
    .slice(0, n);

/** Remet un petit texte dans la forme attendue. null : type inconnu. Les champs vides restent vides. */
export function cleanPetit(raw: unknown): Petit | null {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  if (typeof r.type !== "string" || !Object.hasOwn(PETIT_MAX, r.type)) return null;
  const type = r.type as PetitType;
  const text = cleanText(r.text, PETIT_MAX[type]);
  if (type !== "captcha") {
    const more = list(r.more, MORE[type]);
    const loads = type === "maj" ? list(r.loads, LOADS) : [];
    return { type, text, ...(more.length && { more }), ...(loads.length && { loads }), ...(type === "maj" && Number.isInteger(r.patch) && r.patch >= 0 && r.patch < PATCHES.length && { patch: r.patch }) };
  }
  const choices = [0, 1, 2].map((i) => cleanText(r.choices?.[i], CHOICE_MAX)) as [string, string, string];
  return { type, text, choices, ...(r.good === 0 || r.good === 1 || r.good === 2 ? { good: r.good } : {}) };
}

export const petitFilled = (p: Petit) => !!p.text && (p.type !== "captcha" || (!!p.choices?.every(Boolean) && p.good !== undefined));

export type PetitField = "text" | "choice0" | "choice1" | "choice2" | "good" | "more" | "loads";

/** Premier problème, et le champ où il se trouve (`bit` : lequel des textes facultatifs). */
export function petitProblem(p: Petit): { field: PetitField; text: string; bit?: string } | null {
  if (!p.text) return { field: "text", text: MISSING[p.type] };
  const choices = p.type === "captcha" ? (p.choices ?? ["", "", ""]) : [];
  const at = (i: number) => `choice${i}` as PetitField;
  const empty = choices.findIndex((c) => !c);
  if (empty >= 0) return { field: at(empty), text: "Écris les trois réponses." };
  const low = choices.map((c) => c.toLowerCase());
  const twin = low.findIndex((c, i) => low.indexOf(c) < i);
  if (twin >= 0) return { field: at(twin), text: "Écris trois réponses différentes." };
  for (const [field, t] of [["text", p.text], ...choices.map((c, i) => [at(i), c]), ...(p.more ?? []).map((t) => ["more", t]), ...(p.loads ?? []).map((t) => ["loads", t])] as [PetitField, string][]) {
    const text = textProblem(t);
    if (text) return { field, text, ...((field === "more" || field === "loads") && { bit: t }) };
  }
  return p.type === "captcha" && p.good === undefined ? { field: "good", text: "Coche la bonne réponse." } : null;
}

// ---------- Idées ----------

const lines = (type: PetitType, list: readonly string[]): Petit[] => list.filter((t) => !t.includes("{") && t.length <= PETIT_MAX[type]).map((text) => ({ type, text }));

/** Textes de la maison donnés en exemple : à modifier, pas à renvoyer tels quels. */
export const PETIT_IDEAS: Record<PetitType, Petit[]> = {
  popup: lines("popup", POPUP_LINES),
  maj: lines("maj", MAJ_NOTES),
  // Les causes de la maison nomment le viewer : ici, elles commencent sans lui.
  bleu: lines("bleu", BLUE_CAUSES.map((c) => c.replace("{u} a", "Quelqu'un a"))),
  scan: lines("scan", SCAN_LINES),
  captcha: QUESTIONS.filter((x) => ![x.q, ...x.choices].some((t) => t.includes("{")) && x.q.length <= PETIT_MAX.captcha && x.choices.every((c) => c.length <= CHOICE_MAX)).map((x) => ({ type: "captcha", text: x.q, choices: [...x.choices], good: x.good })),
};
export const isPetitIdea = (p: Petit) => !p.more?.length && !p.loads?.length && PETIT_IDEAS[p.type].some((i) => i.text === cleanText(p.text, PETIT_MAX[p.type]) && JSON.stringify(i.choices) === JSON.stringify(cleanPetit(p)?.choices));
