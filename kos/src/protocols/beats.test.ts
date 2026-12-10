import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DETECT, grooveClock, levelOf, safeAnchor, shouldPublish, TempoTracker } from "./beats.ts";

/** Trames toutes les 50 ms : niveau fort sur la trame la plus proche de chaque coup. */
function frames(beatTimes: number[], ms: number, frame = 50) {
  const out: { level: number; at: number }[] = [];
  const hits = new Set(beatTimes.map((b) => Math.round(b / frame)));
  for (let i = 0; i * frame < ms; i++) out.push({ level: hits.has(i) ? 0.8 : 0.05, at: i * frame });
  return out;
}
const pulses = (bpm: number, ms: number) => {
  const step = 60000 / bpm;
  const b: number[] = [];
  for (let t = 200; t < ms; t += step) b.push(t);
  return frames(b, ms);
};
function run(tr: TempoTracker, fs: { level: number; at: number }[]) {
  let last = null as ReturnType<TempoTracker["push"]> | null;
  let beats = 0;
  for (const f of fs) {
    last = tr.push(f.level, f.at);
    if (last.beat) beats++;
  }
  return { tempo: last?.tempo ?? null, beats };
}

for (const bpm of [120, 90, 150]) {
  test(`${bpm} BPM → ${bpm} ± 2`, () => {
    const { tempo } = run(new TempoTracker(), pulses(bpm, 8000));
    assert.ok(tempo, "tempo trouvé");
    assert.ok(Math.abs(tempo.bpm - bpm) <= 2, `bpm ${tempo.bpm}`);
  });
}

test("240 coups/min ramené dans 70–180", () => {
  const { tempo } = run(new TempoTracker({ ...DEFAULT_DETECT, minGapMs: 150 }), pulses(240, 8000));
  assert.ok(tempo);
  assert.ok(Math.abs(tempo.bpm - 120) <= 2, `bpm ${tempo.bpm}`);
});

test("silence → aucun coup, tempo null", () => {
  const fs = Array.from({ length: 160 }, (_, i) => ({ level: 0, at: i * 50 }));
  const r = run(new TempoTracker(), fs);
  assert.equal(r.beats, 0);
  assert.equal(r.tempo, null);
});

test("coups irréguliers → tempo null ou instable", () => {
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const b: number[] = [];
  for (let t = 200; t < 12000; t += 200 + rnd() * 700) b.push(t);
  const fs = frames(b, 12000);
  const tr = new TempoTracker();
  let at10: number | null = null;
  let at12: number | null = null;
  for (const f of fs) {
    const r = tr.push(f.level, f.at);
    if (f.at === 10000) at10 = r.tempo?.bpm ?? null;
    at12 = r.tempo?.bpm ?? null;
  }
  assert.ok(at10 === null || at12 === null || Math.abs(at10 - at12) > 5, `${at10} / ${at12}`);
});

test("délai minimal : deux pics à 100 ms → un seul coup", () => {
  const fs = frames([1000, 1100], 3000);
  const r = run(new TempoTracker(), fs);
  assert.equal(r.beats, 1);
});

test("silence 4 s après 120 BPM → tempo gardé", () => {
  const tr = new TempoTracker();
  run(tr, pulses(120, 8000));
  const quiet = Array.from({ length: 100 }, (_, i) => ({ level: 0, at: 8000 + i * 50 }));
  const { tempo } = run(tr, quiet);
  assert.ok(tempo);
  assert.ok(Math.abs(tempo.bpm - 120) <= 2);
});

test("tap : 4 appuis à 500 ms → 120, prioritaire 30 s sur la détection", () => {
  const tr = new TempoTracker();
  let t = null;
  for (const at of [0, 500, 1000, 1500]) t = tr.tap(at);
  assert.ok(t);
  assert.equal(Math.round(t.bpm), 120);
  const det = pulses(90, 8000).map((f) => ({ ...f, at: f.at + 2000 }));
  const { tempo } = run(tr, det);
  assert.equal(Math.round(tempo!.bpm), 120);
  // Après 30 s, la détection reprend.
  const later = pulses(90, 8000).map((f) => ({ ...f, at: f.at + 40000 }));
  const r2 = run(tr, later);
  assert.ok(Math.abs(r2.tempo!.bpm - 90) <= 2, `bpm ${r2.tempo!.bpm}`);
});

