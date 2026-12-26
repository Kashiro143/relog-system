import { test } from "node:test";
import assert from "node:assert/strict";
import { QUESTIONS } from "./bugContent.ts";
import { BUTTONS, createButtons, isVisible, answerFault, captchaOf, closeFault, defensePresent, diffFaults, endOf, hasFaultsOf, isGood, isLive, nextCaptcha, normalizeFaults, planFaults, questionOf, secondsLeft, tilesOf, type Fault } from "./faults.ts";

const f = (id: string, at: number, over: Partial<Fault> = {}): Fault => ({ id, kind: "popup", attack: "b1", user: "Bob", at, n: 0, ...over });

test("planFaults : 5 pop-ups, 1 captcha, rien sans Défense ni pour un autre bug", () => {
  const s = { faults: [], defenseSeen: 100_000 };
  const p = planFaults("popups", "Bob", 7, s, 120_000);
  assert.deepEqual(Object.keys(p), ["f00", "f01", "f02", "f03", "f04"]);
  assert.equal(new Set(Object.values(p).map((x) => x.n)).size, 5);
  assert.ok(Object.values(p).every((x) => x.attack === "b7" && x.user === "Bob" && x.kind === "popup"));
  assert.deepEqual(Object.values(planFaults("captcha", "Bob", 7, s, 120_000)).map((x) => x.kind), ["captcha"]);
  assert.deepEqual(planFaults("popups", "Bob", 7, s, 145_001), {});
  assert.deepEqual(planFaults("scan", "Bob", 7, s, 120_000), {});
  assert.equal(planFaults("captcha", "x".repeat(60), 7, s, 120_000).f00.user.length, 40);
  for (const bug of ["popups", "captcha"]) assert.ok(Object.values(planFaults(bug, "Bob", 7, s, 120_000)).every((x) => x.until === 136_100));
  // Pendant une intrusion : 4 pop-ups, sans chrono court.
  const hack = Object.values(planFaults("popups", "Bob", 7, s, 120_000, Math.random, true));
  assert.deepEqual([hack.length, hack.some((x) => "until" in x)], [4, false]);
});

test("planFaults : prend les places libres, une panne expirée libère la sienne", () => {
  const now = 120_000;
  const full = (n: number, at: number) => Array.from({ length: n }, (_, i) => f(`f${String(i).padStart(2, "0")}`, at));
  const count = (faults: Fault[]) => Object.keys(planFaults("popups", "Bob", 7, { faults, defenseSeen: now }, now)).length;
  assert.equal(count(full(16, now)), 4);
  assert.equal(count(full(20, now)), 0);
  assert.equal(count(full(20, now - 60_000)), 5);
});

test("diffFaults : ajout, réparation, expiration, question changée, place réutilisée", () => {
  const a = f("f00", 1000);
  const b = f("f01", 1000);
  assert.deepEqual(diffFaults([], [a], 5000).added, [a]);
  assert.deepEqual(diffFaults([], [a], 61_000).added, []);
  assert.deepEqual(diffFaults([a, b], [b], 5000).repaired, [a]);
  const late = diffFaults([a], [a], 61_000);
  assert.deepEqual([late.expired, late.repaired], [[a], []]);
  assert.deepEqual(diffFaults([a], [], 61_000).expired, [a]);
  const q = { ...a, n: 3 };
  assert.deepEqual(diffFaults([a], [q], 5000).changed, [q]);
  const again = f("f00", 4000, { attack: "b2" });
  const r = diffFaults([a], [again], 5000);
  assert.deepEqual([r.repaired, r.added, r.changed], [[a], [again], []]);
});

test("diffFaults : l'heure estimée puis corrigée par le serveur n'est pas une réparation", () => {
  const d = diffFaults([f("f00", 1000)], [f("f00", 1040)], 5000);
  assert.deepEqual(d, { added: [], changed: [], repaired: [], expired: [], failed: [] });
});

