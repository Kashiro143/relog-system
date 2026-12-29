import { test } from "node:test";
import assert from "node:assert/strict";
import { appliquerPropre, lirePropre, resteAFaire, type Demandeur } from "./propre.ts";

const SITE = "https://x.io/k/";
const CLE = "#k=secret";

/** Petit OBS en mémoire. Les éléments sont rangés de bas en haut, comme dans OBS. */
function fauxObs(refuse: (type: string, d: any) => boolean = () => false) {
  let n = 0;
  const el = (nom: string, scene = false) => ({ id: ++n, nom, scene, vu: true });
  const inputs: Record<string, any> = {
    "Navigateur web 2": { url: `${SITE}barre.html?u=K${CLE}`, width: 1920 },
    "Navigateur web 3": { url: `${SITE}barre.html?u=K&jeu=1${CLE}` },
    POkeoverlay: { url: `${SITE}overlay.html?u=K&module=0`, shutdown: true, reroute_audio: true },
    Module: { url: `${SITE}module.html?u=K` },
    "Club devant": { url: `${SITE}overlay.html?u=K&plan=devant` },
    "K-Studio": { url: "http://127.0.0.1/abc/" },
    "Barre de Titou": { url: `${SITE}barre.html?u=Titou` },
  };
  const scenes: Record<string, ReturnType<typeof el>[]> = {
    Chat: [el("Audio", true), el("Cam"), el("Footer", true)],
    "Watch-party": [el("POkeoverlay"), el("Audio", true)],
    "K-OS Club": [el("Club devant")],
    Intermission: [el("Gameplay", true)],
    "Gameplay full screen": [el("Jeu"), el("POkeoverlay"), el("Module"), el("Barre de Titou"), el("K-Studio"), el("Navigateur web 3")],
    Footer: [el("Footer main"), el("Navigateur web 2")],
  };
  const ecrits: string[] = [];
  const obs: Demandeur = {
    async request(type: string, d: any = {}): Promise<any> {
      if (/^(Create|Remove|Set)/.test(type)) ecrits.push(type);
      if (refuse(type, d)) throw new Error("refus voulu");
      const s = scenes[d.sceneName];
      const nettoyer = () => {
        for (const nom of Object.keys(inputs)) if (!Object.values(scenes).some((l) => l.some((i) => i.nom === nom))) delete inputs[nom];
      };
      switch (type) {
        case "GetVideoSettings": return { baseWidth: 1920, baseHeight: 1080 };
        case "GetInputList": return { inputs: Object.keys(inputs).map((inputName) => ({ inputName })) };
        case "GetInputSettings": return { inputSettings: inputs[d.inputName] };
        case "GetSceneList": return { scenes: Object.keys(scenes).map((sceneName) => ({ sceneName })) };
        case "GetSceneItemList": return { sceneItems: s.map((i, k) => ({ sceneItemId: i.id, sourceName: i.nom, sceneItemIndex: k, sceneItemEnabled: i.vu })) };
        case "CreateInput": inputs[d.inputName] = d.inputSettings; s.push(el(d.inputName)); return { sceneItemId: n };
        case "CreateSceneItem": s.push(el(d.sourceName)); return { sceneItemId: n };
        case "SetSceneItemTransform": return {};
        case "SetSceneItemIndex": { const i = s.findIndex((x) => x.id === d.sceneItemId); const [x] = s.splice(i, 1); s.splice(d.sceneItemIndex, 0, x); return {}; }
        case "RemoveSceneItem": s.splice(s.findIndex((x) => x.id === d.sceneItemId), 1); nettoyer(); return {};
      }
      throw new Error(type);
    },
  };
  return { obs, scenes, inputs, ecrits, noms: () => Object.fromEntries(Object.entries(scenes).map(([k, l]) => [k, l.map((i) => i.nom).reverse()])) };
}

