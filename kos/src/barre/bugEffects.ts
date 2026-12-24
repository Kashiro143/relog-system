import { ADS } from "./bugContent";
import { BLEU_STYLE, bleu } from "./fx/bleu";
import type { Effect } from "./fx/kit";
import { MAJ_STYLE, maj } from "./fx/maj";
import { PLANTAGE_STYLE, plantage } from "./fx/plantage";
import { PROJECTILE_STYLE, preloadProjectile, projectile } from "./fx/projectile";
import { PUB_STYLE, pub } from "./fx/pub";
import { SCAN_STYLE, scan } from "./fx/scan";
import type { BugId } from "./model";

// Les bugs visuels, un fichier chacun dans fx/. Les pop-ups et le captcha sont des
// pannes (faultDisplay.ts), l'intrusion a son propre affichage.

export const EFFECTS: Partial<Record<BugId, Effect>> = {
  fakead: (fx) => pub(fx, fx.ad ?? ADS[fx.variant] ?? ADS[0]),
  scan,
  ecranbleu: bleu,
  projectile,
  crash: plantage,
  maj,
};
export const BUG_STYLE = PUB_STYLE + SCAN_STYLE + BLEU_STYLE + PROJECTILE_STYLE + PLANTAGE_STYLE + MAJ_STYLE;

/** Dès la notification : ce que le bug devra télécharger. */
export const preload = (bug: BugId) => void (bug === "projectile" && preloadProjectile());
