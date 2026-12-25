// OBS cache la page d'une scène qui n'est pas affichée, et le navigateur ralentit alors ses
// minuteries (une par seconde, puis une par minute). Les bugs s'y jouaient au ralenti, et on
// les retrouvait en changeant de scène. Les minuteries d'un ouvrier (Worker), elles, restent à
// l'heure : la page passe par lui, et chaque copie de la barre finit en même temps.

/** Au-delà des numéros du navigateur, pour ne jamais les confondre. */
const PREMIER = 1_000_000_000;

export function creerMinuteries(envoyer: (d: { id: number; ms?: number }) => void) {
  let n = PREMIER;
  const posees = new Map<number, () => void>();
  return {
    poser(fn: (...a: never[]) => unknown, ms?: number, ...args: unknown[]): number {
      const id = ++n;
      posees.set(id, () => fn(...(args as never[])));
      envoyer({ id, ms: ms && ms > 0 ? ms : 0 });
      return id;
    },
    /** Rend faux si ce numéro n'est pas à nous. */
    annuler(id: number | undefined): boolean {
      if (id === undefined || !posees.delete(id)) return false;
      envoyer({ id });
      return true;
    },
    sonner(id: number) {
      const fn = posees.get(id);
      posees.delete(id);
      fn?.();
    },
  };
}

const OUVRIER = `const t = new Map();
onmessage = ({ data: { id, ms } }) => {
  if (ms === undefined) return clearTimeout(t.get(id)), t.delete(id);
  t.set(id, setTimeout(() => (t.delete(id), postMessage(id)), ms));
};`;

/** Remplace setTimeout dans cette page. Sans Worker, rien ne change. */
export function garderLHeure() {
  let ouvrier: Worker;
  try {
    ouvrier = new Worker(URL.createObjectURL(new Blob([OUVRIER], { type: "text/javascript" })));
  } catch {
    return;
  }
  const natifs = { poser: window.setTimeout.bind(window), annuler: window.clearTimeout.bind(window) };
  const m = creerMinuteries((d) => ouvrier.postMessage(d));
  ouvrier.onmessage = (e: MessageEvent<number>) => m.sonner(e.data);
  window.setTimeout = ((fn: TimerHandler, ms?: number, ...a: unknown[]) =>
    typeof fn === "function" ? m.poser(fn as () => void, ms, ...a) : natifs.poser(fn, ms, ...a)) as typeof window.setTimeout;
  window.clearTimeout = ((id?: number) => void (m.annuler(id) || natifs.annuler(id))) as typeof window.clearTimeout;
}
