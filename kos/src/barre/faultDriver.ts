// Fait vivre les pannes hors intrusion : une pop-up oubliée en ouvre d'autres, et
// à la fin du temps tout s'efface. Seul le dock pilote l'appelle, chaque seconde.
// Logique pure (faultDriver.test.ts).

import { POPUP_LINES } from "./bugContent.ts";
import { MAX_FAULTS, POPUP_EVERY_MS, POPUP_MAX, TIMED_MS, endOf, isLive, type Fault } from "./faults.ts";
import { STAMP, type Patch, type World } from "./intrusion.ts";
import { RESTES_MS, type Effets } from "./variants.ts";

/** Une fenêtre ouverte plus tard n'aurait plus le temps d'être fermée. */
const LAST_MS = 2_000;

export interface FaultDriverDeps {
  world(): World & { effets: Effets };
  now(): number;
  write(p: Patch): Promise<void>;
  rng?: () => number;
}

const SLOTS = Array.from({ length: MAX_FAULTS }, (_, i) => `f${String(i).padStart(2, "0")}`);

export class FaultDriver {
  private deps: FaultDriverDeps;
  private writing = false;
  /** Dernière multiplication faite, par attaque. */
  private waves = new Map<string, number>();
  constructor(deps: FaultDriverDeps) {
    this.deps = deps;
  }

  async tick(): Promise<void> {
    if (this.writing) return;
    const now = this.deps.now();
    const { faults } = this.deps.world();
    const patch: Patch = {};

    const over = faults.filter((f) => now >= endOf(f));
    for (const f of over) patch[`faults/${f.id}`] = null;
    const left = over.filter((f) => f.kind === "popup" && f.until);
    if (left.length) patch["effets/restes"] = { n: Math.min(POPUP_MAX, left.length), user: left[0].user, until: now + RESTES_MS };

    const waves = new Map<string, number>();
    const free = SLOTS.filter((id) => !faults.some((f) => f.id === id));
    const attacks = new Map<string, Fault[]>();
    for (const f of faults) if (f.kind === "popup" && f.until && isLive(f, now)) attacks.set(f.attack, [...(attacks.get(f.attack) ?? []), f]);
    for (const [attack, wins] of attacks) {
      const until = wins[0].until!;
      const wave = Math.max(0, Math.floor((now - (until - TIMED_MS)) / POPUP_EVERY_MS));
      waves.set(attack, wave);
      // Attaque découverte en route (dock rechargé) : pas de rattrapage.
      if (wave <= (this.waves.get(attack) ?? wave) || until - now < LAST_MS) continue;
      const start = Math.floor((this.deps.rng ?? Math.random)() * POPUP_LINES.length);
      for (const id of free.splice(0, Math.min(wins.length, POPUP_MAX - wins.length)))
        patch[`faults/${id}`] = { kind: "popup", attack, user: wins[0].user, at: STAMP, n: (start + Number(id.slice(1))) % POPUP_LINES.length, until };
    }

    if (Object.keys(patch).length) {
      this.writing = true;
      try {
        await this.deps.write(patch);
      } finally {
        this.writing = false;
      }
    }
    // Seulement après une écriture réussie : sinon le prochain passage recommence.
    this.waves = waves;
  }
}
