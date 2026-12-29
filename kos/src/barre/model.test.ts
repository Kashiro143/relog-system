import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BUGS,
  BitsLimiter,
  DEFAULT_BARRE,
  GiftBombFilter,
  PHRASES,
  Phrases,
  bugNotif,
  infoNotif,
  LurkTracker,
  NotifQueue,
  applyCommand,
  categoryChange,
  isBug,
  isFresh,
  lurkNotif,
  normalizeBarre,
  notifFromEvent,
  notifFromMessage,
  parseCommand,
  sameName,
  setCurrent,
} from "./model.ts";

const item = (name: string, id = name) => ({ id, name });
const prog = (current: string, next: string[]) => ({ current: { name: current, from: "dock" as const }, next: next.map((n) => item(n)) });
let n = 0;
const newId = () => `x${n++}`;

test("sameName : casse, accents et espaces ignorés", () => {
  assert.equal(sameName("Lost Ark", "lost  ark"), true);
  assert.equal(sameName("Pokémon", "pokemon"), true);
  assert.equal(sameName("Lost Ark", "Lost"), false);
});

test("parseCommand : les trois commandes, le reste ignoré", () => {
  assert.deepEqual(parseCommand("!ensuite Lost Ark"), { op: "add", name: "Lost Ark" });
  assert.deepEqual(parseCommand("!passer"), { op: "skip" });
  assert.deepEqual(parseCommand("!retirer lost ark"), { op: "remove", name: "lost ark" });
  assert.equal(parseCommand("!ensuite"), null);
  assert.equal(parseCommand("salut"), null);
  const long = parseCommand("!ensuite " + "a".repeat(60));
  assert.equal(long?.op === "add" && long.name.length, 40);
});

test("applyCommand : ajout en fin, refus si plein ou déjà présent", () => {
  const s = applyCommand(prog("Just Chatting", ["Lost Ark"]), { op: "add", name: "Game" }, newId);
  assert.deepEqual(s.next.map((i) => i.name), ["Lost Ark", "Game"]);
  const dup = applyCommand(s, { op: "add", name: "lost ark" }, newId);
  assert.equal(dup.next.length, 2);
  const full = prog("A", Array.from({ length: 20 }, (_, i) => `J${i}`));
  assert.equal(applyCommand(full, { op: "add", name: "Encore" }, newId).next.length, 20);
});

test("applyCommand : passer et retirer", () => {
  const s = applyCommand(prog("Just Chatting", ["Lost Ark", "Game"]), { op: "skip" }, newId);
  assert.deepEqual(s.current, { name: "Lost Ark", from: "dock" });
  assert.deepEqual(s.next.map((i) => i.name), ["Game"]);
  const empty = prog("Seul", []);
  assert.deepEqual(applyCommand(empty, { op: "skip" }, newId), empty);
  const r = applyCommand(prog("A", ["Lost Ark", "Game"]), { op: "remove", name: "lost  ark" }, newId);
  assert.deepEqual(r.next.map((i) => i.name), ["Game"]);
});

test("categoryChange : ne réagit qu'à un vrai changement", () => {
  const s = prog("Lost Ark", ["Game"]);
  // Un modo a fait !passer : la catégorie Twitch n'a pas changé, rien ne revient en arrière.
  assert.equal(categoryChange(s, "Just Chatting", "Just Chatting"), null);
  const adv = categoryChange(prog("Just Chatting", ["Lost Ark", "Game"]), "Just Chatting", "Lost Ark");
  assert.deepEqual(adv?.current, { name: "Lost Ark", from: "twitch" });
  assert.deepEqual(adv?.next.map((i) => i.name), ["Game"]);
  const other = categoryChange(prog("Just Chatting", ["Lost Ark"]), "Just Chatting", "Minecraft");
  assert.deepEqual(other?.current, { name: "Minecraft", from: "twitch" });
  assert.deepEqual(other?.next.map((i) => i.name), ["Lost Ark"]);
  assert.equal(categoryChange(prog("Lost Ark", []), null, "Lost Ark"), null);
});

