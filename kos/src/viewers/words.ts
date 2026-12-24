// Mots refusés dans les textes des viewers (recherches et titres de GIF, Atelier). Comparés sans
// accents ni majuscules, sur des mots entiers ou des débuts de mots.
const BLOCKED = [
  "porn", "porno", "sex", "sexe", "sexy", "nude", "nu", "nue", "nsfw", "hentai", "boob", "boobs", "seins", "tits", "dick", "bite", "penis",
  "pussy", "chatte", "cul", "ass", "fuck", "fucking", "baise", "baiser", "pute", "salope", "slut", "whore", "encule", "connard", "conne",
  "nazi", "hitler", "kkk", "nigger", "nigga", "negre", "bougnoule", "pd", "pede", "faggot", "tapette", "retard", "mongol",
  "gore", "blood", "sang", "suicide", "kill", "tuer", "rape", "viol", "drug", "drogue", "cocaine", "weed",
];

const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function isBlockedText(t: string): boolean {
  const words = norm(t).split(/[^a-z0-9]+/).filter(Boolean);
  return words.some((w) => BLOCKED.includes(w));
}