test("la liste validée, relue dans OBS : 5 retraits, 8 ajouts, rien n'est écrit", async () => {
  const f = fauxObs();
  const r = resteAFaire(await lirePropre(f.obs, "K"))!;
  assert.deepEqual(r.retraits.map((x) => `${x.source} / ${x.scene}`).sort(), ["Module / Gameplay full screen", "Navigateur web 2 / Footer", "Navigateur web 3 / Gameplay full screen", "POkeoverlay / Gameplay full screen", "POkeoverlay / Watch-party"]);
  assert.deepEqual(r.ajouts.map((x) => `${x.nom} / ${x.scene}`), [
    "K-OS · Barre / Footer",
    "K-OS · Overlay / Chat",
    "K-OS · Notifications / Gameplay full screen",
    "K-OS · Overlay / Gameplay full screen",
    "K-OS · Notifications / Intermission",
    "K-OS · Overlay / Intermission",
    "K-OS · Notifications / Watch-party",
    "K-OS · Overlay / Watch-party",
  ]);
  assert.deepEqual(f.ecrits, []);
  assert.ok(!JSON.stringify(r).includes("secret"), "la clé n'est jamais dans ce qu'on affiche");
});

test("appliquer : bon ordre, clé gardée, le reste intact, et rien à refaire ensuite", async () => {
  const f = fauxObs();
  await appliquerPropre(f.obs, "K");
  assert.deepEqual(f.noms(), {
    Chat: ["Footer", "K-OS · Overlay", "Cam", "Audio"],
    "Watch-party": ["K-OS · Notifications", "K-OS · Overlay", "Audio"],
    "K-OS Club": ["Club devant"],
    Intermission: ["K-OS · Notifications", "K-OS · Overlay", "Gameplay"],
    "Gameplay full screen": ["K-OS · Notifications", "K-Studio", "K-OS · Overlay", "Barre de Titou", "Jeu"],
    Footer: ["K-OS · Barre", "Footer main"],
  });
  assert.equal(f.inputs["K-OS · Barre"].url, `${SITE}barre.html?u=K${CLE}`);
  assert.equal(f.inputs["K-OS · Notifications"].url, `${SITE}barre.html?u=K&jeu=1${CLE}`);
  assert.deepEqual(f.inputs["K-OS · Overlay"], { url: `${SITE}overlay.html?u=K&module=0`, shutdown: false, reroute_audio: true });
  assert.equal(resteAFaire(await lirePropre(f.obs, "K")), null);
});

test("la source des équipes remise après le rangement n'est pas une ancienne", async () => {
  const f = fauxObs();
  await appliquerPropre(f.obs, "K");
  await f.obs.request("CreateInput", { sceneName: "Gameplay full screen", inputName: "K-OS · Module", inputSettings: { url: `${SITE}module.html?u=K` } });
  assert.equal(resteAFaire(await lirePropre(f.obs, "K")), null);
});

test("OBS refuse un ajout : tout revient comme avant, aucune ancienne source retirée", async () => {
  const f = fauxObs((type, d) => type === "CreateSceneItem" && d.sceneName === "Watch-party");
  const avant = f.noms();
  await assert.rejects(appliquerPropre(f.obs, "K"), /refus voulu. Tes scènes sont revenues/);
  assert.deepEqual(f.noms(), avant);
});

test("OBS refuse un retrait : les nouvelles restent, et recommencer finit le travail", async () => {
  let non = true;
  const f = fauxObs((type, d) => non && type === "RemoveSceneItem" && d.sceneName === "Gameplay full screen");
  await assert.rejects(appliquerPropre(f.obs, "K"), /refus voulu. Les nouvelles sources sont en place/);
  non = false;
  const r = resteAFaire(await lirePropre(f.obs, "K"))!;
  assert.equal(r.ajouts.length, 0);
  assert.ok(r.retraits.length > 0);
  await appliquerPropre(f.obs, "K");
  assert.equal(resteAFaire(await lirePropre(f.obs, "K")), null);
});

test("une scène de la liste manque, ou aucune barre à copier : on ne propose rien", async () => {
  const sans = fauxObs();
  delete sans.scenes.Intermission;
  assert.equal(resteAFaire(await lirePropre(sans.obs, "K")), null);
  const nu = fauxObs();
  delete nu.inputs["Navigateur web 2"];
  assert.equal(resteAFaire(await lirePropre(nu.obs, "K")), null);
});
