import { test } from "node:test";
import assert from "node:assert/strict";
import { BugRedeemer } from "./redeem.ts";

const r = (rewardId: string, id = "x", user = "Bob") => ({ id, rewardId, rewardTitle: "", cost: 1, userId: "1", login: user.toLowerCase(), user, input: "", at: 0 });
const REWARDS = { crash: "R1", scan: "R2", intrusion: "RI", ecranbleu: "RB", maj: "RM", fakead: "RP", surcharge: "RS", corruption: "RC" };

function setup(o: { fireFails?: boolean; fulfillFails?: boolean; start?: "started" | "absent" | "busy" | "erreur"; epreuve?: "started" | "prolongee" | "absent" | "busy"; shieldFails?: boolean } = {}) {
  const calls: string[] = [];
  const s = { calls, busy: false, trial: false, shields: new Set<string>(), now: 1_000_000, onWait: () => {} };
  const red = new BugRedeemer({
    fire: async (bug, user) => {
      calls.push(`fire ${bug} ${user}`);
      if (o.fireFails) throw new Error("db");
    },
    resolve: async (rid, id, st) => {
      calls.push(`${st} ${rid} ${id}`);
      if (o.fulfillFails && st === "FULFILLED") throw new Error("déjà traité");
    },
    start: async (user, login) => {
      calls.push(`start ${user} ${login}`);
      if (o.start === "erreur") throw new Error("db");
      if (s.busy) return "busy";
      if ((o.start ?? "started") === "started") s.busy = true;
      return o.start ?? "started";
    },
    epreuve: async (kind, user, login) => {
      calls.push(`epreuve ${kind} ${user} ${login}`);
      if (s.busy || s.trial) return "busy";
      if ((o.epreuve ?? "started") === "started") s.trial = true;
      return o.epreuve ?? "started";
    },
    blocked: async (login) => {
      if (!s.shields.has(login)) return false;
      if (o.shieldFails) throw new Error("db");
      s.shields.delete(login);
      return true;
    },
    busy: () => (s.busy ? "intrusion" : s.trial ? "epreuve" : ""),
    now: () => s.now,
    wait: async (ms) => {
      calls.push(`wait ${ms}`);
      s.onWait();
    },
    log: (t) => calls.push(`log ${t}`),
  });
  return { red, s, calls, acts: () => calls.filter((c) => !c.startsWith("log")) };
}

test("BugRedeemer : un achat arrivé avant le chargement attend, puis est traité", async () => {
  const { red, acts } = setup();
  await red.handle(r("R1"));
  assert.deepEqual(acts(), []);
  await red.setRewards({ crash: "R1" });
  assert.deepEqual(acts(), ["fire crash Bob", "FULFILLED R1 x"]);
  await red.handle(r("AUTRE"));
  assert.equal(acts().filter((c) => c.startsWith("fire")).length, 1);
});

test("BugRedeemer : rembourse seulement si le bug n'a pas pu partir", async () => {
  const a = setup({ fireFails: true });
  await a.red.setRewards({ crash: "R1" });
  await a.red.handle(r("R1"));
  assert.ok(a.calls.includes("CANCELED R1 x"));
  const b = setup({ fulfillFails: true });
  await b.red.setRewards({ crash: "R1" });
  await b.red.handle(r("R1"));
  assert.ok(!b.calls.includes("CANCELED R1 x"));
});

test("BugRedeemer : les nouveaux bugs s'achètent comme les autres", async () => {
  const { red, acts } = setup();
  await red.setRewards(REWARDS);
  await red.handle(r("R2"));
  assert.deepEqual(acts(), ["fire scan Bob", "FULFILLED R2 x"]);
});

test("Intrusion : validée si elle démarre, remboursée sinon", async () => {
  for (const [start, st] of [["started", "FULFILLED"], ["absent", "CANCELED"], ["busy", "CANCELED"], ["erreur", "CANCELED"]] as const) {
    const { red, acts, calls } = setup({ start });
    await red.setRewards(REWARDS);
    await red.handle(r("RI"));
    assert.deepEqual(acts(), ["start Bob bob", `${st} RI x`]);
    assert.ok(calls.some((c) => c.startsWith("log")));
  }
});

test("Intrusion : deux achats en même temps, un seul démarre", async () => {
  const { red, acts } = setup();
  await red.setRewards(REWARDS);
  await Promise.all([red.handle(r("RI", "i1")), red.handle(r("RI", "i2", "Zoé"))]);
  assert.deepEqual(acts().filter((c) => !c.startsWith("start")).sort(), ["CANCELED RI i2", "FULFILLED RI i1"]);
});

