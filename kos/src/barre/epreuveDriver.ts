// Lance une surcharge ou une corruption et écrit ses suites : bouclier, fusible
// grillé, bords corrompus. Seul le dock pilote l'appelle. Les clics de Kashiro
// sont des transactions (epreuve.ts, push). Logique pure (epreuveDriver.test.ts).

import { GRACE_MS, epreuveBusy, epreuvePhase, newEpreuve, type Epreuve, type EpreuveKind } from "./epreuve.ts";
import { defensePresent } from "./faults.ts";
import { STAMP, type Patch } from "./intrusion.ts";
import type { BarreState } from "./model.ts";
import { BORDS_MS, FUSE_MS, SHIELD_MS, activeEffets, addShield, isDouble } from "./variants.ts";

export interface EpreuveDriverDeps {
  world(): BarreState;
  now(): number;
  nextSeq(): number;
  write(p: Patch): Promise<void>;
}

export class EpreuveDriver {
  private deps: EpreuveDriverDeps;
  private writing = false;
  constructor(deps: EpreuveDriverDeps) {
    this.deps = deps;
  }

  private async write(p: Patch) {
    this.writing = true;
    try {
      await this.deps.write(p);
    } finally {
      this.writing = false;
    }
  }

  /** « prolongee » : la corruption tenait déjà les bords, elle y reste plus longtemps. */
  async start(kind: EpreuveKind, user: string, login: string): Promise<"started" | "prolongee" | "absent" | "busy"> {
    const w = this.deps.world();
    const now = this.deps.now();
    if (this.writing || w.intrusion || epreuveBusy(w.epreuve, now)) return "busy";
    if (!defensePresent(w.defenseSeen, now)) return "absent";
    const seq = this.deps.nextSeq();
    const double = isDouble(w.effets, now);
    const event = { seq, kind: "bug", text: kind, user: user.slice(0, 40), at: STAMP, variant: 0, ...(double && { double: true }) };
    if (kind === "corruption" && activeEffets(w.effets, now).bords) {
      await this.write({ event, "effets/bords/until": Math.max(w.effets.bords!.until, now + BORDS_MS * (double ? 2 : 1)) });
      return "prolongee";
    }
    await this.write({ event, epreuve: { ...newEpreuve(kind, user, login, seq, now), at: STAMP } });
    return "started";
  }

  private after(e: Epreuve, now: number): Patch {
    if (e.kind === "surcharge") return { "effets/fusible": { from: now, until: now + FUSE_MS } };
    // Le fusible avait sauté avant l'achat : elle reste deux fois plus longtemps.
    const k = isDouble(this.deps.world().effets, e.at) ? 2 : 1;
    return { "effets/bords": { from: now, until: now + BORDS_MS * k, user: e.user } };
  }

  /** À appeler chaque seconde. "ended" : résultat ou suite écrite. "cleared" : épreuve effacée. */
  async tick(): Promise<"ended" | "cleared" | "idle"> {
    if (this.writing) return "idle";
    const { epreuve: e, effets } = this.deps.world();
    const now = this.deps.now();
    if (!e) return "idle";
    if (epreuvePhase(e, now) === "none") {
      await this.write({ epreuve: null });
      return "cleared";
    }
    if (e.result === "gagne" && e.kind === "surcharge") {
      if (effets.boucliers?.some((s) => s.login === e.login && s.until === e.endedAt! + SHIELD_MS)) return "idle";
      await this.write(addShield(effets, e.user, e.login, e.endedAt!));
      return "ended";
    }
    if (e.result || now < e.until + GRACE_MS) return "idle";
    await this.write({ "epreuve/result": "perdu", "epreuve/endedAt": STAMP, ...this.after(e, now) });
    return "ended";
  }
}
