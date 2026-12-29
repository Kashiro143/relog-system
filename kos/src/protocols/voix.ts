// Les voix qui lisent le chat. Dans le programme : dix voix naturelles, calculées sur ce
// PC (programme/src-tauri/src/voix.rs), et celles de Windows. Ailleurs : celles du navigateur.

/** `id` : nom de la voix dans le modèle. */
export interface Voix {
  name: string;
  lang: string;
  id?: string;
}
export const NATURELLES: Voix[] = (["Homme", "Femme"] as const).flatMap((g) => [1, 2, 3, 4, 5].map((n) => ({ name: `K-OS ${g} ${n} (naturelle)`, lang: "fr-FR", id: `${g === "Homme" ? "M" : "F"}${n}` })));

/** Quand rien n'est choisi, dans l'ordre. */
export const SECOURS = [NATURELLES[0].name, "Microsoft Paul - French (France)"];
const CLE = "kos.voix";

const fr = (v: Voix) => /^fr/i.test(v.lang);

export function choisirVoix<V extends Voix>(voix: readonly V[], voulue: string, preferee: string | null): V | null {
  for (const nom of [voulue, preferee, ...SECOURS]) {
    const v = voix.find((x) => x.name === nom);
    if (v) return v;
  }
  return voix.find(fr) ?? null;
}

export function voixPreferee(): string | null {
  try {
    return localStorage.getItem(CLE);
  } catch {
    return null;
  }
}
export const garderVoix = (nom: string) => localStorage.setItem(CLE, nom);

// ---------- Voix naturelles du programme ----------

/** Posé par app.ts sur la fenêtre du programme : les outils sont dans des cadres. */
export interface MoteurVoix {
  charger(): Promise<unknown>;
  couper(texte: string): Promise<string[]>;
  /** Un WAV, vide s'il n'y a rien à prononcer. */
  dire(texte: string, voix: string, vitesse: number): Promise<ArrayBuffer>;
}
const moteur = (): MoteurVoix | undefined => {
  try {
    return (window.top as Window & { kosVoix?: MoteurVoix }).kosVoix;
  } catch {
    return undefined; // cadre d'un autre site
  }
};
/** Évite l'attente au premier message. */
export const chaufferVoix = () => moteur()?.charger().catch(() => {});

export function voixDisponibles(): Voix[] {
  const navigateur = "speechSynthesis" in window ? speechSynthesis.getVoices() : [];
  return [...(moteur() ? NATURELLES : []), ...navigateur];
}
export const voixFrancaises = () => voixDisponibles().filter(fr);

const borne = (v: number) => Math.max(0.5, Math.min(2, v));
/** Le modèle ne règle que la vitesse : la hauteur se fait en jouant le son plus ou moins vite. */
export function lecture(rate: number, pitch: number): { vitesse: number; tours: number } {
  const tours = borne(pitch);
  return { vitesse: borne(rate / tours), tours };
}

/** Joue les morceaux dans l'ordre ; le suivant se calcule pendant que l'autre parle. */
export async function suivreMorceaux<T>(morceaux: string[], calculer: (m: string) => Promise<T>, jouer: (son: T) => Promise<void>, vivant: () => boolean): Promise<void> {
  let suite = morceaux.length ? calculer(morceaux[0]) : null;
  for (let i = 0; suite && vivant(); i++) {
    const son = await suite;
    if (!vivant()) return;
    suite = i + 1 < morceaux.length ? calculer(morceaux[i + 1]) : null;
    // L'erreur est relevée au tour suivant, pas pendant la lecture.
    suite?.catch(() => {});
    await jouer(son);
  }
}

// ---------- Parler ----------

export interface Ton {
  voice: string;
  rate: number;
  pitch: number;
  volume: number;
}

/** Change à chaque « taire » : tout ce qui parlait ou attendait s'arrête. */
let tour = 0;
let arreter: (() => void) | null = null;
/** Les voix parlent l'une après l'autre. */
let file: Promise<void> = Promise.resolve();
/** Sons calculés d'avance. */
const prets = new Map<string, Promise<ArrayBuffer>>();
const cle = (texte: string, id: string, vitesse: number) => `${id}|${vitesse}|${texte}`;
const choisie = (ton: Ton) => choisirVoix(voixDisponibles(), ton.voice, voixPreferee());