test("Intrusion : les bugs des autres attendent le résultat, puis partent un par un", async () => {
  const { red, s, acts, calls } = setup();
  await red.setRewards(REWARDS);
  s.busy = true;
  await red.handle(r("R1", "a"));
  await red.handle(r("R2", "b", "Zoé"));
  await red.release();
  assert.deepEqual(acts(), []);
  s.busy = false;
  await Promise.all([red.release(), red.release()]);
  assert.deepEqual(acts(), ["fire crash Bob", "FULFILLED R1 a", "wait 6000", "fire scan Zoé", "FULFILLED R2 b", "wait 6000"]);
  assert.ok(calls.some((c) => c.startsWith("log") && c.includes("attend")));
  await red.release();
  assert.equal(acts().length, 6);
});

test("Intrusion : un achat pendant la reprise passe après, une nouvelle intrusion la suspend", async () => {
  const { red, s, acts } = setup();
  await red.setRewards(REWARDS);
  s.busy = true;
  await red.handle(r("R1", "a"));
  await red.handle(r("R1", "b"));
  s.busy = false;
  let n = 0;
  s.onWait = () => {
    if (++n === 1) void red.handle(r("R2", "c"));
    if (n === 2) s.busy = true;
  };
  await red.release();
  const fired = () => acts().filter((c) => c.startsWith("FULFILLED"));
  assert.deepEqual(fired(), ["FULFILLED R1 a", "FULFILLED R1 b"]);
  s.busy = false;
  await red.release();
  assert.deepEqual(fired(), ["FULFILLED R1 a", "FULFILLED R1 b", "FULFILLED R2 c"]);
});

test("file pleine : l'achat reste en attente sur Twitch, sans être validé", async () => {
  const { red, s, acts, calls } = setup();
  await red.setRewards(REWARDS);
  s.busy = true;
  for (let i = 0; i < 51; i++) await red.handle(r("R1", `n${i}`));
  assert.ok(calls.at(-1)!.includes("file pleine"));
  s.busy = false;
  await red.release();
  assert.equal(acts().filter((c) => c.startsWith("FULFILLED")).length, 50);
});

test("deux plein écran : le second attend 120 s, validé seulement à son départ ; le reste passe", async () => {
  const { red, s, acts, calls } = setup();
  await red.setRewards(REWARDS);
  await red.handle(r("RB", "a"));
  s.now += 30_000;
  await red.handle(r("RM", "b", "Zoé"));
  assert.ok(calls.some((c) => c.startsWith("log Zoé") && c.includes("attend")));
  await red.handle(r("RP", "c"));
  await red.release();
  assert.deepEqual(acts(), ["fire ecranbleu Bob", "FULFILLED RB a", "fire fakead Bob", "FULFILLED RP c"]);
  s.now += 89_000;
  await red.release();
  assert.equal(acts().length, 4);
  s.now += 1_000;
  await red.release();
  assert.deepEqual(acts().slice(4, 6), ["fire maj Zoé", "FULFILLED RM b"]);
});

test("deux plein écran : rien ne part pendant une intrusion, un dock rechargé garde la pause", async () => {
  const { red, s, acts } = setup();
  await red.setRewards(REWARDS);
  red.sawFull(s.now - 20_000);
  await red.handle(r("RB", "a"));
  s.busy = true;
  s.now += 200_000;
  await red.release();
  assert.deepEqual(acts(), []);
  s.busy = false;
  await red.release();
  assert.deepEqual(acts().slice(0, 2), ["fire ecranbleu Bob", "FULFILLED RB a"]);
});

test("deux plein écran : un départ raté est remboursé et ne lance pas la pause", async () => {
  const { red, acts } = setup({ fireFails: true });
  await red.setRewards(REWARDS);
  await red.handle(r("RB", "a"));
  await red.handle(r("RM", "b"));
  assert.deepEqual(acts(), ["fire ecranbleu Bob", "CANCELED RB a", "fire maj Bob", "CANCELED RM b"]);
});

test("épreuve : validée si elle part ou se prolonge, remboursée sans Défense", async () => {
  for (const [epreuve, st] of [["started", "FULFILLED"], ["prolongee", "FULFILLED"], ["absent", "CANCELED"]] as const) {
    const { red, acts } = setup({ epreuve });
    await red.setRewards(REWARDS);
    await red.handle(r("RC"));
    assert.deepEqual(acts(), ["epreuve corruption Bob bob", `${st} RC x`]);
  }
  // Remboursée : elle ne retarde pas le prochain bug plein écran.
  const { red, acts } = setup({ epreuve: "absent" });
  await red.setRewards(REWARDS);
  await red.handle(r("RS", "a"));
  await red.handle(r("RB", "b"));
  assert.deepEqual(acts().slice(1), ["CANCELED RS a", "fire ecranbleu Bob", "FULFILLED RB b"]);
});

