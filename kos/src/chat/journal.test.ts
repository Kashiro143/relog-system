import test from "node:test";
import assert from "node:assert/strict";
import { Journal, annonce, visible } from "./journal.ts";
import type { ChatMessage } from "../twitch/chat.ts";
import type { Redemption } from "../twitch/eventsubModel.ts";

let n = 0;
const msg = (p: Partial<ChatMessage> = {}): ChatMessage => ({ id: `m${++n}`, user: "Bob", login: "bob", userId: "9", text: "salut", broadcaster: false, moderator: false, vip: false, subscriber: false, firstMessage: false, ...p });
const achat = (p: Partial<Redemption> = {}): Redemption => ({ id: `r${++n}`, rewardId: "r", rewardTitle: "Hydrate-toi", cost: 10, userId: "1", login: "max", user: "Max", input: "eau", at: 0, ...p });
const neuf = () => new Journal({ bots: () => ["nightbot"], noms: () => ["Kashiro"] });
const eau = () => msg({ rewardId: "r", login: "max", user: "Max", text: "eau" });

test("un bot est masqué", () => {
  const j = neuf();
  assert.equal(j.message(msg({ login: "nightbot" }), 0), null);
  assert.equal(j.lignes.length, 0);
});

test("500 messages au plus", () => {
  const j = neuf();
  const premier = j.message(msg(), 0)!;
  for (let i = 0; i < 500; i++) j.message(msg(), 0);
  assert.equal(j.lignes.length, 500);
  assert.ok(!j.lignes.includes(premier));
});

test("effacement après 30 s, ou jamais", () => {
  const l = neuf().message(msg(), 1000)!;
  assert.ok(visible(l, 30, 30_999) && !visible(l, 30, 31_000) && visible(l, 0, 9e9));
});

test("mention", () => {
  const j = neuf();
  assert.ok(j.message(msg({ text: "@Kashiro yo" }), 0)!.cite);
  assert.ok(!j.message(msg(), 0)!.cite);
});

test("message supprimé : caché en jeu, gardé dans le journal", () => {
  const j = neuf();
  const l = j.message(msg({ id: "x" }), 0)!;
  j.supprimer("x");
  assert.ok(l.supprime && !visible(l, 0, 0) && j.lignes.includes(l));
});

test("exclusion : seulement cette personne", () => {
  const j = neuf();
  const b = j.message(msg(), 0)!;
  const l = j.message(msg({ login: "lea" }), 0)!;
  j.exclure("bob");
  assert.ok(b.supprime && !l.supprime);
  assert.deepEqual(j.de("bob"), [b]);
});

test("vidage du chat", () => {
  const j = neuf();
  j.message(msg(), 0);
  j.message(msg(), 0);
  j.vider();
  assert.ok(j.lignes.every((l) => l.supprime));
});

test("récompense avec texte : une seule ligne, chat d'abord", () => {
  const j = neuf();
  const l = j.message(eau(), 0)!;
  assert.equal(l.genre, "recompense");
  assert.equal(l.titre, undefined);
  assert.equal(j.achat(achat(), 500), null);
  assert.equal(j.lignes.length, 1);
  assert.equal(l.titre, "Hydrate-toi");
});

test("récompense avec texte : une seule ligne, achat d'abord, et supprimable", () => {
  const j = neuf();
  const l = j.achat(achat(), 0)!;
  const m = eau();
  assert.equal(j.message(m, 500), null);
  assert.equal(j.lignes.length, 1);
  assert.equal(l.message, m);
  j.supprimer(m.id);
  assert.ok(l.supprime);
});

test("deux fois la même récompense : deux lignes", () => {
  const j = neuf();
  j.message(eau(), 0);
  j.message(eau(), 1);
  j.achat(achat(), 2);
  j.achat(achat(), 3);
  assert.equal(j.lignes.length, 2);
  assert.ok(j.lignes.every((l) => l.titre === "Hydrate-toi"));
});

test("plus d'une minute d'écart : ce n'est pas le même achat", () => {
  const j = neuf();
  j.message(eau(), 0);
  j.achat(achat(), 60_001);
  assert.equal(j.lignes.length, 2);
});

test("récompense sans texte", () => {
  const l = neuf().achat(achat({ input: "" }), 0)!;
  assert.equal(l.texte, "");
  assert.equal(l.titre, "Hydrate-toi");
});

test("20 abonnements offerts d'un coup : une ligne", () => {
  const j = neuf();
  j.evenement({ kind: "gift", user: "Bob", recipient: "", count: 20 }, 0);
  for (let i = 0; i < 20; i++) j.evenement({ kind: "gift", user: "Bob", recipient: `v${i}`, count: 1 }, 0);
  assert.equal(j.lignes.length, 1);
  assert.equal(j.lignes[0].nombre, 20);
});

test("phrases des lignes spéciales", () => {
  const j = neuf();
  assert.equal(annonce(j.achat(achat({ input: "" }), 0)!), "Max a pris « Hydrate-toi »");
  assert.equal(annonce(j.message(msg({ rewardId: "z", user: "Max", login: "max" }), 0)!), "Max a pris une récompense");
  assert.equal(annonce(j.evenement({ kind: "sub", user: "Bob", months: 1, tier: "1000", text: "" }, 0)!), "Bob s'abonne");
  assert.equal(annonce(j.evenement({ kind: "sub", user: "Bob", months: 3, tier: "1000", text: "" }, 0)!), "Bob s'abonne (3 mois)");
  assert.equal(annonce(j.evenement({ kind: "gift", user: "Bob", recipient: "Léa", count: 1 }, 0)!), "Bob offre un abonnement");
  assert.equal(annonce(j.evenement({ kind: "gift", user: "Bob", recipient: "", count: 20 }, 0)!), "Bob offre 20 abonnements");
  assert.equal(annonce(j.evenement({ kind: "raid", user: "Ana", viewers: 42 }, 0)!), "Raid de Ana : 42 viewers");
  assert.equal(annonce(j.message(msg(), 0)!), "");
});

test("supprimer et exclure rendent seulement les lignes changées", () => {
  const j = neuf();
  const b = j.message(msg({ id: "x" }), 0)!;
  const b2 = j.message(msg(), 0)!;
  j.message(msg({ login: "lea" }), 0);
  assert.deepEqual(j.supprimer("x"), [b]);
  assert.deepEqual(j.supprimer("x"), []);
  assert.deepEqual(j.exclure("bob"), [b2]);
  assert.equal(j.vider().length, 1);
});

test("un message supprimé disparaît aussi des réponses qui le citent", () => {
  const j = neuf();
  const r = j.message(msg({ login: "lea", reponseA: { id: "x", login: "bob", user: "Bob", text: "gros mot" } }), 0)!;
  const r2 = j.message(msg({ login: "lea", reponseA: { id: "y", login: "bob", user: "Bob", text: "autre" } }), 0)!;
  assert.deepEqual(j.supprimer("x"), [r]);
  assert.ok(!r.message!.reponseA && !r.supprime);
  assert.deepEqual(j.exclure("bob"), [r2]);
  assert.ok(!r2.message!.reponseA);
});
