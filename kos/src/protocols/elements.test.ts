import test from "node:test";
import assert from "node:assert/strict";
import { anchorOf, elementClock, idleOrder, MAX_STATES, movedTo, newElement, placeOf, resetMove, withMove, normalizeElement, parsePublicElement, reactionEnd, stateTimeline, stateWarnings, toPublic, type PublicElement, type Reaction } from "./elements.ts";
import { normalizeTimeline } from "./timeline.ts";

const st = (id: string, length: number, kind: "idle" | "reaction" = "idle", stay = false) => ({ id, kind, stay, tl: normalizeTimeline({ length }) });
const pub = (states: ReturnType<typeof st>[], reaction?: Reaction): PublicElement => ({ name: "P", x: 0, y: 0, scale: 1, seed: 7, ts: 1000, states, ...(reaction ? { reaction } : {}) });

test("idleOrder : tout le monde passe, jamais deux fois de suite, stable", () => {
  for (const n of [1, 2, 3, 5]) {
    let last = -1;
    for (let r = 0; r < 300; r++) {
      const o = idleOrder(n, 7, r);
      assert.deepEqual([...o].sort(), [...Array(n).keys()]);
      assert.deepEqual(o, idleOrder(n, 7, r));
      if (n > 1) assert.notEqual(o[0], last);
      last = o[n - 1];
    }
  }
  assert.ok(new Set(Array.from({ length: 50 }, (_, r) => idleOrder(4, 7, r).join())).size > 5);
});

test("elementClock : repos, réaction, puis retour au repos", () => {
  const states = [st("a", 2000), st("r", 3000, "reaction")];
  assert.deepEqual(elementClock(pub(states), 1500), { state: "a", t: 500, since: 500, reacting: false });
  const e = pub(states, { state: "r", seq: 1, ts: 5000 });
  assert.deepEqual(elementClock(e, 6000), { state: "r", t: 1000, since: 1000, reacting: true });
  assert.deepEqual(elementClock(e, 8100), { state: "a", t: 100, since: 100, reacting: false });
  assert.equal(reactionEnd(e), 8000);
  assert.equal(reactionEnd(pub(states)), 0);
});

test("elementClock : « reste » garde la dernière image", () => {
  const e = pub([st("a", 2000), st("r", 3000, "reaction", true)], { state: "r", seq: 1, ts: 5000 });
  const c = elementClock(e, 999999)!;
  assert.deepEqual([c.state, c.t, c.reacting], ["r", 3000, false]);
  assert.equal(elementClock(e, 7999)!.reacting, true);
});

test("elementClock : horloge en retard, réaction inconnue, aucun repos", () => {
  assert.deepEqual(elementClock(pub([st("a", 2000)]), 0), { state: "a", t: 0, since: 0, reacting: false });
  assert.equal(elementClock(pub([st("a", 2000)], { state: "x", seq: 1, ts: 5000 }), 6000)!.state, "a");
  assert.equal(elementClock(pub([st("r", 3000, "reaction")]), 2000), null);
});

test("elementClock : chaque repos est joué en entier, l'un après l'autre", () => {
  const e = pub([st("a", 700), st("b", 900), st("c", 1100)]);
  const runs: [string, number][] = [];
  for (let now = 1000; now < 1000 + 2700 * 20; now += 100) {
    const c = elementClock(e, now)!;
    if (c.t === 0) runs.push([c.state, 0]);
    runs[runs.length - 1][1] += 100;
  }
  assert.equal(runs.length, 60);
  const ms: Record<string, number> = { a: 700, b: 900, c: 1100 };
  runs.forEach(([s, len], i) => {
    assert.equal(len, ms[s]);
    if (i) assert.notEqual(s, runs[i - 1][0]);
  });
  const late = elementClock(e, 1000 + 12 * 3600e3)!;
  assert.ok(late.t >= 0 && late.t < 1100);
});

test("normalizeElement : valeurs bornées, 10 états, toujours un repos", () => {
  const e = normalizeElement("p", { name: "x".repeat(90), x: 9999, y: "?", scale: 50, states: Object.fromEntries(Array.from({ length: 14 }, (_, i) => [i, { id: `s${i}`, kind: "reaction" }])) });
  assert.deepEqual([e.name.length, e.x, e.y, e.scale, e.states.length], [60, 1920, 0, 4, 10]);
  assert.equal(e.states[0].kind, "idle");
  assert.equal(normalizeElement("p", null).states[0].kind, "idle");
});

test("stateTimeline et stateWarnings : ce qui n'est pas joué est retiré et signalé", () => {
  const tl = normalizeTimeline({ layers: [{ id: "o", kind: "obs" }, { id: "i", kind: "image" }], actions: [{ id: "s", type: "speak", text: "x" }, { id: "k", type: "kill" }, { id: "b", type: "sound", sound: "b" }] });
  const out = stateTimeline(tl);
  assert.deepEqual([out.layers.map((l) => l.id), out.actions.map((a) => a.id)], [["i"], ["b"]]);
  const w = stateWarnings({ id: "a", name: "A", kind: "idle", stay: false, timeline: tl }).join("\n");
  for (const re of [/OBS/, /parole|parler/i, /kill/i, /son/i]) assert.match(w, re);
  const ok = normalizeTimeline({ actions: [{ id: "b", type: "sound", sound: "b" }] });
  assert.deepEqual(stateWarnings({ id: "a", name: "A", kind: "reaction", stay: false, timeline: ok }), []);
  assert.deepEqual(stateWarnings({ id: "a", name: "A", kind: "idle", stay: false, timeline: normalizeTimeline({ actions: [{ id: "f", type: "smoke" }] }) }), []);
});

