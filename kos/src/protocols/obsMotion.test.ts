import { test } from "node:test";
import assert from "node:assert/strict";
import { ObsAnimator, type ObsPort } from "./obsMotion.ts";
import { normalizeTimeline, type Timeline } from "./timeline.ts";

type Req = { type: string; data?: any };
const XF = { positionX: 100, positionY: 50, scaleX: 1, scaleY: 1, rotation: 0, alignment: 5, boundsType: "OBS_BOUNDS_NONE", boundsWidth: 0, boundsHeight: 0, boundsAlignment: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, sourceWidth: 400, sourceHeight: 400 };

function fakeObs(o: { program?: string; items?: Record<string, number> } = {}) {
  const reqs: Req[] = [];
  const xf = new Map<number, any>();
  const items = o.items ?? { "Live|Vtuber": 1, "Live|Autre": 2, "Live|K-OS Club": 3 };
  const state = { program: o.program ?? "Live", fail: false, delay: 0 };
  const port: ObsPort = {
    async request(type: string, data?: any) {
      reqs.push({ type, data });
      if (state.fail) throw new Error("parti");
      if (state.delay && type === "SetSceneItemTransform") await new Promise((r) => setTimeout(r, state.delay));
      switch (type) {
        case "GetVideoSettings":
          return { baseWidth: 1920, baseHeight: 1080 } as any;
        case "GetCurrentProgramScene":
          return { currentProgramSceneName: state.program } as any;
        case "GetSceneItemId": {
          const id = items[`${data.sceneName}|${data.sourceName}`];
          if (!id) throw new Error("introuvable");
          return { sceneItemId: id } as any;
        }
        case "GetSceneItemTransform":
          return { sceneItemTransform: { ...(xf.get(data.sceneItemId) ?? XF) } } as any;
        case "SetSceneItemTransform":
          xf.set(data.sceneItemId, { ...(xf.get(data.sceneItemId) ?? XF), ...data.sceneItemTransform });
          return {} as any;
      }
      return {} as any;
    },
  };
  return { port, reqs, xf, state };
}

function memStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

const key = (t: number, x: number) => ({ t, x, y: 540, scale: 1, rot: 0, opacity: 1, ease: "linear" });
const obsTl = (source = "Vtuber", keep = false): Timeline =>
  normalizeTimeline({ layers: [{ id: "o", kind: "obs", width: 400, obs: { scene: "Live", source, keep }, keys: [key(0, 500), key(1000, 1500)] }] });

function setup(o: Parameters<typeof fakeObs>[0] = {}) {
  const obs = fakeObs(o);
  const store = memStore();
  const logs: string[] = [];
  let now = 0;
  let t = 0;
  const clock = { t: () => t, realMs: () => t, now: () => now };
  const slow: number[] = [];
  const make = (port: ObsPort | null = obs.port) =>
    new ObsAnimator({ obs: () => port, store, key: "k", log: (_k, s) => logs.push(s), ticker: () => () => {}, onSlow: (f) => slow.push(f) });
  return { obs, store, logs, clock, slow, make, set: (v: { t?: number; now?: number }) => ((t = v.t ?? t), (now = v.now ?? now)) };
}

const sets = (reqs: Req[], id: number) => reqs.filter((r) => r.type === "SetSceneItemTransform" && r.data.sceneItemId === id);

test("anime puis remet la source à sa place", async () => {
  const s = setup();
  const a = s.make();
  await a.start(obsTl(), s.clock);
  s.set({ t: 0 });
  await a.frame();
  s.set({ t: 500 });
  await a.frame();
  const moving = sets(s.obs.reqs, 1);
  assert.equal(moving.length, 2);
  assert.equal(moving[1].data.sceneItemTransform.positionX, 1000);
  assert.equal(moving[1].data.sceneItemTransform.alignment, 0);
  await a.restore();
  const last = sets(s.obs.reqs, 1).at(-1)!.data.sceneItemTransform;
  assert.equal(last.positionX, 100);
  assert.equal(last.alignment, 5);
  assert.equal(last.sourceWidth, undefined);
  assert.equal(s.store.getItem("k"), null);
});

test("deux scènes à la suite : l'original reste celui d'avant la première", async () => {
  const s = setup();
  const a = s.make();
  await a.start(obsTl(), s.clock);
  s.set({ t: 1000 });
  await a.frame();
  await a.start(obsTl(), s.clock);
  await a.restore();
  const last = s.obs.xf.get(1);
  assert.equal(last.positionX, 100);
  assert.equal(last.alignment, 5);
});

test("élément plus ciblé par la scène suivante : remis tout de suite", async () => {
  const s = setup();
  const a = s.make();
  await a.start(obsTl("Vtuber"), s.clock);
  await a.frame();
  await a.start(obsTl("Autre"), s.clock);
  assert.equal(s.obs.xf.get(1).positionX, 100);
  await a.start(normalizeTimeline({ layers: [] }), s.clock);
  assert.equal(s.obs.xf.get(2)?.positionX ?? 100, 100);
  assert.equal(s.store.getItem("k"), null);
});

