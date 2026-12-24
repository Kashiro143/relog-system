import { test } from "node:test";
import assert from "node:assert/strict";
import { ADS, BLUE_CAUSES, BLUE_MODULES, MAJ_LOAD, MAJ_NOTES, PATCHES, CANCEL_LINES, END_LABELS, POPUP_FACES, POPUP_LINES, QUESTIONS, SCAN_ENDS, SCAN_LINES } from "./bugContent.ts";
import { VARIANTS } from "./variants.ts";

test("captcha et pop-ups : assez de textes, réponses claires", () => {
  assert.ok(QUESTIONS.length >= 12 && POPUP_LINES.length >= 8);
  assert.equal(new Set(QUESTIONS.map((q) => q.q)).size, QUESTIONS.length);
  assert.equal(new Set(POPUP_LINES).size, POPUP_LINES.length);
  for (const q of QUESTIONS) assert.equal(new Set(q.choices.filter(Boolean)).size, 3);
  assert.deepEqual([...new Set(QUESTIONS.map((q) => q.good))].sort(), [0, 1, 2]);
});

test("une fin par variante tirée au sort", () => {
  assert.deepEqual([ADS.length, SCAN_ENDS.length, PATCHES.length], [VARIANTS.fakead, VARIANTS.scan, VARIANTS.maj]);
});

test("dock : une fin à tester ne dépasse jamais celles qui existent", () => {
  for (const [bug, ends] of Object.entries(END_LABELS)) assert.ok(ends!.length >= 2 && ends!.length <= VARIANTS[bug as keyof typeof VARIANTS], bug);
});

test("textes des effets : variés, sans mot de Twitch, ni « iel » seul, ni café", () => {
  assert.equal(new Set(ADS.map((a) => a.title)).size, ADS.length);
  for (const a of ADS) assert.equal(a.bits.length, 4, a.title);
  assert.ok(BLUE_MODULES.length >= 10 && BLUE_CAUSES.length >= 6 && MAJ_NOTES.length >= 8 && MAJ_LOAD.length >= 7 && SCAN_LINES.length === 5);
  assert.ok(BLUE_CAUSES.every((c) => c.includes("{u}")));
  assert.ok(Object.keys(POPUP_FACES).every((l) => POPUP_LINES.includes(l)));
  const flat = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(flat) : []);
  const all = [ADS, SCAN_ENDS, SCAN_LINES, BLUE_MODULES, BLUE_CAUSES, PATCHES, MAJ_NOTES, MAJ_LOAD, POPUP_LINES, QUESTIONS, CANCEL_LINES].flatMap(flat);
  for (const t of all) {
    assert.doesNotMatch(t, /\b(sub|subs|bits?|raid|lurk|prime|twitch|cheer|follow|stream|viewer|chat|iel|café)s?\b/i);
    // Le nom vient d'identite.ts.
    assert.doesNotMatch(t, /Kashiro/);
  }
});
