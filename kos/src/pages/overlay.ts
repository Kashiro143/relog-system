import { Kernel } from "../kernel";
import { mountTerminalDisplay } from "../modules/terminal/terminalDisplay";
import { watchMuted } from "../relog/overlayControl";
import { mountGifDisplay } from "../relog/gifDisplay";
import { mountRoomDisplay } from "../relog/roomDisplay";
import { mountStage } from "../relog/stage";
import { mountKnetDisplay } from "../knet/knetDisplay";
import { mountConsoleDisplay } from "../console/consoleDisplay";
import { mountDirectivesDisplay } from "../directives/directivesDisplay";
import { mountLayout } from "../layout/layout";
import { mountReactionsDisplay } from "../reactions/reactionsDisplay";
import { CATALOG } from "../tools";
import { watchActorTools } from "../toolsLive";

const container = document.getElementById("module-container") as HTMLIFrameElement;
// ?module=0 : le module (ex. équipe PokeMMO) est affiché par sa propre source OBS (module.html).
const params = new URLSearchParams(location.search);
const withModule = params.get("module") !== "0";
// ?preview=1 : aperçu dans la page Disposition, ne signale pas la présence du membre.
const kernel = new Kernel("overlay", { container, modules: withModule, presence: params.get("preview") !== "1" });

if (kernel.actorId) {
  const collective = document.getElementById("collective-layer")!;
  const roomDisplay = mountRoomDisplay(document.getElementById("room-layer")!, document.getElementById("video-layer")!, kernel.actorId, { screen: params.get("preview") !== "1" });
  mountTerminalDisplay(document.getElementById("signal-layer")!, kernel.actorId);
  mountStage(document.getElementById("stage-layer")!, kernel.actorId);
  mountKnetDisplay(document.getElementById("knet-layer")!, kernel.actorId);
  mountConsoleDisplay(document.getElementById("console-layer")!, kernel.actorId);
  const gifs = mountGifDisplay(document.getElementById("gif-layer")!, kernel.actorId);
  // Position de chaque bloc selon la disposition du profil (?disp=…), réglée dans disposition.html.
  mountReactionsDisplay(document.getElementById("react-layer")!, kernel.actorId);
  mountDirectivesDisplay(document.getElementById("directives-layer")!, kernel.actorId);
  mountLayout(kernel.actorId, {
    knet: document.getElementById("knet-layer"),
    signal: document.getElementById("signal-layer"),
    gifs: document.getElementById("gif-layer"),
    console: document.getElementById("console-layer"),
    reactions: document.getElementById("react-layer"),
    directives: document.getElementById("directives-layer"),
  });
  // Outils éteints (ou fermés par le propriétaire) : leur couche ne s'affiche pas.
  let muted = false;
  let watchOn = true;
  let gifOn = true;
  const applyVideo = () => {
    roomDisplay.setMuted(muted || !watchOn);
    gifs.setMuted(muted || !gifOn);
  };
  watchActorTools(kernel.actorId, (active) => {
    for (const t of CATALOG) for (const id of t.layers ?? []) {
      const el = document.getElementById(id);
      if (el) el.style.display = active(t.id) ? "" : "none";
    }
    watchOn = active("watch");
    gifOn = active("gif");
    applyVideo();
  });
  watchMuted(kernel.actorId, (value) => {
    muted = value;
    collective.style.display = muted ? "none" : "";
    applyVideo();
  });
}
