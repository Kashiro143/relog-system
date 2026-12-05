# Protocoles 2 · Tranche 1 (recette, logique, bibliothèque de scènes) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un protocole devient « déclencheur + recette en blocs » (si/sinon, hasard, variables, répéter, attendre, jouer une scène…), et les timelines du studio deviennent des scènes rangées dans une bibliothèque.

**Architecture:** Deux modules purs testés avec `node --test` : `recipe.ts` (types, normalisation Firebase, textes à trous, conditions, migration) et `runner.ts` (interprète asynchrone qui reçoit toutes ses actions par un objet `Runtime` injecté). Le moteur (`engine.ts`) fournit ce `Runtime` (jouer une scène = la `playTimeline` actuelle). La page gagne un éditeur de recette (`recipeView.ts`), une bibliothèque de scènes et un panneau de variables.

**Tech Stack:** Vite + TypeScript, Firebase Realtime Database, tests `node --test` sur fichiers `.ts` (imports avec extension `.ts`, modules purs sans DOM ni Firebase), `sortablejs` (déjà en dépendance).

**Spec:** `docs/superpowers/specs/2026-12-05-protocoles-automatisation-design.md`

## Global Constraints

- Tout le texte visible est en **français**, phrases simples ; pas de jargon technique dans l'interface.
- Données privées sous `relog/protocols/{membre}/` : `list/{id}`, `scenes/{id}`, `vars/{nom}`, `settings`. Aucun nouveau chemin public dans cette tranche → `firebase/database.rules.json` ne change pas (la règle `protocols/$actor` couvre tout).
- Les protocoles existants marchent sans rien refaire ; la migration n'écrit que quand Kashiro enregistre ; rien n'est supprimé (les champs `steps`, `mode`, `timeline` restent dans l'enregistrement).
- Identifiant d'une scène migrée : `m-{idDuProtocole}`.
- Une scène ne contient que des références copiables (ids de médias, noms OBS, ids de sons), jamais un chemin propre à un membre (partage en tranche 5).
- Profondeur maximale d'imbrication : **5** ; « Répéter » : **100** fois max ; une recette s'arrête si elle dépasse **2 minutes hors scènes** ; plafond de **10 000 blocs exécutés** par déclenchement (anti-gel, choix du plan).
- Textes à trous : `{pseudo}`, `{user}`, `{message}`, `{var:nom}`, `{hasard:a-b}` ; un trou inconnu reste tel quel.
- Nom de variable : minuscules, chiffres, `_`, 1 à 24 caractères (`/^[a-z0-9_]{1,24}$/`).
- « Tout couper » arrête aussi la recette en cours.
- Une scène à la fois dans la file : une scène lancée sans attendre est remplacée par la suivante.
- Le moteur ne dépend pas d'Edge (marche dans n'importe quel navigateur).
- Commits : `git add` fichier par fichier, message terminé par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` ; jamais `reports/` ni `research_notes/`.

## Review Focus

1. **Firebase supprime les tableaux vides et peut rendre un tableau sous forme d'objet** : une recette relue avec un « si » sans « sinon » ou un hasard dont une branche est vide doit se recharger sans planter (test dans Task 1).
2. **Recette qui s'emballe** (répéter 100 dans répéter 100… sur 5 niveaux, uniquement des blocs instantanés) : la page ne doit pas geler ; la recette s'arrête au plafond avec un message (test dans Task 2).
3. **Scène supprimée mais encore utilisée par un bloc** : le reste de la recette continue, le journal dit « scène introuvable » (test dans Task 2) ; l'éditeur l'affiche (Task 4).
4. **Variables mal tapées** : `{var:inconnue}` reste tel quel ; « ajouter » sur une valeur non numérique compte comme 0 et le journal le dit (tests dans Task 1 et Task 2).
5. **« Tout couper » au milieu d'une recette** (pendant une attente dans un « répéter ») : arrêt immédiat, plus aucun bloc exécuté (test dans Task 2).

---

### Task 1: Modèle de recette (pur)

**Files:**
- Create: `kos/src/protocols/recipe.ts`
- Create: `kos/src/protocols/recipe.test.ts`
- Modify: `kos/src/protocols/model.ts` (champ `recipe?: Block[]` dans `Protocol`, type `Scene`)
- Modify: `kos/package.json` (script `test` : ajouter `src/protocols/recipe.test.ts src/protocols/runner.test.ts`)

**Interfaces:**
- Consumes: `normalizeTimeline`, `stepsToTimeline`, `Timeline`, `SoundFields`, `TerminalFields`, `ObsSceneFields`, `ObsSourceFields`, `ObsFilterFields` de `timeline.ts` ; `Protocol` de `model.ts`.
- Produces (dans `recipe.ts`) :
  ```ts
  export interface SpeakFields { text: string; voice: string; rate: number; pitch: number; caption: boolean }
  export type CondOp = "eq" | "ne" | "lt" | "gt" | "le" | "ge" | "has";
  export interface Cond { left: string; op: CondOp; right: string }
  export type Block =
    | { type: "scene"; scene: string; wait: boolean }
    | { type: "wait"; ms: number }
    | ({ type: "speak" } & SpeakFields)
    | ({ type: "sound" } & SoundFields)
    | ({ type: "terminal" } & TerminalFields)
    | ({ type: "obs-scene" } & ObsSceneFields)
    | ({ type: "obs-source" } & ObsSourceFields)
    | ({ type: "obs-filter" } & ObsFilterFields)
    | { type: "var"; name: string; op: "set" | "add" | "sub"; value: string }
    | { type: "if"; match: "all" | "any"; conds: Cond[]; then: Block[]; else: Block[] }
    | { type: "random"; branches: { weight: number; blocks: Block[] }[] }
    | { type: "repeat"; times: string; blocks: Block[] }
    | { type: "stop" };
  export interface Scene { id: string; name: string; timeline: Timeline; loop?: boolean }
  export interface VarDef { initial: number | string; value: number | string; persist: boolean }
  export interface TextVars { user: string; message: string; vars: Record<string, number | string>; rng?: () => number }
  export const MAX_DEPTH = 5, MAX_REPEAT = 100, MAX_BLOCKS = 10000, MAX_LOGIC_MS = 120000;
  export const BLOCK_LABELS: Record<Block["type"], string>;
  export function newBlock(type: Block["type"]): Block;
  export function normalizeRecipe(raw: unknown, depth?: number): Block[];
  export function normalizeScene(id: string, raw: unknown): Scene;
  export function cleanVarName(s: string): string;            // minuscules, [a-z0-9_], 24 max ; "" si vide
  export function fillText(tpl: string, v: TextVars): string;
  export function toNumber(v: number | string): number | null; // "12" → 12, " 3,5 " → 3.5, "abc" → null
  export function evalCond(c: Cond, v: TextVars): boolean;
  export function evalConds(match: "all" | "any", conds: Cond[], v: TextVars): boolean; // liste vide → true
  export function pickBranch(weights: number[], r: number): number; // r dans [0,1[ ; poids ≤ 0 ignorés ; tous nuls → -1
  export function blockSummary(b: Block, sceneName: (id: string) => string | null): string;
  export function sceneIdsUsed(blocks: Block[]): string[];
  export function migrateProtocol(p: Protocol): { recipe: Block[]; scene: Scene | null };
  ```
  `model.ts` réexporte `Block` et `Scene` depuis `recipe.ts` (`Protocol.recipe?: Block[]`). `fill()` de `model.ts` est gardée et devient un appel à `fillText` (vars vides) pour ne rien casser.

- [ ] **Step 1: Write the failing tests** in `recipe.test.ts` :

```ts
test("normalizeRecipe : tableaux vides supprimés par Firebase et objets indexés", () => {
  const r = normalizeRecipe({ 0: { type: "if", match: "all", conds: { 0: { left: "{message}", op: "eq", right: "a" } }, then: { 0: { type: "stop" } } }, 1: { type: "random", branches: [{ weight: 2 }] } });
  assert.equal(r.length, 2);
  assert.deepEqual((r[0] as any).else, []);
  assert.equal((r[0] as any).then[0].type, "stop");
  assert.deepEqual((r[1] as any).branches[0].blocks, []);
});
test("normalizeRecipe : type inconnu ignoré, profondeur > 5 coupée", () => {
  let deep: any = { type: "stop" };
  for (let i = 0; i < 7; i++) deep = { type: "repeat", times: "2", blocks: [deep] };
  assert.deepEqual(normalizeRecipe([{ type: "boom" }]), []);
  let b: any = normalizeRecipe([deep])[0], depth = 1;
  while (b.blocks?.length) { b = b.blocks[0]; depth++; }
  assert.ok(depth <= 5);
});
test("fillText : pseudo, message, var, hasard ; trou inconnu gardé", () => {
  const v = { user: "Kuro", message: "salut", vars: { morts: 3 }, rng: () => 0.5 };
  assert.equal(fillText("{pseudo}/{user} {message} {var:morts} {var:inconnue} {oups}", v), "Kuro/Kuro salut 3 {var:inconnue} {oups}");
  assert.equal(fillText("{hasard:1-6}", { ...v, rng: () => 0 }), "1");
  assert.equal(fillText("{hasard:1-6}", { ...v, rng: () => 0.999 }), "6");
});
test("evalCond : nombres comparés en nombres, textes sans casse, contient", () => {
  const v = { user: "Kuro", message: "J'ai PERDU", vars: { morts: 10 } };
  assert.equal(evalCond({ left: "{var:morts}", op: "ge", right: "9" }, v), true);
  assert.equal(evalCond({ left: "{var:morts}", op: "lt", right: "9" }, v), false);
  assert.equal(evalCond({ left: "{pseudo}", op: "eq", right: "kuro" }, v), true);
  assert.equal(evalCond({ left: "{message}", op: "has", right: "perdu" }, v), true);
  assert.equal(evalConds("any", [{ left: "a", op: "eq", right: "b" }, { left: "a", op: "eq", right: "a" }], v), true);
  assert.equal(evalConds("all", [], v), true);
});
test("pickBranch : poids", () => {
  assert.equal(pickBranch([3, 1], 0.74), 0);
  assert.equal(pickBranch([3, 1], 0.76), 1);
  assert.equal(pickBranch([0, 0], 0.5), -1);
  assert.equal(pickBranch([0, 5], 0.1), 1);
});
test("cleanVarName", () => {
  assert.equal(cleanVarName(" Morts Totales! "), "morts_totales");
  assert.equal(cleanVarName("!!!"), "");
});
test("migrateProtocol : mode simple → une scène m-{id} jouée en attendant", () => {
  const p = cookieTtsProtocol("abc");
  const { recipe, scene } = migrateProtocol(p);
  assert.deepEqual(recipe, [{ type: "scene", scene: "m-abc", wait: true }]);
  assert.equal(scene!.id, "m-abc");
  assert.equal(scene!.name, "Cookie TTS");
  assert.deepEqual(scene!.timeline, stepsToTimeline(p.steps));
});
test("migrateProtocol : recette déjà là → inchangée ; aucune étape → recette vide", () => {
  assert.deepEqual(migrateProtocol({ ...cookieTtsProtocol("a"), recipe: [{ type: "stop" }] }), { recipe: [{ type: "stop" }], scene: null });
  assert.deepEqual(migrateProtocol({ ...cookieTtsProtocol("a"), steps: [] }), { recipe: [], scene: null });
});
test("sceneIdsUsed : cherche dans les sous-listes", () => {
  const r: Block[] = [{ type: "random", branches: [{ weight: 1, blocks: [{ type: "scene", scene: "x", wait: true }] }] }, { type: "scene", scene: "y", wait: false }];
  assert.deepEqual(sceneIdsUsed(r).sort(), ["x", "y"]);
});
```

- [ ] **Step 2: Run** `npm test` in `kos` → FAIL (module `recipe.ts` introuvable).

- [ ] **Step 3: Implement `recipe.ts`** per the Interfaces block. Notes :
  - `normalizeRecipe` réutilise le même helper `arr()` que `normalizeTimeline` (tableau ou objet indexé → tableau) ; chaque champ reçoit sa valeur par défaut de `newBlock(type)` ; à la profondeur `MAX_DEPTH` les sous-listes deviennent `[]`.
  - `newBlock` : `scene` `{scene:"", wait:true}` ; `wait` `{ms:1000}` ; `speak` comme `newStep("speak")` ; `sound/terminal/obs-*` comme `newStep` ; `var` `{name:"", op:"add", value:"1"}` ; `if` `{match:"all", conds:[{left:"{var:}", op:"eq", right:""}], then:[], else:[]}` ; `random` deux branches poids 1 vides ; `repeat` `{times:"2", blocks:[]}`.
  - `BLOCK_LABELS` : « Jouer une scène », « Attendre », « Parler (TTS) », « Jouer un son », « Message Terminal », « OBS : changer de scène », « OBS : afficher / masquer une source », « OBS : activer / couper un filtre », « Variable », « Si… sinon », « Au hasard », « Répéter », « Arrêter ».
  - `evalCond` : remplir `left` et `right` avec `fillText` ; si les deux passent `toNumber` → comparaison numérique ; sinon comparaison de chaînes en minuscules (`lt/gt/le/ge` avec `localeCompare`) ; `has` = `includes` en minuscules.
  - `blockSummary` exemples : `Jouer « Cookie A » (attendre la fin)`, `Jouer une scène introuvable` quand `sceneName` renvoie null, `morts + 1`, `Si morts ≥ 10`, `Au hasard (3 / 1 / 1)`, `Répéter 3 fois`, `Attendre 1,5 s`, `Parler : « {message} »` (texte coupé à 40).
  - `migrateProtocol` : si `Array.isArray(p.recipe)` → `{recipe: normalizeRecipe(p.recipe), scene: null}` ; sinon timeline = `p.mode === "timeline" ? normalizeTimeline(p.timeline) : stepsToTimeline(p.steps)` ; si mode simple et `steps` vide → `{recipe: [], scene: null}`.

- [ ] **Step 4: Run** `npm test` in `kos` → PASS (les anciens tests aussi).

- [ ] **Step 5: Commit** `recipe.ts`, `recipe.test.ts`, `model.ts`, `package.json` — « Protocoles 2 : modèle de recette (blocs, conditions, variables, migration) ».

---

### Task 2: Interprète de recette (pur)

**Files:**
- Create: `kos/src/protocols/runner.ts`
- Create: `kos/src/protocols/runner.test.ts`

**Interfaces:**
- Consumes: tout `recipe.ts` (Task 1).
- Produces:
  ```ts
  export type ActionBlock = Extract<Block, { type: "speak" | "sound" | "terminal" | "obs-scene" | "obs-source" | "obs-filter" }>;
  export interface Runtime {
    user: string;
    message: string;
    vars: Record<string, number | string>;       // modifié sur place
    setVar(name: string, value: number | string): void; // appelé après chaque changement (le moteur écrit dans Firebase)
    playScene(id: string, wait: boolean): Promise<"ok" | "missing">; // résout à la fin si wait, sinon tout de suite
    act(b: ActionBlock): Promise<void>;           // texte déjà rempli par le runner
    sleep(ms: number): Promise<void>;             // doit se terminer tôt si cancelled() devient vrai
    cancelled(): boolean;
    now(): number;
    rng(): number;
    log(kind: "info" | "error", text: string): void;
  }
  export type RunResult = "done" | "stopped" | "cancelled" | "limit";
  export function runRecipe(blocks: Block[], rt: Runtime): Promise<RunResult>;
  ```
  Comportement : avant chaque bloc → `cancelled()` ⇒ `"cancelled"` ; compteur de blocs > `MAX_BLOCKS` ⇒ log erreur « Recette arrêtée : trop de blocs (boucle ?) » et `"limit"` ; temps écoulé moins temps passé dans les scènes attendues > `MAX_LOGIC_MS` ⇒ log erreur « Recette arrêtée : plus de 2 minutes » et `"limit"`. `speak/terminal` : `text` passé par `fillText` avant `act`. `var` : nom nettoyé par `cleanVarName` (vide ⇒ log erreur, bloc ignoré) ; `set` = `fillText(value)` converti en nombre si `toNumber` réussit ; `add/sub` : valeur actuelle et `fillText(value)` via `toNumber`, non numérique ⇒ 0 + log info « morts n'est pas un nombre : compté comme 0 ». `repeat` : `toNumber(fillText(times))` arrondi, borné à `[0, MAX_REPEAT]`. `random` : `pickBranch(weights, rng())`, -1 ⇒ rien. `scene` : `"missing"` ⇒ log erreur « Scène introuvable : la recette continue ». `stop` ⇒ `"stopped"` remonte à travers toutes les imbrications.

- [ ] **Step 1: Write the failing tests** in `runner.test.ts` with a fake `Runtime` (`makeRt(overrides)` qui enregistre les appels dans un tableau `calls` et les variables dans `vars`, `sleep` résolu tout de suite, `now` qui avance avec `sleep`) :

```ts
test("ordre des blocs et textes remplis", async () => {
  const rt = makeRt({ user: "Kuro", message: "yo" });
  await runRecipe([{ type: "terminal", text: "{pseudo}: {message}", raid: false, dur: 0 }, { type: "wait", ms: 500 }, { type: "scene", scene: "a", wait: true }], rt);
  assert.deepEqual(rt.calls, ["act terminal Kuro: yo", "sleep 500", "scene a wait"]);
});
test("variables : add, set depuis {message}, add sur texte = 0", async () => {
  const rt = makeRt({ message: "12", vars: { morts: 2, nom: "abc" } });
  await runRecipe([{ type: "var", name: "morts", op: "add", value: "1" }, { type: "var", name: "Score", op: "set", value: "{message}" }, { type: "var", name: "nom", op: "add", value: "1" }], rt);
  assert.equal(rt.vars.morts, 3);
  assert.equal(rt.vars.score, 12);
  assert.equal(rt.vars.nom, 1);
  assert.ok(rt.logs.some((l) => l.includes("nom")));
});
test("si / sinon", async () => {
  const rt = makeRt({ vars: { morts: 10 } });
  await runRecipe([{ type: "if", match: "all", conds: [{ left: "{var:morts}", op: "ge", right: "10" }], then: [{ type: "scene", scene: "boss", wait: true }], else: [{ type: "scene", scene: "normal", wait: true }] }], rt);
  assert.deepEqual(rt.calls, ["scene boss wait"]);
});
test("au hasard : une seule branche, selon rng", async () => {
  const rt = makeRt({ rng: () => 0.9 });
  await runRecipe([{ type: "random", branches: [{ weight: 1, blocks: [{ type: "scene", scene: "a", wait: true }] }, { weight: 1, blocks: [{ type: "scene", scene: "b", wait: true }] }] }], rt);
  assert.deepEqual(rt.calls, ["scene b wait"]);
});
test("répéter : borné à 100, nombre depuis variable", async () => {
  const rt = makeRt({ vars: { n: 3 } });
  await runRecipe([{ type: "repeat", times: "{var:n}", blocks: [{ type: "var", name: "c", op: "add", value: "1" }] }, { type: "repeat", times: "5000", blocks: [{ type: "var", name: "d", op: "add", value: "1" }] }], rt);
  assert.equal(rt.vars.c, 3);
  assert.equal(rt.vars.d, 100);
});
test("arrêter remonte à travers les imbrications", async () => {
  const rt = makeRt({});
  const r = await runRecipe([{ type: "repeat", times: "3", blocks: [{ type: "stop" }] }, { type: "scene", scene: "x", wait: true }], rt);
  assert.equal(r, "stopped");
  assert.deepEqual(rt.calls, []);
});
test("boucle qui s'emballe : plafond de blocs, pas de gel", async () => {
  let inner: Block = { type: "var", name: "x", op: "add", value: "1" };
  for (let i = 0; i < 4; i++) inner = { type: "repeat", times: "100", blocks: [inner] };
  const rt = makeRt({});
  assert.equal(await runRecipe([inner], rt), "limit");
  assert.ok((rt.vars.x as number) <= MAX_BLOCKS);
});
test("plus de 2 minutes hors scènes : limite", async () => {
  const rt = makeRt({});
  assert.equal(await runRecipe([{ type: "repeat", times: "100", blocks: [{ type: "wait", ms: 60000 }] }], rt), "limit");
});
test("scène introuvable : on continue", async () => {
  const rt = makeRt({ missing: ["gone"] });
  const r = await runRecipe([{ type: "scene", scene: "gone", wait: true }, { type: "scene", scene: "ok", wait: true }], rt);
  assert.equal(r, "done");
  assert.deepEqual(rt.calls, ["scene gone wait", "scene ok wait"]);
  assert.ok(rt.logs.some((l) => l.includes("introuvable")));
});
test("tout couper pendant une attente dans un répéter", async () => {
  const rt = makeRt({});
  rt.sleep = async () => { rt.cancel(); };
  const r = await runRecipe([{ type: "repeat", times: "10", blocks: [{ type: "wait", ms: 1000 }, { type: "scene", scene: "x", wait: true }] }], rt);
  assert.equal(r, "cancelled");
  assert.ok(!rt.calls.includes("scene x wait"));
});
```

- [ ] **Step 2: Run** `npm test` in `kos` → FAIL (`runner.ts` introuvable).
- [ ] **Step 3: Implement `runRecipe`** in `runner.ts` : fonction récursive interne `runList(blocks): Promise<RunResult | null>` (null = continuer), état partagé `{count, start, sceneMs}` ; le temps des scènes attendues est mesuré avec `now()` autour de `playScene(id, true)`.
- [ ] **Step 4: Run** `npm test` in `kos` → PASS.
- [ ] **Step 5: Commit** `runner.ts`, `runner.test.ts` — « Protocoles 2 : interprète de recette (garde-fous boucle, temps, tout couper) ».

---

### Task 3: Données des scènes et variables + moteur

**Files:**
- Create: `kos/src/protocols/scenes.ts`
- Modify: `kos/src/protocols/engine.ts`

**Interfaces:**
- Consumes: `Runtime`, `runRecipe`, `ActionBlock` (Task 2) ; `Scene`, `VarDef`, `migrateProtocol`, `normalizeScene`, `fillText` (Task 1).
- Produces (`scenes.ts`, Firebase sous `relog/protocols/{actor}/`) :
  ```ts
  export function watchScenes(actor: string, cb: (s: Record<string, Scene>) => void): Unsubscribe;
  export function saveScene(actor: string, s: Scene): Promise<void>;        // set scenes/{id} (JSON.parse(JSON.stringify))
  export function deleteScene(actor: string, id: string): Promise<void>;
  export function newSceneId(actor: string): string;                        // push().key
  export function watchVars(actor: string, cb: (v: Record<string, VarDef>) => void): Unsubscribe;
  export function saveVar(actor: string, name: string, v: VarDef): Promise<void>;
  export function setVarValue(actor: string, name: string, value: number | string): Promise<void>; // update vars/{name}/value (+ persist:false, initial:0 si la variable n'existe pas encore)
  export function deleteVar(actor: string, name: string): Promise<void>;
  ```
- Produces (`ProtocolEngine`) :
  - `scenes: Record<string, Scene>` et `vars: Record<string, VarDef>` (remplis par la page).
  - `resetSessionVars(): void` — pour chaque variable `persist === false`, `value = initial` en mémoire et dans Firebase. Appelé par la page quand le chat se connecte (moteur réellement lancé).
  - `testScene(scene: Scene, message: string): void` — met en file un protocole temporaire `{ id: "test-"+scene.id, name: scene.name, recipe: [{type:"scene", scene: scene.id, wait:true}], cooldown:0, … }` avec la scène fournie en priorité sur `this.scenes` (scène pas encore enregistrée).
  - `Job` gagne `extraScenes?: Record<string, Scene>`.

- [ ] **Step 1: Implement `scenes.ts`** per the Interfaces (même style que `directives/data.ts`).
- [ ] **Step 2: Rework `pump()` in `engine.ts`** : `const { recipe, scene } = migrateProtocol(job.protocol)` ; scènes visibles = `{ ...this.scenes, ...(scene && !this.scenes[scene.id] ? { [scene.id]: scene } : {}), ...job.extraScenes }` ; construire un `Runtime` et `await runRecipe(recipe, rt)` ; journal : `"stopped"` ⇒ « ■ recette arrêtée par le bloc Arrêter », `"limit"` déjà loggé par le runner.
  - `playScene(id, wait)` : scène absente ⇒ `"missing"` ; sinon `buildTimeline` (actuel, mais textes remplis par `fillText` avec les variables) puis `playTimeline(tl, job, token)` ; si `wait` false, lancer sans attendre et stocker la promesse ; avant chaque nouvelle scène, `++this.sceneToken` fait sortir la scène précédente non attendue (remplacement) — `playTimeline` reçoit le jeton et s'arrête si ce n'est plus le sien ; à la fin de la recette, attendre la dernière scène non attendue avant de libérer la file.
  - `act(b)` : `speak` ⇒ `say()` seul (voix, pas d'avatar : la bouche ne bouge que dans une scène) ; `sound/terminal/obs-*` ⇒ réutiliser le code de `runAction` en le factorisant dans `runPlainAction(a, job, token)` partagé avec la timeline (sans les `update(stageRef, hold)` qui restent propres à la timeline).
  - `setVar(name, value)` ⇒ `this.vars[name] = {...}` + `setVarValue(actor, name, value)` (erreur ⇒ log).
  - `sleep` interrompable : boucle de `setTimeout` de 100 ms max qui vérifie le jeton.
  - `stopAll()` : incrémente aussi `sceneToken` (les recettes voient `cancelled()`).
- [ ] **Step 3: Run** `npm run build` in `kos` → aucune erreur TypeScript ; `npm test` → PASS.
- [ ] **Step 4: Commit** `scenes.ts`, `engine.ts` — « Protocoles 2 : le moteur joue les recettes (scènes, variables) ».

---

### Task 4: Éditeur de recette

**Files:**
- Create: `kos/src/protocols/recipeView.ts`
- Modify: `kos/src/protocols/actionFields.ts` (extraire `speakFields`)
- Modify: `kos/src/pages/protocoles.ts`, `kos/protocoles.html` (la zone « Étapes » et le bouton studio du protocole sont remplacés par la recette)

**Interfaces:**
- Consumes: `Block`, `newBlock`, `BLOCK_LABELS`, `blockSummary`, `MAX_DEPTH`, `cleanVarName` (Task 1) ; `actionFields`, `FieldContext`.
- Produces:
  ```ts
  // actionFields.ts
  export function speakFields(s: SpeakFields, voices: () => SpeechSynthesisVoice[], onChange: () => void): HTMLElement[];
  // recipeView.ts
  export interface RecipeContext extends FieldContext {
    voices: () => SpeechSynthesisVoice[];
    scenes: () => Record<string, Scene>;
    varNames: () => string[];
    openScene: (id: string) => void;                 // ouvre le studio sur cette scène
    createScene: (name: string) => Promise<string>;  // crée une scène vide, renvoie son id
  }
  export function mountRecipe(box: HTMLElement, blocks: Block[], ctx: RecipeContext): { refresh(): void };
  ```
  `mountRecipe` modifie le tableau `blocks` sur place (comme le mode simple aujourd'hui).

- [ ] **Step 1: Move the speak UI** du `renderSteps` actuel (texte, voix avec « (absente ici) », vitesse, hauteur, bulle) dans `speakFields` ; la liste des voix vient du navigateur courant (pas de mention d'Edge dans les libellés).
- [ ] **Step 2: Implement `mountRecipe`** :
  - Chaque bloc = une carte : poignée ⠿, titre = `blockSummary` (mis à jour à chaque saisie), champs, boutons ↑ ↓ ⧉ (dupliquer, `structuredClone`) ✕.
  - Champs par type : `scene` = liste des scènes + « attendre la fin » + « ✎ Ouvrir dans le studio » + « + Nouvelle scène » (demande un nom avec un petit champ dans la carte, pas `prompt()`) ; une scène absente affiche « ⚠ scène introuvable » ; `wait` = secondes (stockées en ms) ; `var` = nom avec suggestions (`<datalist>` de `varNames()`), opération (mettre à / ajouter / retirer), valeur ; `if` = « toutes / au moins une » + lignes de condition (gauche avec suggestions `{message}`, `{pseudo}`, `{var:…}` ; opérateur `= ≠ < > ≤ ≥ contient` ; droite) + « + condition », puis sous-listes « Alors » et « Sinon » ; `random` = branches avec poids + « + branche » ; `repeat` = nombre (texte, accepte `{var:n}`) + sous-liste ; `stop` = aucun champ ; actions = `actionFields` / `speakFields`.
  - Chaque liste (racine et sous-listes) se termine par un sélecteur de bloc + « + Ajouter » ; à la profondeur `MAX_DEPTH` le sélecteur n'offre pas `if/random/repeat`.
  - Réordonner : `Sortable` sur chaque liste avec `handle: ".grip"`, sans glisser d'une liste à l'autre ; à `onEnd`, déplacer l'élément dans le tableau puis `refresh()`. Les ↑ ↓ restent pour le clavier.
  - Sous-listes repliables (bouton ▾/▸, état gardé en mémoire tant que la page est ouverte).
  - Liste vide : « Aucun bloc : ajoute « Jouer une scène » pour lancer une mise en scène. »
- [ ] **Step 3: Brancher dans la page** : `openEditor(p)` fait `const { recipe, scene } = migrateProtocol(p)` ; `editing.recipe = recipe` ; garder `scene` en attente (`pendingScene`) ; `#steps-zone` affiche `mountRecipe` ; supprimer la ligne mode simple/timeline (`#mode-row`, `#studio-open`, `#mode-simple`) du formulaire ; à l'enregistrement : si `pendingScene` et pas encore dans `scenes`, `saveScene` d'abord, puis `set` du protocole avec `recipe` (les anciens champs restent). La liste des protocoles affiche `· N blocs` (nombre de blocs racine, depuis `migrateProtocol`).
- [ ] **Step 4: Run** `npm run build` in `kos` → OK ; `npm test` → PASS.
- [ ] **Step 5: Commit** `recipeView.ts`, `actionFields.ts`, `protocoles.ts`, `protocoles.html` — « Protocoles 2 : éditeur de recette en blocs ».

