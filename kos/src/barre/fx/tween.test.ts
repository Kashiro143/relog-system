import { test } from "node:test";
import assert from "node:assert/strict";
import { tweenOn } from "./tween.ts";

/** Horloge à la main : `frames` false imite une source OBS cachée, qui ne dessine plus. */
function clock(frames = true) {
  const c = { t: 0, frame: null as (() => void) | null, late: null as { at: number; cb: () => void } | null };
  return {
    now: () => c.t,
    frame: (cb: () => void) => ((c.frame = cb), () => (c.frame = null)),
    later: (cb: () => void, ms: number) => ((c.late = { at: c.t + ms, cb }), () => (c.late = null)),
    go(ms: number) {
      c.t += ms;
      const f = c.frame;
      c.frame = null;
      if (frames) f?.();
      else c.frame = f;
      if (c.late && c.t >= c.late.at) c.late.cb();
    },
  };
}

test("tweenOn : avance avec l'horloge et finit exactement à 1", async () => {
  const c = clock();
  const seen: number[] = [];
  const done = tweenOn(c, 100, (p) => seen.push(p));
  c.go(50);
  c.go(70);
  await done;
  assert.deepEqual(seen, [0.5, 1]);
});

test("tweenOn : source cachée, aucune image : finit quand même", async () => {
  const c = clock(false);
  const seen: number[] = [];
  const done = tweenOn(c, 100, (p) => seen.push(p));
  c.go(60);
  c.go(100);
  await done;
  assert.deepEqual(seen, [1]);
});

test("tweenOn : arrêté en route, plus rien ne se dessine", async () => {
  const c = clock();
  const stop = new AbortController();
  const seen: number[] = [];
  const done = tweenOn(c, 100, (p) => seen.push(p), stop.signal);
  c.go(50);
  stop.abort();
  await assert.rejects(done);
  c.go(100);
  assert.deepEqual(seen, [0.5]);
});