test("closeFault et answerFault : jamais une autre panne, jamais une panne disparue", () => {
  const c = f("f00", 1000, { kind: "captcha" });
  const { id: _, ...cur } = c;
  assert.equal(closeFault(cur, c), null);
  assert.equal(closeFault(null, c), undefined);
  assert.equal(closeFault({ ...cur, attack: "b2" }, c), undefined);
  const good = goodPicks(0);
  assert.equal(answerFault(cur, c, good), null);
  // Intrusion : raté, une nouvelle grille. Sinon, une seule chance.
  const wrong = answerFault(cur, c, [])!;
  assert.notEqual(wrong.n, 0);
  assert.deepEqual([wrong.at, wrong.ko], [1000, undefined]);
  const timed = { ...cur, until: 17_100 };
  assert.deepEqual(answerFault(timed, c, []), { ...timed, ko: true });
  assert.equal(answerFault({ ...timed, ko: true }, c, good), undefined);
  assert.equal(answerFault(null, c, good), undefined);
  assert.equal(answerFault({ ...cur, n: 5 }, c, good), undefined);
});

/** Les bonnes cases, ou la bonne réponse. */
const goodPicks = (n: number) => {
  const c = captchaOf(n);
  return c.kind === "question" ? [c.q.good as number] : c.tiles.flatMap((t, i) => (t === "vrai" ? [i] : []));
};
const HUNDRED = Array.from({ length: 100 }, (_, n) => n);

test("captcha : 3 vrais power sur 9, grilles variées ; une question une fois sur quatre", () => {
  for (const n of HUNDRED) {
    const t = tilesOf(n);
    assert.deepEqual([t.length, t.filter((x) => x === "vrai").length, new Set(t).size], [9, 3, 7]);
    assert.deepEqual(tilesOf(n), t);
  }
  assert.ok(new Set(HUNDRED.map((n) => tilesOf(n).join())).size >= 50);
  const asked = HUNDRED.flatMap((n) => { const c = captchaOf(n); return c.kind === "question" ? [c.q.q] : []; });
  assert.deepEqual([asked.length, new Set(asked).size], [25, QUESTIONS.length]);
});

test("isGood : les 3 bonnes dans n'importe quel ordre, ou la seule bonne réponse", () => {
  const [a, b, c] = goodPicks(0);
  const bad = tilesOf(0).findIndex((t) => t !== "vrai");
  assert.ok(isGood({ n: 0 }, [c, a, b]));
  for (const p of [[], [a, b], [a, b, bad], [a, b, c, bad], [a, a, b]]) assert.equal(isGood({ n: 0 }, p), false, String(p));
  const [g] = goodPicks(3);
  assert.ok(isGood({ n: 3 }, [g]));
  assert.equal(isGood({ n: 3 }, [(g + 1) % 3]), false);
  assert.equal(isGood({ n: 3 }, [g, (g + 1) % 3]), false);
});

test("pannes minutées : fin, secondes restantes, refus et retrait", () => {
  const p = f("f00", 1000, { until: 17_100 });
  assert.deepEqual([endOf(p), endOf(f("f00", 1000))], [17_100, 61_000]);
  assert.deepEqual([isLive(p, 17_099), isLive(p, 17_100), isLive({ ...p, ko: true }, 2000)], [true, false, false]);
  // Le délai d'ouverture ne se voit pas dans le compte à rebours.
  assert.deepEqual([secondsLeft(p, 1000), secondsLeft(p, 12_100), secondsLeft(p, 20_000)], [15, 5, 0]);
  assert.deepEqual(diffFaults([p], [{ ...p, ko: true }], 5000).failed, [{ ...p, ko: true }]);
  assert.deepEqual(diffFaults([p], [], 16_000).repaired, [p]);
  assert.deepEqual(diffFaults([p], [], 16_500).expired, [p]);
  assert.deepEqual(normalizeFaults({ f00: { kind: "captcha", attack: "b1", user: "Bob", at: 1, n: 0, until: 9, ko: true } })[0], { id: "f00", kind: "captcha", attack: "b1", user: "Bob", at: 1, n: 0, until: 9, ko: true });
});

test("normalizeFaults : ignore tout ce qui n'est pas une panne complète", () => {
  const { id: _, ...ok } = f("f03", 1000);
  assert.deepEqual(normalizeFaults(null), []);
  assert.deepEqual(normalizeFaults({ f12: ok, f03: ok, f20: ok, pirate: ok, f04: null, f05: { n: 2 }, f06: { ...ok, kind: "virus" }, f07: { ...ok, at: undefined } }).map((x) => x.id), ["f03", "f12"]);
});