test("parsePublicElement : relit ce que toPublic écrit ; null si cassé", () => {
  const el = newElement("p", "Plante");
  const p = { ...toPublic(el, 7), ts: 1000 };
  const back = parsePublicElement(JSON.parse(JSON.stringify(p)))!;
  assert.equal(elementClock(back, 1500)!.t, 500);
  assert.deepEqual(anchorOf(back), { x: el.states[0].timeline.layers[0].keys[0].x, y: el.states[0].timeline.layers[0].keys[0].y });
  assert.equal(parsePublicElement(null), null);
  assert.equal(parsePublicElement({ name: "x" }), null);
  const r = parsePublicElement({ ...JSON.parse(JSON.stringify(p)), reaction: { state: "r", seq: 2, ts: 5, texts: { i0: "Bob" } } })!;
  assert.deepEqual(r.reaction, { state: "r", seq: 2, ts: 5, texts: { i0: "Bob" } });
});

test("après une réaction, le premier repos change d'une fois à l'autre", () => {
  const states = [st("a", 1000), st("b", 1000), st("c", 1000), st("d", 1000), st("r", 1000, "reaction")];
  const firsts = new Set(Array.from({ length: 12 }, (_, i) => elementClock(pub(states, { state: "r", seq: i + 1, ts: 5000 }), 6100)!.state));
  assert.ok(firsts.size >= 3, [...firsts].join());
});

test("stateWarnings : texte à trous dans un repos", () => {
  const timeline = normalizeTimeline({ layers: [{ id: "t", kind: "text", text: "Salut {pseudo}" }] });
  assert.match(stateWarnings({ id: "a", name: "A", kind: "idle", stay: false, timeline }).join(), /pseudo/);
  assert.deepEqual(stateWarnings({ id: "a", name: "A", kind: "reaction", stay: false, timeline }), []);
});

test("deux repos : celui qui suit une réaction change aussi", () => {
  const states = [st("a", 1000), st("b", 1000), st("r", 1000, "reaction")];
  assert.deepEqual([1, 2, 3].map((seq) => elementClock(pub(states, { state: "r", seq, ts: 5000 }), 6100)!.state).join(""), "aba");
});

test("un mouvement de base suit le premier repos ; personnalisé, il ne change plus", () => {
  const e = withMove(newElement("e", "Cookie"), "saute")!;
  assert.deepEqual(e.states.map((s) => [s.id, s.name, s.kind, s.move]), [["repos", "Au repos", "idle", undefined], ["mv-saute", "Saute", "reaction", "saute"]]);
  const moved = structuredClone(e);
  moved.states[0].timeline.layers[0].src = "cookie-girly";
  assert.equal(normalizeElement("e", moved).states[1].timeline.layers[0].src, "cookie-girly");
  delete moved.states[1].move;
  assert.equal(normalizeElement("e", moved).states[1].timeline.layers[0].src, "cookie-sub");
  assert.equal(resetMove(moved, "mv-saute").states[1].timeline.layers[0].src, "cookie-girly");
  assert.equal(resetMove(moved, "mv-saute").states[1].move, "saute");
});

test("un mouvement inconnu ou sur un repos est ignoré", () => {
  const e = withMove(newElement("e", "Cookie"), "saute")!;
  const odd = { ...e, states: [{ ...e.states[0], move: "saute" }, { ...e.states[1], move: "zz" }] };
  assert.deepEqual(normalizeElement("e", odd).states.map((s) => "move" in s), [false, false]);
});

test("withMove n'ajoute pas deux fois et respecte la limite d'états", () => {
  const e = withMove(newElement("e", "Cookie"), "saute")!;
  assert.equal(withMove(e, "saute"), e);
  const full = { ...e, states: Array.from({ length: MAX_STATES }, (_, i) => ({ ...e.states[0], id: `s${i}` })) };
  assert.equal(withMove(full, "saute"), null);
});

test("placeOf et movedTo : le centre visible, gardé dans l'écran", () => {
  const e = newElement("e", "C");
  assert.deepEqual(placeOf(e), { x: 1650, y: 850, w: 360 });
  assert.deepEqual(placeOf({ ...e, scale: 2 }), { x: 1650, y: 850, w: 720 });
  const at = (x: number, y: number) => (({ x, y }) => [x, y])(placeOf(movedTo(e, x, y)));
  assert.deepEqual(at(400, 300), [400, 300]);
  assert.deepEqual(at(-50, 5000), [0, 1080]);
  assert.deepEqual(placeOf({ ...e, states: [{ ...e.states[0], timeline: normalizeTimeline({}) }] }), { x: 960, y: 540, w: 300 });
});

test("newElement avec une image : entière à l'écran", () => {
  const box = (ratio: number) => {
    const l = newElement("e", "C", { src: "i1", ratio }).states[0].timeline.layers[0];
    return { ...l, bottom: l.keys[0].y + (l.width * ratio) / 2, top: l.keys[0].y - (l.width * ratio) / 2 };
  };
  const wide = box(0.5);
  assert.deepEqual([wide.kind, wide.src, wide.ratio, wide.width, wide.keys[0].y], ["image", "i1", 0.5, 360, 850]);
  const tall = box(5);
  assert.ok(tall.bottom <= 1080 && tall.top >= 0);
  assert.equal(newElement("e", "C", { src: "i1", ratio: NaN }).states[0].timeline.layers[0].ratio, 1);
  assert.equal(newElement("e", "C", { avatar: "cookie-girly" }).states[0].timeline.layers[0].src, "cookie-girly");
});
