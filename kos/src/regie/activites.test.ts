import { test } from "node:test";
import assert from "node:assert/strict";
import { ecritures, enCours, etatDe, etatGroupe, changerEtat, noms, resumeEnvoi, depuis, supprimerApres, NOM_PARTY, type Donnees } from "./activites.ts";

const p = (id: string, x = {}) => ({ id, name: id, color: "#fff", currentMode: "idle", status: "online" as const, ...x });
const d = (x: Partial<Donnees> = {}): Donnees => ({
  actors: { K: p("K"), Titou: p("Titou"), Bullock: p("Bullock", { status: "offline" }) },
  overlays: {},
  parties: { v1: { name: NOM_PARTY, by: "K", createdAt: 1 }, v2: { name: "Soirée", by: "Titou", createdAt: 2 } },
  rooms: { s1: { name: "Dessin", by: "K", createdAt: 1 } },
  actif: () => true,
  ...x,
});

test("rien ne tourne : aucune activité", () => assert.deepEqual(enCours(d()), []));

test("trois activités peuvent tourner ensemble, chacune avec ses participants", () => {
  const x = d({
    actors: { K: p("K", { currentMode: "pokemmo" }), Titou: p("Titou", { currentMode: "pokemmo" }), Bullock: p("Bullock") },
    overlays: { K: { party: "v1" }, Titou: { party: "v1", room: "s1" }, Bullock: { party: "v2" } },
  });
  assert.deepEqual(enCours(x), [
    { type: "pokemmo", cle: "pokemmo", cible: "", nom: "PokeMMO", qui: ["K", "Titou"] },
    { type: "watch", cle: "watch:v1", cible: "v1", nom: "Watch-party", qui: ["K", "Titou"] },
    { type: "watch", cle: "watch:v2", cible: "v2", nom: "Watch-party : Soirée", qui: ["Bullock"] },
    { type: "salon", cle: "salon:s1", cible: "s1", nom: "Salon : Dessin", qui: ["Titou"] },
  ]);
});

test("vidéo ou salon supprimés, présence sans nom : ignorés", () => {
  const actors = { K: p("K"), fantome: { status: "online" } } as unknown as Donnees["actors"];
  assert.deepEqual(enCours(d({ actors, overlays: { K: { party: "parti", room: "parti" }, fantome: { party: "v1" } } })), []);
});

test("état d'une personne avant de lancer", () => {
  const x = d({ overlays: { Titou: { muted: true } }, actif: (id, o) => !(id === "K" && o === "watch") });
  assert.deepEqual(etatDe(x, "Bullock", "pokemmo"), { verra: true, texte: "OBS fermé : ça s'affichera à son ouverture" });
  assert.deepEqual(etatDe(x, "Titou", "watch"), { verra: false, texte: "A coupé l'affichage chez soi" });
  // Couper l'affichage du groupe ne cache pas sa propre équipe.
  assert.deepEqual(etatDe(x, "Titou", "pokemmo"), { verra: true, texte: "Prêt à recevoir" });
  assert.deepEqual(etatDe(x, "K", "watch"), { verra: false, texte: "Watch-party est éteint chez soi : rien ne s'affichera" });
  assert.deepEqual(etatDe(x, "K", "salon"), { verra: true, texte: "Prêt à recevoir" });
});

test("état dans la liste du groupe", () => {
  const x = d({ actors: { K: p("K", { currentMode: "pokemmo" }), Titou: p("Titou"), Bullock: p("Bullock", { status: "offline", currentMode: "pokemmo" }) }, overlays: { K: { room: "s1" }, Titou: { muted: true } } });
  assert.equal(etatGroupe(x, "K"), "PokeMMO, Salon : Dessin");
  assert.equal(etatGroupe(x, "Titou"), "A coupé l'affichage chez soi");
  assert.equal(etatGroupe(x, "Bullock"), "OBS fermé, PokeMMO");
  assert.equal(etatGroupe(d(), "K"), "Prêt");
});

test("ce que lancer et arrêter écrivent, pour ces personnes seulement", () => {
  assert.deepEqual(ecritures("pokemmo", ["K", "Titou"], ""), {
    "registry/users/K/currentMode": "pokemmo", "users/K/currentMode": "pokemmo",
    "registry/users/Titou/currentMode": "pokemmo", "users/Titou/currentMode": "pokemmo",
  });
  assert.deepEqual(ecritures("pokemmo", ["K"], null), { "registry/users/K/currentMode": "idle", "users/K/currentMode": "idle" });
  assert.deepEqual(ecritures("watch", ["K"], "v1"), { "relog/overlay/K/party": "v1" });
  assert.deepEqual(ecritures("watch", ["K"], null), { "relog/overlay/K/party": null });
  assert.deepEqual(ecritures("salon", ["K"], "s1"), { "relog/overlay/K/room": "s1" });
  // Le pointeur laissé dans le salon s'efface seul ; y toucher chez un autre serait refusé.
  assert.deepEqual(ecritures("salon", ["K"], null), { "relog/overlay/K/room": null });
});

test("à l'arrêt, seule une watch-party faite par la régie est supprimée", () => {
  assert.equal(supprimerApres(d(), "v1", "K"), true);
  assert.equal(supprimerApres(d(), "v2", "K"), false);
  assert.equal(supprimerApres(d({ parties: { v1: { name: "Soirée film", by: "K", createdAt: 1 } } }), "v1", "K"), false);
  assert.equal(supprimerApres(d(), "v1", "Titou"), false);
});

test("noms dans une phrase", () => {
  const a = d().actors;
  assert.equal(noms(["Titou", "K"], "K", a), "toi et Titou");
  assert.equal(noms(["Bullock", "K", "Titou"], "K", a), "toi, Bullock et Titou");
  assert.equal(noms(["Titou"], "K", a), "Titou");
});

test("depuis quand", () => {
  assert.equal(depuis(undefined, 0), "");
  assert.equal(depuis(0, 20_000), "depuis un instant");
  assert.equal(depuis(0, 12 * 60_000), "depuis 12 min");
  assert.equal(depuis(0, 125 * 60_000), "depuis 2 h 05");
});

test("changer l'état d'un Pokémon à la main", () => {
  assert.deepEqual(changerEtat(1, 50), { status: 1, timestamp: 50 });
  assert.deepEqual(changerEtat(2, 50), { status: 2, timestamp: 50, history: 1 });
  assert.deepEqual(changerEtat(3, 50), { status: 3, timestamp: 50, history: 1 });
  assert.deepEqual(changerEtat(0, 50), { status: 0, timestamp: null });
});

test("après un envoi, dire qui l'a vraiment à l'écran", () => {
  const x = d({ overlays: { Titou: { muted: true } } });
  assert.equal(resumeEnvoi(x, ["K"], "terminal", "Message", "Z").texte, "Message envoyé chez K.");
  assert.deepEqual(resumeEnvoi(x, ["K", "Titou", "Bullock"], "gif", "GIF", "Z"), {
    vers: ["K", "Bullock"],
    texte: "GIF envoyé chez K. Rien chez Titou : affichage coupé. Rien chez Bullock : OBS fermé.",
  });
  assert.deepEqual(resumeEnvoi(d({ actif: () => false }), ["K"], "gif", "GIF", "Z"), { vers: [], texte: "Rien chez K : outil GIF éteint." });
});