test("épreuve en cours : tous les achats attendent, intrusion comprise, puis partent un par un", async () => {
  const { red, s, acts, calls } = setup();
  await red.setRewards(REWARDS);
  await red.handle(r("RC", "a"));
  await red.handle(r("R1", "b", "Zoé"));
  await red.handle(r("RI", "c", "Max"));
  await red.release();
  assert.deepEqual(acts(), ["epreuve corruption Bob bob", "FULFILLED RC a"]);
  assert.ok(calls.some((c) => c.startsWith("log Zoé") && c.includes("fin de l'épreuve")));
  s.trial = false;
  await red.release();
  assert.deepEqual(acts().slice(2), ["fire crash Zoé", "FULFILLED R1 b", "wait 6000", "start Max max", "FULFILLED RI c", "wait 6000"]);
});

test("deux épreuves achetées en même temps : la seconde attend, rien n'est perdu", async () => {
  const { red, s, acts } = setup();
  await red.setRewards(REWARDS);
  await Promise.all([red.handle(r("RC", "a")), red.handle(r("RC", "b", "Zoé"))]);
  assert.deepEqual(acts().filter((c) => c.startsWith("FULFILLED") || c.startsWith("CANCELED")), ["FULFILLED RC a"]);
  s.trial = false;
  await red.release();
  assert.ok(acts().includes("FULFILLED RC b"));
});

test("bouclier : bloque une seule fois, remboursé, sans lancer la pause plein écran", async () => {
  const { red, s, acts } = setup();
  await red.setRewards(REWARDS);
  s.shields.add("bob");
  await red.handle(r("RB", "a"));
  await red.handle(r("RM", "b"));
  assert.deepEqual(acts(), ["CANCELED RB a", "fire maj Bob", "FULFILLED RM b"]);
  s.shields.add("bob");
  await red.handle(r("RI", "c"));
  assert.deepEqual(acts().slice(3), ["CANCELED RI c"]);
  // Déjà une intrusion : remboursé sans user le bouclier.
  s.busy = true;
  s.shields.add("bob");
  await red.handle(r("RI", "d"));
  assert.deepEqual([acts().at(-1), s.shields.has("bob")], ["CANCELED RI d", true]);
});

test("bouclier : un achat en attente est vérifié à son départ", async () => {
  const { red, s, acts } = setup();
  await red.setRewards(REWARDS);
  s.trial = true;
  await red.handle(r("R1", "a"));
  s.shields.add("bob");
  s.trial = false;
  await red.release();
  assert.deepEqual(acts().slice(0, 1), ["CANCELED R1 a"]);
});

test("bouclier impossible à retirer : remboursé, le bug ne part pas", async () => {
  const { red, s, acts } = setup({ shieldFails: true });
  await red.setRewards(REWARDS);
  s.shields.add("bob");
  await red.handle(r("R1", "a"));
  assert.deepEqual([acts(), s.shields.has("bob")], [["CANCELED R1 a"], true]);
});

test("BugRedeemer : canFull attend 2 minutes après un bug plein écran", () => {
  const { red, s } = setup();
  assert.ok(red.canFull);
  red.sawFull(s.now);
  s.now += 119_000;
  assert.equal(red.canFull, false);
  s.now += 1_000;
  assert.ok(red.canFull);
});

test("Tout couper : les achats en attente sont remboursés, aucun ne part", async () => {
  const { red, s, acts } = setup();
  await red.setRewards(REWARDS);
  s.busy = true;
  for (const id of ["a", "b"]) await red.handle(r("R1", id));
  s.busy = false;
  red.sawFull(s.now);
  await red.handle(r("RB", "c"));
  await red.setCoupe(true);
  assert.deepEqual(acts().sort(), ["CANCELED R1 a", "CANCELED R1 b", "CANCELED RB c"]);
  await red.release();
  assert.equal(acts().length, 3);
});

test("Tout couper : un achat pendant la coupure est remboursé une fois, jamais joué à la reprise", async () => {
  const { red, acts } = setup();
  await red.setRewards(REWARDS);
  await red.setCoupe(true);
  await red.handle(r("R1", "a"));
  await red.handle(r("RI", "i"));
  await red.setCoupe(false);
  await red.release();
  assert.deepEqual(acts(), ["CANCELED R1 a", "CANCELED RI i"]);
  await red.handle(r("R1", "b"));
  assert.deepEqual(acts().slice(2), ["fire crash Bob", "FULFILLED R1 b"]);
});
