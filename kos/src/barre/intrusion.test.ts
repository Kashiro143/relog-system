import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeFaults, type FaultData } from "./faults.ts";
import { HACKS, IntrusionDriver, activeAttacks, flux, normalizeIntrusion, parseHack, phase, type Patch, type World } from "./intrusion.ts";

/** Une base en mémoire : chemins à « / », null supprime, l'heure du serveur vaut celle du test. */
function setup() {
  const s = { now: 1_000_000, seq: 0, chat: true, fail: false, db: { defense: { seen: 1_000_000 } } as any, writes: [] as Patch[] };
  const stamp = (v: any): any => (v && typeof v === "object" ? (v[".sv"] === "timestamp" ? s.now : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stamp(x)]))) : v);
  const world = (): World => ({ intrusion: normalizeIntrusion(s.db.intrusion), faults: normalizeFaults(s.db.faults), defenseSeen: s.db.defense?.seen ?? 0 });
  const driver = new IntrusionDriver({
    world,
    now: () => s.now,
    nextSeq: () => ++s.seq,
    chatReady: () => s.chat,
    rng: () => 0,
    write: async (p) => {
      if (s.fail) throw new Error("refusé");
      s.writes.push(p);
      for (const [path, v] of Object.entries(p)) {
        const keys = path.split("/");
        const last = keys.pop()!;
        let o = s.db;
        for (const k of keys) o = o[k] ??= {};
        if (v === null) delete o[last];
        else o[last] = stamp(v);
      }
    },
  });
  /** Avance le temps, Défense toujours ouverte. */
  const go = (ms: number, defense = true) => {
    s.now += ms;
    if (defense) s.db.defense.seen = s.now;
  };
  const drop = (attack: string) => {
    for (const [k, f] of Object.entries(s.db.faults ?? {})) if ((f as FaultData).attack === attack) delete s.db.faults[k];
  };
  const say = (text: string, login = "bob") => driver.command(login, text);
  return { s, driver, world, go, drop, say };
}

test("parseHack : casse, accents et texte après la commande", () => {
  const ok = [["!pub", "fakead"], ["!POPUPS", "popups"], [" !plantage ", "crash"], ["!projectile vite", "projectile"], ["!ÉcranBleu", "ecranbleu"], ["!scan", "scan"], ["!captcha", "captcha"], ["!pub encore", "fakead"], ["!MAJ encore", "maj"]];
  for (const [t, b] of ok) assert.equal(parseHack(t), b);
  for (const t of ["pub", "!publicite", "!ensuite Lost Ark", "", "! pub"]) assert.equal(parseHack(t), null);
  assert.deepEqual(HACKS.map((h) => h.cmd), ["!pub", "!popups", "!plantage", "!projectile", "!ecranbleu", "!scan", "!captcha", "!maj"]);
});

test("start : refuse sans Défense, sans chat, ou si une intrusion est en cours", async () => {
  const a = setup();
  a.go(45_001, false);
  assert.equal(await a.driver.start("Bob", "bob"), "absent");
  assert.deepEqual([a.s.db.event.kind, a.s.db.event.text, a.s.db.event.user], ["info", "injoignable", "Bob"]);
  assert.equal(a.s.db.intrusion, undefined);
  const b = setup();
  b.s.chat = false;
  assert.equal(await b.driver.start("Bob", "bob"), "absent");
  const c = setup();
  assert.equal(await c.driver.start("Bob", "Bob"), "started");
  assert.equal(c.s.writes.length, 1);
  assert.deepEqual([c.s.db.event.kind, c.s.db.event.text, c.s.db.event.user], ["bug", "intrusion", "Bob"]);
  assert.deepEqual(c.s.db.intrusion, { user: "Bob", login: "bob", until: 1_090_000 });
  assert.equal(await c.driver.start("Zoé", "zoe"), "busy");
  assert.deepEqual([c.s.db.event.kind, c.s.db.event.text], ["info", "occupee"]);
  assert.equal(c.s.db.intrusion.user, "Bob");
});

