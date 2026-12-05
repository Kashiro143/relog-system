import type { Ticker } from "./obsMotion.ts";

// Cadence du moteur. Les minuteurs d'une page réduite ou cachée sont très
// ralentis par le navigateur ; ceux d'un Web Worker beaucoup moins. On lance
// donc le minuteur dans un petit worker, avec un repli sur setInterval.

const WORKER_CODE = `let id = null;
onmessage = (e) => {
  if (id !== null) clearInterval(id);
  id = e.data > 0 ? setInterval(() => postMessage(0), e.data) : null;
};`;

export function workerTicker(): Ticker {
  return (fn, ms) => {
    let worker: Worker | null = null;
    let url = "";
    try {
      url = URL.createObjectURL(new Blob([WORKER_CODE], { type: "text/javascript" }));
      worker = new Worker(url);
      worker.onmessage = () => fn();
      worker.postMessage(ms);
    } catch {
      worker = null;
      if (url) URL.revokeObjectURL(url);
    }
    if (!worker) {
      const id = setInterval(fn, ms);
      return () => clearInterval(id);
    }
    const w = worker;
    return () => {
      w.postMessage(0);
      w.terminate();
      URL.revokeObjectURL(url);
    };
  };
}
