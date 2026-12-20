import { test } from "node:test";
import assert from "node:assert/strict";
import { BLOCK_LABELS, recipeHasTimeout, blockSummary, clampNum, newBlock, cleanVarName, evalCond, evalConds, fillText, migrateProtocol, normalizeRecipe, pickBranch, sceneIdsUsed, type Block } from "./recipe.ts";
import { cookieTtsProtocol, tirTemplate } from "./model.ts";
import { normalizeTimeline, stepsToTimeline } from "./timeline.ts";

test("normalizeRecipe : tableaux vides supprimés par Firebase et objets indexés", () => {
  const r = normalizeRecipe({ 0: { type: "if", match: "all", conds: { 0: { left: "{message}", op: "eq", right: "a" } }, then: { 0: { type: "stop" } } }, 1: { type: "random", branches: [{ weight: 2 }] } });
  assert.equal(r.length, 2);
  assert.deepEqual((r[0] as any).else, []);
  assert.equal((r[0] as any).then[0].type, "stop");
  assert.deepEqual((r[1] as any).branches[0].blocks, []);
});

test("normalizeRecipe : type inconnu ignoré, profondeur > 5 coupée", () => {
  let deep: any = { type: "stop" };
  for (let i = 0; i < 7; i++) deep = { type: "repeat", times: "2", blocks: [deep] };
  assert.deepEqual(normalizeRecipe([{ type: "boom" }]), []);
  let b: any = normalizeRecipe([deep])[0];
  let depth = 1;
  while (b.blocks?.length) {
    b = b.blocks[0];
    depth++;
  }
  assert.ok(depth <= 5);
});

test("fillText : pseudo, message, var, hasard ; trou inconnu gardé", () => {
  const v = { user: "Kuro", message: "salut", vars: { morts: 3 }, rng: () => 0.5 };
  assert.equal(fillText("{pseudo}/{user} {message} {var:morts} {var:inconnue} {oups}", v), "Kuro/Kuro salut 3 {var:inconnue} {oups}");
  assert.equal(fillText("{hasard:1-6}", { ...v, rng: () => 0 }), "1");
  assert.equal(fillText("{hasard:1-6}", { ...v, rng: () => 0.999 }), "6");
});

test("evalCond : nombres comparés en nombres, textes sans casse, contient", () => {
  const v = { user: "Kuro", message: "J'ai PERDU", vars: { morts: 10 } };
  assert.equal(evalCond({ left: "{var:morts}", op: "ge", right: "9" }, v), true);
  assert.equal(evalCond({ left: "{var:morts}", op: "lt", right: "9" }, v), false);
  assert.equal(evalCond({ left: "{pseudo}", op: "eq", right: "kuro" }, v), true);
  assert.equal(evalCond({ left: "{message}", op: "has", right: "perdu" }, v), true);
  assert.equal(evalConds("any", [{ left: "a", op: "eq", right: "b" }, { left: "a", op: "eq", right: "a" }], v), true);
  assert.equal(evalConds("all", [], v), true);
});

test("pickBranch : poids", () => {
  assert.equal(pickBranch([3, 1], 0.74), 0);
  assert.equal(pickBranch([3, 1], 0.76), 1);
  assert.equal(pickBranch([0, 0], 0.5), -1);
  assert.equal(pickBranch([0, 5], 0.1), 1);
});

test("cleanVarName", () => {
  assert.equal(cleanVarName(" Morts Totales! "), "morts_totales");
  assert.equal(cleanVarName("!!!"), "");
});

test("migrateProtocol : mode simple → une scène m-{id} jouée en attendant", () => {
  const p = cookieTtsProtocol("abc");
  const { recipe, scene } = migrateProtocol(p);
  assert.deepEqual(recipe, [{ type: "scene", scene: "m-abc", wait: true }]);
  assert.equal(scene!.id, "m-abc");
  assert.equal(scene!.name, "Cookie TTS");
  assert.deepEqual(scene!.timeline, stepsToTimeline(p.steps));
});

test("migrateProtocol : recette déjà là → inchangée ; aucune étape → recette vide", () => {
  assert.deepEqual(migrateProtocol({ ...cookieTtsProtocol("a"), recipe: [{ type: "stop" }] }), { recipe: [{ type: "stop" }], scene: null });
  assert.deepEqual(migrateProtocol({ ...cookieTtsProtocol("a"), steps: [] }), { recipe: [], scene: null });
});

