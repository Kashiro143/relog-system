import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, activeRules, clean, clock, detectProposal, parseText, proposalFromRedemption } from "./model.ts";

const S = { ...DEFAULT_SETTINGS, defiReward: "d1", regleReward: "r1" };
const msg = (o: object) => ({ user: "Bob", text: "", broadcaster: false, moderator: false, ...o });

test("récompenses : défi, règle, et récompense inconnue", () => {
  assert.deepEqual(detectProposal(msg({ text: "gagner sans sauter", rewardId: "d1" }), S), { kind: "defi", text: "gagner sans sauter", by: "Bob" });
  assert.equal(detectProposal(msg({ text: "pas de gros mots", rewardId: "r1" }), S)?.kind, "regle");
  assert.equal(detectProposal(msg({ text: "x", rewardId: "autre" }), S), null);
  // Aucune récompense liée : un message normal ne doit pas passer pour une récompense.
  assert.equal(detectProposal(msg({ text: "salut" }), DEFAULT_SETTINGS), null);
});

test("commandes : modos et streamer seulement", () => {
  assert.equal(detectProposal(msg({ text: "!defi sauter" }), S), null);
  assert.deepEqual(detectProposal(msg({ text: "!défi sauter | 10", moderator: true }), S), { kind: "defi", text: "sauter", by: "Bob", mod: true, minutes: 10 });
  assert.equal(detectProposal(msg({ text: "!regle chut", broadcaster: true }), S)?.kind, "regle");
  assert.equal(detectProposal(msg({ text: "!defi sauter", moderator: true }), { ...S, mods: false }), null);
  assert.equal(detectProposal(msg({ text: "!defi   ", moderator: true }), S), null);
  assert.equal(detectProposal(msg({ text: "!definition de jeu", moderator: true }), S), null);
});

test("parseText et clean", () => {
  assert.deepEqual(parseText("a | b | 5 min"), { text: "a | b", minutes: 5 });
  assert.deepEqual(parseText("a | 0"), { text: "a" });
  assert.deepEqual(parseText("a | b"), { text: "a | b" });
  assert.equal(parseText("a | 9999").minutes, 600);
  assert.equal(clean("a\u0000​  b\n", 10), "a b");
  assert.equal([...clean("😀".repeat(20), 5)].length, 5);
});

test("clock et activeRules", () => {
  assert.equal(clock(605000), "10:05");
  assert.equal(clock(-5), "0:00");
  assert.equal(clock(3723000), "1:02:03");
  assert.deepEqual(activeRules({ b: { text: "b", at: 2 }, a: { text: "a", at: 1 }, c: { text: "c", at: 0, endsAt: 5 } }, 10).map((e) => e[0]), ["a", "b"]);
});

test("demande EventSub : récompense liée, avec le numéro de la récompense", () => {
  const r = { rewardId: "d1", user: "Bob", input: "sauter | 5" };
  assert.deepEqual(proposalFromRedemption(r, S), { kind: "defi", text: "sauter", by: "Bob", minutes: 5, reward: "d1" });
  assert.equal(proposalFromRedemption({ ...r, rewardId: "r1" }, S)?.kind, "regle");
  assert.equal(proposalFromRedemption({ ...r, rewardId: "autre" }, S), null);
  assert.equal(proposalFromRedemption({ ...r, input: "   " }, S), null);
  assert.equal(proposalFromRedemption({ ...r, input: "!defi x" }, S)?.mod, undefined);
});
