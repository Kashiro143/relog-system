import { test } from "node:test";
import assert from "node:assert/strict";
import { ADS, BLUE, Deck, POPUP_LINES, PROJECTILE_MARGIN as M, QUESTIONS, SCAN_LINES, SCAN_RESULT, trajectory } from "./bugContent.ts";

test("Deck : tout passe une fois avant de revenir, jamais deux fois de suite", () => {
  for (const rng of [() => 0, () => 0.999, Math.random]) {
    const d = new Deck(["a", "b", "c", "d"], rng);
    const seen = Array.from({ length: 40 }, () => d.next());
    for (let i = 0; i < 40; i += 4) assert.equal(new Set(seen.slice(i, i + 4)).size, 4);
    for (let i = 1; i < 40; i++) assert.notEqual(seen[i], seen[i - 1]);
  }
  const one = new Deck(["a"]);
  assert.deepEqual([one.next(), one.next()], ["a", "a"]);
});

test("trajectory : d'un bord à l'opposé par le centre, jamais à l'envers", () => {
  const edges = new Set<string>();
  const out = (x: number, y: number) => x <= -M || x >= 1920 + M || y <= -M || y >= 1080 + M;
  for (let i = 0; i < 400; i++) {
    const t = trajectory(1920, 1080);
    assert.ok(Math.abs((t.x0 + t.x1) / 2 - 960) < 1e-6 && Math.abs((t.y0 + t.y1) / 2 - 540) < 1e-6);
    assert.ok(out(t.x0, t.y0) && out(t.x1, t.y1));
    assert.equal(t.flip, t.x1 < t.x0);
    edges.add(t.x0 <= -M ? "gauche" : t.x0 >= 1920 + M ? "droite" : t.y0 < 0 ? "haut" : "bas");
  }
  assert.equal(edges.size, 4);
});

test("captcha et pop-ups : assez de textes, réponses claires", () => {
  assert.ok(QUESTIONS.length >= 12 && POPUP_LINES.length >= 8);
  assert.equal(new Set(QUESTIONS.map((q) => q.q)).size, QUESTIONS.length);
  assert.equal(new Set(POPUP_LINES).size, POPUP_LINES.length);
  for (const q of QUESTIONS) assert.equal(new Set(q.choices.filter(Boolean)).size, 3);
  assert.deepEqual([...new Set(QUESTIONS.map((q) => q.good))].sort(), [0, 1, 2]);
});

test("textes des effets : variés, et aucun mot de Twitch", () => {
  assert.ok(ADS.length >= 8);
  assert.equal(new Set(ADS.map((a) => a.title)).size, ADS.length);
  assert.equal(SCAN_RESULT, "97 % virus détecté : Kashiro");
  assert.match(BLUE.title, /^Kashiro\.exe a rencontré un problème/);
  const all = [...ADS.flatMap((a) => [a.title, a.text, a.cta, a.small]), ...SCAN_LINES, SCAN_RESULT, BLUE.title, BLUE.text, ...BLUE.hints, ...POPUP_LINES, ...QUESTIONS.flatMap((q) => [q.q, ...q.choices])];
  for (const t of all) assert.doesNotMatch(t, /\b(sub|subs|bits?|raid|lurk|prime|twitch|cheer|follow|stream|viewer|chat|iel)s?\b/i);
});