test("start : deux appels en même temps, un seul démarre ; un échec d'écriture libère le pilote", async () => {
  const a = setup();
  assert.deepEqual(await Promise.all([a.driver.start("Bob", "bob"), a.driver.start("Zoé", "zoe")]), ["started", "busy"]);
  const b = setup();
  b.s.fail = true;
  await assert.rejects(b.driver.start("Bob", "bob"));
  b.s.fail = false;
  assert.equal(await b.driver.start("Bob", "bob"), "started");
});

test("command : seul l'acheteur, une toutes les 3 s, jamais après 90 s", async () => {
  const { s, driver, go, say } = setup();
  assert.equal(await say("!pub"), "ignored");
  await driver.start("Bob", "bob");
  assert.equal(await say("!pub", "zoe"), "ignored");
  assert.equal(await say("bonjour"), "ignored");
  const before = s.writes.length;
  assert.equal(await say("!popups", "BOB"), "go");
  assert.equal(s.writes.length, before + 1);
  assert.deepEqual([s.db.event.kind, s.db.event.text, s.db.event.user], ["hack", "popups", "Bob"]);
  const faults = Object.values(s.db.faults) as FaultData[];
  assert.equal(faults.length, 4);
  assert.ok(faults.every((f) => f.attack === `b${s.db.event.seq}`));
  go(2_999);
  assert.equal(await say("!pub"), "ignored");
  go(1);
  assert.equal(await say("!pub"), "go");
  go(87_000);
  assert.equal(await say("!pub"), "ignored");
});

test("command : quatre attaques au plus, une place se libère à la réparation", async () => {
  const { s, driver, world, go, drop, say } = setup();
  await driver.start("Bob", "bob");
  const fluxes = [flux(world(), s.now)];
  let first = "";
  for (const c of ["!popups", "!captcha", "!scan", "!popups"]) {
    assert.equal(await say(c), "go");
    first ||= `b${s.seq}`;
    fluxes.push(flux(world(), s.now));
    go(3_000);
  }
  // Le scan (9,5 s) est encore actif : lancé 6 s plus tôt.
  assert.deepEqual(fluxes, [100, 80, 60, 40, 20]);
  const n = s.writes.length;
  assert.equal(await say("!pub"), "full");
  assert.equal(normalizeIntrusion(s.db.intrusion)!.fullAt, s.now);
  go(1_000);
  assert.equal(await say("!pub"), "full");
  assert.equal(s.writes.length, n + 1);
  drop(first);
  assert.equal(flux(world(), s.now), 40);
  assert.equal(await say("!pub"), "go");
  assert.equal(activeAttacks(world(), s.now).length, 4);
});

