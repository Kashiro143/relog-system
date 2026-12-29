import type { ToolId } from "../tools";

/** Outils du site que le programme ne montre plus : la Barre fait déjà leur travail. */
export const HORS_PROGRAMME: readonly ToolId[] = ["bureau"];
/** Outils du groupe : toujours à allumer ou éteindre, mais on s'en sert depuis la Régie, sans ligne de menu. */
export const DANS_REGIE: readonly ToolId[] = ["gif", "room", "watch"];

/** Cette page est-elle affichée dans le programme K-OS (app.html), directement ou dans un cadre ? */
export function dansProgramme(): boolean {
  try {
    return window.top!.location.pathname.endsWith("/app.html");
  } catch {
    return false; // cadre d'un autre site
  }
}
