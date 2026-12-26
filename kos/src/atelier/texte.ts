import { isBlockedText } from "../viewers/words.ts";

// Textes écrits par les viewers : nettoyage et mots refusés. Logique pure.

const str = (v: unknown) => (typeof v === "string" ? v : "");
const letters = new Intl.Segmenter("fr", { granularity: "grapheme" });

/** Coupe entre deux caractères complets : jamais un demi-emoji. */
function cut(t: string, max: number): string {
  if (t.length <= max) return t;
  let out = "";
  for (const { segment } of letters.segment(t)) {
    if (out.length + segment.length > max) break;
    out += segment;
  }
  return out;
}

const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;

export function cleanText(v: unknown, max: number): string {
  const t = cut(
    str(v)
      .normalize("NFC")
      .replace(/\s+/g, " ")
      // Invisibles et écriture inversée, sauf le lien entre deux emojis.
      .replace(/(?<!\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]?)\u200d|\u200d(?!\p{Extended_Pictographic})|(?!\u200d)[\p{Cc}\p{Cf}\p{Cs}\u034f\u115f\u1160\u2800\u3164\uffa0]/gu, "")
      // Accents empilés à l'infini.
      .replace(/(\p{M}{2})\p{M}+/gu, "$1")
      .replace(/ +/g, " ")
      .trim(),
    max,
  ).trim();
  return VISIBLE.test(t) ? t : "";
}

const LINK = /:\/\/|\bwww\.|[\p{L}\d-]\.(com|fr|net|org|io|gg|tv|be|ch|ca|eu|co|me|xyz|info|app|dev|ly|to|link|shop|site|online|store|club|ru|uk|de|es|it)\b/iu;
const PHONE = /(\+|\b00)[ .-]?\d([ .-]?\d){7,}|\b0[1-9]([ .-]?\d\d){4}\b/;

/** Ce qui ne va pas dans un texte, en français. */
export function textProblem(t: string): string | null {
  if (isBlockedText(t)) return "Ce texte contient un mot refusé.";
  if (/@[\p{L}\d_]/u.test(t)) return "Les adresses et les @pseudos sont refusés.";
  if (LINK.test(t)) return "Les liens sont refusés.";
  if (PHONE.test(t)) return "Les numéros de téléphone sont refusés.";
  return null;
}