test("OBS parti pendant la remise : remis à la reconnexion", async () => {
  const s = setup();
  const a = s.make();
  await a.start(obsTl(), s.clock);
  s.set({ t: 1000 });
  await a.frame();
  s.obs.state.fail = true;
  await a.restore();
  assert.notEqual(s.store.getItem("k"), null);
  s.obs.state.fail = false;
  const b = s.make();
  await b.restorePending();
  assert.equal(s.obs.xf.get(1).positionX, 100);
  assert.equal(s.store.getItem("k"), null);
});

test("keep : pas remis", async () => {
  const s = setup();
  const a = s.make();
  await a.start(obsTl("Vtuber", true), s.clock);
  s.set({ t: 1000 });
  await a.frame();
  await a.restore();
  assert.equal(s.obs.xf.get(1).positionX, 1500);
  assert.equal(s.store.getItem("k"), null);
});

test("caméra : vise la scène programme au départ", async () => {
  const s = setup();
  const a = s.make();
  const tl = normalizeTimeline({ layers: [{ id: "c", kind: "camera", width: 1920, keys: [{ t: 0, x: 480, y: 270, scale: 0.5, rot: 0, opacity: 1, ease: "linear" }] }] });
  await a.start(tl, s.clock);
  s.obs.state.program = "Autre scène";
  await a.frame();
  const id = s.obs.reqs.find((r) => r.type === "GetSceneItemId")!;
  assert.equal(id.data.sceneName, "Live");
  assert.equal(id.data.sourceName, "K-OS Club");
  const set = sets(s.obs.reqs, 3)[0];
  assert.equal(set.data.sceneName, "Live");
  assert.equal(set.data.sceneItemTransform.positionX, 1920);
  assert.equal(set.data.sceneItemTransform.scaleX, 2);
});

test("cadence trop lente : onSlow appelé une fois", async () => {
  const s = setup();
  const a = s.make();
  await a.start(obsTl(), s.clock);
  for (let i = 0; i < 60; i++) {
    s.set({ now: i * 100 });
    await a.frame();
  }
  assert.equal(s.slow.length, 1);
  assert.ok(s.slow[0] < 20);
});

test("cadence normale : pas d'alerte", async () => {
  const s = setup();
  const a = s.make();
  await a.start(obsTl(), s.clock);
  for (let i = 0; i < 200; i++) {
    s.set({ now: i * 33 });
    await a.frame();
  }
  assert.equal(s.slow.length, 0);
});

test("OBS absent : message, aucune requête", async () => {
  const s = setup();
  const a = s.make(null);
  await a.start(obsTl(), s.clock);
  await a.frame();
  await a.restore();
  assert.ok(s.logs.some((l) => l.includes("OBS non connecté")));
  assert.equal(s.obs.reqs.length, 0);
});

test("source introuvable : nommée dans le journal", async () => {
  const s = setup();
  const a = s.make();
  await a.start(obsTl("Fantôme"), s.clock);
  assert.ok(s.logs.some((l) => l.includes("Fantôme") && l.includes("Live")), s.logs.join(" | "));
});

test("Tout couper puis scène tout de suite : l'original n'est pas perdu", async () => {
  const s = setup();
  const a = s.make();
  await a.start(obsTl(), s.clock);
  s.set({ t: 1000 });
  await a.frame();
  s.obs.state.delay = 5;
  const cut = a.restore(); // pas attendu, comme stopAll
  await a.start(obsTl(), s.clock);
  await cut;
  s.set({ t: 1000 });
  await a.frame();
  await a.restore();
  assert.equal(s.obs.xf.get(1).positionX, 100);
  assert.equal(s.store.getItem("k"), null);
});

test("Tout couper remet aussi les sources « garder »", async () => {
  const s = setup();
  const a = s.make();
  await a.start(obsTl("Vtuber", true), s.clock);
  s.set({ t: 500 });
  await a.frame();
  await a.restore(true);
  assert.equal(s.obs.xf.get(1).positionX, 100);
});

// ----- File et mode : deux animateurs qui se partagent les sources -----
function pair() {
  const s = setup();
  const store2 = memStore();
  const queue: ObsAnimator = new ObsAnimator({ obs: () => s.obs.port, store: s.store, key: "k", log: () => {}, ticker: () => () => {}, handOver: (k) => mode.drives(k) });
  const mode: ObsAnimator = new ObsAnimator({
    obs: () => s.obs.port,
    store: store2,
    key: "km",
    log: () => {},
    ticker: () => () => {},
    skip: (k) => queue.holds(k),
    original: (k) => queue.originalOf(k),
    handOver: (k) => queue.drives(k),
  });
  return { s, queue, mode };
}

test("skip : la source tenue par la file n'est pas écrite par le mode", async () => {
  const { s, queue, mode } = pair();
  await queue.start(obsTl(), s.clock);
  await mode.start(obsTl(), s.clock);
  assert.equal(queue.holds("Live|1"), true);
  const before = sets(s.obs.reqs, 1).length;
  await mode.frame();
  assert.equal(sets(s.obs.reqs, 1).length, before);
});

