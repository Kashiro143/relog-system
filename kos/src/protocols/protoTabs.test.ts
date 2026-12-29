import assert from "node:assert/strict";
import test from "node:test";
import { parseTab } from "./protoTabs.ts";

test("onglet inconnu : Réactions", () => {
  assert.equal(parseTab(null), "reactions");
  assert.equal(parseTab("zz"), "reactions");
  assert.equal(parseTab("ecran"), "ecran");
  assert.equal(parseTab("medias"), "medias");
});
