// Code de 4 caractères qui relie un achat à la page du viewer (Instances, Atelier).

export const CODE_ALPHABET = "ACDEFHJKMNPRTUVWXY3479";
export const CODE_TTL = 900_000;

export interface Claim {
  code: string;
  at: number;
}

export function makeCode(rand: () => number = Math.random): string {
  let out = "";
  for (let i = 0; i < 4; i++) out += CODE_ALPHABET[Math.min(CODE_ALPHABET.length - 1, Math.floor(rand() * CODE_ALPHABET.length))];
  return out;
}

const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{4}$`);

export const isCode = (c: string) => CODE_RE.test(c);

/** Premier mot de 4 caractères qui forme un code, dans le texte d'une récompense. */
export function findCode(text: string): string | null {
  for (const w of text.toUpperCase().split(/[^A-Z0-9]+/)) if (isCode(w)) return w;
  return null;
}

/**
 * Le code est visible dans le chat : une demande ne compte que si elle a été
 * écrite avant le message d'achat, et la plus ancienne gagne.
 */
export function matchClaim(claims: Record<string, Claim>, code: string, msgAt: number): string | null {
  let best: string | null = null;
  let bestAt = Infinity;
  for (const [uid, c] of Object.entries(claims)) {
    if (c.code !== code || c.at > msgAt || c.at < msgAt - CODE_TTL) continue;
    if (c.at < bestAt) {
      best = uid;
      bestAt = c.at;
    }
  }
  return best;
}
