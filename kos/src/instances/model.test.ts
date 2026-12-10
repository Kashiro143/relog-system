import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resumeUntil,
  settleFor,
  droppedFromQueue,
  CODE_ALPHABET,
  CODE_TTL,
  DEFAULT_SETTINGS,
  arc,
  checkClip,
  cleanSearch,
  cleanSettings,
  expired,
  findCode,
  isBlockedText,
  isClipLink,
  makeCode,
  matchClaim,
  newInstance,
  nextFromQueue,
  planPurchase,
  type OpenInst,
} from "./model.ts";

test("makeCode : 4 caractères de l'alphabet", () => {
  for (let i = 0; i < 200; i++) {
    const c = makeCode();
    assert.equal(c.length, 4);
    for (const ch of c) assert.ok(CODE_ALPHABET.includes(ch), c);
  }
  assert.equal(makeCode(() => 0), "AAAA");
});

test("findCode : un mot de 4 caractères de l'alphabet", () => {
  assert.equal(findCode("K7RF"), "K7RF");
  assert.equal(findCode("voilà k7rf merci"), "K7RF");
  assert.equal(findCode("BONJOUR"), null);
  assert.equal(findCode("K7QB"), null);
  assert.equal(findCode("abc K7RF2"), null);
});

test("matchClaim : la demande la plus ancienne écrite avant le message gagne", () => {
  const claims = { a: { code: "K7RF", at: 100 }, b: { code: "K7RF", at: 50 }, c: { code: "K7RF", at: 300 }, d: { code: "AAAA", at: 10 } };
  assert.equal(matchClaim(claims, "K7RF", 200), "b");
  assert.equal(matchClaim({ c: { code: "K7RF", at: 300 } }, "K7RF", 200), null);
  assert.equal(matchClaim({ old: { code: "K7RF", at: 1000 } }, "K7RF", 1000 + CODE_TTL + 1), null);
  assert.equal(matchClaim({}, "K7RF", 200), null);
});

const inst = (until: number): OpenInst => ({ name: "x", login: "x", startedAt: 0, until, gifs: 1, clips: 1 });

test("planPurchase : banni, doublon, ouverture ou file", () => {
  const empty = { open: {}, queue: {}, banned: {}, bannedLogins: {} };
  assert.equal(planPurchase({ ...empty, banned: { u: true } }, "u", "bob", 3), "banned");
  assert.equal(planPurchase({ ...empty, bannedLogins: { bob: true } }, "u", "bob", 3), "banned");
  assert.equal(planPurchase({ ...empty, open: { u: inst(9) } }, "u", "bob", 3), "dup");
  assert.equal(planPurchase({ ...empty, queue: { u: { name: "b", login: "bob", at: 1 } } }, "u", "bob", 3), "dup");
  assert.equal(planPurchase({ ...empty, open: { a: inst(9), b: inst(9) } }, "u", "bob", 3), "open");
  assert.equal(planPurchase({ ...empty, open: { a: inst(9), b: inst(9), c: inst(9) } }, "u", "bob", 3), "queue");
});

test("nextFromQueue : le premier arrivé, seulement s'il y a de la place", () => {
  const queue = { x: { name: "x", login: "x", at: 5 }, y: { name: "y", login: "y", at: 2 } };
  assert.equal(nextFromQueue({ a: inst(9) }, queue, 3), "y");
  assert.equal(nextFromQueue({ a: inst(9), b: inst(9), c: inst(9) }, queue, 3), null);
  assert.equal(nextFromQueue({}, {}, 3), null);
});

test("expired : instances dont le chrono est fini", () => {
  assert.deepEqual(expired({ a: inst(100), b: inst(200), c: inst(50) }, 100).sort(), ["a", "c"]);
});

test("newInstance : chrono démarré à l'ouverture, borné à 300 s", () => {
  assert.deepEqual(newInstance("Bob", "bob", 1000, 60), { name: "Bob", login: "bob", startedAt: 1000, until: 61000, gifs: 1, clips: 1 });
  assert.equal(newInstance("Bob", "bob", 0, 999).until, 300000);
  assert.equal(newInstance("<b>Bob</b>", "bob", 0, 60).name.includes("<"), false);
});

