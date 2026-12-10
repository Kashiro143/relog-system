import { mountBarre } from "../barre/barreDisplay";
import { DEFAULT_BARRE, normalizeBarre } from "../barre/model";
import { watchActorTools } from "../toolsLive";

// Source OBS « Barre K-OS » : barre.html?u={membre}, 1920 × 1080, anonyme.
// ?demo=1 : aperçu sans Firebase ni chat (window.kosBarre pour les tests).

const q = new URLSearchParams(location.search);
const actorId = q.get("u") ?? "";
const demo = q.get("demo") === "1" || !actorId;
const root = document.getElementById("barre")!;
const barre = mountBarre(root, actorId, { live: !demo });

if (demo) {
  barre.apply(normalizeBarre({ ...DEFAULT_BARRE, current: { name: "Just Chatting", from: "dock" }, next: { n00: { name: "Lost Ark" }, n01: { name: "Game" } }, intensity: q.get("intensity") ?? "normal" }));
  (window as unknown as { kosBarre: typeof barre }).kosBarre = barre;
} else {
  // Outil éteint (ou fermé par le propriétaire) : la source reste dans OBS mais n'affiche rien.
  watchActorTools(actorId, (active) => (root.style.display = active("barre") ? "" : "none"));
}
