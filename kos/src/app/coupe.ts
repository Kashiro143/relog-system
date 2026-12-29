// Tout couper et Reprendre : l'ordre des gestes et ce qu'il faut retenir pour tout
// remettre comme avant. Logique pure (coupe.test.ts) ; les accès sont dans coupeLive.ts.

export const SITE_PUBLIC = "https://kashiro143.github.io/relog-system/";
/**
 * Le site en ligne connaît relog/coupe depuis le 29/12 : ses sources se coupent
 * seules au signal. À false, K-OS les masquerait aussi dans OBS.
 */
const SITE_PUBLIC_A_JOUR = true;

export interface SourceObs {
  scene: string;
  /** Numéro de l'élément dans la scène. */
  id: number;
  nom: string;
  url: string;
  visible: boolean;
  /** OBS n'a pas su la décrire : peut-être une source K-OS. */
  illisible?: boolean;
}
export type Masque = Pick<SourceObs, "scene" | "id">;

/** Ce qui était allumé avant la coupure. */
export interface Avant {
  instances: boolean;
  /** Sources masquées par K-OS dans OBS : seules celles-là reviennent. */
  masques: Masque[];
}

export interface Bilan {
  fait: string[];
  rate: string[];
}

export interface Signal {
  on: boolean;
  at: number;
}

export interface CoupeCtx {
  lireAvant(): Avant | null;
  garderAvant(a: Avant | null): void;
  /** Prévient les autres pages et les sources OBS. Se termine quand la base a confirmé. */
  signaler(on: boolean): Promise<void>;
  etapes: { nom: string; faire(): Promise<unknown> }[];
  dejaCoupe(): boolean;
  instancesOn(): boolean;
  rallumerInstances(): Promise<unknown>;
  sources(): Promise<SourceObs[]>;
  montrer(m: Masque, visible: boolean): Promise<unknown>;
  /** Adresses du K-OS : le programme et le site public. */
  hotes: string[];
  /** Temps laissé à la base pour répondre (ms). */
  attente?: number;
}

