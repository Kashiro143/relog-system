import { test } from "node:test";
import assert from "node:assert/strict";
import { runRecipe, type Runtime } from "./runner.ts";
import { MAX_BLOCKS, type Block } from "./recipe.ts";

type FakeRt = Runtime & { calls: string[]; logs: string[]; cancel(): void };

function makeRt(o: { user?: string; message?: string; vars?: Record<string, number | string>; rng?: () => number; missing?: string[]; timeout?: "ok" | "fail"; shot?: { cible: string; tireur: string; cri: string }; modeResult?: "ok" | "missing" | "not-loop" }): FakeRt {
  let t = 0;
  let stop = false;
  const rt: FakeRt = {
    user: o.user ?? "Test",
    message: o.message ?? "",
    vars: { ...(o.vars ?? {}) },
    calls: [],
    logs: [],
    cancel: () => (stop = true),
    setVar: () => {},
    playScene: async (id, wait) => {
      rt.calls.push(`scene ${id}${wait ? " wait" : ""}`);
      return o.missing?.includes(id) ? "missing" : "ok";
    },
    act: async (b) => {
      rt.calls.push(`act ${b.type}${"text" in b ? ` ${b.text}` : ""}`);
    },
    sleep: async (ms) => {
      rt.calls.push(`sleep ${ms}`);
      t += ms;
    },
    cancelled: () => stop,
    now: () => t,
    rng: o.rng ?? (() => 0),
    log: (_k, text) => rt.logs.push(text),
    mode: async (op, id) => {
      rt.calls.push(`mode ${op} ${id}`);
      return o.modeResult ?? "ok";
    },
    rain: async (f) => {
      rt.calls.push(`rain ${f.emote}|${f.count}|${f.durationMs}|${f.size}`);
    },
    react: async (id, state, wait) => {
      rt.calls.push(`react ${id} ${state}${wait ? " wait" : ""}`);
      if (wait) t += 100000;
    },
    element: async (op, id) => {
      rt.calls.push(`element ${op} ${id}`);
    },
    sceneName: (id) => (id === "club" ? "Club" : null),
    timeout: async (b) => {
      rt.calls.push(`timeout ${b.duration}`);
      return o.timeout === "fail" ? { ok: false, text: "refusé : absent" } : { ok: true, shot: o.shot ?? { cible: "Cible", tireur: rt.user, cri: "" } };
    },
  };
  return rt;
}

test("ordre des blocs et textes remplis", async () => {
  const rt = makeRt({ user: "Kuro", message: "yo" });
  await runRecipe([{ type: "terminal", text: "{pseudo}: {message}", raid: false, dur: 0 }, { type: "wait", ms: 500 }, { type: "scene", scene: "a", wait: true }], rt);
  assert.deepEqual(rt.calls, ["act terminal Kuro: yo", "sleep 500", "scene a wait"]);
});

test("variables : add, set depuis {message}, add sur texte = 0", async () => {
  const rt = makeRt({ message: "12", vars: { morts: 2, nom: "abc" } });
  await runRecipe([{ type: "var", name: "morts", op: "add", value: "1" }, { type: "var", name: "Score", op: "set", value: "{message}" }, { type: "var", name: "nom", op: "add", value: "1" }], rt);
  assert.equal(rt.vars.morts, 3);
  assert.equal(rt.vars.score, 12);
  assert.equal(rt.vars.nom, 1);
  assert.ok(rt.logs.some((l) => l.includes("nom")));
});

test("si / sinon", async () => {
  const rt = makeRt({ vars: { morts: 10 } });
  await runRecipe([{ type: "if", match: "all", conds: [{ left: "{var:morts}", op: "ge", right: "10" }], then: [{ type: "scene", scene: "boss", wait: true }], else: [{ type: "scene", scene: "normal", wait: true }] }], rt);
  assert.deepEqual(rt.calls, ["scene boss wait"]);
});

test("au hasard : une seule branche, selon rng", async () => {
  const rt = makeRt({ rng: () => 0.9 });
  await runRecipe([{ type: "random", branches: [{ weight: 1, blocks: [{ type: "scene", scene: "a", wait: true }] }, { weight: 1, blocks: [{ type: "scene", scene: "b", wait: true }] }] }], rt);
  assert.deepEqual(rt.calls, ["scene b wait"]);
});