test("relâchée après la remise de la file : le mode réécrit sa pose", async () => {
  const { s, queue, mode } = pair();
  await queue.start(obsTl(), s.clock);
  await mode.start(obsTl(), s.clock);
  await queue.restore();
  assert.equal(queue.holds("Live|1"), false);
  s.set({ t: 500 });
  await mode.frame();
  assert.equal(sets(s.obs.reqs, 1).at(-1)!.data.sceneItemTransform.positionX, 1000);
});

test("original emprunté : le mode garde la place d'avant la file", async () => {
  const { s, queue, mode } = pair();
  await queue.start(obsTl(), s.clock);
  s.set({ t: 500 });
  await queue.frame();
  const reads = s.obs.reqs.filter((r) => r.type === "GetSceneItemTransform").length;
  await mode.start(obsTl(), s.clock);
  assert.equal(s.obs.reqs.filter((r) => r.type === "GetSceneItemTransform").length, reads);
  assert.equal(mode.originalOf("Live|1")?.positionX, 100);
});

test("arrêt du mode : la place d'origine revient", async () => {
  const { s, queue, mode } = pair();
  await queue.start(obsTl(), s.clock);
  await mode.start(obsTl(), s.clock);
  await queue.restore();
  s.set({ t: 500 });
  await mode.frame();
  await mode.restore(true);
  assert.equal(sets(s.obs.reqs, 1).at(-1)!.data.sceneItemTransform.positionX, 100);
  assert.equal(mode.originalOf("Live|1"), undefined);
});

test("tempo de l'horloge : remplace le BPM de la scène pour les mouvements en boucle", async () => {
  const s = setup();
  const a = s.make();
  const tl = normalizeTimeline({ bpm: 60, layers: [{ id: "o", kind: "obs", width: 400, obs: { scene: "Live", source: "Vtuber" }, groove: { kind: "jump", amount: 1, mult: 1 }, keys: [key(0, 500)] }] });
  // 250 ms à 120 BPM = un demi-temps : saut au plus haut ; à 60 BPM ce serait un quart.
  await a.start(tl, { t: () => 250, realMs: () => 250, now: () => 0, bpm: () => 120 });
  await a.frame();
  const y120 = sets(s.obs.reqs, 1).at(-1)!.data.sceneItemTransform.positionY;
  await a.start(tl, { t: () => 250, realMs: () => 250, now: () => 0 });
  await a.frame();
  const y60 = sets(s.obs.reqs, 1).at(-1)!.data.sceneItemTransform.positionY;
  assert.ok(y120 < y60, `${y120} / ${y60}`);
});

test("resume : démarré sans OBS, la reconnexion anime les sources", async () => {
  const s = setup();
  let port: ObsPort | null = null;
  const a = new ObsAnimator({ obs: () => port, store: s.store, key: "k", log: () => {}, ticker: () => () => {} });
  await a.start(obsTl(), s.clock);
  port = s.obs.port;
  await a.resume();
  s.set({ t: 500 });
  await a.frame();
  assert.equal(sets(s.obs.reqs, 1).at(-1)?.data.sceneItemTransform.positionX, 1000);
});

test("resume : sans scène en cours ou déjà animée, ne fait rien", async () => {
  const s = setup();
  const a = s.make();
  await a.resume();
  assert.equal(s.obs.reqs.length, 0);
  await a.start(obsTl(), s.clock);
  const n = s.obs.reqs.length;
  await a.resume();
  assert.equal(s.obs.reqs.length, n);
});

test("fin de commande pendant un mode : pas de saut à la place d'origine, le mode reprend", async () => {
  const { s, queue, mode } = pair();
  await mode.start(obsTl(), s.clock);
  await queue.start(obsTl(), s.clock);
  s.set({ t: 1000 });
  await queue.frame();
  const before = sets(s.obs.reqs, 1).length;
  await queue.restore();
  assert.equal(sets(s.obs.reqs, 1).length, before);
  assert.equal(queue.holds("Live|1"), false);
  await mode.restore(true);
  assert.equal(s.obs.xf.get(1).positionX, 100);
});

test("mode éteint pendant une commande : la commande garde la source, puis la remet à sa place", async () => {
  const { s, queue, mode } = pair();
  await mode.start(obsTl(), s.clock);
  await queue.start(obsTl(), s.clock);
  s.set({ t: 1000 });
  await queue.frame();
  await mode.restore(true);
  assert.equal(s.obs.xf.get(1).positionX, 1500);
  await queue.restore();
  assert.equal(s.obs.xf.get(1).positionX, 100);
});

test("Tout couper avec une commande et un mode en même temps : la source revient à sa place", async () => {
  const { s, queue, mode } = pair();
  await mode.start(obsTl(), s.clock);
  await queue.start(obsTl(), s.clock);
  s.set({ t: 1000 });
  await queue.frame();
  await Promise.all([queue.restore(true), mode.restore(true)]);
  assert.equal(s.obs.xf.get(1).positionX, 100);
  assert.equal(queue.originalOf("Live|1"), undefined);
  assert.equal(mode.originalOf("Live|1"), undefined);
});
