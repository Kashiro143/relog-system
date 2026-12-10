import { test } from "node:test";
import assert from "node:assert/strict";
import { KILL_IMPACT_MS, KILL_MS, KILL_VOICE_MAX_MS, clampToHold, killAt, layerPlan, loopSpan, modeActions, modeClock, modeSurvives, outroActions, outroTime, previewEnd, setLoopMarks, normalizeTimeline, publicTimeline, sample, stepsToTimeline, upsertKey, type Layer } from "./timeline.ts";

const layer = (keys: Layer["keys"]): Layer => ({ id: "a", name: "A", kind: "avatar", src: "cookie-sub", width: 100, keys });
const k = (t: number, x: number, ease: Layer["keys"][number]["ease"] = "linear") => ({ t, x, y: 0, scale: 1, rot: 0, opacity: 1, ease });

test("sample : invisible avant la 1re clé, dernière pose après", () => {
  const l = layer([k(100, 0), k(200, 50)]);
  assert.equal(sample(l, 50), null);
  assert.equal(sample(l, 999)!.x, 50);
});

test("sample : interpolation linéaire au milieu", () => {
  assert.equal(sample(layer([k(0, 0), k(100, 100)]), 50)!.x, 50);
});

test("sample : step garde la valeur jusqu'à la clé suivante", () => {
  const l = layer([k(0, 0, "step"), k(100, 100)]);
  assert.equal(sample(l, 99)!.x, 0);
  assert.equal(sample(l, 100)!.x, 100);
});

test("sample : calque sans clé = invisible", () => {
  assert.equal(sample(layer([]), 0), null);
});

test("normalizeTimeline : données RTDB incomplètes", () => {
  const tl = normalizeTimeline({ layers: [{ id: "x", kind: "avatar" }] });
  assert.deepEqual(tl.actions, []);
  assert.deepEqual(tl.layers[0].keys, []);
  assert.ok(tl.length > 0);
  assert.deepEqual(normalizeTimeline(null).layers, []);
});

test("stepsToTimeline : le Cookie TTS", () => {
  const tl = stepsToTimeline([
    { type: "avatar-in", avatar: "cookie-sub", x: 63, y: 790, scale: 0.55, smoke: true, flip: true },
    { type: "wait", ms: 700 },
    { type: "speak", text: "{message}", voice: "Henri", rate: 1, pitch: 1, caption: true },
    { type: "wait", ms: 500 },
    { type: "avatar-out", smoke: true },
  ]);
  assert.equal(tl.layers.length, 1);
  assert.equal(tl.layers[0].kind, "avatar");
  assert.equal(tl.layers[0].flip, true);
  const speak = tl.actions.filter((a) => a.type === "speak");
  assert.equal(speak.length, 1);
  assert.equal(speak[0].t, 900 + 700);
  assert.equal(tl.actions.filter((a) => a.type === "smoke").length, 2);
  // Pose d'arrivée : centre de l'ancien carré (x, y = coin haut-gauche, côté 1425 × 0,55).
  const w = 1425 * 0.55;
  const p = sample(tl.layers[0], 900)!;
  assert.equal(Math.round(p.x), Math.round(63 + w / 2));
  assert.equal(Math.round(p.y), Math.round(790 + w / 2));
  assert.ok(tl.length >= 900 + 700 + 500 + 650);
});

test("clampToHold : ne dépasse pas une voix non libérée", () => {
  const tl = normalizeTimeline({ length: 5000, actions: [{ id: "s", t: 1000, type: "speak" }, { id: "s2", t: 3000, type: "speak" }] });
  assert.equal(clampToHold(tl, 0, 1500, false), 1000);
  assert.equal(clampToHold(tl, 1000, 1200, true), 1000);
  assert.equal(clampToHold(tl, 1000, 2500, false), 2500);
  assert.equal(clampToHold(tl, 1000, 3500, false), 3000);
});

test("upsertKey : met à jour une clé proche, sinon insère dans l'ordre", () => {
  const l = layer([k(0, 0), k(1000, 10)]);
  upsertKey(l, 1010, { x: 99 });
  assert.equal(l.keys.length, 2);
  assert.equal(l.keys[1].x, 99);
  upsertKey(l, 500, { x: 5 });
  assert.deepEqual(l.keys.map((q) => q.t), [0, 500, 1000]);
  assert.equal(l.keys[1].x, 5);
});

