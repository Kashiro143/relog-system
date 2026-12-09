import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_FORM, explainError, fromApi, splitRewards, toBody, validate, type ApiReward } from "./rewardsModel.ts";

const api: ApiReward = {
  id: "r1",
  title: "Défi",
  cost: 500,
  prompt: "Ton défi | minutes",
  is_enabled: true,
  is_paused: false,
  background_color: "#9147FF",
  is_user_input_required: true,
  max_per_stream_setting: { is_enabled: true, max_per_stream: 5 },
  max_per_user_per_stream_setting: { is_enabled: false, max_per_user_per_stream: 0 },
  global_cooldown_setting: { is_enabled: true, global_cooldown_seconds: 120 },
  should_redemptions_skip_request_queue: false,
};

test("formulaire depuis l'API", () => {
  assert.deepEqual(fromApi(api), {
    title: "Défi",
    cost: 500,
    input: true,
    prompt: "Ton défi | minutes",
    color: "#9147ff",
    enabled: true,
    paused: false,
    cooldownOn: true,
    cooldown: 120,
    maxStreamOn: true,
    maxStream: 5,
    maxUserOn: false,
    maxUser: 1,
    skipQueue: false,
  });
});

test("corps envoyé : paires toujours complètes, pas de pause à la création", () => {
  const f = { ...fromApi(api), maxStreamOn: false, cooldownOn: false };
  const create = toBody(f, "create");
  assert.equal(create.is_max_per_stream_enabled, false);
  assert.equal(create.max_per_stream, 5);
  assert.equal(create.is_global_cooldown_enabled, false);
  assert.equal(create.global_cooldown_seconds, 120);
  assert.equal(create.is_max_per_user_per_stream_enabled, false);
  assert.equal(create.max_per_user_per_stream, 1);
  assert.equal("is_paused" in create, false);
  assert.equal(create.title, "Défi");
  assert.equal(create.background_color, "#9147ff");
  const update = toBody({ ...f, paused: true }, "update");
  assert.equal(update.is_paused, true);
});

test("copie d'une ancienne récompense = même corps que l'originale", () => {
  const b = toBody(fromApi(api), "create");
  assert.equal(b.cost, 500);
  assert.equal(b.is_user_input_required, true);
  assert.equal(b.prompt, "Ton défi | minutes");
  assert.equal(b.is_global_cooldown_enabled, true);
  assert.equal(b.global_cooldown_seconds, 120);
});

test("validation", () => {
  const ok = { ...EMPTY_FORM, title: "Cookie", cost: 100 };
  assert.equal(validate(ok), null);
  assert.match(validate({ ...ok, title: "  " })!, /titre/i);
  assert.match(validate({ ...ok, title: "x".repeat(46) })!, /45/);
  assert.match(validate({ ...ok, cost: 0 })!, /coût/i);
  assert.match(validate({ ...ok, cost: 1.5 })!, /coût/i);
  assert.match(validate({ ...ok, prompt: "x".repeat(201) })!, /200/);
  assert.match(validate({ ...ok, cooldownOn: true, cooldown: 0 })!, /délai/i);
  assert.equal(validate({ ...ok, cooldownOn: false, cooldown: 0 }), null);
  assert.match(validate({ ...ok, maxStreamOn: true, maxStream: 0 })!, /live/i);
  assert.match(validate({ ...ok, maxUserOn: true, maxUser: -1 })!, /viewer/i);
  assert.match(validate({ ...ok, color: "rouge" })!, /couleur/i);
  assert.match(validate({ ...ok, cooldownOn: true, cooldown: 604801 })!, /délai/i);
});

test("erreurs de Twitch en français", () => {
  assert.match(explainError(400, "CREATE_CUSTOM_REWARD_DUPLICATE_REWARD"), /titre/i);
  assert.match(explainError(400, "The title is a duplicate"), /titre/i);
  assert.match(explainError(400, "CREATE_CUSTOM_REWARD_TOO_MANY_REWARDS"), /50/);
  assert.match(explainError(403, "The broadcaster is not a partner or affiliate."), /affili/i);
  assert.match(explainError(403, "client ID mismatch"), /K-OS/);
  assert.match(explainError(401, ""), /Mon compte/);
  assert.match(explainError(404, ""), /introuvable/i);
  assert.match(explainError(500, "x"), /Twitch/);
});

test("séparer K-OS et créées ailleurs", () => {
  const b = { ...api, id: "r2", title: "Autre" };
  const { mine, others } = splitRewards([api, b], new Set(["r2"]));
  assert.deepEqual(mine.map((r) => r.id), ["r2"]);
  assert.deepEqual(others.map((r) => r.id), ["r1"]);
});
