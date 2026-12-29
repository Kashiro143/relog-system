import { test } from "node:test";
import assert from "node:assert/strict";
import type { Resultat } from "./pilote.ts";
import { aNumero, composer, defaut, episodeAffiche, lance, lancerEpisode, lireTitres, proposer, type Titre } from "./titres.ts";

const T = "[Epi 16] Varkas Parnkgjas membre du 6e serment || Shinsei RP V1";
const MODELE = "[Epi {numéro}] {texte} || Shinsei RP V1";
const TEXTE = "Varkas Parnkgjas membre du 6e serment";
const rp: Titre = { id: "t1", modele: MODELE, numero: 16, texte: TEXTE };

test("proposer : le titre de Kashiro devient un modèle", () => {
  assert.deepEqual(proposer(T), { modele: MODELE, numero: 16, texte: TEXTE });
});

test("proposer : le numéro peut être à la fin", () => {
  assert.deepEqual(proposer("Varkas, 6e serment || Shinsei RP V1 [Epi 17]"), { modele: "{texte} || Shinsei RP V1 [Epi {numéro}]", numero: 17, texte: "Varkas, 6e serment" });
});

test("proposer : sans épisode, le titre reste tel quel", () => {
  for (const t of ["Lost Ark, raid 6", "Step 2 du projet", ""]) assert.deepEqual(proposer(t), { modele: t, numero: 0, texte: "" });
});

test("proposer : les autres façons d'écrire épisode", () => {
  for (const t of ["Épisode 3 : La dette", "ep.3 : La dette", "#3 : La dette", "EPISODE 3 : La dette"]) assert.equal(proposer(t).numero, 3, t);
});

test("composer : numéro et texte à leur place", () => {
  assert.equal(composer(MODELE, 17, TEXTE), T.replace("16", "17"));
  assert.equal(composer("Ep {numero} {texte}", 2, "A"), "Ep 2 A");
  assert.equal(composer(MODELE, 17, ""), "[Epi 17] || Shinsei RP V1");
  assert.equal(composer("Ep {numéro} {texte}", 2, "$& {numéro}"), "Ep 2 $& {numéro}");
  assert.deepEqual([aNumero(MODELE), aNumero("Lost Ark chill")], [true, false]);
});

test("defaut : vide ou plus de 140 caractères", () => {
  assert.deepEqual(["a".repeat(140), "a".repeat(141), "  "].map(defaut), ["", "long", "vide"]);
});

test("episodeAffiche : reconnaît un épisode dans le titre du stream", () => {
  assert.deepEqual(episodeAffiche([rp], T), { titre: rp, numero: 16 });
  assert.equal(episodeAffiche([rp], "Lost Ark chill"), null);
  assert.equal(episodeAffiche([{ ...rp, modele: "Chill" }], "Chill"), null);
});

test("lireTitres : lecture tolérante", () => {
  assert.deepEqual(lireTitres(null), []);
  assert.deepEqual(lireTitres([{ id: "a" }, { id: "b", modele: "M", numero: "x" }]), [{ id: "b", modele: "M", numero: 0, texte: "" }]);
  const lie = { ...rp, jeu: { id: "1", name: "GTA V", image: "" } };
  assert.deepEqual(lireTitres([lie, { ...rp, jeu: { id: 1 } }]), [lie, rp]);
});

const reponse = (ok: boolean): Resultat => ({ ok, texte: "", envoi: ok ? "ok" : "refus", reessayer: false });

test("lancerEpisode : le numéro avance seulement si Twitch accepte", async () => {
  const envois: unknown[] = [];
  const pilote = (ok: boolean) => ({ titre: async (...a: unknown[]) => (envois.push(a), reponse(ok)) });
  assert.equal((await lancerEpisode(pilote(false), rp, 17, "Autre")).t, rp);
  const { t } = await lancerEpisode(pilote(true), rp, 17, "Autre");
  assert.deepEqual([t.numero, t.texte], [17, "Autre"]);
  assert.deepEqual(envois.at(-1), ["[Epi 17] Autre || Shinsei RP V1", undefined]);
  assert.deepEqual(lance(rp, 17, "Autre"), t);
});
