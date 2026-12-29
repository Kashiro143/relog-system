import { test } from "node:test";
import assert from "node:assert/strict";
import { chercherJeux, ecrireChaine, jeuParId, lireChaine, type Appel } from "./channel.ts";

/** Faux Twitch : note les appels, rend la réponse donnée. */
function faux(status: number, body?: unknown) {
  const appels: { path: string; init?: RequestInit }[] = [];
  const appel: Appel = async (path, init) => {
    appels.push({ path, init });
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  };
  return { appel, appels };
}
const casse: Appel = async () => {
  throw new Error("hors ligne");
};

test("chercherJeux : adresse encodée et jeux lus", async () => {
  const { appel, appels } = faux(200, { data: [{ id: "1", name: "Lost Ark", box_art_url: "https://x/1-52x72.jpg" }, { id: 3 }] });
  assert.deepEqual(await chercherJeux(appel, "Lost & Found"), [{ id: "1", name: "Lost Ark", image: "https://x/1-52x72.jpg" }]);
  assert.equal(appels[0].path, "search/categories?query=Lost%20%26%20Found&first=8");
});

test("chercherJeux : null si Twitch ne répond pas", async () => {
  assert.equal(await chercherJeux(faux(500, {}).appel, "lost"), null);
  assert.equal(await chercherJeux(casse, "lost"), null);
});

test("jeuParId : la taille de l'image est remplie", async () => {
  const { appel, appels } = faux(200, { data: [{ id: "1", name: "Lost Ark", box_art_url: "https://x/1-{width}x{height}.jpg" }] });
  assert.deepEqual(await jeuParId(appel, "1"), { id: "1", name: "Lost Ark", image: "https://x/1-104x144.jpg" });
  assert.equal(appels[0].path, "games?id=1");
  assert.equal(await jeuParId(faux(200, { data: [] }).appel, "1"), null);
});

test("lireChaine : jeu et titre", async () => {
  const { appel, appels } = faux(200, { data: [{ game_id: "1", game_name: "Lost Ark", title: "T" }] });
  assert.deepEqual(await lireChaine(appel, "42"), { jeu: { id: "1", name: "Lost Ark", image: "" }, titre: "T" });
  assert.equal(appels[0].path, "channels?broadcaster_id=42");
  assert.equal(await lireChaine(casse, "42"), null);
  assert.equal(await lireChaine(faux(200, { data: [] }).appel, "42"), null);
});

test("ecrireChaine : un PATCH avec seulement ce qui change", async () => {
  const { appel, appels } = faux(204);
  assert.equal(await ecrireChaine(appel, "42", { game_id: "1", title: "T" }), "ok");
  assert.equal(appels[0].path, "channels?broadcaster_id=42");
  assert.equal(appels[0].init?.method, "PATCH");
  assert.equal(appels[0].init?.body, '{"game_id":"1","title":"T"}');
});

test("ecrireChaine : accord manquant ou refus", async () => {
  assert.equal(await ecrireChaine(faux(401).appel, "42", {}), "droit");
  assert.equal(await ecrireChaine(faux(403).appel, "42", {}), "droit");
  assert.equal(await ecrireChaine(faux(400).appel, "42", {}), "refus");
  assert.equal(await ecrireChaine(casse, "42", {}), "refus");
});
