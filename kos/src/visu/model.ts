// Visualiseur : la liste préparée, la fin des vidéos, la place à l'écran et
// la vérification de l'état partagé. Rien ici ne touche au DOM ni à Firebase.

export type Genre = "video" | "image";
export type Cadre = "fenetre" | "coins";

/** Largeurs possibles en 1080p. 1920 = plein écran. */
export const TAILLES = [640, 960, 1280, 1600, 1920] as const;

export interface Ligne {
  chemin: string;
  nom: string;
  genre: Genre;
  absent?: boolean;
}
export interface Liste {
  lignes: Ligne[];
  enchainer: boolean;
}
export interface Reglages {
  cell: number;
  width: number;
  cadre: Cadre;
  volume: number;
}
export const REGLAGES_DEPART: Reglages = { cell: 4, width: 960, cadre: "fenetre", volume: 80 };

export interface EtatVisu extends Reglages {
  id: string;
  genre: Genre;
  state: "playing" | "paused";
  position: number;
  updatedAt: number;
}

const VIDEOS = ["mp4", "webm"];
const IMAGES = ["png", "jpg", "jpeg", "gif", "webp"];

export function genreDe(chemin: string): Genre | null {
  const nom = nomDe(chemin);
  const point = nom.lastIndexOf(".");
  if (point < 0) return null;
  const ext = nom.slice(point + 1).toLowerCase();
  if (VIDEOS.includes(ext)) return "video";
  if (IMAGES.includes(ext)) return "image";
  return null;
}

export function nomDe(chemin: string): string {
  const morceaux = chemin.split(/[\\/]/);
  return morceaux[morceaux.length - 1];
}

export function ajouter(l: Liste, chemins: string[]): Liste {
  const lignes = [...l.lignes];
  for (const chemin of chemins) {
    const genre = genreDe(chemin);
    if (!genre || lignes.some((x) => x.chemin === chemin)) continue;
    lignes.push({ chemin, nom: nomDe(chemin), genre });
  }
  return { ...l, lignes };
}

export function retirer(l: Liste, i: number): Liste {
  return { ...l, lignes: l.lignes.filter((_, j) => j !== i) };
}

export function deplacer(l: Liste, de: number, vers: number): Liste {
  const lignes = [...l.lignes];
  const [x] = lignes.splice(de, 1);
  if (x) lignes.splice(vers, 0, x);
  return { ...l, lignes };
}

/** La ligne suivante (ou précédente) qu'on peut montrer, sans faire le tour. */
export function voisine(l: Liste, i: number, sens: 1 | -1): number | null {
  for (let j = i + sens; j >= 0 && j < l.lignes.length; j += sens) {
    if (!l.lignes[j].absent) return j;
  }
  return null;
}

export function position(e: EtatVisu, maintenant: number): number {
  if (e.state !== "playing") return e.position;
  return e.position + Math.max(0, maintenant - e.updatedAt) / 1000;
}

/** Temps avant la fin de la vidéo (ms). null pour une image, une pause ou une durée inconnue. */
export function finDans(e: EtatVisu, duree: number, maintenant: number): number | null {
  if (e.genre !== "video" || e.state !== "playing") return null;
  if (!Number.isFinite(duree) || duree <= 0) return null;
  return Math.max(0, (duree - position(e, maintenant)) * 1000);
}

export function placer(
  r: Pick<Reglages, "cell" | "width" | "cadre">,
  ratio: number,
  W: number,
  H: number,
): { left: number; top: number; w: number; h: number } {
  const k = H / 1080 || 1;
  const plein = r.width >= 1920;
  const m = plein ? 0 : 40 * k;
  const above = !plein && r.cadre === "fenetre" ? 18 * k : 0;
  const rat = ratio > 0 && Number.isFinite(ratio) ? ratio : 16 / 9;
  const w = Math.min(W - 2 * m, r.width * k, (H - 2 * m - above) * rat);
  const h = w / rat;
  if (plein) return { left: (W - w) / 2, top: (H - h) / 2, w, h };
  const cell = Math.min(8, Math.max(0, Math.round(r.cell)));
  const col = cell % 3, row = Math.floor(cell / 3);
  const left = col === 0 ? m : col === 1 ? (W - w) / 2 : W - w - m;
  const top = row === 0 ? m + above : row === 1 ? (H - h + above) / 2 : H - h - m;
  return { left, top, w, h };
}

const nombre = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export function etatValide(v: unknown): v is EtatVisu {
  if (!v || typeof v !== "object") return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.id === "string" && /^[0-9a-f]{16}$/.test(e.id) &&
    (e.genre === "video" || e.genre === "image") &&
    (e.state === "playing" || e.state === "paused") &&
    nombre(e.position) && e.position >= 0 &&
    nombre(e.updatedAt) &&
    Number.isInteger(e.cell) && (e.cell as number) >= 0 && (e.cell as number) <= 8 &&
    (TAILLES as readonly unknown[]).includes(e.width) &&
    (e.cadre === "fenetre" || e.cadre === "coins") &&
    nombre(e.volume) && e.volume >= 0 && e.volume <= 100
  );
}

/** Quelle ligne montrer quand une vidéo finit ; null = tout retirer. */
export function apresFin(l: Liste, courante: number | null): number | null {
  if (!l.enchainer || courante === null) return null;
  return voisine(l, courante, 1);
}

/** Durée d'une vidéo illisible : attente avant l'essai suivant (ms), ou null pour abandonner. */
export function attenteSonde(echecs: number): number | null {
  return echecs >= 1 && echecs <= 5 ? echecs * 2000 : null;
}
