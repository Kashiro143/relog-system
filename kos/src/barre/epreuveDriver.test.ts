import assert from "node:assert/strict";
import { test } from "node:test";
import { GRACE_MS, SHOW_MS, STALE_MS, push, type EpreuveKind } from "./epreuve.ts";
import { EpreuveDriver } from "./epreuveDriver.ts";
import type { Patch } from "./intrusion.ts";
import { normalizeBarre } from "./model.ts";
import { BORDS_MS, FUSE_MS, SHIELD_MS, isDouble, shieldOf } from "./variants.ts";

/** Une base en mémoire : chemins à « / », null supprime, l'heure du serveur vaut celle du test. */
function setup() {
  const s = { now: 1_000_000, seq: 0, db: { defense: { seen: 1_000_000 } } as any, writes: [] as Patch[], lag: false };
  const stamp = (v: any): any => (v && typeof v === "object" ? (v[".sv"] === "timestamp" ? s.now : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stamp(x)]))) : v);
  const apply = (p: Patch) => {
    for (const [path, v] of Object.entries(p)) {
      const keys = path.split("/");
      const last = keys.pop()!;
      let o = s.db;
      for (const k of keys) o = o[k] ??= {};
      if (v === null) delete o[last];
      else o[last] = stamp(v);
    }
  };
  const world = () => normalizeBarre(structuredClone(s.db));
  const make = () =>
    new EpreuveDriver({
      world,
      now: () => s.now,
      nextSeq: () => ++s.seq,
      write: async (p) => {
        s.writes.push(p);
        if (!s.lag) apply(p);
      },
    });
  const click = () => {
    const next = push(world().epreuve ?? null, world().epreuve?.seq ?? 0, s.now);
    if (next) s.db.epreuve = next;
    return !!next;
  };
  return { s, world, make, driver: make(), click };
}

const lose = async (x: ReturnType<typeof setup>, kind: EpreuveKind) => {
  assert.equal(await x.driver.start(kind, "Bob", "Bob"), "started");
  x.s.now = x.world().epreuve!.until + GRACE_MS;
  assert.equal(await x.driver.tick(), "ended");
};

test("départ : l'événement et l'épreuve partent ensemble ; rien sans Défense", async () => {
  const { s, world, driver } = setup();
  assert.equal(await driver.start("surcharge", "Bob", "Bob"), "started");
  assert.equal(s.writes.length, 1);
  assert.deepEqual([world().event!.kind, world().event!.text, world().event!.seq], ["bug", "surcharge", world().epreuve!.seq]);
  assert.equal(await driver.start("corruption", "Zoé", "zoe"), "busy");
  const b = setup();
  b.s.now += 200_000;
  assert.equal(await b.driver.start("surcharge", "Bob", "bob"), "absent");
  assert.deepEqual(b.s.writes, []);
  const c = setup();
  c.s.db.intrusion = { user: "Z", login: "z", until: c.s.now + 1000 };
  assert.equal(await c.driver.start("surcharge", "Bob", "bob"), "busy");
});

test("surcharge ratée : le fusible saute dans la même écriture ; puis l'épreuve s'efface", async () => {
  const x = setup();
  await lose(x, "surcharge");
  assert.equal(x.world().epreuve!.result, "perdu");
  assert.deepEqual(x.world().effets.fusible, { from: x.s.now, until: x.s.now + FUSE_MS });
  assert.equal(await x.driver.tick(), "idle");
  x.s.now += SHOW_MS;
  assert.equal(await x.driver.tick(), "cleared");
  assert.equal(x.world().epreuve, undefined);
  assert.equal(isDouble(x.world().effets, x.s.now), true);
});

test("dernière demi-seconde : un clic à temps gagne, et le dock ne le change plus en échec", async () => {
  const x = setup();
  await x.driver.start("surcharge", "Bob", "Bob");
  x.s.now = x.world().epreuve!.until - 1;
  assert.equal(x.click(), true);
  x.s.now += GRACE_MS + 1;
  await x.driver.tick();
  assert.deepEqual([x.world().epreuve!.result, x.world().effets.fusible], ["gagne", undefined]);
  // Une milliseconde trop tard : perdu, et le clic ne compte pas.
  const y = setup();
  await y.driver.start("surcharge", "Bob", "Bob");
  y.s.now = y.world().epreuve!.until;
  assert.equal(y.click(), false);
  assert.equal(await y.driver.tick(), "idle");
});

test("surcharge réussie : un seul bouclier, même si le dock repasse avant la réponse ou est rechargé", async () => {
  const x = setup();
  await x.driver.start("surcharge", "Bob", "Bob");
  x.s.now = x.world().epreuve!.from;
  x.click();
  x.s.lag = true;
  await Promise.all([x.driver.tick(), x.driver.tick()]);
  assert.equal(x.s.writes.length, 2);
  x.s.lag = false;
  await x.make().tick();
  assert.equal(shieldOf(x.world().effets, "bob", x.s.now)!.until, x.s.now + SHIELD_MS);
  const n = x.s.writes.length;
  await x.driver.tick();
  assert.equal(x.s.writes.length, n);
});

test("corruption ratée : les bords 30 s ; 60 s si le fusible avait sauté avant", async () => {
  const x = setup();
  await lose(x, "corruption");
  assert.deepEqual(x.world().effets.bords, { from: x.s.now, until: x.s.now + BORDS_MS, user: "Bob" });
  const y = setup();
  y.s.db.effets = { fusible: { from: y.s.now - 10, until: y.s.now + 10 } };
  await lose(y, "corruption");
  assert.equal(y.world().effets.bords!.until, y.s.now + 2 * BORDS_MS);
});

test("corruption pendant les bords : les 30 s repartent, sans épreuve et sans jamais raccourcir", async () => {
  const x = setup();
  x.s.db.effets = { bords: { from: x.s.now - 20_000, until: x.s.now + 10_000, user: "Bob" } };
  assert.equal(await x.driver.start("corruption", "Zoé", "zoe"), "prolongee");
  assert.deepEqual(x.world().effets.bords, { from: x.s.now - 20_000, until: x.s.now + BORDS_MS, user: "Bob" });
  assert.deepEqual([x.world().epreuve, x.world().event!.user], [undefined, "Zoé"]);
  x.s.db.effets.bords.until = x.s.now + 55_000;
  await x.driver.start("corruption", "Zoé", "zoe");
  assert.equal(x.world().effets.bords!.until, x.s.now + 55_000);
});

test("dock ouvert longtemps après : l'épreuve s'efface, sans suite", async () => {
  const x = setup();
  await x.driver.start("surcharge", "Bob", "bob");
  x.s.now = x.world().epreuve!.until + STALE_MS;
  assert.equal(await x.make().tick(), "cleared");
  assert.deepEqual([x.world().epreuve, x.world().effets.fusible], [undefined, undefined]);
  const y = setup();
  await y.driver.start("surcharge", "Bob", "bob");
  y.s.now = y.world().epreuve!.from;
  y.click();
  y.s.now += SHOW_MS;
  assert.equal(await y.make().tick(), "cleared");
  assert.equal(shieldOf(y.world().effets, "bob", y.s.now), undefined);
});
