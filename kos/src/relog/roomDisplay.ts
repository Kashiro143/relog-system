import { watchMyRoom, watchBoard, watchStrokes, watchItems, watchCursors } from "./room";
import { createRoomView } from "./roomView";
import { createVideoLayer } from "./videoLayer";
import { watchMyParty, watchVideo, watchVolume } from "./watch";
import { watchActors } from "../registry";
import { createScreenShare, newObsViewerId } from "./screenShare";
import type { Unsubscribe } from "firebase/database";

/**
 * Overlay OBS : le salon de dessin rejoint (dessins / textes / GIF, dessus),
 * l'écran qu'un membre y partage s'il l'a permis (tout au fond) et,
 * indépendamment, la vidéo de la watch-party rejointe (entre les deux).
 * screen: false : sans l'écran partagé (aperçu : évite un envoi vidéo de plus).
 */
export function mountRoomDisplay(root: HTMLElement, videoRoot: HTMLElement, actorId: string, opts: { screen?: boolean } = {}): { setMuted(muted: boolean): void } {
  const view = createRoomView(root);
  const video = createVideoLayer(videoRoot);
  // Sœur de la couche vidéo, juste dessous : la vidéo et les dessins passent devant.
  const screen = document.createElement("video");
  screen.id = "room-screen"; // caché avec l'outil Salons (tools.ts)
  Object.assign(screen, { muted: true, autoplay: true, playsInline: true, hidden: true });
  screen.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:contain;";
  videoRoot.before(screen);
  const viewerId = newObsViewerId();
  const showScreen = (stream: MediaStream | null) => {
    screen.srcObject = stream;
    screen.hidden = !stream;
    if (stream) screen.play().catch(() => {});
  };
  let actors: Record<string, { color?: string; name?: string }> = {};
  let roomStops: Unsubscribe[] = [];
  let partyStop: Unsubscribe | null = null;

  watchActors((data) => {
    actors = data;
  });
  watchVolume(actorId, (v) => video.setVolume(v));

  watchMyRoom(actorId, (room) => {
    roomStops.forEach((stop) => stop());
    roomStops = [];
    view.clear();
    if (!room) return;
    roomStops = [
      watchBoard(room, (b) => view.setBoard(b)),
      watchStrokes(room, (m) => view.setStrokes(m)),
      watchItems(room, (m) => view.setItems(m)),
      watchCursors(room, (c) => view.setCursors(c)),
    ];
    if (opts.screen !== false) {
      const share = createScreenShare(room, viewerId, {
        onRemote: showScreen,
        onSharer: () => {},
        onError: (msg) => console.warn("[K-OS]", msg),
      });
      roomStops.push(() => share.destroy());
    }
  });

  watchMyParty(actorId, (party) => {
    partyStop?.();
    partyStop = null;
    video.setVideo(null);
    if (!party) return;
    partyStop = watchVideo(party, (v) => video.setVideo(v, v ? { color: actors[v.by]?.color, name: actors[v.by]?.name || v.by } : undefined));
  });

  // Bouton panique : la couche est masquée, mais le son de la vidéo doit aussi se couper.
  return { setMuted: (muted) => video.setMuted(muted) };
}
