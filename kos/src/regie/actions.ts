import { ref, update } from "firebase/database";
import { db } from "../firebase";
import { createRoom } from "../relog/room";
import { createParty, deleteParty, startVideo, stopVideo, type RoomVideo } from "../relog/watch";
import { NOM_PARTY, ecritures, supprimerApres, type Donnees, type EnCours, type TypeActivite } from "./activites";

const ecrire = (w: Record<string, string | null>) => update(ref(db), w);

export interface Lancement {
  type: TypeActivite;
  qui: string[];
  video?: Pick<RoomVideo, "videoId" | "position" | "cell" | "width"> & { source: NonNullable<RoomVideo["source"]>; style: NonNullable<RoomVideo["style"]> };
  /** Salon existant, ou nom du salon à créer. */
  salon?: { id: string } | { nom: string };
}

/** Lance l'activité et rend sa clé. Un échec en route ne laisse rien derrière. */
export async function lancer(l: Lancement, moi: string): Promise<EnCours> {
  let cible = "";
  if (l.type === "watch") cible = await createParty(NOM_PARTY, moi);
  if (l.type === "salon" && l.salon) cible = "id" in l.salon ? l.salon.id : await createRoom(l.salon.nom, moi);
  try {
    await ecrire(ecritures(l.type, l.qui, cible));
    if (l.type === "watch" && l.video) await startVideo(cible, { ...l.video, by: moi });
  } catch (e) {
    if (l.type === "watch") {
      await ecrire(ecritures("watch", l.qui, null)).catch(() => {});
      await deleteParty(cible).catch(() => {});
    }
    throw e;
  }
  return { type: l.type, cle: cible ? `${l.type}:${cible}` : l.type, cible, nom: "", qui: l.qui };
}

export const ajouter = (a: EnCours, id: string) => ecrire(ecritures(a.type, [id], a.cible));

/** Retire ces personnes ; la vidéo s'arrête quand il ne reste plus personne. */
export async function retirer(a: EnCours, ids: string[], d: Donnees, moi: string): Promise<void> {
  const dernier = a.type === "watch" && a.qui.every((id) => ids.includes(id));
  const supprimer = dernier && supprimerApres(d, a.cible, moi);
  if (dernier && !supprimer) await stopVideo(a.cible).catch(() => {});
  await ecrire(ecritures(a.type, ids, null));
  if (supprimer) await deleteParty(a.cible);
}