---

### Task 5: Bibliothèque de scènes et variables

**Files:**
- Modify: `kos/src/ui/shell.ts` (rubrique « Studio »)
- Modify: `kos/protocoles.html` (deux nouvelles sections dans la colonne de gauche, sous la liste des protocoles : « Scènes » et « Variables »)
- Modify: `kos/src/pages/protocoles.ts`

**Interfaces:**
- Consumes: `watchScenes`, `saveScene`, `deleteScene`, `newSceneId`, `watchVars`, `saveVar`, `deleteVar` (Task 3) ; `engine.testScene`, `engine.resetSessionVars`, `engine.scenes`, `engine.vars` (Task 3) ; `sceneIdsUsed` (Task 1) ; `openStudio` (existant) ; `RecipeContext.openScene/createScene` (Task 4).

- [ ] **Step 1: Scènes** : liste triée par nom ; chaque ligne : nom (modifiable au clic), « utilisée par N protocoles » (via `sceneIdsUsed` sur les recettes migrées), boutons ▶ Tester (`engine.testScene`), ✎ Studio, ⧉ Dupliquer (nouvel id, nom « … (copie) »), ✕ (deux clics ; si utilisée, le second clic dit « Utilisée par N protocoles : supprimer quand même ? » et demande un troisième clic). « + Nouvelle scène » crée une timeline vide (`normalizeTimeline({})`). `openScene(id)` = `openStudio({ title: scene.name, timeline: scene.timeline, onSave: (t) => saveScene(me, {...scene, timeline: t}), onTest: (t) => engine.testScene({...scene, timeline: t}, testText), … mêmes options qu'aujourd'hui })`. Si la scène n'est pas encore enregistrée (scène migrée en attente), `onSave` l'enregistre.
- [ ] **Step 2: Variables** : tableau nom · valeur actuelle · valeur de départ · « gardée entre les lives » (case) · ✕. « + Nouvelle variable » (nom nettoyé par `cleanVarName`, refus si vide ou existant, avec message). Bouton « ↺ » par ligne = remettre à la valeur de départ. Texte d'aide : « Utilise {var:nom} dans un texte. Une variable non gardée revient à sa valeur de départ à chaque lancement du moteur. »
- [ ] **Step 3: Moteur** : `watchScenes` ⇒ `engine.scenes` ; `watchVars` ⇒ `engine.vars` (et `rt.vars` lit `engine.vars[name].value`) ; `engine.resetSessionVars()` appelé dans `connect()` quand le chat passe à « connected » la première fois.
- [ ] **Step 4: Modèles** : « + Nouveau protocole » avec modèle Cookie TTS / TTS crée la scène migrée (`migrateProtocol`) et le protocole avec `recipe` en une fois ; protocole vide = `recipe: []`.
- [ ] **Step 5: Menu « Studio »** : dans `kos/src/ui/shell.ts`, retirer l'entrée Protocoles du groupe « En live » et ajouter un groupe `{ id: "studio", icon: "🎬", label: "Studio", items: [{ page: "protocoles", href: "protocoles.html", icon: "⚙", label: "Protocoles", title: "Créer tes automatisations et mises en scène" }] }` placé après « Ensemble » (visible seulement si `me`, comme avant). Vérifier qu'aucune autre session n'a modifié `shell.ts` sans commit (`git status`) avant de l'éditer.
- [ ] **Step 6: Run** `npm run build` → OK ; `npm test` → PASS.
- [ ] **Step 7: Commit** `protocoles.html`, `protocoles.ts`, `shell.ts` — « Protocoles 2 : bibliothèque de scènes et variables ».