test("sceneIdsUsed : cherche dans les sous-listes", () => {
  const r: Block[] = [{ type: "random", branches: [{ weight: 1, blocks: [{ type: "scene", scene: "x", wait: true }] }] }, { type: "scene", scene: "y", wait: false }];
  assert.deepEqual(sceneIdsUsed(r).sort(), ["x", "y"]);
});

test("migrateProtocol : recette vidée (supprimée par Firebase) ne ressuscite pas les anciennes étapes", () => {
  const p = { ...cookieTtsProtocol("a"), format: 2 as const };
  assert.deepEqual(migrateProtocol(p), { recipe: [], scene: null });
});

test("fillText : {var:constructor} reste tel quel si la variable n'existe pas", () => {
  assert.equal(fillText("{var:constructor}", { user: "a", message: "", vars: {} }), "{var:constructor}");
  assert.equal(fillText("{var:constructor}", { user: "a", message: "", vars: { constructor: 4 } }), "4");
});

test("clampNum : 0 est une valeur valide, texte vide = valeur par défaut", () => {
  assert.equal(clampNum("0", 0, 2, 1), 0);
  assert.equal(clampNum("", 0, 2, 1), 1);
  assert.equal(clampNum("abc", 0, 2, 1), 1);
  assert.equal(clampNum("5", 0, 2, 1), 2);
  assert.equal(clampNum("0.2", 0.5, 2, 1), 0.5);
});

test("timeout : normalisation (bornes entières, onFail imbriqué)", () => {
  assert.deepEqual(normalizeRecipe([{ type: "timeout", duration: 0, impact: -3, reason: 7, onFail: { a: { type: "stop" } } }]), [
    { type: "timeout", duration: 1, impact: 0, reason: "7", onFail: [{ type: "stop" }] },
  ]);
  const [b] = normalizeRecipe([{ type: "timeout", duration: 9e9, impact: 9e9, reason: "r", onFail: [] }]);
  assert.ok(b.type === "timeout" && b.duration === 1209600 && b.impact === 1209600);
  const [c] = normalizeRecipe([{ type: "timeout", duration: 5.6 }]);
  assert.ok(c.type === "timeout" && c.duration === 6 && c.reason === "Tir K-OS de {tireur}" && c.impact === 0);
});

test("timeout : newBlock et libellé", () => {
  assert.deepEqual(newBlock("timeout"), { type: "timeout", duration: 5, impact: 0, reason: "Tir K-OS de {tireur}", onFail: [] });
  assert.equal(BLOCK_LABELS.timeout, "Twitch : timeout (tir)");
});

test("fillText : {cible} {tireur} {cri} sans second remplissage", () => {
  const v = { user: "A", message: "", vars: { x: 9 }, shot: { cible: "B", tireur: "A", cri: "{message} {var:x}" } };
  assert.equal(fillText("{tireur} > {cible} : {cri}", v), "A > B : {message} {var:x}");
  assert.equal(fillText("{cible}", { user: "A", message: "", vars: {} }), "{cible}");
});

test("sceneIdsUsed parcourt onFail du timeout", () => {
  const ids = sceneIdsUsed([{ type: "timeout", duration: 5, impact: 0, reason: "", onFail: [{ type: "scene", scene: "s1", wait: true }] }]);
  assert.ok(ids.includes("s1"));
});

test("blockSummary du timeout", () => {
  assert.equal(blockSummary({ type: "timeout", duration: 30, impact: 5, reason: "", onFail: [] }, () => null), "Timeout 30 s · impact 5 s");
  assert.equal(blockSummary({ type: "timeout", duration: 5, impact: 0, reason: "", onFail: [] }, () => null), "Timeout 5 s");
});

test("tirTemplate : Tir et Tir surchargé", () => {
  const f = tirTemplate("x", "feed");
  assert.deepEqual(f.protocol.trigger, { kind: "reward", rewardId: "", label: "Tir" });
  assert.deepEqual(normalizeRecipe(f.protocol.recipe), f.protocol.recipe);
  const tf = f.protocol.recipe![0];
  assert.ok(tf.type === "timeout" && tf.duration === 5 && tf.impact === 0);
  assert.ok(f.scene.timeline.actions.some((a) => a.type === "kill" && a.variant === "feed"));

  const { protocol: p, scene } = tirTemplate("x", "surcharge");
  assert.equal(p.trigger.kind === "reward" && p.trigger.label, "Tir surchargé");
  assert.equal(p.format, 2);
  assert.equal(p.cooldown, 0);
  assert.deepEqual(normalizeRecipe(p.recipe), p.recipe);
  const t = p.recipe![0];
  assert.ok(t.type === "timeout" && t.duration === 30 && t.impact === 5);
  assert.ok(sceneIdsUsed(p.recipe!).includes(scene.id));
  assert.ok(scene.timeline.actions.some((a) => a.type === "kill" && a.variant === "surcharge"));
  const sp = scene.timeline.actions.find((a) => a.type === "speak");
  assert.ok(sp && sp.type === "speak" && sp.text === "{cri}" && sp.t === 800 && sp.rate === 0.8 && sp.pitch === 0.6 && sp.caption === false);
  assert.deepEqual(normalizeTimeline(scene.timeline).actions, scene.timeline.actions);
});

