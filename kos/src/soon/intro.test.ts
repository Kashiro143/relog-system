import { test } from "node:test";
import assert from "node:assert/strict";
import { endLine } from "./intro.ts";

test("endLine : le module du jeu, ou le système sans jeu", () => {
  assert.equal(endLine("Lost Ark"), "MODULE LOST ARK CHARGÉ");
  assert.equal(endLine("  "), "SYSTÈME EN LIGNE");
  assert.equal(endLine(""), "SYSTÈME EN LIGNE");
});