---

### Task 6: Vérification, déploiement, rapport

**Files:**
- Aucun fichier de produit. Config de test temporaire hors dépôt (scratchpad) ; `.claude/launch.json` remis dans son état.

- [ ] **Step 1: Émulateur** : dans `E:\Dev\Twitch\firebase`, `npx firebase emulators:start --only database --project demo-relog` (en arrière-plan ; port 9000 ou un port libre) ; config vite de test sur le modèle de `C:\Users\kamal\AppData\Local\Temp\claude\e41676e50259a51e\d847db3e-5bd1-40d4-a91a-c5c56e13798d\scratchpad\emu\vite.config.mjs` (remplace `firebase.ts`, `auth.ts`, `twitch/chat.ts`) ; seed : un ancien protocole en mode simple (Cookie TTS) et un en mode timeline.
- [ ] **Step 2: Vérifier dans l'aperçu** (read_page / screenshot, console sans erreur) :
  - l'ancien Cookie TTS se teste sans l'avoir ouvert (▶ Tester) et affiche la scène sur `relog/stage` ;
  - l'ouvrir montre « Jouer « Cookie TTS » (attendre la fin) » ; enregistrer crée `scenes/m-{id}` une seule fois (ouvrir/enregistrer deux fois) ;
  - construire : variable `morts` +1, si `morts ≥ 3` → scène A sinon scène B, au hasard entre deux sons/Terminal, répéter 3 fois un Terminal ; recharger la page → la recette revient identique (tableaux vides) ;
  - « Tout couper » pendant un répéter avec attente : la file se vide, plus rien ne joue ;
  - supprimer une scène utilisée → avertissement ; la recette affiche « scène introuvable » et le test continue ;
  - largeur 1280 px et dock Cockpit (étroit) lisibles.
- [ ] **Step 3: Arrêter l'émulateur**, remettre `.claude/launch.json`, `npm test` et `npm run build` une dernière fois.
- [ ] **Step 4: Déployer** depuis `E:\Dev\Twitch` : `git push origin master:main` ; vérifier `https://api.github.com/repos/kashiro143/relog-system/actions/runs?per_page=1` (head_sha = dernier commit, status completed, conclusion success) puis `https://kashiro143.github.io/relog-system/protocoles.html` en 200.
- [ ] **Step 5: Rapport court en français** dans la note partagée `protocoles-session.md` et dans la réponse : ce qui a été testé ; ce qui reste à essayer en vrai (vrai chat, récompense liée, OBS connecté pour les blocs OBS, sons importés dans le navigateur du moteur).