test("répéter : borné à 100, nombre depuis variable", async () => {
  const rt = makeRt({ vars: { n: 3 } });
  await runRecipe([{ type: "repeat", times: "{var:n}", blocks: [{ type: "var", name: "c", op: "add", value: "1" }] }, { type: "repeat", times: "5000", blocks: [{ type: "var", name: "d", op: "add", value: "1" }] }], rt);
  assert.equal(rt.vars.c, 3);
  assert.equal(rt.vars.d, 100);
});

test("arrêter remonte à travers les imbrications", async () => {
  const rt = makeRt({});
  const r = await runRecipe([{ type: "repeat", times: "3", blocks: [{ type: "stop" }] }, { type: "scene", scene: "x", wait: true }], rt);
  assert.equal(r, "stopped");
  assert.deepEqual(rt.calls, []);
});

test("boucle qui s'emballe : plafond de blocs, pas de gel", async () => {
  let inner: Block = { type: "var", name: "x", op: "add", value: "1" };
  for (let i = 0; i < 4; i++) inner = { type: "repeat", times: "100", blocks: [inner] };
  const rt = makeRt({});
  assert.equal(await runRecipe([inner], rt), "limit");
  assert.ok((rt.vars.x as number) <= MAX_BLOCKS);
});

test("plus de 2 minutes hors scènes : limite", async () => {
  const rt = makeRt({});
  assert.equal(await runRecipe([{ type: "repeat", times: "100", blocks: [{ type: "wait", ms: 60000 }] }], rt), "limit");
});

test("scène introuvable : on continue", async () => {
  const rt = makeRt({ missing: ["gone"] });
  const r = await runRecipe([{ type: "scene", scene: "gone", wait: true }, { type: "scene", scene: "ok", wait: true }], rt);
  assert.equal(r, "done");
  assert.deepEqual(rt.calls, ["scene gone wait", "scene ok wait"]);
  assert.ok(rt.logs.some((l) => l.includes("introuvable")));
});

test("tout couper pendant une attente dans un répéter", async () => {
  const rt = makeRt({});
  rt.sleep = async () => {
    rt.cancel();
  };
  const r = await runRecipe([{ type: "repeat", times: "10", blocks: [{ type: "wait", ms: 1000 }, { type: "scene", scene: "x", wait: true }] }], rt);
  assert.equal(r, "cancelled");
  assert.ok(!rt.calls.includes("scene x wait"));
});

test("boucle qui s'emballe : rend la main au navigateur régulièrement", async () => {
  let inner: Block = { type: "var", name: "x", op: "add", value: "1" };
  for (let i = 0; i < 4; i++) inner = { type: "repeat", times: "100", blocks: [inner] };
  const rt = makeRt({});
  let yields = 0;
  rt.yieldNow = async () => {
    yields++;
  };
  await runRecipe([inner], rt);
  assert.ok(yields >= MAX_BLOCKS / 50 - 1, `yields=${yields}`);
});

test("variable nommée constructor : comptée normalement", async () => {
  const rt = makeRt({});
  const r = await runRecipe([{ type: "var", name: "constructor", op: "add", value: "1" }, { type: "terminal", text: "{var:constructor}", raid: false, dur: 0 }], rt);
  assert.equal(r, "done");
  assert.equal(rt.vars.constructor, 1);
  assert.deepEqual(rt.calls, ["act terminal 1"]);
});

test("scène introuvable : le message nomme la scène", async () => {
  const rt = makeRt({ missing: ["boss-final"] });
  await runRecipe([{ type: "scene", scene: "boss-final", wait: true }], rt);
  assert.ok(rt.logs.some((l) => l.includes("boss-final")), rt.logs.join(" | "));
});

