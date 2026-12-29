import { test } from "node:test";
import assert from "node:assert/strict";
import type { Jeu } from "../twitch/channel.ts";
import { creerRecherche } from "./recherche.ts";

const jeu = (name: string): Jeu => ({ id: name, name, image: "" });
const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

function banc(delais: Record<string, number> = {}) {
  const appels: string[] = [];
  const vus: [string, string[] | null][] = [];
  const chercher = creerRecherche(
    async (q) => (appels.push(q), await attendre(delais[q] ?? 0), [jeu(q)]),
    (q, l) => vus.push([q, l && l.map((j) => j.name)]),
    20,
  );
  return { appels, vus, chercher };
}

test("recherche : une réponse en retard ne remplace pas la bonne", async () => {
  const { appels, vus, chercher } = banc({ lo: 80 });
  chercher("lo");
  await attendre(40);
  chercher("lost");
  await attendre(120);
  assert.deepEqual(appels, ["lo", "lost"]);
  assert.deepEqual(vus, [["lost", ["lost"]]]);
});

test("recherche : un seul appel pour plusieurs frappes rapides", async () => {
  const { appels, chercher } = banc();
  for (const q of ["lo", "los", "lost"]) chercher(q);
  await attendre(60);
  assert.deepEqual(appels, ["lost"]);
});

test("recherche : moins de 2 lettres vide la liste sans appel", async () => {
  const { appels, vus, chercher } = banc();
  chercher("lost");
  chercher(" l ");
  await attendre(60);
  assert.deepEqual(appels, []);
  assert.deepEqual(vus, [["l", []]]);
});
