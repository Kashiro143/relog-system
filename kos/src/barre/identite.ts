import type { Images, Visage } from "./visages";

// Qui habite ce K-OS. Le nom n'est écrit qu'ici ; ses images sont privées et
// arrivent après (visages.ts). Une version pour quelqu'un d'autre change ce fichier.

export const IDENTITE = { nom: "Kashiro" };
export type { Visage };

let images: Images = {};
export const setImages = (i: Images) => void (images = i);
export const imageOf = (v: Visage): string | undefined => images[v];

/** Remplace {moi} par le nom de la maison et {u} par le viewer. */
export const texte = (t: string, user = "") => t.replaceAll("{moi}", IDENTITE.nom).replaceAll("{u}", user);
