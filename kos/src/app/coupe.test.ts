import { test } from "node:test";
import assert from "node:assert/strict";
import { SITE_PUBLIC, SANS_REPONSE, aMasquer, phrases, aRenvoyer, plusRecent, reprendre, toutCouper, type Avant, type CoupeCtx, type SourceObs } from "./coupe.ts";

const LOCAL = "http://localhost:5273/";
const src = (o: Partial<SourceObs>): SourceObs => ({ scene: "Jeu", id: 1, nom: "K-OS", url: `${LOCAL}overlay.html?u=K`, visible: true, ...o });

test("aMasquer : seulement les sources K-OS visibles des viewers", () => {
  const garde = [
    src({ id: 1 }),
    src({ id: 2, url: `${LOCAL}barre.html?u=K` }),
    src({ id: 3, url: `${SITE_PUBLIC}desk.html?u=K` }),
    src({ id: 4, scene: "Club", url: `${SITE_PUBLIC}overlay.html?u=K&plan=fond` }),
  ];
  const laisse = [
    src({ id: 5, visible: false }),
    src({ id: 6, url: "https://exemple.fr/overlay.html" }),
    src({ id: 7, url: `${LOCAL}module.html?u=K` }),
    src({ id: 8, url: `${LOCAL}starting-soon/display.html` }),
    src({ id: 9, url: "" }),
  ];
  assert.deepEqual(aMasquer([...garde, ...laisse], [LOCAL, SITE_PUBLIC]).map((s) => s.id), [1, 2, 3, 4]);
});

test("plusRecent : le dernier signal gagne, qu'il vienne de la base ou de ce PC", () => {
  assert.equal(plusRecent({ on: true, at: 10 }, { on: false, at: 20 }), false);
  assert.equal(plusRecent({ on: true, at: 30 }, { on: false, at: 20 }), true);
  assert.equal(plusRecent(null, { on: true, at: 1 }), true);
  assert.equal(plusRecent(null, null), false);
});

function setup(o: { instances?: boolean; base?: boolean; obs?: boolean; casse?: string[]; refus?: boolean; collees?: number[]; sources?: SourceObs[] } = {}) {
  const s = { avant: null as Avant | null, faits: [] as string[], instances: o.instances ?? false, base: o.base ?? true, obs: o.obs ?? true, coupe: false };
  const sources = o.sources ?? [src({ id: 1 }), src({ id: 2, visible: false })];
  const etape = (nom: string) => ({
    nom,
    faire: async () => {
      if (o.casse?.includes(nom)) throw new Error("non");
      s.faits.push(nom);
      if (nom === "Instances") s.instances = false;
    },
  });
  const ctx: CoupeCtx = {
    lireAvant: () => s.avant,
    garderAvant: (a) => void (s.avant = a && structuredClone(a)),
    signaler: async (on) => {
      s.faits.push(`signal ${on}`);
      s.coupe = on;
      if (o.refus) throw new Error("PERMISSION_DENIED: Permission denied");
      if (!s.base) await new Promise(() => {});
    },
    etapes: ["Bugs", "Instances", "Mission"].map(etape),
    dejaCoupe: () => s.coupe,
    instancesOn: () => s.instances,
    rallumerInstances: async () => {
      s.faits.push("instances rallumées");
      s.instances = true;
    },
    sources: async () => {
      if (!s.obs) throw new Error("OBS fermé");
      return sources;
    },
    montrer: async (m, visible) => {
      if (!s.obs || o.collees?.includes(m.id)) throw new Error("OBS fermé");
      s.faits.push(`${visible ? "montre" : "masque"} ${m.scene}/${m.id}`);
      sources.find((x) => x.scene === m.scene && x.id === m.id)!.visible = visible;
    },
    hotes: [LOCAL, SITE_PUBLIC],
    attente: 5,
  };
  return { s, ctx };
}

test("toutCouper : une étape ratée n'empêche pas les autres", async () => {
  const { s, ctx } = setup({ casse: ["Bugs"] });
  const b = await toutCouper(ctx);
  assert.deepEqual(s.faits, ["signal true", "Instances", "Mission"]);
  assert.equal(b.rate.length, 1);
  assert.match(b.rate[0], /Bugs/);
});

test("toutCouper : base muette, les sources visibles sont masquées dans OBS", async () => {
  const { s, ctx } = setup({ base: false });
  await toutCouper(ctx);
  assert.ok(s.faits.includes("masque Jeu/1"));
  assert.ok(!s.faits.includes("masque Jeu/2"));
  assert.deepEqual(s.avant!.masques, [{ scene: "Jeu", id: 1 }]);
});

test("toutCouper : base muette et OBS absent, le message dit quoi faire", async () => {
  const { ctx } = setup({ base: false, obs: false });
  const b = await toutCouper(ctx);
  assert.ok(b.rate.includes("Rien n'a pu être coupé dans OBS : masque tes sources K-OS à la main."));
});