test("bouton : un seul, aux heures du bug, seulement s'il y a de quoi agir", () => {
  const now = 120_000;
  const s = { faults: [], defenseSeen: now };
  const plan = (bug: string, variant = 1, hack = false, seen = now) => Object.values(planFaults(bug, "Bob", 7, { ...s, defenseSeen: seen }, now, Math.random, hack, variant));
  const times = (bug: string, variant = 1) => plan(bug, variant).map((x) => [x.kind, x.n, x.from! - now, x.until! - now]);
  assert.deepEqual(times("fakead"), [["bouton", 0, 5_000, 20_000]]);
  assert.deepEqual(times("ecranbleu"), [["bouton", 1, 5_500, 20_000]]);
  assert.deepEqual(times("ecranbleu", 0), [["bouton", 1, 9_500, 20_000]]);
  assert.deepEqual(times("crash"), [["bouton", 2, 3_500, 20_000]]);
  // Finit avec la barre de travers.
  assert.deepEqual(times("projectile"), [["bouton", 3, 5_500, 34_500]]);
  assert.deepEqual(times("maj"), [["bouton", 4, 1_100, 12_500]]);
  for (const none of [plan("scan"), plan("projectile", 0), plan("fakead", 1, true), plan("fakead", 1, false, 1)]) assert.deepEqual(none, []);
  assert.equal(BUTTONS.length, 5);
});

test("fusible grillé : deux fois plus de pannes, boutons plus tard, jamais pour une commande d'intrusion", () => {
  const now = 120_000;
  const plan = (bug: string, variant = 1, hack = false) => Object.values(planFaults(bug, "Bob", 7, { faults: [], defenseSeen: now }, now, Math.random, hack, variant, true));
  const times = (bug: string, variant = 1) => plan(bug, variant).map((x) => [x.from! - now, x.until! - now]);
  assert.deepEqual([plan("popups").length, plan("captcha").length, plan("popups", 1, true).length], [10, 2, 4]);
  assert.deepEqual(times("fakead"), [[10_000, 25_000]]);
  assert.deepEqual([times("ecranbleu"), times("ecranbleu", 0)], [[[8_500, 23_000]], [[12_500, 23_000]]]);
  assert.deepEqual(times("crash"), [[7_000, 23_500]]);
  assert.deepEqual(times("projectile"), [[5_500, 64_500]]);
  assert.deepEqual(times("maj"), [[1_100, 12_500]]);
});

test("les épreuves ne sont jamais lues dans faults", () => {
  for (const kind of ["delester", "recharger"]) assert.deepEqual(normalizeFaults({ f00: { kind, attack: "b1", user: "Bob", at: 1, n: 0 } }), []);
});

test("bouton : invisible avant son heure, et n'empêche pas l'effet du stream", () => {
  const b = f("f00", 1000, { kind: "bouton", from: 6000, until: 21_000, attack: "b7" });
  assert.deepEqual([isVisible(b, 5999), isVisible(b, 6000), isVisible(b, 21_000)], [false, true, false]);
  assert.equal(hasFaultsOf([b], 7), false);
  assert.equal(secondsLeft(b, 6000), 15);
  const { id: _, ...raw } = b;
  assert.deepEqual(normalizeFaults({ f00: raw }), [b]);
});

test("createButtons : clic, fin du temps, ou pas de bouton ; chaque attaque à part", () => {
  const b = createButtons();
  const one = f("f00", 1000, { kind: "bouton", from: 6000, until: 21_000, attack: "b1" });
  const two = { ...one, id: "f01", attack: "b2" };
  assert.equal(b.of("b1", 2000), "none");
  b.sync([one, two]);
  assert.deepEqual([b.of("b1", 2000), b.of("b2", 2000)], ["wait", "wait"]);
  b.sync([two]);
  assert.deepEqual([b.of("b1", 7000), b.of("b2", 7000)], ["clic", "wait"]);
  assert.equal(b.of("b2", 21_000), "fin");
  // Retiré par le pilote juste à la fin : pas un clic.
  b.sync([]);
  assert.equal(b.of("b2", 20_600), "fin");
});