/** Texte qui sera lu bientôt : son début se calcule tout de suite. */
export function preparerVoix(texte: string, ton: Ton): void {
  const id = choisie(ton)?.id;
  const m = moteur();
  if (!id || !m) return;
  const { vitesse } = lecture(ton.rate, ton.pitch);
  const mien = tour;
  m.couper(texte).then(([debut]) => {
    if (!debut || tour !== mien) return;
    const son = m.dire(debut, id, vitesse);
    son.catch(() => {}); // relevée à la lecture
    prets.set(cle(debut, id, vitesse), son);
  }, () => {});
}

/** Coupe la voix en cours. */
export function taire(): void {
  tour++;
  prets.clear();
  arreter?.();
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}

/** Lit le texte et attend la vraie fin de la voix. `erreur` : ce qui n'a pas marché, en clair. */
export function parler(texte: string, ton: Ton, erreur: (t: string) => void = () => {}): Promise<void> {
  const mien = tour;
  return (file = file.then(() => (tour === mien ? lire(texte, ton, erreur, mien) : undefined)));
}

async function lire(texte: string, ton: Ton, erreur: (t: string) => void, mien: number): Promise<void> {
  const voix = choisie(ton);
  const m = moteur();
  if (voix?.id && m) {
    try {
      return await naturelle(texte, voix.id, ton, m, () => tour === mien);
    } catch (e) {
      if (tour !== mien) return;
      erreur(`La voix naturelle n'a pas marché (${String((e as Error)?.message ?? e)}) : la voix de Windows la remplace.`);
    }
  }
  return navigateur(texte, ton, erreur);
}

async function naturelle(texte: string, id: string, ton: Ton, m: MoteurVoix, vivant: () => boolean) {
  const { vitesse, tours } = lecture(ton.rate, ton.pitch);
  const calculer = (t: string) => {
    const c = cle(t, id, vitesse);
    const pret = prets.get(c);
    prets.delete(c);
    return pret ?? m.dire(t, id, vitesse);
  };
  await suivreMorceaux(await m.couper(texte), calculer, (wav) => jouer(wav, ton.volume, tours), vivant);
}

function jouer(wav: ArrayBuffer, volume: number, tours: number): Promise<void> {
  if (!wav.byteLength) return Promise.resolve();
  return new Promise((ok, non) => {
    const url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
    const a = new Audio(url);
    a.volume = Math.max(0, Math.min(1, volume));
    a.preservesPitch = false;
    a.playbackRate = tours;
    let faite = false;
    const fin = (e?: Error) => {
      if (faite) return;
      faite = true;
      clearTimeout(garde);
      if (arreter === stop) arreter = null;
      URL.revokeObjectURL(url);
      if (e) non(e);
      else ok();
    };
    const stop = () => (a.pause(), fin());
    // Sortie audio débranchée en pleine phrase : la file ne reste pas bloquée.
    const garde = setTimeout(stop, 10_000 + wav.byteLength / 88 / tours);
    arreter = stop;
    a.onended = () => fin();
    a.onerror = () => fin(new Error("son illisible"));
    a.play().catch((e: Error) => fin(e));
  });
}

function navigateur(texte: string, ton: Ton, erreur: (t: string) => void): Promise<void> {
  return new Promise((ok) => {
    if (!("speechSynthesis" in window)) {
      erreur("Ce navigateur ne sait pas lire à voix haute.");
      return ok();
    }
    const u = new SpeechSynthesisUtterance(texte);
    const voix = choisirVoix(speechSynthesis.getVoices(), ton.voice, voixPreferee());
    if (voix) u.voice = voix;
    u.lang = voix?.lang ?? "fr-FR";
    u.rate = ton.rate;
    u.pitch = ton.pitch;
    u.volume = ton.volume;
    // Sécurité : certaines voix en ligne n'envoient jamais « fin ». Le délai compte depuis le
    // vrai début de la voix ; si elle ne démarre jamais, on abandonne après 15 s.
    let garde = setTimeout(ok, 15_000);
    const fin = () => (clearTimeout(garde), ok());
    u.onstart = () => {
      clearTimeout(garde);
      garde = setTimeout(ok, 8_000 + texte.length * 120);
    };
    u.onend = fin;
    u.onerror = fin;
    speechSynthesis.speak(u);
  });
}

export function essayerVoix(nom: string, erreur: (t: string) => void): Promise<void> {
  taire();
  return parler("Salut, c'est la voix de ton K-OS. Prêt pour le live ?", { voice: nom, rate: 1, pitch: 1, volume: 1 }, erreur);
}