test("normalizeTimeline : fumigène avec réglages par défaut et bornes", () => {
  const tl = normalizeTimeline({ actions: [{ id: "f", t: 100, type: "smoke" }, { id: "g", t: 200, type: "smoke", dur: 99999, density: -4, color: "rouge", motion: "danse" }] });
  const [f, g] = tl.actions;
  assert.equal(f.type, "smoke");
  if (f.type !== "smoke" || g.type !== "smoke") return;
  assert.equal(f.dur, 1600);
  assert.equal(f.motion, "rise");
  assert.equal(f.layer, undefined);
  assert.equal(g.dur, 20000);
  assert.equal(g.density, 0.1);
  assert.equal(g.color, "#ebf0f8");
  assert.equal(g.motion, "rise");
});

test("actions son / Terminal / OBS : lues et bornées", () => {
  const tl = normalizeTimeline({
    actions: [
      { id: "s", t: 0, type: "sound", sound: "s1", name: "multikill-1", volume: 7, wait: true },
      { id: "m", t: 10, type: "terminal", text: "salut", dur: -5 },
      { id: "o", t: 20, type: "obs-source", scene: "Naruto event", source: "Fumigene", mode: "n'importe" },
      { id: "f", t: 30, type: "obs-filter", source: "Cam", filter: "Move", mode: "off" },
      { id: "x", t: 40, type: "inconnue" },
    ],
  });
  assert.deepEqual(tl.actions.map((a) => a.type), ["sound", "terminal", "obs-source", "obs-filter"]);
  const [s, m, o, f] = tl.actions;
  if (s.type !== "sound" || m.type !== "terminal" || o.type !== "obs-source" || f.type !== "obs-filter") return assert.fail();
  assert.equal(s.volume, 1);
  assert.equal(m.dur, 0);
  assert.equal(o.mode, "show");
  assert.equal(f.mode, "off");
});

test("clampToHold : un son « attendre la fin » suspend aussi la timeline", () => {
  const tl = normalizeTimeline({ length: 4000, actions: [{ id: "a", t: 500, type: "sound", sound: "s", wait: false }, { id: "b", t: 1000, type: "sound", sound: "s", wait: true }] });
  assert.equal(clampToHold(tl, 0, 2000, false), 1000);
});

test("stepsToTimeline : étapes son et OBS deviennent des actions au bon moment", () => {
  const tl = stepsToTimeline([
    { type: "sound", sound: "s1", name: "multikill", volume: 1, wait: false },
    { type: "wait", ms: 300 },
    { type: "obs-scene", scene: "Jeu" },
  ]);
  assert.deepEqual(tl.actions.map((a) => [a.type, a.t]), [["sound", 0], ["obs-scene", 300]]);
});

test("ancienne timeline : rien ne change", () => {
  const keys = [{ t: 0, x: 10, y: 20, scale: 1, rot: 0, opacity: 1, ease: "ease" as const }];
  const tl = normalizeTimeline({ length: 1000, layers: [{ id: "a", name: "A", kind: "avatar", src: "cookie-sub", width: 300, keys }] });
  const l = tl.layers[0];
  assert.equal(l.plan, undefined);
  assert.equal(l.groove, undefined);
  assert.equal(layerPlan(l), "ecran");
  assert.equal(tl.bpm, undefined);
  assert.deepEqual(l.keys, keys);
});

test("nouveaux calques normalisés", () => {
  const tl = normalizeTimeline({
    bpm: 999,
    layers: [
      { id: "c", kind: "crowd", plan: "devant", crowd: { count: 99, rows: 7, avatars: "x" }, groove: { kind: "jump", amount: 9, mult: 3 } },
      { id: "l", kind: "light", plan: "nimporte", light: { type: "laser", intensity: 5, color: "rouge" } },
      { id: "o", kind: "obs", obs: { scene: "S", source: "V" } },
      { id: "k", kind: "camera" },
    ],
  });
  const [c, l, o, k] = tl.layers;
  assert.equal(c.kind, "crowd");
  assert.equal(c.crowd!.count, 40);
  assert.equal(c.crowd!.rows, 3);
  assert.deepEqual(c.crowd!.avatars, []);
  assert.equal(c.groove!.amount, 2);
  assert.equal(c.groove!.mult, 1);
  assert.equal(c.plan, "devant");
  assert.equal(l.light!.type, "beam");
  assert.equal(l.light!.intensity, 1);
  assert.equal(l.light!.color, "#ffffff");
  assert.equal(l.plan, undefined);
  assert.equal(o.obs!.keep, false);
  assert.equal(o.obs!.source, "V");
  assert.equal(k.camera!.source, "K-OS Club");
  assert.equal(tl.bpm, 200);
});

test("publicTimeline retire obs et camera", () => {
  const tl = normalizeTimeline({ layers: [{ id: "a", kind: "avatar" }, { id: "o", kind: "obs", obs: { scene: "S", source: "V" } }, { id: "k", kind: "camera" }, { id: "l", kind: "light" }] });
  const pub = publicTimeline(tl);
  assert.deepEqual(pub.layers.map((l) => l.kind), ["avatar", "light"]);
  assert.equal(tl.layers.length, 4);
});