test("shouldPublish : seuils et une fois par seconde", () => {
  const prev = { bpm: 120, anchor: 1000 };
  assert.equal(shouldPublish(prev, { bpm: 120.5, anchor: 1020 }, 5000, 0), false);
  assert.equal(shouldPublish(prev, { bpm: 122, anchor: 1000 }, 5000, 0), true);
  assert.equal(shouldPublish(prev, { bpm: 120, anchor: 1080 }, 5000, 0), true);
  assert.equal(shouldPublish(prev, { bpm: 122, anchor: 1000 }, 5000, 4500), false);
  assert.equal(shouldPublish(null, { bpm: 120, anchor: 1000 }, 5000, 0), true);
});

test("shouldPublish : un anchor décalé d'un temps entier n'est pas un décalage", () => {
  assert.equal(shouldPublish({ bpm: 120, anchor: 1000 }, { bpm: 120, anchor: 3000 }, 5000, 0), false);
});

test("anchor jamais dans le futur", () => {
  const a = safeAnchor({ bpm: 120, anchor: 10_030 }, 10_000).anchor;
  assert.ok(a <= 9_950, `${a}`);
  assert.equal((10_030 - a) % 500, 0);
});

test("grooveClock : tempo publié ou départ de la scène", () => {
  assert.deepEqual(grooveClock(0, 100, { bpm: 120, anchor: 1000 }, 2000), { realMs: 1000, bpm: 120 });
  assert.deepEqual(grooveClock(500, 100, null, 2000), { realMs: 1500, bpm: 100 });
});

test("levelOf : max des canaux", () => {
  assert.equal(levelOf([[0.2, 0.5, 0.6], [0.4, 0.6, 0.7]]), 0.7);
  assert.equal(levelOf([]), 0);
  assert.equal(levelOf(null as unknown as number[][]), 0);
});

test("tap : un tempo tapé reste entre 70 et 180 BPM (règle 40–240)", () => {
  const fast = new TempoTracker();
  let t = null;
  for (const at of [0, 200, 400, 600]) t = fast.tap(at);
  assert.ok(t && t.bpm >= 70 && t.bpm <= 180, `rapide : ${t?.bpm}`);
  const slow = new TempoTracker();
  t = null;
  for (const at of [0, 1900, 3800, 5700]) t = slow.tap(at);
  assert.ok(t && t.bpm >= 70 && t.bpm <= 180, `lent : ${t?.bpm}`);
});

test("levelOf lit le niveau avant le volume d'OBS (source coupée ou très basse)", () => {
  // [magnitude × volume, crête × volume, crête avant le volume]
  assert.equal(levelOf([[0, 0, 0.6], [0.001, 0.002, 0.4]]), 0.6);
  // Ancien format sans 3e valeur : la magnitude.
  assert.equal(levelOf([[0.3, 0.5]]), 0.3);
});

test("musique mixée : coups 30 % au-dessus d'un fond fort → 120 BPM", () => {
  const tr = new TempoTracker();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let tempo = null;
  for (let at = 0; at <= 10000; at += 50) {
    const kick = at % 500 === 0;
    const level = kick ? 0.65 : 0.5 + (rnd() - 0.5) * 0.06;
    tempo = tr.push(level, at).tempo ?? tempo;
  }
  assert.ok(tempo, "aucun tempo");
  assert.ok(Math.abs(tempo.bpm - 120) < 2, `bpm ${tempo.bpm}`);
});

test("fond régulier sans coups : aucun tempo inventé", () => {
  const tr = new TempoTracker();
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let tempo = null;
  for (let at = 0; at <= 10000; at += 50) tempo = tr.push(0.5 + (rnd() - 0.5) * 0.06, at).tempo ?? tempo;
  assert.equal(tempo, null);
});