test("notifications du chat : sub et offert dans le coin, raid en pop-ups", () => {
  const sub = notifFromEvent({ kind: "sub", user: "Agent", months: 3, tier: "1000", text: "" });
  assert.equal(sub.kind, "sub");
  assert.equal(sub.popup, false);
  assert.equal(sub.color, "#ff5fa2");
  assert.match(sub.text, /3/);
  const gift = notifFromEvent({ kind: "gift", user: "Agent", recipient: "", count: 5 });
  assert.equal(gift.count, 5);
  assert.equal(gift.popup, false);
  const raid = notifFromEvent({ kind: "raid", user: "Agent", viewers: 42 });
  assert.equal(raid.kind, "raid");
  assert.equal(raid.popup, true);
  assert.equal(raid.count, 42);
  assert.equal(lurkNotif("Agent").popup, true);
});

test("notifFromMessage : seulement les bits", () => {
  const base = { id: "m1", user: "A", login: "a", userId: "1", text: "cheer100 gg", broadcaster: false, moderator: false, vip: false, subscriber: false, firstMessage: false };
  const b = notifFromMessage({ ...base, bits: 100 });
  assert.equal(b?.kind, "bits");
  assert.equal(b?.popup, false);
  assert.equal(notifFromMessage(base), null);
});

test("file, veille et bits : anti-spam", () => {
  const q = new NotifQueue();
  for (let i = 0; i < 25; i++) q.push({ ...lurkNotif(`u${i}`) });
  assert.equal(q.size, 20);
  assert.equal(q.shift()?.who, "u5.exe");
  const l = new LurkTracker();
  assert.equal(l.first("a"), true);
  assert.equal(l.first("a"), false);
  const bits = new BitsLimiter();
  assert.equal(bits.allow("a", 0), true);
  assert.equal(bits.allow("a", 29_000), false);
  assert.equal(bits.allow("a", 30_000), true);
});

test("isFresh et normalizeBarre", () => {
  assert.equal(isFresh(1000, 15_999), true);
  assert.equal(isFresh(1000, 16_001), false);
  assert.deepEqual(normalizeBarre(null), DEFAULT_BARRE);
  assert.deepEqual(DEFAULT_BARRE, { current: { name: "", from: "dock" }, next: [], intensity: "normal", rewards: {}, faults: [], defenseSeen: 0, effets: { stop: 0 }, son: { on: true, volume: 50, bugs: {} } });
  assert.equal(normalizeBarre({ defense: { seen: 12 } }).defenseSeen, 12);
  const big = normalizeBarre({ next: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`n${String(i).padStart(2, "0")}`, { name: `J${i}` }])), intensity: "max" });
  assert.equal(big.next.length, 20);
  assert.equal(big.next[0].name, "J0");
  assert.equal(big.intensity, "normal");
});

test("categoryChange : au démarrage du dock, un !passer n'est pas annulé", () => {
  // Le dock redémarre : il ne connaît pas encore la catégorie d'avant.
  assert.equal(categoryChange(prog("Lost Ark", ["Game"]), null, "Just Chatting"), null);
  // Barre vide : on prend la catégorie Twitch.
  assert.deepEqual(categoryChange(prog("", []), null, "Just Chatting")?.current, { name: "Just Chatting", from: "twitch" });
});

test("rafale de subs offerts : une seule notification, un raid en file survit", () => {
  const f = new GiftBombFilter();
  const ev = [
    { kind: "gift" as const, user: "Bob", recipient: "", count: 3 },
    { kind: "gift" as const, user: "Bob", recipient: "A", count: 1 },
    { kind: "gift" as const, user: "bob", recipient: "B", count: 1 },
    { kind: "gift" as const, user: "Bob", recipient: "C", count: 1 },
    { kind: "gift" as const, user: "Bob", recipient: "D", count: 1 },
  ];
  assert.deepEqual(ev.map((e) => f.keep(e)), [true, false, false, false, true]);
  assert.equal(f.keep({ kind: "raid", user: "Bob", viewers: 3 }), true);

  const q = new NotifQueue();
  q.push(notifFromEvent({ kind: "raid", user: "R", viewers: 10 }));
  for (let i = 0; i < 40; i++) q.push(notifFromEvent({ kind: "gift", user: "G", recipient: `u${i}`, count: 1 }));
  assert.equal(q.size, 20);
  assert.equal(q.shift()?.kind, "raid");
});

