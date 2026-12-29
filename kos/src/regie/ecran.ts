import { mountPokemmoOverlay } from "../modules/pokemmo/overlayDisplay";
import { watchBoard, watchItems, watchStrokes } from "../relog/room";
import { createRoomView } from "../relog/roomView";
import { el } from "../app/dom";

/** Morceau de page : `maj` à chaque changement du groupe, `stop` quand il quitte l'écran. */
export interface Bloc {
  el: HTMLElement;
  maj(): void;
  stop(): void;
}

/** Un écran de stream en petit, au format 16/9. */
export function cadreEcran(legende: string, ...dedans: HTMLElement[]): HTMLElement {
  const e = el("div", "ecran", "", el("span", "jeu", "ton jeu"), ...dedans);
  e.setAttribute("role", "img");
  e.setAttribute("aria-label", legende);
  return e;
}

/** La vraie équipe de l'overlay, réduite : ce qu'on règle ici est ce que verront les viewers. */
export function ecranPokemmo(id: string, legende: string): Bloc {
  const equipe = el("div");
  const scene = el("div", "scene", "", equipe);
  const e = cadreEcran(legende, scene);
  const taille = new ResizeObserver(() => (scene.style.transform = `scale(${e.clientWidth / 1920})`));
  taille.observe(e);
  const stop = mountPokemmoOverlay(equipe, id);
  return { el: e, maj() {}, stop: () => (taille.disconnect(), stop()) };
}

export function ecranSalon(salon: string, legende: string): Bloc {
  const couche = el("div");
  const e = cadreEcran(legende, couche);
  const vue = createRoomView(couche);
  const stops = [watchBoard(salon, (b) => vue.setBoard(b)), watchStrokes(salon, (m) => vue.setStrokes(m)), watchItems(salon, (m) => vue.setItems(m))];
  return { el: e, maj() {}, stop: () => stops.forEach((s) => s()) };
}
