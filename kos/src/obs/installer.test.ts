import { test } from "node:test";
import assert from "node:assert/strict";
import { partOfUrl } from "./installer.ts";

test("overlay de plan ignoré", () => {
  assert.equal(partOfUrl("https://x/relog-system/overlay.html?u=abc&plan=fond", "abc"), null);
  assert.equal(partOfUrl("https://x/relog-system/overlay.html?plan=devant&u=abc", "abc"), null);
});

test("overlay normal reconnu", () => {
  assert.equal(partOfUrl("https://x/relog-system/overlay.html?u=abc", "abc"), "relog");
  assert.equal(partOfUrl("https://x/relog-system/overlay.html?u=abc&module=0", "abc"), "relog");
  assert.equal(partOfUrl("https://x/relog-system/module.html?u=abc", "abc"), "module");
  assert.equal(partOfUrl("https://x/relog-system/overlay.html?u=autre", "abc"), null);
});
