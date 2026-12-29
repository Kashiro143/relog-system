import { test } from "node:test";
import assert from "node:assert/strict";
import type { Envoi, Jeu } from "../twitch/channel.ts";
import type { JeuConnu } from "./jeux.ts";
import type { Program } from "./model.ts";
import { JeuPilote, type PiloteCtx } from "./pilote.ts";
import { Suivi } from "./suivi.ts";

const jeu = (name: string, id = `id-${name}`): Jeu => ({ id, name, image: "" });
const ARK = jeu("Lost Ark", "1");

function monde(o: { cours?: string; suite?: string[]; connus?: JeuConnu[]; twitch?: Jeu[] | null; envoi?: Envoi } = {}) {
  const m = {
    p: { current: { name: o.cours ?? "A", from: "dock" }, next: (o.suite ?? []).map((name) => ({ id: name, name })) } as Program,
    ecrits: 0,
    envois: [] as { game_id?: string; title?: string }[],
    retenus: [] as string[],
    t: 1000,
    envoi: o.envoi ?? ("ok" as Envoi),
    lenteurs: [] as number[],
  };
  const ctx: PiloteCtx = {
    programme: () => m.p,
    ecrire: async (p) => void ((m.p = p), m.ecrits++),
    connus: () => o.connus ?? [],
    retenir: (j) => void m.retenus.push(j.name),
    chercher: async () => (o.twitch === undefined ? [] : o.twitch),
    envoyer: async (c) => {
      const ms = m.lenteurs.shift();
      if (ms) await new Promise((r) => setTimeout(r, ms));
      m.envois.push(c);
      return m.envoi;
    },
    now: () => m.t,
  };
  return { m, pilote: new JeuPilote(ctx) };
}
const suite = (p: Program) => p.next.map((i) => i.name);

// ---------- Suivi ----------

const depart = () => {
  const s = new Suivi();
  assert.deepEqual(s.lecture("A", 0, 0), { avant: null });
  return s;
};

test("Suivi : après un envoi, l'ancienne catégorie est ignorée jusqu'à la confirmation", () => {
  const s = depart();
  s.envoi("B", 1000);
  assert.equal(s.lecture("B", 900, 1100), null);
  assert.equal(s.lecture("A", 4900, 5000), null);
  assert.deepEqual(s.lecture("B", 6000, 6100), { avant: "B" });
  assert.deepEqual(s.lecture("A", 7000, 7100), { avant: "B" });
});

test("Suivi : deux envois de suite, aucune des anciennes ne revient", () => {
  const s = depart();
  s.envoi("B", 1000);
  s.envoi("C", 2000);
  assert.equal(s.lecture("A", 3000, 3100), null);
  assert.equal(s.lecture("B", 3000, 3100), null);
});

test("Suivi : une autre catégorie choisie sur Twitch est crue tout de suite", () => {
  const s = depart();
  s.envoi("B", 1000);
  assert.deepEqual(s.lecture("C", 5000, 5100), { avant: "B" });
});

test("Suivi : après une minute, Twitch dit vrai", () => {
  const s = depart();
  s.envoi("B", 1000);
  assert.deepEqual(s.lecture("A", 61_500, 61_600), { avant: "B" });
});

test("Suivi : envoi refusé, rien n'a changé sur Twitch", () => {
  const s = depart();
  s.envoi("B", 1000);
  s.annuler();
  assert.deepEqual(s.lecture("A", 5000, 5100), { avant: "A" });
});

// ---------- Clic ----------

test("choisir : la barre, Twitch et la mémoire", async () => {
  const { m, pilote } = monde({ suite: ["X", "Lost Ark"] });
  const r = await pilote.choisir(ARK);
  assert.equal(m.p.current.name, "Lost Ark");
  assert.deepEqual(suite(m.p), ["X"]);
  assert.deepEqual(m.envois, [{ game_id: "1" }]);
  assert.deepEqual(m.retenus, ["Lost Ark"]);
  assert.deepEqual([r.ok, r.texte], [true, "Lost Ark est en cours."]);
});

test("choisir : si Twitch refuse, la barre change quand même et on le dit", async () => {
  const dit = async (envoi: Envoi) => {
    const { m, pilote } = monde({ envoi });
    const r = await pilote.choisir(ARK);
    assert.equal(m.p.current.name, "Lost Ark");
    assert.equal(r.ok, false);
    return [r.texte, r.reessayer];
  };
  assert.deepEqual(await dit("droit"), ["La barre a changé, pas Twitch : reconnecte Twitch dans Mon compte.", false]);
  assert.deepEqual(await dit("absent"), ["La barre a changé, pas Twitch : Twitch n'est pas connecté.", false]);
  assert.deepEqual(await dit("refus"), ["La barre a changé, pas Twitch.", true]);
});

test("choisir une activité hors Twitch : aucun envoi", async () => {
  const { m, pilote } = monde();
  const r = await pilote.choisir(jeu("Dessin", ""));
  assert.deepEqual([m.envois.length, m.p.current.name, r.ok, r.envoi], [0, "Dessin", true, "hors"]);
  assert.equal(r.texte, "Dessin est dans la barre seulement.");
});

