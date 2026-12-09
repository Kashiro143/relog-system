import { test } from "node:test";
import assert from "node:assert/strict";

// Faux Web Audio : chaque nœud accepte tout ; on note les déconnexions.
const disconnected: unknown[] = [];
function node(): any {
  const n: any = new Proxy(function () {}, {
    get(_t, k) {
      if (k === "disconnect") return () => disconnected.push(n);
      if (k === "connect") return (x: unknown) => x;
      if (k === "getChannelData") return () => new Float32Array(8);
      if (k === "currentTime") return 0;
      if (k === "sampleRate") return 8;
      if (k === "state") return "running";
      return node();
    },
    set: () => true,
    apply: () => node(),
  });
  return n;
}
(globalThis as any).AudioContext = class {
  constructor() { return node(); }
};

const { playNukeBoom, stopNukeBoom } = await import("./boomSynth.ts");

test("stopNukeBoom coupe l'explosion en cours (Tout couper)", () => {
  playNukeBoom(1);
  assert.equal(disconnected.length, 0);
  stopNukeBoom();
  assert.ok(disconnected.length >= 1);
  const n = disconnected.length;
  stopNukeBoom();
  assert.equal(disconnected.length, n);
});
