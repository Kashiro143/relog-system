// Une animation image par image qui finit toujours, même quand la source OBS est
// cachée et ne dessine plus. Sans DOM (testé par tween.test.ts).

export interface Clock {
  now(): number;
  /** Prochaine image. Rend de quoi l'annuler. */
  frame(cb: () => void): () => void;
  later(cb: () => void, ms: number): () => void;
}

/** Appelle draw(p) avec p de 0 à 1 ; le dernier appel vaut exactement 1. */
export function tweenOn(clock: Clock, ms: number, draw: (p: number) => void, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t0 = clock.now();
    let noFrame = () => {};
    let noLate = () => {};
    const end = () => {
      noFrame();
      noLate();
      signal?.removeEventListener("abort", abort);
    };
    const abort = () => {
      end();
      reject(signal!.reason);
    };
    const finish = () => {
      end();
      draw(1);
      resolve();
    };
    const step = () => {
      const p = (clock.now() - t0) / ms;
      if (p >= 1) return finish();
      draw(Math.max(0, p));
      noFrame = clock.frame(step);
    };
    if (signal?.aborted) return reject(signal.reason);
    signal?.addEventListener("abort", abort);
    noFrame = clock.frame(step);
    noLate = clock.later(finish, ms + 50);
  });
}
