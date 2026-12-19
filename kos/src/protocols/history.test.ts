import { test } from "node:test";
import assert from "node:assert/strict";
import { History } from "./history.ts";

test("annuler puis rétablir", () => {
  const h = new History("a");
  assert.equal(h.canUndo, false);
  assert.equal(h.undo(), null);
  h.commit("b");
  h.commit("c");
  assert.equal(h.undo(), "b");
  assert.equal(h.undo(), "a");
  assert.equal(h.undo(), null);
  assert.equal(h.redo(), "b");
  assert.equal(h.redo(), "c");
  assert.equal(h.redo(), null);
});

test("un état identique n'ajoute pas d'étape", () => {
  const h = new History("a");
  assert.equal(h.commit("a"), false);
  assert.equal(h.canUndo, false);
});

test("modifier après un retour efface le « rétablir »", () => {
  const h = new History("a");
  h.commit("b");
  h.undo();
  h.commit("c");
  assert.equal(h.canRedo, false);
  assert.equal(h.undo(), "a");
});

test("pile bornée", () => {
  const h = new History("0", 3);
  for (let i = 1; i <= 10; i++) h.commit(String(i));
  let last = "";
  for (let s = h.undo(); s !== null; s = h.undo()) last = s;
  assert.equal(last, "7");
});
