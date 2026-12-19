/**
 * Appelle `beat` tout de suite puis à intervalle régulier, même quand la page
 * est cachée derrière le jeu : le navigateur ralentit les minuteries d'une page
 * cachée à une par minute, mais pas celles d'un Web Worker.
 */
export function startHeartbeat(beat: () => void, everyMs: number): () => void {
  beat();
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${everyMs})`], { type: "text/javascript" }));
    const worker = new Worker(url);
    worker.onmessage = beat;
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const t = setInterval(beat, everyMs);
    return () => clearInterval(t);
  }
}
