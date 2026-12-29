import { test } from "node:test";
import assert from "node:assert/strict";
import { ObsError } from "../obs/obsClient.ts";
import { ObsLien, type Reglages } from "./obsLien.ts";

const bon: Reglages = { trouve: true, actif: true, port: 4455, mot_de_passe: "abc" };

function setup(reglages: Reglages | null) {
  const s = { reglages, erreur: null as Error | null, essais: [] as string[], stream: false, connected: false };
  const client = {
    onClose: undefined as (() => void) | undefined,
    get connected() {
      return s.connected;
    },
    async connect(port: number, mdp: string) {
      s.essais.push(`${port}/${mdp}`);
      if (s.erreur) throw s.erreur;
      s.connected = true;
    },
    request: async () => ({ outputActive: s.stream }),
  };
  const lien = new ObsLien(client as never, async () => s.reglages);
  const vus: string[] = [];
  lien.onEtat((e) => vus.push(e));
  return { s, lien, vus, client };
}

test("ObsLien : chaque cas a son état", async () => {
  const cas: [Reglages | null, Error | null, string][] = [
    [null, null, "absent"],
    [{ ...bon, trouve: false }, null, "absent"],
    [{ ...bon, actif: false }, null, "eteint"],
    [bon, new ObsError("Connexion refusée."), "ferme"],
    [bon, new ObsError("Mot de passe incorrect.", 4009), "refus"],
    [{ ...bon, mot_de_passe: null }, new ObsError("OBS demande un mot de passe : copie-le."), "refus"],
    [bon, null, "ok"],
  ];
  for (const [reglages, erreur, attendu] of cas) {
    const { s, lien } = setup(reglages);
    s.erreur = erreur;
    await lien.essayer();
    assert.equal(lien.etat, attendu);
  }
});

test("ObsLien : OBS fermé puis rouvert, la liaison revient seule", async () => {
  const { s, lien, vus, client } = setup(bon);
  await lien.essayer();
  s.connected = false;
  client.onClose!();
  assert.equal(lien.etat, "ferme");
  await lien.essayer();
  assert.deepEqual(vus, ["absent", "ok", "ferme", "ok"]);
});

test("ObsLien : un mot de passe refusé n'est pas renvoyé en boucle, un nouveau est essayé", async () => {
  const { s, lien } = setup(bon);
  s.erreur = new ObsError("Mot de passe incorrect.", 4009);
  await lien.essayer();
  await lien.essayer();
  assert.deepEqual(s.essais, ["4455/abc"]);
  s.erreur = null;
  s.reglages = { ...bon, mot_de_passe: "neuf" };
  await lien.essayer();
  assert.equal(lien.etat, "ok");
});

test("ObsLien : stream en cours, seulement si OBS le dit", async () => {
  const { s, lien } = setup(bon);
  assert.equal(await lien.streamEnCours(), false);
  await lien.essayer();
  s.stream = true;
  assert.equal(await lien.streamEnCours(), true);
});
