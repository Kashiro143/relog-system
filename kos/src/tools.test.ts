import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG, TOOL_GROUPS, isOn, obsItems, seedChoice, toolOfBlock, toolOfPage, toolState, type ToolId } from "./tools.ts";

test("nœud absent = tout allumé (overlay, ancien compte)", () => {
  for (const t of CATALOG) assert.equal(isOn(null, t.id), true);
});

test("choix enregistré, clé absente = valeur de départ", () => {
  assert.equal(isOn({}, "gif"), true);
  assert.equal(isOn({}, "knet"), false);
  assert.equal(isOn({ knet: true }, "knet"), true);
  assert.equal(isOn({ gif: false }, "gif"), false);
});

test("graine : propriétaire tout allumé, membre GIF + Salons", () => {
  assert.ok(Object.values(seedChoice(true)).every(Boolean));
  assert.equal(Object.keys(seedChoice(true)).length, 14);
  assert.equal(toolOfPage("recompenses")?.id, "recompenses");
  const m = seedChoice(false);
  assert.deepEqual(CATALOG.filter((t) => m[t.id]).map((t) => t.id), ["gif", "room"]);
});

test("verrou du propriétaire l'emporte", () => {
  assert.equal(toolState({ knet: true }, "knet", false), "locked");
  assert.equal(toolState({ knet: true }, "knet", true), "on");
  assert.equal(toolState({}, "knet", true), "off");
});

test("pages et blocs retrouvent leur outil", () => {
  assert.equal(toolOfPage("relog")?.id, "gif");
  assert.equal(toolOfPage("disposition"), undefined);
  assert.equal(toolOfBlock("signal")?.id, "terminal");
  assert.equal(toolOfPage("instances")?.id, "instances");
  assert.equal(toolOfBlock("avatar")?.id, "instances");
  assert.equal(toolOfBlock("instances")?.id, "instances");
});

test("OBS : seulement ce qui sert", () => {
  const only = (ids: ToolId[]) => (id: ToolId) => ids.includes(id);
  assert.deepEqual(
    obsItems(only(["bureau"]), false).map((i) => [i.id, i.wanted, i.reason]),
    [
      ["overlay", false, "aucun outil allumé"],
      ["module", false, "aucun module choisi"],
      ["bureau", true, ""],
      ["startingsoon", false, "outil éteint"],
      ["barre", false, "outil éteint"],
    ],
  );
  assert.deepEqual(obsItems(only(["barre"]), false).find((i) => i.id === "barre"), { id: "barre", wanted: true, reason: "" });
  assert.equal(toolOfPage("barre-dock")?.id, "barre");
  assert.equal(toolOfPage("notifs")?.id, "barre");
  assert.equal(toolOfPage("defense")?.id, "barre");
  assert.equal(obsItems(only(["gif"]), true).find((i) => i.id === "overlay")!.wanted, true);
  assert.equal(obsItems(only(["gif"]), true).find((i) => i.id === "module")!.wanted, true);
});

test("14 outils, ids uniques, chaque groupe non vide", () => {
  assert.equal(new Set(CATALOG.map((t) => t.id)).size, 14);
  for (const g of TOOL_GROUPS) assert.ok(CATALOG.some((t) => t.group === g.id));
});

test("Salons éteint cache aussi l'écran partagé du salon", () => {
  assert.deepEqual(CATALOG.find((t) => t.id === "room")!.layers, ["room-layer", "room-screen"]);
});

test("propriétaire : un outil absent de son choix enregistré reste allumé", () => {
  assert.equal(isOn({ gif: true }, "knet", true), true);
  assert.equal(isOn({ knet: false }, "knet", true), false);
  assert.equal(toolState({ gif: true }, "startingsoon", true, true), "on");
  assert.equal(isOn({ gif: true }, "knet"), false);
});
