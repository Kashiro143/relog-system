import { test } from "node:test";
import assert from "node:assert/strict";
import { EV_INPUT_VOLUME_METERS, identifyPayload } from "./obsClient.ts";

test("abonnement aux niveaux audio seulement si demandé", () => {
  assert.equal(identifyPayload(EV_INPUT_VOLUME_METERS).eventSubscriptions, 65536);
  assert.deepEqual(identifyPayload(0), { rpcVersion: 1, eventSubscriptions: 0 });
});