test("textes façon système : premier texte de chaque liste", () => {
  const p = () => new Phrases(() => 0);
  const show = (n: { title: string; who: string; text: string }) => `${n.title} | ${n.who} ${n.text}`;
  assert.equal(show(notifFromEvent({ kind: "sub", user: "Bob", months: 1, tier: "1000", text: "" }, p())), "INSTALLATION | Bob.exe installé");
  assert.equal(show(notifFromEvent({ kind: "sub", user: "Bob", months: 3, tier: "1000", text: "" }, p())), "MISE À JOUR | Bob.exe version 3");
  assert.equal(show(notifFromEvent({ kind: "gift", user: "Bob", recipient: "", count: 5 }, p())), "PAQUET REÇU | Bob installe 5 copies");
  assert.equal(show(notifFromEvent({ kind: "gift", user: "Bob", recipient: "Zoé", count: 1 }, p())), "PAQUET REÇU | Bob installe Zoé.exe");
  const base = { id: "m1", user: "Bob", login: "bob", userId: "1", text: "cheer500", broadcaster: false, moderator: false, vip: false, subscriber: false, firstMessage: false };
  assert.equal(show(notifFromMessage({ ...base, bits: 50 }, p())!), "TRANSFERT | Bob envoie 50 Ko");
  assert.equal(show(lurkNotif("Bob", p())), "VEILLE | Bob.exe tourne en arrière-plan");
  assert.equal(show(notifFromEvent({ kind: "raid", user: "Bob", viewers: 42 }, p())), "CONNEXION ENTRANTE | Bob 42 utilisateurs connectés");
  assert.equal(show(bugNotif("fakead", "Bob", p())), "OFFRE SPÉCIALE | Bob vous a envoyé un cadeau");
  assert.equal(show(bugNotif("popups", "Bob", p())), "MISE À JOUR | Bob installe 14 fichiers…");
  assert.equal(show(bugNotif("crash", "Bob", p())), "AVERTISSEMENT | Bob.exe ne répond pas");
});

test("BUGS : prix, notification et limites de récompense", () => {
  assert.deepEqual(Object.fromEntries(BUGS.map((b) => [b.id, b.cost])), { fakead: 500, popups: 1000, crash: 750, projectile: 300, ecranbleu: 750, scan: 500, captcha: 1000, intrusion: 5000, maj: 750, surcharge: 1000, corruption: 1500 });
  assert.match(BUGS.find((b) => b.id === "intrusion")!.prompt, /!maj/);
  for (const b of BUGS) {
    assert.ok(isBug(b.id));
    assert.ok([...b.title].length <= 45 && [...b.prompt].length <= 200);
    assert.match(bugNotif(b.id, "Bob").who, /Bob/);
  }
  assert.equal(new Set(BUGS.map((b) => b.title)).size, BUGS.length);
});

test("normalizeBarre : intrusion et événements de l'intrusion", () => {
  assert.equal(normalizeBarre({ intrusion: { user: "Bob", login: "bob", until: 5 } }).intrusion?.user, "Bob");
  assert.equal("intrusion" in normalizeBarre({ intrusion: { attacks: {} } }), false);
  for (const kind of ["hack", "info"]) assert.equal(normalizeBarre({ event: { seq: 1, kind, text: "popups", at: 1 } }).event?.kind, kind);
  assert.equal(normalizeBarre({ event: { seq: 1, kind: "virus", text: "popups", at: 1 } }).event, undefined);
  const variant = (v: unknown) => normalizeBarre({ event: { seq: 1, kind: "bug", text: "scan", at: 1, variant: v } }).event?.variant;
  assert.deepEqual([3, 9, 10, -1, 1.5, "2", undefined].map(variant), [3, 9, 0, 0, 0, 0, 0]);
  assert.deepEqual([infoNotif("injoignable", "Bob").title, infoNotif("occupee", "Bob").title], ["CIBLE INJOIGNABLE", "CIBLE OCCUPÉE"]);
  assert.match(infoNotif("injoignable", "Bob").who, /Bob/);
});

test("normalizeBarre : garde les récompenses des nouveaux bugs", () => {
  const rewards = { projectile: "a", ecranbleu: "b", scan: "c" };
  assert.deepEqual(normalizeBarre({ rewards: { ...rewards, virus: "x" } }).rewards, rewards);
});

test("textes : aucun mot de Twitch dans aucune variante", () => {
  const all = Object.values(PHRASES).flat();
  assert.ok(all.length >= 50);
  for (const v of all) assert.doesNotMatch(`${v.title} ${v.who} ${v.text}`, /\b(sub|subs|bits?|raid|lurk|prime|twitch|cheer|follow)\b|fausse pub/i);
});