// ----- Tranche 4 : blocs Mode et Pluie, {emote} -----
test("bloc mode : op gardé, op inconnu → on ; scène comptée", () => {
  const r = normalizeRecipe([{ type: "mode", op: "off", scene: "" }, { type: "mode", op: "x", scene: "s1" }]);
  assert.deepEqual(r, [{ type: "mode", op: "off", scene: "" }, { type: "mode", op: "on", scene: "s1" }]);
  assert.deepEqual(sceneIdsUsed(r), ["s1"]);
  assert.equal(blockSummary(r[0], () => null), "Éteindre le mode");
  assert.equal(blockSummary(r[1], () => "Club"), "Allumer le mode « Club »");
  assert.equal(BLOCK_LABELS.mode, "Mode");
});

test("bloc pluie : borné, résumé", () => {
  const [b] = normalizeRecipe([{ type: "emote-rain", count: 999, size: 0, durationMs: 4000, emote: "" }]);
  assert.deepEqual(b, { type: "emote-rain", emote: "", count: 150, durationMs: 4000, size: 0.5 });
  assert.equal(blockSummary(b, () => null), "Pluie d'emotes (150)");
  assert.equal(BLOCK_LABELS["emote-rain"], "Pluie d'emotes");
  assert.deepEqual(newBlock("emote-rain"), { type: "emote-rain", emote: "", count: 30, durationMs: 4000, size: 1 });
});

test("{emote} rempli, laissé tel quel sans emote", () => {
  assert.equal(fillText("{emote} !", { user: "a", message: "", vars: {}, emote: "Kappa" }), "Kappa !");
  assert.equal(fillText("{emote} !", { user: "a", message: "", vars: {} }), "{emote} !");
});

test("recipeHasTimeout : cherche aussi dans les sous-listes", () => {
  const t: Block = { type: "timeout", duration: 5, impact: 0, reason: "", onFail: [] };
  assert.equal(recipeHasTimeout([{ type: "wait", ms: 1 }]), false);
  assert.equal(recipeHasTimeout([t]), true);
  assert.equal(recipeHasTimeout([{ type: "repeat", times: "1", blocks: [{ type: "if", match: "all", conds: [], then: [], else: [t] }] }]), true);
  assert.equal(recipeHasTimeout([{ type: "random", branches: [{ weight: 1, blocks: [t] }] }]), true);
  assert.equal(recipeHasTimeout(undefined), false);
});

test("blocs Faire réagir et Élément : lus, réparés, résumés", () => {
  const r = normalizeRecipe([{ type: "element-react", element: "p", state: "r" }, { type: "element", op: "boom", element: "p" }, { type: "element", op: "hide", element: "p" }]);
  assert.deepEqual(r, [
    { type: "element-react", element: "p", state: "r", wait: false },
    { type: "element", op: "show", element: "p" },
    { type: "element", op: "hide", element: "p" },
  ]);
  const name = (id: string, state?: string) => (id !== "p" ? null : state === undefined ? "Plante" : state === "r" ? "pousse" : null);
  const sum = (b: Block) => blockSummary(b, () => null, name);
  assert.equal(sum(r[0]), "Faire bouger « Plante » → « pousse »");
  assert.equal(sum({ type: "element-react", element: "p", state: "r", wait: true }), "Faire bouger « Plante » → « pousse » (attendre la fin)");
  assert.equal(sum(newBlock("element-react")), "Faire bouger un élément (à choisir)");
  assert.equal(sum({ type: "element-react", element: "p", state: "", wait: false }), "Faire bouger « Plante » (à choisir)");
  assert.equal(sum({ type: "element-react", element: "p", state: "zz", wait: false }), "Faire bouger « Plante » : mouvement introuvable");
  assert.equal(sum({ type: "element-react", element: "q", state: "r", wait: false }), "Faire bouger : élément introuvable");
  assert.equal(sum(r[1]), "Mettre « Plante » à l'écran");
  assert.equal(sum(r[2]), "Retirer « Plante »");
  assert.equal(sum(newBlock("element")), "Élément (à choisir)");
});
