import test from "node:test";
import assert from "node:assert/strict";
import { parseControl } from "./chat.ts";

test("parseControl : salon, suppression, exclusion, vidage", () => {
  assert.deepEqual(parseControl("@emote-only=0;room-id=42;slow=0 :tmi.twitch.tv ROOMSTATE #kashiro143"), { kind: "salon", id: "42" });
  assert.deepEqual(parseControl("@login=bob;room-id=;target-msg-id=abc-1;tmi-sent-ts=1 :tmi.twitch.tv CLEARMSG #kashiro143 :gros mot"), { kind: "supprime", id: "abc-1" });
  assert.deepEqual(parseControl("@ban-duration=300;room-id=42;target-user-id=9 :tmi.twitch.tv CLEARCHAT #kashiro143 :bob"), { kind: "exclu", login: "bob" });
  assert.deepEqual(parseControl("@room-id=42;tmi-sent-ts=1 :tmi.twitch.tv CLEARCHAT #kashiro143"), { kind: "vide" });
  assert.equal(parseControl("PING :tmi.twitch.tv"), null);
});

test("un viewer ne peut pas imiter une suppression dans son message", () => {
  assert.equal(parseControl("@id=1 :bob!bob@bob.tmi.twitch.tv PRIVMSG #k ::tmi.twitch.tv CLEARCHAT #k :lea"), null);
});
