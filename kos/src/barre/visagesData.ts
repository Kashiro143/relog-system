import { get, ref } from "firebase/database";
import { db } from "../firebase";
import { setImages } from "./identite";
import { pickKey, readImages, visagesPath } from "./visages";

/** Source OBS (anonyme) : les images de cette clé. Sans elles, les bugs marchent quand même. */
export async function loadVisages(actorId: string, key: string): Promise<void> {
  setImages(readImages((await get(ref(db, visagesPath(actorId, key)))).val()));
}

/** Pages du membre connecté : charge ses images et rend sa clé, s'il en a une. */
export async function loadMyVisages(actorId: string): Promise<string | null> {
  const all = (await get(ref(db, visagesPath(actorId)))).val();
  const key = pickKey(all);
  if (key) setImages(readImages(all[key]));
  return key;
}