test("toutCouper : tant que le site public ignore la coupure, ses sources sont masquées quand même", async () => {
  const { s, ctx } = setup({ sources: [src({ id: 1 }), src({ id: 3, url: `${SITE_PUBLIC}barre.html?u=K` })] });
  await toutCouper(ctx);
  assert.deepEqual(s.avant!.masques, [{ scene: "Jeu", id: 3 }]);
});

test("deux Tout couper puis Reprendre : l'état d'avant, exactement", async () => {
  const { s, ctx } = setup({ base: false, instances: true });
  await toutCouper(ctx);
  await toutCouper(ctx);
  assert.equal(s.avant!.instances, true);
  assert.deepEqual(s.avant!.masques, [{ scene: "Jeu", id: 1 }]);
  s.base = true;
  s.faits.length = 0;
  await reprendre(ctx);
  assert.deepEqual(s.faits, ["signal false", "montre Jeu/1", "instances rallumées"]);
  assert.equal(s.avant, null);
});

test("reprendre : un outil déjà éteint reste éteint", async () => {
  const { s, ctx } = setup({ instances: false });
  await toutCouper(ctx);
  await reprendre(ctx);
  assert.ok(!s.faits.includes("instances rallumées"));
});

test("reprendre : OBS fermé, les sources à remontrer sont gardées pour plus tard", async () => {
  const { s, ctx } = setup({ base: false });
  await toutCouper(ctx);
  s.base = true;
  s.obs = false;
  const b = await reprendre(ctx);
  assert.equal(b.rate.length, 1);
  assert.deepEqual(s.avant!.masques, [{ scene: "Jeu", id: 1 }]);
  s.obs = true;
  assert.equal((await reprendre(ctx)).rate.length, 0);
  assert.equal(s.avant, null);
});

test("phrases : internet coupé, une seule phrase au lieu d'une par outil", () => {
  const rate = ["Signal aux outils", "Bugs"].map((n) => `${n} : ${SANS_REPONSE}`);
  assert.deepEqual(phrases({ fait: [], rate }), ["Internet ne répond pas. Le reste partira tout seul à son retour."]);
  assert.deepEqual(phrases({ fait: ["Source « Overlay » masquée"], rate }), ["Internet ne répond pas. Tes sources K-OS sont masquées dans OBS. Le reste partira tout seul à son retour."]);
  assert.deepEqual(phrases({ fait: [], rate: [...rate, "Rien n'a pu être coupé dans OBS : masque tes sources K-OS à la main."] }), [
    "Rien n'a pu être coupé dans OBS : masque tes sources K-OS à la main.",
    "Internet ne répond pas. Le reste partira tout seul à son retour.",
  ]);
  assert.deepEqual(phrases({ fait: [], rate: ["Bugs : non"] }), ["Bugs : non"]);
});

test("phrases : signal refusé par la base, dit en clair", async () => {
  assert.deepEqual(phrases(await toutCouper(setup({ refus: true }).ctx)), [
    "Les pages K-OS ouvertes hors du programme n'ont pas pu être prévenues. Tes sources K-OS sont masquées dans OBS.",
  ]);
});

test("toutCouper : une source qui résiste n'empêche pas de masquer les autres", async () => {
  const { s, ctx } = setup({ base: false, collees: [1], sources: [src({ id: 1, nom: "Overlay" }), src({ id: 2, nom: "Bureau" })] });
  const b = await toutCouper(ctx);
  assert.deepEqual(s.avant!.masques, [{ scene: "Jeu", id: 2 }]);
  assert.ok(b.rate.includes("Encore visible dans OBS : « Overlay ». Masque-la à la main."), b.rate.join());
});

test("toutCouper : une source qu'OBS n'a pas su décrire est signalée", async () => {
  const { s, ctx } = setup({ base: false, sources: [src({ id: 1, nom: "Mystère", url: "", illisible: true }), src({ id: 2 })] });
  const b = await toutCouper(ctx);
  assert.deepEqual(s.avant!.masques, [{ scene: "Jeu", id: 2 }]);
  assert.ok(b.rate.includes("OBS n'a pas su décrire : « Mystère ». Regarde si c'est encore visible."), b.rate.join());
});

test("nouvelle coupure avant le retour d'OBS : les Instances rallumées entre-temps sont retenues", async () => {
  const { s, ctx } = setup({ base: false, instances: true });
  await toutCouper(ctx);
  s.base = true;
  s.obs = false;
  await reprendre(ctx);
  assert.equal(s.instances, true);
  await toutCouper(ctx);
  assert.deepEqual(s.avant, { instances: true, masques: [{ scene: "Jeu", id: 1 }] });
});

test("aRenvoyer : seulement un signal de ce PC plus récent que la base et différent", () => {
  assert.equal(aRenvoyer({ on: true, at: 10 }, { on: false, at: 20 }), true);
  assert.equal(aRenvoyer(null, { on: true, at: 20 }), true);
  assert.equal(aRenvoyer({ on: false, at: 10 }, { on: false, at: 20 }), false);
  assert.equal(aRenvoyer({ on: true, at: 30 }, { on: false, at: 20 }), false);
  assert.equal(aRenvoyer({ on: true, at: 30 }, null), false);
});