const PAGES = /^(overlay|barre|desk)\.html([?#]|$)/;

/** Sources qui montrent ce qui vient des viewers. Le module et l'écran d'attente restent. */
export function aMasquer(items: SourceObs[], hotes: string[]): SourceObs[] {
  return items.filter((s) => s.visible && hotes.some((h) => s.url.startsWith(h) && PAGES.test(s.url.slice(h.length))));
}

/** Le signal le plus récent gagne : la base, ou ce PC quand internet est coupé. */
export function plusRecent(base: Signal | null, ici: Signal | null): boolean {
  if (!base || !ici) return (base ?? ici)?.on ?? false;
  return (ici.at > base.at ? ici : base).on;
}

/** Donné hors ligne puis perdu à la fermeture : le signal de ce PC est à renvoyer à la base. */
export function aRenvoyer(base: Signal | null, ici: Signal | null): boolean {
  return !!ici && ici.at > (base?.at ?? 0) && ici.on !== (base?.on ?? false);
}

export const SANS_REPONSE = "pas de réponse";

/** Ce qui n'a pas marché, en clair : l'essentiel d'abord, et une phrase pour toute la panne d'internet. */
export function phrases(b: Bilan): string[] {
  const muet = b.rate.filter((r) => r.endsWith(SANS_REPONSE));
  const refus = b.rate.filter((r) => /permission.denied/i.test(r));
  const reste = b.rate.filter((r) => !muet.includes(r) && !refus.includes(r));
  const masque = b.fait.some((f) => f.endsWith("masquée")) ? " Tes sources K-OS sont masquées dans OBS." : "";
  return [
    ...(refus.length ? [`Les pages K-OS ouvertes hors du programme n'ont pas pu être prévenues.${masque}`] : []),
    ...reste,
    ...(muet.length ? [`Internet ne répond pas.${masque} Le reste partira tout seul à son retour.`] : []),
  ];
}

/** Sans réponse, l'écriture reste en attente chez Firebase et partira au retour d'internet. */
function limite<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  const fin = new Promise<never>((_, non) => (t = setTimeout(() => non(new Error(SANS_REPONSE)), ms)));
  return Promise.race([p, fin]).finally(() => clearTimeout(t));
}

const noms = (l: SourceObs[]) => [...new Set(l.map((s) => `« ${s.nom} »`))].join(", ");
const memes = (a: Masque, b: Masque) => a.scene === b.scene && a.id === b.id;

async function tenter(b: Bilan, nom: string, p: () => Promise<unknown>, ms: number): Promise<boolean> {
  try {
    await limite(p(), ms);
    b.fait.push(nom);
    return true;
  } catch (e) {
    b.rate.push(`${nom} : ${(e as Error).message}`);
    return false;
  }
}

export async function toutCouper(ctx: CoupeCtx): Promise<Bilan> {
  const b: Bilan = { fait: [], rate: [] };
  const ms = ctx.attente ?? 3_000;
  // Déjà coupé : l'état d'avant est celui du premier clic. Sinon il ne reste que des sources à remontrer.
  const garde = ctx.lireAvant();
  const avant = ctx.dejaCoupe() && garde ? garde : { instances: ctx.instancesOn(), masques: garde?.masques ?? [] };
  ctx.garderAvant(avant);
  const [prevenu] = await Promise.all([tenter(b, "Signal aux outils", () => ctx.signaler(true), ms), ...ctx.etapes.map((e) => tenter(b, e.nom, e.faire, ms))]);

  const hotes = prevenu ? (SITE_PUBLIC_A_JOUR ? [] : [SITE_PUBLIC]) : ctx.hotes;
  if (!hotes.length) return b;
  try {
    const sources = await limite(ctx.sources(), ms);
    const visibles: SourceObs[] = [];
    for (const s of aMasquer(sources, hotes)) {
      try {
        await limite(ctx.montrer(s, false), ms);
      } catch {
        visibles.push(s);
        continue;
      }
      if (!avant.masques.some((m) => memes(m, s))) avant.masques.push({ scene: s.scene, id: s.id });
      // Noté au fur et à mesure : un arrêt au milieu n'oublie aucune source masquée.
      ctx.garderAvant(avant);
      b.fait.push(`Source « ${s.nom} » masquée`);
    }
    if (visibles.length) b.rate.push(`Encore visible dans OBS : ${noms(visibles)}. Masque-${visibles.length > 1 ? "les" : "la"} à la main.`);
    const flou = sources.filter((s) => s.illisible && s.visible);
    if (flou.length) b.rate.push(`OBS n'a pas su décrire : ${noms(flou)}. Regarde si c'est encore visible.`);
  } catch {
    b.rate.push(prevenu ? "OBS n'est pas relié : si une ancienne source K-OS est encore visible, masque-la à la main." : "Rien n'a pu être coupé dans OBS : masque tes sources K-OS à la main.");
  }
  return b;
}

export async function reprendre(ctx: CoupeCtx): Promise<Bilan> {
  const b: Bilan = { fait: [], rate: [] };
  const ms = ctx.attente ?? 3_000;
  const avant = ctx.lireAvant() ?? { instances: false, masques: [] };
  await tenter(b, "Signal aux outils", () => ctx.signaler(false), ms);
  const reste: Masque[] = [];
  for (const m of avant.masques) {
    try {
      await limite(ctx.montrer(m, true), ms);
      b.fait.push("Source remontrée");
    } catch {
      reste.push(m);
    }
  }
  if (reste.length) b.rate.push(`${reste.length} source${reste.length > 1 ? "s" : ""} encore masquée${reste.length > 1 ? "s" : ""} dans OBS : K-OS les remontrera quand OBS sera relié.`);
  if (avant.instances) await tenter(b, "Instances", ctx.rallumerInstances, ms);
  ctx.garderAvant(reste.length ? { instances: false, masques: reste } : null);
  return b;
}