test("kill : normalisation avec valeurs par défaut", () => {
  const tl = normalizeTimeline({ actions: [{ id: "k", t: -5, type: "kill", variant: "x" }] });
  const a = tl.actions[0];
  assert.ok(a.type === "kill");
  assert.equal(a.t, 0);
  assert.equal(a.variant, "feed");
  assert.equal(a.shooter, "{tireur}");
  assert.equal(a.target, "{cible}");
  assert.equal(a.cry, "{cri}");
  assert.equal(a.duration, 5);
  assert.equal(a.sound, "");
  assert.ok(tl.length >= KILL_MS.feed);
});

test("kill : surcharge, durée de la timeline, textes coupés, publique", () => {
  const tl = normalizeTimeline({ actions: [{ id: "k", t: 0, type: "kill", variant: "surcharge", shooter: "x".repeat(300), cry: "c".repeat(300) }] });
  const a = tl.actions[0];
  assert.ok(a.type === "kill" && a.variant === "surcharge" && a.shooter.length === 120 && a.cry.length === 80);
  assert.ok(tl.length >= 9000);
  assert.equal(publicTimeline(tl).actions.length, 1);
  assert.deepEqual(normalizeTimeline({ actions: [killAt("z", 100, "surcharge")] }).actions[0], killAt("z", 100, "surcharge"));
  assert.ok(KILL_IMPACT_MS === 3600 && KILL_VOICE_MAX_MS === 15000 && KILL_MS.surcharge === 9000);
});

// ----- Tranche 4 : rythme musique, pluie, boucle -----
import { lapActions, loopLength, MIN_LOOP_MS } from "./timeline.ts";

test("rythme : music gardé, valeur inconnue retirée", () => {
  assert.equal(normalizeTimeline({ rhythm: "music" }).rhythm, "music");
  assert.equal(normalizeTimeline({ rhythm: "x" }).rhythm, undefined);
  assert.equal("rhythm" in normalizeTimeline({ rhythm: "bpm" }), false);
});

test("action pluie d'emotes : bornée", () => {
  const tl = normalizeTimeline({ actions: [{ id: "r", t: 100, type: "emote-rain", count: 999, size: 9, durationMs: 1, emote: "Kappa" }] });
  const a = tl.actions[0] as any;
  assert.equal(a.type, "emote-rain");
  assert.deepEqual({ emote: a.emote, count: a.count, size: a.size, durationMs: a.durationMs }, { emote: "Kappa", count: 150, size: 3, durationMs: 1000 });
});

test("boucle : 1 s minimum", () => {
  assert.equal(MIN_LOOP_MS, 1000);
  assert.equal(loopLength({ length: 300, layers: [], actions: [] }), 1000);
  assert.equal(loopLength({ length: 4200, layers: [], actions: [] }), 4200);
});

test("lapActions : action en fin de tour jouée une fois, action à 0 au début du tour", () => {
  const tl = normalizeTimeline({ length: 2000, actions: [{ id: "a", t: 0, type: "terminal", text: "x" }, { id: "b", t: 2000, type: "terminal", text: "y" }] });
  assert.deepEqual(lapActions(tl, 1990, 2000).map((a) => a.id), ["b"]);
  assert.deepEqual(lapActions(tl, -1, 10).map((a) => a.id), ["a"]);
  assert.deepEqual(lapActions(tl, 10, 1999).map((a) => a.id), []);
});

test("modeSurvives : un mode de test survit à la mise à jour de la bibliothèque", () => {
  assert.equal(modeSurvives({ sceneId: "a", test: true }, {}), true);
  assert.equal(modeSurvives({ sceneId: "a", test: true }, { a: { loop: false } }), true);
});

test("modeSurvives : un mode de la bibliothèque s'arrête si sa scène disparaît ou n'est plus en boucle", () => {
  assert.equal(modeSurvives({ sceneId: "a" }, { a: { loop: true } }), true);
  assert.equal(modeSurvives({ sceneId: "a" }, { a: { loop: false } }), false);
  assert.equal(modeSurvives({ sceneId: "a" }, {}), false);
});

test("previewEnd : en boucle, l'aperçu repart à 0 au lieu de s'arrêter", () => {
  assert.deepEqual(previewEnd(500, 500, true), { t: 0, stop: false, wrapped: true });
  assert.deepEqual(previewEnd(500, 500, false), { t: 500, stop: true, wrapped: false });
  assert.deepEqual(previewEnd(200, 500, true), { t: 200, stop: false, wrapped: false });
});

