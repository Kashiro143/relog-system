import { test } from "node:test";
import assert from "node:assert/strict";
import { BugRedeemer } from "./redeem.ts";

const r = (rewardId: string, id = "x") => ({ id, rewardId, rewardTitle: "", cost: 1, userId: "1", login: "bob", user: "Bob", input: "", at: 0 });

function setup(fireFails = false, fulfillFails = false) {
  const calls: string[] = [];
  const red = new BugRedeemer({
    fire: async (bug, user) => {
      calls.push(`fire ${bug} ${user}`);
      if (fireFails) throw new Error("db");
    },
    resolve: async (rid, id, st) => {
      calls.push(`${st} ${rid} ${id}`);
      if (fulfillFails && st === "FULFILLED") throw new Error("déjà traité");
    },
    log: (t) => calls.push(`log ${t}`),
  });
  return { red, calls };
}

test("BugRedeemer : un achat arrivé avant le chargement attend, puis est traité", async () => {
  const { red, calls } = setup();
  await red.handle(r("R1"));
  assert.deepEqual(calls, []);
  await red.setRewards({ crash: "R1" });
  assert.deepEqual(calls.filter((c) => !c.startsWith("log")), ["fire crash Bob", "FULFILLED R1 x"]);
  await red.handle(r("AUTRE"));
  assert.equal(calls.filter((c) => c.startsWith("fire")).length, 1);
});

test("BugRedeemer : rembourse seulement si le bug n'a pas pu partir", async () => {
  const a = setup(true);
  await a.red.setRewards({ crash: "R1" });
  await a.red.handle(r("R1"));
  assert.ok(a.calls.includes("CANCELED R1 x"));
  const b = setup(false, true);
  await b.red.setRewards({ crash: "R1" });
  await b.red.handle(r("R1"));
  assert.ok(!b.calls.includes("CANCELED R1 x"));
});

test("BugRedeemer : les nouveaux bugs s'achètent comme les autres", async () => {
  const { red, calls } = setup();
  await red.setRewards({ crash: "R1", scan: "R2" });
  await red.handle(r("R2"));
  assert.deepEqual(calls.filter((c) => !c.startsWith("log")), ["fire scan Bob", "FULFILLED R2 x"]);
});
