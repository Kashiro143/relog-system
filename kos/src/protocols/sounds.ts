// Sons importés : gardés DANS CE NAVIGATEUR (IndexedDB d'Edge), jamais mis en
// ligne. C'est la page Protocoles (ouverte dans Edge, captée par OBS) qui les
// joue. Changer de PC ou vider les données du site = les réimporter.

export interface SoundMeta {
  id: string;
  name: string;
  type: string;
  size: number;
}

export const MAX_SOUND_BYTES = 20 * 1024 * 1024;
const DB_NAME = "kos-sounds";
const STORE = "sounds";

let dbp: Promise<IDBDatabase> | null = null;
function openDb() {
  dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbp = null;
      reject(req.error ?? new Error("Stockage du navigateur indisponible."));
    };
  });
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const req = run(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export type SoundRow = SoundMeta & { blob: Blob };
type Row = SoundRow;

export const allSounds = () => tx<Row[]>("readonly", (s) => s.getAll() as IDBRequest<Row[]>);
export async function putSound(row: Row) {
  await tx("readwrite", (s) => s.put(row));
  // L'ancien contenu du même son ne doit plus être joué.
  const u = urls.get(row.id);
  if (u) URL.revokeObjectURL(u);
  urls.delete(row.id);
}

/** Pourquoi ce fichier ne peut pas être gardé, ou null. */
export function soundProblem(name: string, type: string, size: number): string | null {
  if (!type.startsWith("audio/") && !/\.(ogg|mp3|wav|m4a|aac|opus|flac|webm)$/i.test(name)) return "Ce fichier n'est pas un son.";
  return size > MAX_SOUND_BYTES ? "Son trop lourd (20 Mo maximum)." : null;
}

export async function listSounds(): Promise<SoundMeta[]> {
  const rows = await allSounds();
  return rows.map(({ id, name, type, size }) => ({ id, name, type, size })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function addSound(file: File): Promise<SoundMeta> {
  const problem = soundProblem(file.name, file.type, file.size);
  if (problem) throw new Error(problem);
  const meta: SoundMeta = { id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: file.name.replace(/\.[^.]+$/, "").slice(0, 80), type: file.type || "audio/ogg", size: file.size };
  await tx("readwrite", (s) => s.put({ ...meta, blob: file } satisfies Row));
  return meta;
}

const urls = new Map<string, string>();

export async function deleteSound(id: string) {
  await tx("readwrite", (s) => s.delete(id));
  const u = urls.get(id);
  if (u) URL.revokeObjectURL(u);
  urls.delete(id);
}

async function soundUrl(id: string): Promise<string | null> {
  const cached = urls.get(id);
  if (cached) return cached;
  const row = await tx<Row | undefined>("readonly", (s) => s.get(id) as IDBRequest<Row | undefined>);
  if (!row) return null;
  const u = URL.createObjectURL(row.blob);
  urls.set(id, u);
  return u;
}

const playing = new Set<HTMLAudioElement>();
/** Augmente à chaque « Tout couper » : un son encore en chargement ne démarre plus. */
let generation = 0;

/** Joue un son ; la promesse se termine à la fin du son (ou s'il est introuvable). */
export async function playSound(id: string, volume: number): Promise<"ok" | "missing" | "error"> {
  const gen = generation;
  const url = await soundUrl(id).catch(() => null);
  if (!url) return "missing";
  if (gen !== generation) return "ok";
  const audio = new Audio(url);
  audio.volume = Math.max(0, Math.min(1, volume));
  playing.add(audio);
  return new Promise((resolve) => {
    const end = (r: "ok" | "error") => {
      playing.delete(audio);
      resolve(r);
    };
    audio.onended = () => end("ok");
    audio.onerror = () => end("error");
    audio.onpause = () => audio.ended || end("ok");
    audio.play().catch(() => end("error"));
  });
}

/** Coupe tous les sons en cours (bouton « Tout couper »). */
export function stopAllSounds() {
  generation++;
  for (const a of playing) a.pause();
  playing.clear();
}
