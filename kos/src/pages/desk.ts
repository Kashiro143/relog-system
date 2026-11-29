import { mountDesk } from "../desk/deskDisplay";
import { DEFAULT_DESK, normalizeDesk } from "../desk/model";
import { announceDesk } from "../layout/deskSignal";

// Source OBS « Bureau K-OS » : desk.html?u={membre}, 1920 × 1080, anonyme.
// ?demo=1 : aperçu sans Firebase ni chat (réglages lus dans l'URL : layout, intensity).

const q = new URLSearchParams(location.search);
const actorId = q.get("u") ?? "";
const demo = q.get("demo") === "1" || !actorId;
const desk = mountDesk(document.getElementById("desk")!, actorId, { live: !demo });

// L'overlay Re:log passe sur sa disposition « Bureau » tant que cette source est à l'écran.
if (!demo) announceDesk(actorId);

if (demo) {
  desk.apply(normalizeDesk({ ...DEFAULT_DESK, layout: q.get("layout") ?? "game", intensity: q.get("intensity") ?? "normal" }));
  // Pour l'aperçu / les tests dans un navigateur.
  (window as unknown as { kosDesk: typeof desk }).kosDesk = desk;
}
