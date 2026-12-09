import { ref, onValue, get, push, update, type Unsubscribe } from "firebase/database";
import { db } from "../firebase";
import { base } from "./data";
import { checkClip, isClipLink, type ClipMeta } from "./model";

// Bibliothèque de clips d'un membre : fichiers envoyés depuis le PC (encodés
// dans Firebase, jamais dans le dépôt) ou liens GIPHY / Imgur.
//   clipIndex/{id} = ClipMeta (liste légère)   clipData/{id} = « data:video/… »

export type ClipItem = ClipMeta & { id: string };

export function watchClips(actor: string, cb: (list: ClipItem[]) => void): Unsubscribe {
  return onValue(
    ref(db, `${base(actor)}/clipIndex`),
    (s) => {
      const raw = (s.val() ?? {}) as Record<string, ClipMeta>;
      cb(Object.entries(raw).map(([id, m]) => ({ ...m, id })).sort((a, b) => a.name.localeCompare(b.name)));
    },
    () => cb([]),
  );
}

/** Durée d'une vidéo, lue dans ses métadonnées. */
export function videoDuration(src: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    const t = setTimeout(() => reject(new Error("Vidéo illisible.")), 15000);
    v.onloadedmetadata = () => {
      clearTimeout(t);
      resolve(v.duration);
    };
    v.onerror = () => {
      clearTimeout(t);
      reject(new Error("Vidéo illisible."));
    };
    v.src = src;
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

const cleanClipName = (n: string) => n.replace(/[<>]/g, "").trim().slice(0, 40) || "clip";
const vol01 = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1));
const round = (d: number) => Math.round(d * 100) / 100;

export async function addClipFile(actor: string, file: File, name: string, vol: number): Promise<void> {
  const quick = checkClip({ type: file.type, size: file.size, duration: 0 });
  if (quick) throw new Error(quick);
  const data = await readDataUrl(file);
  const dur = await videoDuration(data);
  const err = checkClip({ type: file.type, size: file.size, duration: dur });
  if (err) throw new Error(err);
  const id = push(ref(db, `${base(actor)}/clipIndex`)).key!;
  const meta: ClipMeta = { name: cleanClipName(name || file.name.replace(/\.[^.]+$/, "")), kind: "file", dur: round(Math.max(0.01, dur)), vol: vol01(vol), size: file.size };
  await update(ref(db, base(actor)), { [`clipData/${id}`]: data, [`clipIndex/${id}`]: meta });
  cache.set(`${actor}/${id}`, Promise.resolve(data));
}

export async function addClipLink(actor: string, url: string, name: string, vol: number): Promise<void> {
  const u = url.trim().split("?")[0];
  if (!isClipLink(u)) throw new Error("Lien accepté : un MP4 de GIPHY (media.giphy.com) ou d'Imgur (i.imgur.com).");
  const dur = await videoDuration(u);
  const err = checkClip({ type: "video/mp4", size: 0, duration: dur });
  if (err) throw new Error(err);
  const id = push(ref(db, `${base(actor)}/clipIndex`)).key!;
  const meta: ClipMeta = { name: cleanClipName(name), kind: "link", url: u, dur: round(Math.max(0.01, dur)), vol: vol01(vol), size: 0 };
  await update(ref(db, base(actor)), { [`clipIndex/${id}`]: meta });
}

export function removeClip(actor: string, id: string) {
  cache.delete(`${actor}/${id}`);
  return update(ref(db, base(actor)), { [`clipIndex/${id}`]: null, [`clipData/${id}`]: null });
}

export const saveClipVolume = (actor: string, id: string, vol: number) => update(ref(db, `${base(actor)}/clipIndex/${id}`), { vol: vol01(vol) });

const cache = new Map<string, Promise<string>>();

/** Le fichier devient lisible quand le viewer lance le clip : on réessaie quelques fois le temps que le signal arrive. */
async function readClipData(actor: string, id: string): Promise<string> {
  for (let i = 0; i < 4; i++) {
    try {
      const s = await get(ref(db, `${base(actor)}/clipData/${id}`));
      return typeof s.val() === "string" ? (s.val() as string) : "";
    } catch {
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  return "";
}

/** Adresse lisible d'un clip (fichier téléchargé une seule fois). Vide s'il n'existe plus. */
export function clipSrc(actor: string, clip: ClipItem): Promise<string> {
  if (clip.kind === "link") return Promise.resolve(clip.url ?? "");
  const k = `${actor}/${clip.id}`;
  let p = cache.get(k);
  if (!p) {
    p = readClipData(actor, clip.id);
    cache.set(k, p);
    p.then((v) => v || cache.delete(k));
  }
  return p;
}
