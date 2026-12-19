import test from "node:test";
import assert from "node:assert/strict";
import { eventMessage, isTextless, normalizeEventRule } from "./eventTrigger.ts";
import { GiftBombFilter } from "../barre/model.ts";
import type { ChatEvent } from "../twitch/chat.ts";

const sub: ChatEvent = { kind: "sub", user: "Bob", months: 3, tier: "1000", text: "coucou" };
const gift = (count: number, recipient = ""): ChatEvent => ({ kind: "gift", user: "Bob", recipient, count });
const raid: ChatEvent = { kind: "raid", user: "Ana", viewers: 42 };

test("normalizeEventRule : les trois par défaut", () => {
  assert.deepEqual(normalizeEventRule(null), { sub: true, gift: true, raid: true });
  assert.deepEqual(normalizeEventRule({ sub: false, raid: "x" }), { sub: false, gift: true, raid: true });
});

test("eventMessage : message de chaque événement, null si décoché", () => {
  const all = normalizeEventRule({});
  assert.deepEqual([sub, gift(5), raid].map((e) => eventMessage(all, e)), ["coucou", "5", "42"]);
  assert.equal(eventMessage(all, { ...sub, text: "" }), "");
  const none = normalizeEventRule({ sub: false, gift: false, raid: false });
  assert.deepEqual([sub, gift(5), raid].map((e) => eventMessage(none, e)), [null, null, null]);
});

test("50 abonnements offerts d'un coup : un seul déclenchement", () => {
  const f = new GiftBombFilter();
  const all = [gift(50), ...Array.from({ length: 50 }, (_, i) => gift(1, `v${i}`))];
  const kept = all.filter((e) => f.keep(e));
  assert.deepEqual(kept.map((e) => eventMessage(normalizeEventRule({}), e)), ["50"]);
});

test("isTextless : récompense que le chat ne montre pas", () => {
  assert.deepEqual(["", "  ", "bob"].map((input) => isTextless({ input })), [true, true, false]);
});
