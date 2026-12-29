import { allSounds, putSound, soundProblem, type SoundRow } from "./sounds.ts";

// Emporter ses sons d'un navigateur à l'autre, en un seul fichier. Les identifiants
// sont gardés : les recettes retrouvent leurs sons.
// Fichier : une ligne de titre, une ligne JSON (la liste), puis les sons bout à bout.

export type Son = SoundRow;
const TITRE = "KOS-SONS1\n";

export async function emballer(sons: Son[]): Promise<Blob> {
  const liste = sons.map((s) => ({ id: s.id, name: s.name, type: s.type, size: s.blob.size }));
  return new Blob([TITRE, JSON.stringify(liste), "\n", ...sons.map((s) => s.blob)], { type: "application/octet-stream" });
}

export async function deballer(f: Blob): Promise<{ sons: Son[]; refuses: string[] }> {
  const faux = new Error("Ce fichier n'est pas un fichier de sons K-OS.");
  if ((await f.slice(0, TITRE.length).text()) !== TITRE) throw faux;
  // La liste est courte : on lit le début seulement, pas tous les sons.
  const debut = new Uint8Array(await f.slice(TITRE.length, TITRE.length + 1024 * 1024).arrayBuffer());
  const fin = debut.indexOf(10);
  let liste: unknown;
  try {
    liste = JSON.parse(new TextDecoder().decode(debut.subarray(0, fin)));
  } catch {
    throw faux;
  }
  if (fin < 0 || !Array.isArray(liste)) throw faux;

  const sons: Son[] = [];
  const refuses: string[] = [];
  let ici = TITRE.length + fin + 1;
  for (const x of liste as Record<string, unknown>[]) {
    const { id, name, type, size } = x ?? {};
    // Une taille fausse décale tout le reste : on s'arrête là.
    if (typeof id !== "string" || typeof name !== "string" || typeof type !== "string" || !Number.isInteger(size) || (size as number) < 0) throw faux;
    const blob = f.slice(ici, ici + (size as number), type);
    ici += size as number;
    // Un .webm ou un .ogg de son peut être annoncé « video/ » par Windows.
    const son = /^[\w-]{1,60}$/.test(id) && /^(audio\/|video\/(webm|ogg|mp4)$)/.test(type);
    const souci = !son ? "ce n'est pas un son" : blob.size !== size ? "fichier incomplet" : soundProblem(name, "audio/", blob.size);
    if (souci) refuses.push(`${name.slice(0, 80)} : ${souci}`);
    else sons.push({ id, name: name.slice(0, 80), type, size: blob.size, blob });
  }
  return { sons, refuses };
}

export const exporterSons = async (): Promise<Blob> => emballer(await allSounds());

export async function importerSons(f: File): Promise<{ ajoutes: number; refuses: string[] }> {
  const { sons, refuses } = await deballer(f);
  for (const s of sons) await putSound({ ...s, blob: new Blob([await s.blob.arrayBuffer()], { type: s.type }) });
  return { ajoutes: sons.length, refuses };
}