test("cleanSearch : 1 à 40 caractères, sans mot interdit", () => {
  assert.equal(cleanSearch("  chat  "), "chat");
  assert.equal(cleanSearch(""), null);
  assert.equal(cleanSearch("a".repeat(41)), null);
  assert.equal(cleanSearch("gros PORN"), null);
});

test("isBlockedText : casse et accents ignorés", () => {
  assert.equal(isBlockedText("Pörn"), true);
  assert.equal(isBlockedText("NAZI"), true);
  assert.equal(isBlockedText("chat qui danse"), false);
  assert.equal(isBlockedText("cocorico"), false);
});

test("checkClip : format, taille et durée", () => {
  assert.equal(checkClip({ type: "video/mp4", size: 1e6, duration: 5 }), null);
  assert.equal(checkClip({ type: "video/webm", size: 1e6, duration: 10 }), null);
  assert.match(checkClip({ type: "video/mp4", size: 3 * 1024 * 1024 + 1, duration: 5 })!, /3 Mo/);
  assert.match(checkClip({ type: "video/mp4", size: 1e6, duration: 10.5 })!, /10 s/);
  assert.match(checkClip({ type: "image/gif", size: 1e6, duration: 5 })!, /MP4/);
});

test("isClipLink : seulement des MP4 GIPHY ou Imgur en https", () => {
  assert.equal(isClipLink("https://media2.giphy.com/media/x/giphy.mp4"), true);
  assert.equal(isClipLink("https://i.imgur.com/abc.mp4"), true);
  assert.equal(isClipLink("http://i.imgur.com/abc.mp4"), false);
  assert.equal(isClipLink("https://evil.com/a.mp4"), false);
  assert.equal(isClipLink("https://i.imgur.com/abc.gif"), false);
});

test("cleanSettings : bornes et valeurs par défaut", () => {
  const s = cleanSettings({ seconds: 5, slots: 9, volume: 2, gap: 0 });
  assert.equal(s.seconds, 20);
  assert.equal(s.slots, 3);
  assert.equal(s.volume, 1);
  assert.equal(s.gap, 1);
  assert.deepEqual(cleanSettings(null), DEFAULT_SETTINGS);
  assert.equal(DEFAULT_SETTINGS.seconds, 60);
  assert.equal(DEFAULT_SETTINGS.on, false);
});

test("arc : part de a, arrive en b, passe au-dessus", () => {
  const a = { x: 0, y: 500 };
  const b = { x: 1000, y: 500 };
  assert.deepEqual(arc(0, a, b, 200), a);
  assert.deepEqual(arc(1, a, b, 200), b);
  const mid = arc(0.5, a, b, 200);
  assert.equal(mid.x, 500);
  assert.equal(mid.y, 300);
});

test("reprise après pause : le temps perdu est rendu, dans la limite de 5 min", () => {
  assert.equal(resumeUntil(10_000, 4_000, 9_000), 15_000);
  assert.equal(resumeUntil(10_000, 0, 9_000), 19_000);
  assert.equal(resumeUntil(400_000, 0, 200_000), 500_000);
  assert.equal(resumeUntil(10_000, 9_000, 8_000), 10_000); // horloge en arrière : rien
});

test("achat Twitch : validé à l'ouverture, remboursé si rien ne s'ouvre", () => {
  assert.equal(settleFor("opened"), "FULFILLED");
  assert.equal(settleFor("queued"), null);
  for (const k of ["nocode", "banned", "dup"] as const) assert.equal(settleFor(k), "CANCELED");
});

test("achat en file : remboursé s'il disparaît sans s'ouvrir", () => {
  assert.deepEqual(droppedFromQueue(["a", "b", "c"], { b: {} }, { c: {} }), ["a"]);
  assert.deepEqual(droppedFromQueue([], {}, {}), []);
});