test("Phrases : jamais deux fois le même texte de suite", () => {
  const p = new Phrases(() => 0);
  const seen = [0, 1, 2, 3].map(() => notifFromEvent({ kind: "sub", user: "Bob", months: 1, tier: "1000", text: "" }, p).title);
  for (let i = 1; i < seen.length; i++) assert.notEqual(seen[i], seen[i - 1]);
});

test("niveaux : les gros moments sont plus forts", () => {
  const p = new Phrases(() => 0);
  const sub = (months: number, tier: string) => notifFromEvent({ kind: "sub", user: "B", months, tier, text: "" }, p);
  assert.equal(sub(1, "1000").level, 1);
  assert.equal(sub(1, "2000").level, 2);
  assert.equal(sub(1, "3000").level, 3);
  assert.equal(sub(12, "1000").level, 3);
  assert.match(sub(12, "1000").text, /12/);
  assert.equal(sub(1, "Prime").title, PHRASES.subPrime[0].title);
  const gift = (count: number) => notifFromEvent({ kind: "gift", user: "B", recipient: "", count }, p);
  assert.deepEqual([gift(5).level, gift(10).level, gift(50).level], [1, 2, 3]);
  assert.equal(gift(5).popup, false);
  assert.equal(gift(50).popup, true);
  const base = { id: "m1", user: "B", login: "b", userId: "1", text: "", broadcaster: false, moderator: false, vip: false, subscriber: false, firstMessage: false };
  const bits = (n: number) => notifFromMessage({ ...base, bits: n }, p)!;
  assert.deepEqual([bits(50).level, bits(500).level, bits(1500).level], [1, 2, 3]);
  assert.equal(bits(500).popup, false);
  assert.equal(bits(1500).popup, true);
  const raid = (v: number) => notifFromEvent({ kind: "raid", user: "B", viewers: v }, p).level;
  assert.deepEqual([raid(5), raid(42), raid(150)], [1, 2, 3]);
  assert.match(notifFromEvent({ kind: "raid", user: "B", viewers: 1 }, p).text, /1 utilisateur\b/);
});

test("normalizeBarre : la création à jouer, seulement si sa clé est valide", () => {
  const ev = (creation: unknown) => normalizeBarre({ event: { seq: 1, kind: "bug", text: "fakead", at: 1, creation } }).event!;
  assert.equal(ev("cabcdefghij").creation, "cabcdefghij");
  for (const bad of ["<b>", 3, undefined]) {
    assert.equal(ev(bad).text, "fakead");
    assert.equal("creation" in ev(bad), false);
  }
});

test("setCurrent : le jeu choisi quitte la suite, où qu'il soit", () => {
  const s = setCurrent(prog("A", ["Lost Ark", "Game"]), "game", "dock");
  assert.deepEqual(s.current, { name: "Game", from: "dock" });
  assert.deepEqual(s.next.map((i) => i.name), ["Lost Ark"]);
  assert.deepEqual(setCurrent(prog("A", ["Lost Ark"]), "Minecraft", "dock").next.map((i) => i.name), ["Lost Ark"]);
});

test("categoryChange : un jeu plus loin dans la suite en sort aussi", () => {
  const s = categoryChange(prog("A", ["X", "Lost Ark"]), "A", "Lost Ark");
  assert.deepEqual(s?.current, { name: "Lost Ark", from: "twitch" });
  assert.deepEqual(s?.next.map((i) => i.name), ["X"]);
});

test("parseCommand : !jeu garde le nom long, qui sert à chercher", () => {
  assert.deepEqual(parseCommand("!jeu Lost Ark"), { op: "set", name: "Lost Ark" });
  assert.equal(parseCommand("!jeu"), null);
  assert.equal(parseCommand("!jeux"), null);
  const long = parseCommand("!jeu " + "a".repeat(60));
  assert.equal(long?.op === "set" && long.name.length, 60);
});

test("categoryChange : une catégorie de plus de 40 lettres n'est pas un changement à chaque relevé", () => {
  const long = "The Legend of Zelda: Breath of the Wild, Edition";
  assert.equal(categoryChange(prog("A", []), long, long), null);
});