test("présence de Défense, attaque et captcha suivant", () => {
  assert.equal(defensePresent(1000, 46_000), true);
  assert.equal(defensePresent(1000, 46_001), false);
  assert.equal(defensePresent(0, 10), false);
  assert.equal(hasFaultsOf([f("f00", 1, { attack: "b12" })], 12), true);
  assert.equal(hasFaultsOf([f("f00", 1, { attack: "b12" })], 1), false);
  for (const rng of [() => 0, () => 0.9999, Math.random])
    for (const n of HUNDRED) {
      const m = nextCaptcha(n, rng);
      assert.ok(m !== n && m >= 0 && m < 100 && Number.isInteger(m));
    }
});

const Q = { type: "captcha" as const, text: "Que mange un virus ?", choices: ["Des cookies", "Tes fichiers", "Rien"] as [string, string, string], good: 1 as const, by: "Bob" };
const POP = { type: "popup" as const, text: "Coucou", by: "Bob" };
test("planFaults : la création sur une seule panne, jamais pendant une intrusion", () => {
  const now = 120_000;
  const plan = (bug: string, petit: typeof Q | typeof POP, hack = false, double = false, faults: Fault[] = []) => Object.values(planFaults(bug, "Zed", 7, { faults, defenseSeen: now }, now, Math.random, hack, 0, double, { cid: "cabcdefghij", petit }));
  assert.deepEqual(plan("captcha", Q).map((x) => x.c), ["cabcdefghij"]);
  assert.deepEqual(plan("captcha", Q, false, true).map((x) => !!x.petit), [true, false]);
  assert.deepEqual(plan("popups", POP).map((x) => !!x.petit), [false, true, false, false, false]);
  assert.equal(plan("popups", POP, false, true).filter((x) => x.petit).length, 1);
  assert.ok(plan("captcha", Q, true).every((x) => !x.petit));
  assert.ok(plan("captcha", POP).every((x) => !x.petit)); // mauvais type
  // Une seule place libre : elle la prend.
  assert.deepEqual(plan("popups", POP, false, false, Array.from({ length: 19 }, (_, i) => f(`f${String(i).padStart(2, "0")}`, now))).map((x) => !!x.petit), [true]);
});
test("isGood et answerFault : la réponse du viewer compte, pas le numéro", () => {
  const { id: _, ...cur } = f("f00", 1000, { kind: "captcha", c: "cabcdefghij", petit: Q, until: 20_000 });
  assert.ok(isGood(cur, [1]));
  assert.equal(isGood(cur, [0]), false);
  assert.equal(answerFault(cur, { ...cur, id: "f00" }, [1]), null);
  assert.deepEqual(answerFault(cur, { ...cur, id: "f00" }, [2]), { ...cur, ko: true });
  assert.equal(questionOf(cur).raw, true);
  assert.equal("raw" in questionOf({ n: 3 }), false);
});
test("normalizeFaults : une copie illisible laisse une panne de la maison", () => {
  const row = { kind: "captcha", attack: "b1", user: "Zed", at: 5, n: 0 };
  assert.deepEqual(normalizeFaults({ f00: { ...row, c: "cabcdefghij", petit: Q } }), [{ id: "f00", ...row, c: "cabcdefghij", petit: Q }]);
  for (const bad of [{ c: "x", petit: Q }, { petit: Q }, { c: "cabcdefghij", petit: { ...Q, good: 7 } }, { c: "cabcdefghij", petit: POP }, { c: "cabcdefghij" }]) assert.deepEqual(normalizeFaults({ f00: { ...row, ...bad } }), [{ id: "f00", ...row }]);
});
test("planFaults : trois messages, une pop-up chacun", () => {
  const petit = { ...POP, more: ["Deux", "Trois"] };
  const plan = (faults: Fault[] = []) => Object.values(planFaults("popups", "Zed", 7, { faults, defenseSeen: 120_000 }, 120_000, Math.random, false, 0, false, { cid: "cabcdefghij", petit })).map((x) => x.petit?.text);
  assert.deepEqual(plan(), [undefined, "Coucou", "Deux", "Trois", undefined]);
  assert.deepEqual(plan(Array.from({ length: 18 }, (_, i) => f(`f${String(i).padStart(2, "0")}`, 120_000))), ["Coucou", "Deux"]);
});
