import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSeen, parseMessage, subscriptionBody, toRedemption, toAnyRedemption } from "./eventsubModel.ts";

const event = {
  id: "rd-1",
  broadcaster_user_id: "42",
  user_id: "7",
  user_login: "bob",
  user_name: "Bob",
  user_input: "saute | 5",
  status: "unfulfilled",
  reward: { id: "rw-1", title: "Défi", cost: 500, prompt: "" },
  redeemed_at: "2026-12-10T10:00:00.5Z",
};
const msg = (type: string, payload: object, extra: object = {}) =>
  JSON.stringify({ metadata: { message_id: "m1", message_type: type, message_timestamp: "x", ...extra }, payload });

test("welcome, keepalive, reconnect, revocation, inconnu, JSON cassé", () => {
  assert.deepEqual(parseMessage(msg("session_welcome", { session: { id: "S1", keepalive_timeout_seconds: 10 } })), { type: "welcome", sessionId: "S1", keepalive: 10 });
  assert.deepEqual(parseMessage(msg("session_keepalive", {})), { type: "keepalive" });
  assert.deepEqual(parseMessage(msg("session_reconnect", { session: { reconnect_url: "wss://r" } })), { type: "reconnect", url: "wss://r" });
  assert.deepEqual(parseMessage(msg("revocation", { subscription: { type: "t", status: "authorization_revoked" } })), { type: "revocation", status: "authorization_revoked" });
  assert.deepEqual(parseMessage(msg("autre", {})), { type: "unknown" });
  assert.deepEqual(parseMessage("{cassé"), { type: "unknown" });
});

test("notification de demande de récompense", () => {
  const m = parseMessage(msg("notification", { subscription: { type: "channel.channel_points_custom_reward_redemption.add" }, event }, { subscription_type: "channel.channel_points_custom_reward_redemption.add" }));
  assert.ok(m.type === "notification");
  assert.deepEqual(m.toute, m.redemption);
  assert.deepEqual(m, {
    type: "notification",
    messageId: "m1",
    toute: m.toute,
    redemption: { id: "rd-1", rewardId: "rw-1", rewardTitle: "Défi", cost: 500, userId: "7", login: "bob", user: "Bob", input: "saute | 5", at: Date.parse("2026-12-10T10:00:00.5Z") },
  });
});

test("demande déjà validée (file sautée) ou autre type : pas de demande", () => {
  assert.equal(toRedemption({ ...event, status: "fulfilled" }), null);
  assert.equal(toRedemption({ ...event, reward: undefined }), null);
  const m = parseMessage(msg("notification", { subscription: { type: "channel.follow" }, event }));
  assert.deepEqual(m, { type: "notification", messageId: "m1", redemption: null, toute: null });
});

test("sans texte : input vide, nom d'affichage absent → login", () => {
  const r = toRedemption({ ...event, user_input: undefined, user_name: "" })!;
  assert.equal(r.input, "");
  assert.equal(r.user, "bob");
});

test("mémo des doublons, borné", () => {
  const seen = makeSeen(2);
  assert.equal(seen("a"), false);
  assert.equal(seen("a"), true);
  assert.equal(seen("b"), false);
  assert.equal(seen("c"), false);
  assert.equal(seen("a"), false); // oublié (le plus ancien)
  assert.equal(seen("c"), true);
});

test("corps de l'abonnement", () => {
  assert.deepEqual(subscriptionBody("42", "S1"), {
    type: "channel.channel_points_custom_reward_redemption.add",
    version: "1",
    condition: { broadcaster_user_id: "42" },
    transport: { method: "websocket", session_id: "S1" },
  });
});

test("une récompense validée d'office va au chat, pas aux outils", () => {
  const e = { id: "1", status: "fulfilled", reward: { id: "r", title: "Hydrate-toi", cost: 10 }, user_login: "max", user_name: "Max", user_input: "", redeemed_at: "2026-12-24T20:00:00Z" };
  assert.equal(toRedemption(e), null);
  assert.equal(toAnyRedemption(e)?.rewardTitle, "Hydrate-toi");
  assert.equal(toAnyRedemption({ ...e, status: "canceled" }), null);
  const m = parseMessage(JSON.stringify({ metadata: { message_type: "notification", message_id: "M" }, payload: { subscription: { type: "channel.channel_points_custom_reward_redemption.add" }, event: e } }));
  assert.ok(m.type === "notification" && m.redemption === null && m.toute?.id === "1");
});
