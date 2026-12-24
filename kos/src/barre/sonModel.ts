// Réglages du son des bugs. Logique pure, sans Web Audio (sonModel.test.ts).

import type { BugId } from "./model.ts";
import { isBugId } from "./variants.ts";

export interface Son {
  on: boolean;
  /** Volume général, de 0 à 100. */
  volume: number;
  /** Volume d'un bug, de 0 à 100. Absent = 100. */
  bugs: Partial<Record<BugId, number>>;
}
export const DEFAULT_SON: Son = { on: true, volume: 50, bugs: {} };

const pct = (v: unknown, def: number) => (typeof v === "number" && Number.isFinite(v) ? Math.round(Math.max(0, Math.min(100, v))) : def);

export function normalizeSon(raw: unknown): Son {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const bugs: Son["bugs"] = {};
  for (const [id, v] of Object.entries((r.bugs && typeof r.bugs === "object" ? r.bugs : {}) as Record<string, unknown>)) if (isBugId(id)) bugs[id] = pct(v, 100);
  return { on: r.on !== false, volume: pct(r.volume, DEFAULT_SON.volume), bugs };
}

/** Volume réel d'un bug, avant le limiteur : 50 % s'entend comme la moitié. */
export const gainOf = (s: Son, bug: BugId) => (s.on ? (s.volume / 100) ** 2 * 2 * ((s.bugs[bug] ?? 100) / 100) : 0);

/**
 * La barre et sa version de jeu sont deux sources ouvertes en même temps : seule
 * celle qui est à l'écran fait du son. OBS prévient quand une source devient active ;
 * avant son premier signal, il a déjà marqué la page comme cachée ou visible.
 */
export const audible = (o: { active: boolean | null; visible: boolean }) => o.active ?? o.visible;

/** Bruitages libres de public/barre/sons (origine : credits.html). */
export const SAMPLES = [
  "computerNoise_000", "computerNoise_002", "falling_07", "forceField_000", "glass_breaking_01", "glass_breaking_03", "glass_breaking_06", "glass_falling_02", "glass_falling_03", "glass_falling_04",
  "glass_hit_01", "hit_02", "hit_07", "impactMetal_000", "lowFrequency_explosion_001", "metal_falling_01", "metal_falling_02", "metal_falling_04", "metal_hit_02", "metal_hit_04", "metal_hit_05",
  "rock_breaking_01", "rock_breaking_02", "rock_falling_03", "scan", "slime_001", "thrusterFire_001", "thrusterFire_004", "wood_hit_02",
] as const;
export type Sample = (typeof SAMPLES)[number];