test("command : jamais une attaque PC sans panne", async () => {
  const { s, driver, say } = setup();
  await driver.start("Bob", "bob");
  s.db.faults = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f${String(i).padStart(2, "0")}`, { kind: "popup", attack: "b999", user: "Zoé", at: s.now, n: 0 }]));
  assert.equal(await say("!captcha"), "full");
  assert.equal(await say("!pub"), "go");
});

test("command : 20 s entre deux plein écran, les autres bugs passent", async () => {
  const { driver, go, say } = setup();
  await driver.start("Bob", "bob");
  assert.equal(await say("!ecranbleu"), "go");
  go(3_000);
  assert.equal(await say("!projectile"), "go");
  go(3_000);
  assert.equal(await say("!projectile"), "go");
  go(13_999);
  assert.equal(await say("!ecranbleu"), "ignored");
  assert.equal(await say("!maj"), "ignored");
  go(1);
  assert.equal(await say("!maj"), "go");
});

test("command : la fin est écrite avec l'attaque, l'écran bleu toujours court", async () => {
  const { s, driver, go, say } = setup();
  await driver.start("Bob", "bob");
  await say("!ecranbleu");
  assert.equal(s.db.event.variant, 1);
  go(20_000);
  await say("!maj");
  assert.deepEqual([s.db.event.variant, s.db.effets.patch], [0, { n: 0, from: s.now + 12_500, until: s.now + 72_500 }]);
});

test("flux : une attaque du stream finit toute seule", async () => {
  const { s, driver, world, go, say } = setup();
  await driver.start("Bob", "bob");
  await say("!projectile");
  assert.equal(flux(world(), s.now), 80);
  go(6_000);
  assert.equal(flux(world(), s.now), 100);
});

test("tick : Kashiro gagne dès que tout est réparé", async () => {
  const { s, driver, go, drop, say } = setup();
  await driver.start("Bob", "bob");
  go(80_000);
  await say("!popups");
  const attack = `b${s.seq}`;
  assert.equal(await driver.tick(), "none");
  go(15_000);
  assert.equal(await driver.tick(), "none");
  assert.equal(phase(normalizeIntrusion(s.db.intrusion), s.now), "repair");
  drop(attack);
  assert.equal(await driver.tick(), "ended");
  assert.equal(s.db.intrusion.result, "kashiro");
  go(5_999);
  assert.equal(await driver.tick(), "none");
  go(1);
  assert.equal(await driver.tick(), "cleared");
  assert.equal(s.db.intrusion, undefined);
  assert.equal(await driver.tick(), "none");
});

test("tick : le pirate gagne s'il reste une panne, et seules ses pannes s'effacent", async () => {
  const { s, driver, go, say } = setup();
  await driver.start("Bob", "bob");
  go(85_000);
  await say("!popups");
  s.db.faults.f19 = { kind: "popup", attack: "b999", user: "Zoé", at: s.now, n: 0 };
  go(24_999);
  assert.equal(await driver.tick(), "none");
  go(1);
  assert.equal(await driver.tick(), "ended");
  assert.equal(s.db.intrusion.result, "pirate");
  go(6_000);
  assert.equal(await driver.tick(), "cleared");
  assert.deepEqual(Object.keys(s.db.faults), ["f19"]);
});

test("tick : Défense perdue, tout s'efface sans gagnant ; un résultat affiché reste", async () => {
  const a = setup();
  await a.driver.start("Bob", "bob");
  await a.say("!popups");
  a.go(45_001, false);
  assert.equal(await a.driver.tick(), "cleared");
  assert.equal(a.s.db.intrusion, undefined);
  assert.deepEqual(a.s.db.faults, {});
  const b = setup();
  await b.driver.start("Bob", "bob");
  b.go(90_000);
  assert.equal(await b.driver.tick(), "ended");
  b.s.db.defense.seen = 1;
  b.go(1_000, false);
  assert.equal(await b.driver.tick(), "none");
});

test("tick : dock rouvert trop tard, ou « Tout arrêter »", async () => {
  const a = setup();
  a.s.db.intrusion = { user: "Bob", login: "bob", until: a.s.now - 25_001 };
  assert.equal(await a.driver.tick(), "cleared");
  assert.ok(a.s.writes.every((w) => !("intrusion/result" in w)));
  const b = setup();
  await b.driver.start("Bob", "bob");
  delete b.s.db.intrusion;
  assert.equal(await b.driver.tick(), "cleared");
  assert.equal(await b.driver.tick(), "none");
});

test("phase et normalizeIntrusion", () => {
  const i = normalizeIntrusion({ user: "Bob", login: "bob", until: 1000, attacks: { a0: { bug: "scan", seq: 3, at: 5 }, a1: { bug: "virus", seq: 4, at: 5 }, a9: { bug: "scan", seq: 5, at: 5 } } })!;
  assert.deepEqual(i.attacks, [{ id: "a0", bug: "scan", seq: 3, at: 5 }]);
  assert.deepEqual([999, 1000, 26_000, 26_001].map((t) => phase(i, t)), ["open", "repair", "repair", "none"]);
  const done = { ...i, result: "pirate" as const, endedAt: 2000 };
  assert.deepEqual([7_999, 8_000].map((t) => phase(done, t)), ["result", "none"]);
  assert.equal(phase(undefined, 0), "none");
  for (const bad of [null, {}, { attacks: {} }, { user: "Bob", login: "bob" }]) assert.equal(normalizeIntrusion(bad), undefined);
});