test("nombre trop grand : la variable garde son ancienne valeur", async () => {
  const huge = "9".repeat(400);
  const rt = makeRt({ vars: { x: 1e308 } });
  await runRecipe([{ type: "var", name: "x", op: "add", value: "1" + huge.slice(1) }, { type: "var", name: "x", op: "set", value: huge }, { type: "var", name: "y", op: "set", value: "5" }], rt);
  assert.equal(rt.vars.x, 1e308);
  assert.ok(rt.logs.some((l) => l.includes("trop grand")), rt.logs.join(" | "));
  assert.equal(rt.vars.y, 5);
});

const tmo = (onFail: Block[] = []): Block => ({ type: "timeout", duration: 5, impact: 0, reason: "Tir de {tireur}", onFail });
const speak = (text: string): Block => ({ type: "speak", text, voice: "v", rate: 1, pitch: 1, caption: false });

test("timeout ok : les blocs suivants voient {tireur} et {cible}", async () => {
  const rt = makeRt({ timeout: "ok", shot: { cible: "B", tireur: "A", cri: "" } });
  const r = await runRecipe([tmo(), speak("{tireur} vise {cible}")], rt);
  assert.deepEqual(rt.calls, ["timeout 5", "act speak A vise B"]);
  assert.equal(r, "done");
  assert.deepEqual(rt.shot, { cible: "B", tireur: "A", cri: "" });
});

test("timeout refusé : onFail, puis arrêt", async () => {
  const rt = makeRt({ timeout: "fail" });
  const r = await runRecipe([tmo([speak("raté {user}")]), speak("jamais")], rt);
  assert.deepEqual(rt.calls, ["timeout 5", "act speak raté Test"]);
  assert.equal(r, "refused");
  assert.ok(rt.logs.some((l) => l.includes("refusé : absent")));
});

test("timeout refusé dans un repeat : arrêt au premier passage", async () => {
  const rt = makeRt({ timeout: "fail" });
  const r = await runRecipe([{ type: "repeat", times: "2", blocks: [tmo()] }], rt);
  assert.deepEqual(rt.calls, ["timeout 5"]);
  assert.equal(r, "refused");
});

// ----- Tranche 4 : blocs Mode et Pluie -----
test("bloc mode : allumé sans attendre, la recette continue", async () => {
  const rt = makeRt({});
  await runRecipe([{ type: "mode", op: "on", scene: "club" }, { type: "wait", ms: 10 }, { type: "mode", op: "off", scene: "" }], rt);
  assert.deepEqual(rt.calls, ["mode on club", "sleep 10", "mode off "]);
});

test("bloc mode : scène introuvable ou pas en boucle → message", async () => {
  const a = makeRt({ modeResult: "missing" });
  await runRecipe([{ type: "mode", op: "on", scene: "zz" }], a);
  assert.deepEqual(a.logs, ["Mode : scène introuvable."]);
  const b = makeRt({ modeResult: "not-loop" });
  await runRecipe([{ type: "mode", op: "on", scene: "club" }], b);
  assert.deepEqual(b.logs, ["Mode : la scène « Club » n'est pas en boucle."]);
  const c = makeRt({});
  await runRecipe([{ type: "mode", op: "on", scene: "" }], c);
  assert.deepEqual(c.calls, []);
});

test("bloc pluie : champs transmis", async () => {
  const rt = makeRt({});
  await runRecipe([{ type: "emote-rain", emote: "Kappa", count: 12, durationMs: 3000, size: 2 }], rt);
  assert.deepEqual(rt.calls, ["rain Kappa|12|3000|2"]);
});

test("Faire réagir et Élément : appelés, sautés s'il manque un choix, l'attente ne compte pas dans les 2 minutes", async () => {
  const rt = makeRt({});
  const r = await runRecipe(
    [
      { type: "element", op: "show", element: "p" },
      { type: "element", op: "hide", element: "" },
      { type: "element-react", element: "p", state: "", wait: false },
      { type: "element-react", element: "", state: "r", wait: false },
      { type: "element-react", element: "p", state: "r", wait: true },
      { type: "element-react", element: "p", state: "r", wait: true },
      { type: "element-react", element: "p", state: "r", wait: false },
    ],
    rt,
  );
  assert.equal(r, "done");
  assert.deepEqual(rt.calls, ["element show p", "react p r wait", "react p r wait", "react p r"]);
});
