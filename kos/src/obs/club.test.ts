import { test } from "node:test";
import assert from "node:assert/strict";
import { CLUB_DEVANT, CLUB_FOND, checkClub, clubUrl, ensureClub, vtuberChoices } from "./club.ts";
import { partOfUrl } from "./installer.ts";
import { CLUB_SCENE } from "../protocols/timeline.ts";
import type { ObsPort } from "../protocols/obsMotion.ts";

const BASE = "https://x/relog-system/overlay.html";

/** Faux OBS : scènes avec leurs éléments (index 0 = en bas), entrées existantes. */
function fakeObs(scenes: Record<string, string[]>, inputs: string[] = []) {
  const reqs: { type: string; data?: any }[] = [];
  let nextId = 100;
  const items = new Map<string, { sourceName: string; sceneItemId: number }[]>();
  for (const [s, list] of Object.entries(scenes)) items.set(s, list.map((n) => ({ sourceName: n, sceneItemId: nextId++ })));
  const allInputs = new Set([...inputs, ...Object.values(scenes).flat()]);
  const port: ObsPort = {
    async request(type: string, data: any = {}) {
      reqs.push({ type, data });
      const list = items.get(data.sceneName);
      switch (type) {
        case "GetSceneList":
          return { scenes: [...items.keys()].map((sceneName) => ({ sceneName })) } as any;
        case "GetSceneItemList":
          if (!list) throw new Error("pas de scène");
          return { sceneItems: list.map((it, i) => ({ ...it, sceneItemIndex: i })) } as any;
        case "GetInputSettings":
          if (!allInputs.has(data.inputName)) throw new Error("pas d'entrée");
          return { inputSettings: {} } as any;
        case "GetVideoSettings":
          return { baseWidth: 1920, baseHeight: 1080 } as any;
        case "CreateScene":
          items.set(data.sceneName, []);
          return {} as any;
        case "CreateInput": {
          allInputs.add(data.inputName);
          const id = nextId++;
          items.get(data.sceneName)!.push({ sourceName: data.inputName, sceneItemId: id });
          return { sceneItemId: id } as any;
        }
        case "CreateSceneItem": {
          const id = nextId++;
          list!.push({ sourceName: data.sourceName, sceneItemId: id });
          return { sceneItemId: id } as any;
        }
        case "SetSceneItemIndex": {
          const i = list!.findIndex((x) => x.sceneItemId === data.sceneItemId);
          const [it] = list!.splice(i, 1);
          list!.splice(data.sceneItemIndex, 0, it);
          return {} as any;
        }
      }
      return {} as any;
    },
  };
  return { port, reqs, items };
}

const creates = (reqs: { type: string; data?: any }[]) =>
  reqs.filter((r) => r.type.startsWith("Create")).map((r) => `${r.type} ${r.data.inputName ?? r.data.sourceName ?? r.data.sceneName}`);

test("Club absent : tout est créé dans l'ordre", async () => {
  const o = fakeObs({ Live: ["Vtuber"] });
  const steps = await ensureClub(o.port, "abc", "Vtuber", BASE);
  assert.deepEqual(creates(o.reqs), ["CreateScene K-OS Club", "CreateInput K-OS Club fond", "CreateSceneItem Vtuber", "CreateInput K-OS Club devant"]);
  assert.deepEqual(o.items.get("K-OS Club")!.map((x) => x.sourceName), ["K-OS Club fond", "Vtuber", "K-OS Club devant"]);
  assert.ok(steps.length >= 4);
  const fond = o.reqs.find((r) => r.type === "CreateInput")!;
  assert.equal(fond.data.inputKind, "browser_source");
  assert.equal(fond.data.inputSettings.url, clubUrl("abc", "fond", BASE));
});

test("Club déjà complet : aucune création", async () => {
  const o = fakeObs({ Live: ["Vtuber"], "K-OS Club": ["K-OS Club fond", "Vtuber", "K-OS Club devant"] });
  await ensureClub(o.port, "abc", "Vtuber", BASE);
  assert.deepEqual(creates(o.reqs), []);
  assert.equal(o.reqs.filter((r) => r.type === "SetSceneItemIndex").length, 0);
  assert.deepEqual(await checkClub(o.port, "abc", "Vtuber"), { scene: true, fond: true, vtuber: true, devant: true });
});

test("Club sans le vtuber : seul le vtuber est ajouté, rien n'est supprimé", async () => {
  const o = fakeObs({ Live: ["Vtuber"], "K-OS Club": ["Décor", "K-OS Club fond", "K-OS Club devant"] });
  assert.deepEqual(await checkClub(o.port, "abc", "Vtuber"), { scene: true, fond: true, vtuber: false, devant: true });
  await ensureClub(o.port, "abc", "Vtuber", BASE);
  assert.deepEqual(creates(o.reqs), ["CreateSceneItem Vtuber"]);
  assert.equal(o.reqs.filter((r) => r.type.startsWith("Remove")).length, 0);
  const names = o.items.get("K-OS Club")!.map((x) => x.sourceName);
  assert.ok(names.includes("Décor"));
  assert.ok(names.indexOf("K-OS Club fond") < names.indexOf("Vtuber") && names.indexOf("Vtuber") < names.indexOf("K-OS Club devant"), names.join(","));
});

test("entrée déjà existante ailleurs : réutilisée, pas recréée", async () => {
  const o = fakeObs({ Live: ["Vtuber"] }, ["K-OS Club fond"]);
  await ensureClub(o.port, "abc", "Vtuber", BASE);
  assert.ok(creates(o.reqs).includes("CreateSceneItem K-OS Club fond"));
  assert.ok(!creates(o.reqs).includes("CreateInput K-OS Club fond"));
});

test("clubUrl porte plan et u", () => {
  const u = new URL(clubUrl("a b", "devant", BASE));
  assert.equal(u.searchParams.get("u"), "a b");
  assert.equal(u.searchParams.get("plan"), "devant");
  assert.equal(partOfUrl(clubUrl("abc", "fond", BASE), "abc"), null);
});

test("vtuberChoices : scènes et sources proposées, sans le Club ni ses overlays", () => {
  const c = vtuberChoices(["Chrome", CLUB_FOND, "Avatar", CLUB_DEVANT], ["VTUBER", CLUB_SCENE, "Gameplay"]);
  assert.deepEqual(c, { scenes: ["VTUBER", "Gameplay"], sources: ["Chrome", "Avatar"] });
});
