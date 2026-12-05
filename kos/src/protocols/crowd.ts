import type { CrowdFields } from "./timeline.ts";

// Foule : un seul calque qui dessine beaucoup de cookies. Placement tiré
// d'une graine (même foule dans le studio et en live). Logique pure.

export interface CrowdMember {
  /** Centre, relatif au centre du calque (px). */
  x: number;
  y: number;
  /** Largeur du cookie / largeur du calque. */
  scale: number;
  avatar: string;
  flip: boolean;
  /** Décalage du mouvement en boucle (battements). */
  phase: number;
  /** Multiplie la force du mouvement en boucle. */
  amp: number;
  /** 0 = devant. */
  row: number;
  /** 0 = normal, jusqu'à 0.5 = assombri. */
  shade: number;
}

export const crowdHeight = (width: number) => width * 0.45;

/** Petit générateur pseudo-aléatoire déterministe (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function crowdLayout(c: CrowdFields, width: number): CrowdMember[] {
  const count = Math.max(1, Math.min(40, Math.round(c.count) || 1));
  const rows = Math.max(1, Math.min(3, Math.round(c.rows) || 1));
  const spread = Math.max(0, Math.min(1, c.spread));
  const H = crowdHeight(width);
  const rand = rng(c.seed);
  const out: CrowdMember[] = [];
  for (let r = 0; r < rows; r++) {
    // Les membres sont répartis entre les rangées (la rangée de devant d'abord).
    const n = Math.floor(count / rows) + (r < count % rows ? 1 : 0);
    const slot = width / Math.max(1, n);
    const depth = 1 - 0.2 * r;
    for (let j = 0; j < n; j++) {
      // Une rangée sur deux est décalée d'un quart de place.
      let x = -width / 2 + (j + 0.5 + (r % 2) * 0.25) * slot + (rand() - 0.5) * slot * 0.6 * spread;
      x = Math.max(-width / 2, Math.min(width / 2, x));
      out.push({
        x,
        y: H * 0.22 - r * H * 0.2 + (rand() - 0.5) * H * 0.06 * spread,
        scale: (1.6 / Math.max(3, n)) * depth * (1 + (rand() - 0.5) * 0.12),
        avatar: c.avatars.length ? c.avatars[Math.floor(rand() * c.avatars.length)] : "cookie-sub",
        flip: c.mirror && rand() < 0.5,
        // Petit décalage : tout le monde saute en rythme, pas comme des robots.
        phase: (rand() - 0.5) * 0.3,
        amp: 0.7 + rand() * 0.6,
        row: r,
        shade: Math.min(0.5, r * 0.2),
      });
    }
  }
  // Ordre de dessin : de l'arrière vers l'avant.
  return out.sort((a, b) => b.row - a.row);
}
