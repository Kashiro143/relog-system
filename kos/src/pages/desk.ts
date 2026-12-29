import { watchCoupe } from "../app/coupeLive";
import { mountDesk } from "../desk/deskDisplay";
import { DEFAULT_DESK, normalizeDesk } from "../desk/model";
import { announceDesk } from "../layout/deskSignal";
import { watchActorTools } from "../toolsLive";

// Source OBS « Bureau K-OS » : desk.html?u={membre}, 1920 × 1080, anonyme.
// ?demo=1 : aperçu sans Firebase ni chat (réglages lus dans l'URL : layout, intensity).

const q = new URLSearchParams(location.search);
const actorId = q.get("u") ?? "";
const demo = q.get("demo") === "1" || !actorId;
const desk = mountDesk(document.getElementById("desk")!, actorId, { live: !demo });

// L'overlay Re:log passe sur sa disposition « Bureau » tant que cette source est à l'écran.
// Bureau éteint (ou fermé par le propriétaire) : la source reste dans OBS mais
// n'affiche rien, et ne fait plus passer l'overlay sur sa disposition « Bureau ».
let bureauOn = true;
if (!demo) {
  watchCoupe(actorId, (on) => desk.setCoupe(on));
  announceDesk(actorId, () => bureauOn);
  watchActorTools(actorId, (active) => {
    bureauOn = active("bureau");
    // La Barre K-OS allumée prend le relais de la barre des tâches et des alertes du Bureau.
    desk.setHandover(active("barre"));
    document.getElementById("desk")!.style.display = bureauOn ? "" : "none";
  });
}

if (demo) {
  desk.apply(normalizeDesk({ ...DEFAULT_DESK, layout: q.get("layout") ?? "game", intensity: q.get("intensity") ?? "normal" }));
  // Pour l'aperçu / les tests dans un navigateur.
  (window as unknown as { kosDesk: typeof desk }).kosDesk = desk;
}