test("deux ordres presque en même temps : le dernier gagne partout", async () => {
  const { m, pilote } = monde();
  m.lenteurs = [20];
  await Promise.all([pilote.choisir(ARK), pilote.choisir(jeu("Minecraft", "2"))]);
  assert.equal(m.p.current.name, "Minecraft");
  assert.deepEqual(m.envois.at(-1), { game_id: "2" });
});

test("une panne dans un ordre ne bloque pas le suivant", async () => {
  const { m, pilote } = monde();
  const ctx = (pilote as unknown as { ctx: PiloteCtx }).ctx;
  const vrai = ctx.ecrire;
  ctx.ecrire = async () => {
    throw new Error("refusé");
  };
  const r = await pilote.choisir(ARK);
  assert.deepEqual([r.ok, r.texte, m.envois.length], [false, "Enregistrement impossible : refusé", 0]);
  ctx.ecrire = vrai;
  assert.equal((await pilote.choisir(ARK)).ok, true);
});

// ---------- Suivant ----------

test("passer : le suivant change aussi Twitch", async () => {
  const { m, pilote } = monde({ suite: ["Lost Ark", "B"], twitch: [ARK] });
  const r = await pilote.passer();
  assert.deepEqual([m.p.current.name, suite(m.p), m.envois], ["Lost Ark", ["B"], [{ game_id: "1" }]]);
  assert.equal(r.jeu?.id, "1");
});

test("passer : un nom seulement proche ne change pas Twitch", async () => {
  const { m, pilote } = monde({ suite: ["Mario K"], twitch: [jeu("Mario Kart")] });
  const r = await pilote.passer();
  assert.deepEqual([m.p.current.name, m.envois.length, r.texte], ["Mario K", 0, "Mario K est dans la barre seulement."]);
});

test("passer : Twitch ne répond pas à la recherche", async () => {
  const { m, pilote } = monde({ suite: ["Lost Ark"], twitch: null });
  const r = await pilote.passer();
  assert.deepEqual([m.p.current.name, r.ok, r.texte], ["Lost Ark", false, "La barre a changé, pas Twitch."]);
});

test("passer : rien ensuite", async () => {
  const { m, pilote } = monde();
  const r = await pilote.passer();
  assert.deepEqual([r.ok, r.texte, m.ecrits], [false, "Rien ensuite.", 0]);
});

// ---------- !jeu ----------

test("commander : un nom incomplet suffit", async () => {
  const { m, pilote } = monde({ twitch: [ARK] });
  assert.equal((await pilote.commander("lost")).ok, true);
  assert.deepEqual([m.p.current.name, m.envois], ["Lost Ark", [{ game_id: "1" }]]);
});

test("commander : rien trouvé ou Twitch muet, rien ne change", async () => {
  const vide = monde({ twitch: [] });
  assert.equal((await vide.pilote.commander("lost")).texte, "Aucun jeu trouvé pour « lost ».");
  const muet = monde({ twitch: null });
  assert.equal((await muet.pilote.commander("lost")).texte, "Twitch ne répond pas.");
  assert.deepEqual([vide.m.ecrits, muet.m.ecrits, vide.m.envois.length, muet.m.envois.length], [0, 0, 0, 0]);
});

// ---------- Titres ----------

test("titre avec un jeu : un seul envoi", async () => {
  const { m, pilote } = monde();
  const r = await pilote.titre("[Epi 17] V", ARK);
  assert.deepEqual(m.envois, [{ game_id: "1", title: "[Epi 17] V" }]);
  assert.deepEqual([m.p.current.name, r.ok], ["Lost Ark", true]);
});

test("titre refusé : la barre prend le jeu, mais ce n'est pas réussi", async () => {
  const { m, pilote } = monde({ envoi: "refus" });
  const r = await pilote.titre("T", ARK);
  assert.deepEqual([m.p.current.name, r.ok, r.texte], ["Lost Ark", false, "La barre a changé, pas Twitch."]);
});

test("titre seul : la barre ne bouge pas", async () => {
  const { m, pilote } = monde({ envoi: "droit" });
  const r = await pilote.titre("T");
  assert.deepEqual([m.ecrits, m.envois], [0, [{ title: "T" }]]);
  assert.equal(r.texte, "Le titre n'a pas changé : reconnecte Twitch dans Mon compte.");
});

// ---------- Relevés ----------

test("lue : un changement fait sur Twitch met la barre à jour", async () => {
  const { m, pilote } = monde({ cours: "A", suite: ["Lost Ark"] });
  assert.equal(await pilote.lue(jeu("A"), 0), false);
  assert.equal(await pilote.lue(ARK, 1), true);
  assert.deepEqual([m.p.current, suite(m.p)], [{ name: "Lost Ark", from: "twitch" }, []]);
  assert.equal(m.retenus.includes("Lost Ark"), true);
});

test("lue : après un clic, l'ancienne catégorie ne ramène pas la barre en arrière", async () => {
  const { m, pilote } = monde({ cours: "A" });
  await pilote.lue(jeu("A"), 0);
  await pilote.choisir(ARK);
  m.t = 5000;
  assert.equal(await pilote.lue(jeu("A"), 4000), false);
  assert.equal(m.p.current.name, "Lost Ark");
});

test("lue : une catégorie vide ne compte pas", async () => {
  const { m, pilote } = monde({ cours: "A" });
  assert.equal(await pilote.lue(jeu("", ""), 0), false);
  assert.equal(m.ecrits, 0);
});
