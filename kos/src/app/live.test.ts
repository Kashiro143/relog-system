import { test } from "node:test";
import assert from "node:assert/strict";
import { aTraiter, ajouter, direBits, direChat, voyants, type Etats, type Evenement } from "./live.ts";
import type { KnetPost } from "../knet/knet.ts";
import type { Proposal } from "../directives/model.ts";

const prop = (at: number, o: Partial<Proposal> = {}): Proposal => ({ kind: "defi", text: "sans soin", by: "Léa", at, ...o });
const post = (at: number, o: Partial<KnetPost> = {}): KnetPost => ({ n: 1, ch: "Moi", user: "Bob", text: "salut", at, kind: "chat", state: "pending", ...o });

test("aTraiter : le plus ancien d'abord, propositions et messages mêlés", () => {
  const l = aTraiter({ a: prop(30), b: prop(10, { kind: "regle" }) }, { c: post(20) }, "Moi");
  assert.deepEqual(l.map((x) => [x.source, x.id]), [["directives", "b"], ["knet", "c"], ["directives", "a"]]);
  assert.equal(l[1].qui, "Bob");
});

test("aTraiter : ni messages déjà publiés, ni ceux d'une autre chaîne", () => {
  assert.deepEqual(aTraiter({}, { a: post(1, { state: "live" }), b: post(2, { ch: "Titou" }) }, "Moi"), []);
});

const ok: Etats = { internet: true, twitch: "ok", obs: "ok", stream: true, moteur: "pilote", overlay: "ouvert" };
const un = (o: Partial<Etats>, id: string) => voyants({ ...ok, ...o }).find((v) => v.id === id);

test("voyants : tout va bien, rien à faire", () => {
  assert.ok(voyants(ok).every((v) => v.ton !== "bad" && !v.action));
  assert.deepEqual(voyants(ok).map((v) => v.id), ["twitch", "obs", "stream", "overlay"]);
});

test("voyants : OBS fermé", () => {
  const v = un({ obs: "ferme", stream: null }, "obs")!;
  assert.equal(v.ton, "bad");
  assert.equal(v.texte, "OBS est fermé");
  assert.notEqual(un({ obs: "ferme", stream: null }, "stream")!.ton, "ok");
});

test("voyants : OBS jamais relié ou mot de passe refusé, un bouton mène au réglage", () => {
  for (const obs of ["absent", "refus"] as const) assert.equal(un({ obs }, "obs")!.action?.id, "obs");
});

test("voyants : Twitch absent ou accord incomplet", () => {
  for (const twitch of ["absent", "droits", "refus"] as const) assert.deepEqual(un({ twitch }, "twitch")!.action, { id: "twitch", texte: "Reconnecter Twitch" });
});


test("voyants : règles pas publiées, internet coupé", () => {
  assert.match(un({ moteur: "sans-regles" }, "moteur")!.texte, /Les autres pages ne sont pas prévenues/);
  assert.equal(un({ internet: false }, "internet")!.ton, "bad");
});

test("voyants : overlay fermé, on informe ; coupé, on propose de le rallumer", () => {
  const ferme = un({ overlay: "ferme" }, "overlay")!;
  assert.equal(ferme.ton, "info");
  assert.equal(ferme.action, undefined);
  const coupe = un({ overlay: "coupe" }, "overlay")!;
  assert.equal(coupe.ton, "bad");
  assert.deepEqual(coupe.action, { id: "overlay", texte: "Le rallumer" });
});

test("voyants : overlay pas encore lu, on n'en dit rien", () => {
  assert.equal(un({ overlay: null }, "overlay"), undefined);
});

test("direChat : abonnements, cadeaux et raids en mots simples", () => {
  const sub = (months: number) => direChat({ kind: "sub", user: "Bob", months, tier: "1000", text: "" });
  assert.equal(sub(1), "Bob s'abonne");
  assert.equal(sub(12), "Bob se réabonne (12 mois)");
  assert.equal(direChat({ kind: "gift", user: "Bob", recipient: "", count: 5 }), "Bob offre 5 subs");
  assert.equal(direChat({ kind: "gift", user: "Bob", recipient: "", count: 1 }), "Bob offre 1 sub");
  assert.equal(direChat({ kind: "gift", user: "Bob", recipient: "Léa", count: 1 }), "Bob offre un sub à Léa");
  assert.equal(direChat({ kind: "raid", user: "Bob", viewers: 1 }), "Raid de Bob avec 1 viewer");
  assert.equal(direChat({ kind: "raid", user: "Bob", viewers: 42 }), "Raid de Bob avec 42 viewers");
  assert.equal(direBits("Bob", 1), "Bob envoie 1 bit");
  assert.equal(direBits("Bob", 500), "Bob envoie 500 bits");
});

test("ajouter : plus récent d'abord, sans doublon, 20 au plus", () => {
  let j: Evenement[] = [];
  for (const at of [3, 1, 2, 2]) j = ajouter(j, { id: `e${at}`, at, texte: "" });
  assert.deepEqual(j.map((e) => e.at), [3, 2, 1]);
  for (let at = 10; at < 40; at++) j = ajouter(j, { id: `e${at}`, at, texte: "" });
  assert.equal(j.length, 20);
  assert.equal(j[0].at, 39);
});