// ----- Mode : intro, boucle, sortie -----
const modeTl = (extra: Record<string, unknown> = {}) =>
  normalizeTimeline({
    length: 4000,
    actions: [
      { id: "i", type: "terminal", t: 0, text: "intro" },
      { id: "b", type: "terminal", t: 1000, text: "boucle" },
      { id: "m", type: "terminal", t: 2000, text: "milieu" },
      { id: "s", type: "terminal", t: 3500, text: "sortie" },
    ],
    ...extra,
  });
const ids = (a: { id: string }[]) => a.map((x) => x.id);

test("normalizeTimeline : repères de boucle gardés seulement s'ils sont valides", () => {
  const tl = modeTl({ loopStart: 1000, loopEnd: 3000 });
  assert.equal(tl.loopStart, 1000);
  assert.equal(tl.loopEnd, 3000);
  const bad = modeTl({ loopStart: 3000, loopEnd: 1000 });
  assert.equal(bad.loopStart, undefined);
  assert.equal(bad.loopEnd, undefined);
  const out = modeTl({ loopStart: -5, loopEnd: 99999 });
  assert.equal(out.loopStart, undefined);
  assert.equal(out.loopEnd, undefined);
});

test("loopSpan : sans repère, tout boucle et pas de sortie", () => {
  assert.deepEqual(loopSpan(modeTl()), { start: 0, end: 4000, period: 4000, outro: 0 });
  assert.deepEqual(loopSpan(normalizeTimeline({ length: 500 })), { start: 0, end: 500, period: MIN_LOOP_MS, outro: 0 });
});

test("loopSpan : intro avant le début, sortie après la fin", () => {
  assert.deepEqual(loopSpan(modeTl({ loopStart: 1000, loopEnd: 3000 })), { start: 1000, end: 3000, period: 2000, outro: 1000 });
});

test("modeClock : l'intro se joue une fois, puis la boucle repart au repère de début", () => {
  const tl = modeTl({ loopStart: 1000, loopEnd: 3000 });
  assert.deepEqual(modeClock(tl, 500), { t: 500, lap: -1 });
  assert.deepEqual(modeClock(tl, 1500), { t: 1500, lap: 0 });
  assert.deepEqual(modeClock(tl, 3500), { t: 1500, lap: 1 });
  assert.deepEqual(modeClock(tl, 5000), { t: 1000, lap: 2 });
});

test("modeActions : actions de l'intro une seule fois, de la boucle à chaque tour, jamais celles de la sortie", () => {
  const tl = modeTl({ loopStart: 1000, loopEnd: 3000 });
  let prev = null as ReturnType<typeof modeClock> | null;
  const seen: string[] = [];
  for (let el = 0; el <= 7200; el += 100) {
    const cur = modeClock(tl, el);
    seen.push(...ids(modeActions(tl, prev, cur)));
    prev = cur;
  }
  assert.deepEqual(seen, ["i", "b", "m", "b", "m", "b", "m", "b"]);
});

test("modeActions : sans repère, comme avant (tout rejoue à chaque tour)", () => {
  const tl = modeTl();
  let prev = null as ReturnType<typeof modeClock> | null;
  const seen: string[] = [];
  for (let el = 0; el <= 8000; el += 100) {
    const cur = modeClock(tl, el);
    seen.push(...ids(modeActions(tl, prev, cur)));
    prev = cur;
  }
  assert.deepEqual(seen, ["i", "b", "m", "s", "i", "b", "m", "s", "i"]);
});

test("outroTime et outroActions : la sortie part du repère de fin et se termine à la fin de la scène", () => {
  const tl = modeTl({ loopStart: 1000, loopEnd: 3000 });
  assert.equal(outroTime(tl, 0), 3000);
  assert.equal(outroTime(tl, 600), 3600);
  assert.equal(outroTime(tl, 1000), null);
  assert.deepEqual(ids(outroActions(tl, 3000, 3600)), ["s"]);
  assert.equal(outroTime(modeTl(), 0), null);
});

test("previewEnd : en boucle avec une intro, l'aperçu repart au début de la boucle", () => {
  assert.deepEqual(previewEnd(3000, 3000, true, 1000), { t: 1000, stop: false, wrapped: true });
});

test("setLoopMarks : repères bornés dans la scène, retirés au bord", () => {
  const tl = normalizeTimeline({ length: 4000 });
  setLoopMarks(tl, 1000, 3000);
  assert.equal(tl.loopStart, 1000);
  assert.equal(tl.loopEnd, 3000);
  setLoopMarks(tl, 3500, 3000);
  assert.equal(tl.loopStart, 2900);
  setLoopMarks(tl, 0, 9999);
  assert.equal(tl.loopStart, undefined);
  assert.equal(tl.loopEnd, undefined);
});
