import { ref, onValue, get, push, update } from "firebase/database";
import { db } from "../firebase";

// Images et GIF des protocoles. Ils doivent être lisibles par l'overlay dans
// OBS, donc ils sont en ligne (Firebase), en lecture publique : ils passent en
// live de toute façon. Chacun écrit seulement les siens.
//   relog/media/{membre}/{id}      = { name, type, w, h, data }   (image encodée)
//   relog/mediaIndex/{membre}/{id} = { name, type, w, h, size }   (liste légère)

export interface MediaMeta {
  id: string;
  name: string;
  type: string;
  w: number;
  h: number;
  size: number;
}

export const MAX_MEDIA_BYTES = 2 * 1024 * 1024;
const TYPES = /^image\/(png|jpeg|gif|webp)$/;

export function watchMedia(actor: string, cb: (list: MediaMeta[]) => void) {
  return onValue(ref(db, `relog/mediaIndex/${actor}`), (snap) => {
    const raw = (snap.val() ?? {}) as Record<string, Omit<MediaMeta, "id">>;
    cb(Object.entries(raw).map(([id, m]) => ({ ...m, id })).sort((a, b) => a.name.localeCompare(b.name)));
  });
}

function readDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Lecture du fichier impossible."));
    r.readAsDataURL(file);
  });
}

function measure(url: string) {
  return new Promise<{ w: number; h: number }>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => reject(new Error("Image illisible."));
    img.src = url;
  });
}

export async function uploadMedia(actor: string, file: File): Promise<MediaMeta> {
  if (!TYPES.test(file.type)) throw new Error("Format accepté : PNG, JPEG, GIF ou WebP.");
  if (file.size > MAX_MEDIA_BYTES) throw new Error("Image trop lourde (2 Mo maximum).");
  const data = await readDataUrl(file);
  const { w, h } = await measure(data);
  const id = push(ref(db, `relog/mediaIndex/${actor}`)).key!;
  const name = file.name.replace(/\.[^.]+$/, "").slice(0, 80) || "image";
  await update(ref(db), {
    [`relog/media/${actor}/${id}`]: { name, type: file.type, w, h, data },
    [`relog/mediaIndex/${actor}/${id}`]: { name, type: file.type, w, h, size: file.size },
  });
  cache.set(`${actor}/${id}`, Promise.resolve(data));
  return { id, name, type: file.type, w, h, size: file.size };
}

export function deleteMedia(actor: string, id: string) {
  cache.delete(`${actor}/${id}`);
  return update(ref(db), { [`relog/media/${actor}/${id}`]: null, [`relog/mediaIndex/${actor}/${id}`]: null });
}

const cache = new Map<string, Promise<string>>();

/** Adresse affichable d'un média (téléchargé une seule fois). Vide s'il n'existe plus. */
export function mediaUrl(actor: string, id: string): Promise<string> {
  const k = `${actor}/${id}`;
  let p = cache.get(k);
  if (!p) {
    p = get(ref(db, `relog/media/${actor}/${id}/data`))
      .then((s) => (typeof s.val() === "string" ? (s.val() as string) : ""))
      .catch(() => "");
    cache.set(k, p);
    p.then((v) => v || cache.delete(k));
  }
  return p;
}
