import { test } from "node:test";
import assert from "node:assert/strict";
import { FaultDriver } from "./faultDriver.ts";
import { TIMED_MS, normalizeFaults, type FaultData } from "./faults.ts";
import type { Patch } from "./intrusion.ts";
import { normalizeEffets } from "./variants.ts";

const T0 = 1_000_000;
const until = T0 + TIMED_MS;
const popup = (n = 0, over: Partial<FaultData> = {}): FaultData => ({ kind: "popup", attack: "b1", user: "Bob", at: T0 - 1100, n, until, ...over });

/** Base en mémoire. `go(s)` : secondes depuis l'ouverture des fenêtres. */
function setup(faults: Record<string, FaultData>) {
  const db: Record<string, any> = { ...faults };
  const s = { now: T0, writes: [] as Patch[], fail: false, hold: null as Promise<void> | null };
  const driver = new FaultDriver({
    world: () => ({ faults: normalizeFaults(db), defenseSeen: s.now, effets: normalizeEffets(null) }),
    now: () => s.now,
    rng: () => 0.5,
    async write(p) {
      s.writes.push(p);
      if (s.hold) await s.hold;
      if (s.fail) throw new Error("réseau");
      for (const [k, v] of Object.entries(p)) {
        const [root, id] = k.split("/");
        if (root !== "faults") continue;
        if (v === null) delete db[id];
        else db[id] = { ...(v as object), at: s.now };
      }
    },
  });
  return { db, s, driver, async go(sec: number) { s.now = T0 + sec * 1000; await driver.tick(); } };
}
const five = () => Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`f0${i}`, popup(i)]));

test("pop-ups : chaque fenêtre oubliée en ouvre une autre toutes les 5 s, 10 au plus", async () => {
  const { db, s, go } = setup(five());
  await go(0);
  await go(4.9);
  assert.equal(s.writes.length, 0);
  await go(5);
  assert.equal(Object.keys(db).length, 10);
  assert.ok(Object.values(db).every((f) => f.attack === "b1" && f.until === until && f.user === "Bob"));
  await go(10);
  assert.equal(Object.keys(db).length, 10);
  assert.equal(s.writes.length, 1);
});

test("pop-ups : une fenêtre fermée ne se multiplie pas ; rien à moins de 2 s de la fin", async () => {
  const { db, go } = setup(five());
  await go(0);
  for (const id of ["f01", "f02", "f03", "f04"]) delete db[id];
  await go(5);
  assert.equal(Object.keys(db).length, 2);
  await go(10);
  assert.equal(Object.keys(db).length, 4);
  const late = setup({ f00: popup(0, { until: until - 3500 }) });
  await late.go(0);
  await late.go(11);
  assert.equal(late.s.writes.length, 0);
});

test("pop-ups : à la fin, tout s'efface d'un coup et les restes sont comptés", async () => {
  const { db, s, go } = setup({ f00: popup(0), f01: popup(1), f02: popup(2) });
  await go(14.9);
  s.writes = [];
  await go(15);
  assert.deepEqual(s.writes, [{ "faults/f00": null, "faults/f01": null, "faults/f02": null, "effets/restes": { n: 3, user: "Bob", until: s.now + 30_000 } }]);
  assert.deepEqual(db, {});
  await go(16);
  assert.equal(s.writes.length, 1);
});

test("captcha expiré ou refusé : effacé à la fin, sans restes", async () => {
  for (const over of [{}, { ko: true as const }]) {
    const { s, go } = setup({ f00: popup(3, { kind: "captcha", ...over }) });
    await go(5);
    assert.equal(s.writes.length, 0);
    await go(15);
    assert.deepEqual(s.writes, [{ "faults/f00": null }]);
  }
});

test("dock rechargé : aucune rafale en retard", async () => {
  const { db, s, go } = setup(five());
  await go(8);
  await go(9);
  assert.equal(s.writes.length, 0);
  await go(10);
  assert.equal(Object.keys(db).length, 10);
});

test("panne d'intrusion : jamais multipliée, effacée à 60 s, sans restes", async () => {
  const { s, go } = setup({ f00: popup(0, { until: undefined, at: T0 }) });
  await go(0);
  await go(20);
  assert.equal(s.writes.length, 0);
  await go(60);
  assert.deepEqual(s.writes, [{ "faults/f00": null }]);
});

test("écriture en cours : on attend ; écriture ratée : on recommence", async () => {
  const { s, driver, go } = setup({ f00: popup(0) });
  let free = () => {};
  s.hold = new Promise((r) => (free = r));
  s.now = until;
  const first = driver.tick();
  await driver.tick();
  assert.equal(s.writes.length, 1);
  s.fail = true;
  free();
  await assert.rejects(first);
  s.fail = false;
  await go(16);
  assert.equal(s.writes.length, 2);
  assert.ok("effets/restes" in s.writes[1]);
});

test("bouton : ne se multiplie pas, s'efface à sa fin sans rien laisser", async () => {
  const { db, s, go } = setup({ f00: popup(0, { kind: "bouton", from: T0 + 4000 }) });
  await go(0);
  await go(6);
  await go(11);
  assert.equal(s.writes.length, 0);
  await go(TIMED_MS / 1000);
  assert.deepEqual(s.writes, [{ "faults/f00": null }]);
  assert.deepEqual(db, {});
});
