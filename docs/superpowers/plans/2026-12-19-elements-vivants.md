# Éléments vivants — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Des éléments créés par Kashiro restent à l'écran, vivent au repos au hasard et réagissent aux récompenses, commandes, abonnements, cadeaux et raids.

**Architecture:** `elements.ts` (pur) calcule, à partir de ce qui est publié et de l'heure du serveur, l'état et le moment à dessiner : l'overlay vit donc seul, sans écriture. `elementRunner.ts` (pur, dépendances injectées) tient l'attente des réactions, les publie et lance leurs actions ; `engine.ts` le branche aux protocoles. `elementDisplay.ts` dessine avec `TimelineView`, `elementsView.ts` est la carte de la page Protocoles.

**Tech Stack:** Vite, TypeScript (imports `.ts` dans les fichiers testés), `node --test`, Firebase Realtime Database (règles testées dans l'émulateur, Java requis).

**Spec:** `docs/superpowers/specs/2026-12-19-elements-vivants-design.md`

## Global Constraints

- Textes de l'interface en français simple. Iel pour Kashiro.
- Maximums : 6 éléments à l'écran, 5 réactions en attente par élément, 10 états par élément, nom de 60 caractères.
- Jamais deux fois le même repos de suite s'il y en a plusieurs.
- Réaction jouée une fois en entier, puis « revient » (repos) ou « reste » (dernière image).
- « Tout couper » arrête la réaction et vide l'attente ; l'élément reste au repos.
- Dessiné au-dessus du mode et sous les scènes, seulement sur l'overlay écran (sans `?plan=`).
- Pas de source OBS, caméra, kill ni parole dans un état ; pas de son au repos. La carte le dit au lieu de l'ignorer en silence.
- Ne pas modifier `studio.ts`, `studioClub.ts`, `timelineView.ts`, `timeline.ts`, `motions.ts` (autre session). Prévenir la session `local_a99a645c-54d0-4f8d-81b6-b912d94b48e3` avant la tâche 7 (`protocoles.html`, `pages/protocoles.ts`).
- `git add` fichier par fichier, jamais `reports/`, `research_notes/`, `.superpowers/`. Aucune publication (règles, site) sans l'accord de Kashiro.
- Ajouter chaque nouveau test à la liste `test` de `kos/package.json`.

## Décisions prises dans ce plan

- **Hasard :** les repos passent par tours. Chaque tour les joue tous une fois, dans un ordre mélangé (graine + numéro du tour). Le calcul reste immédiat même après des heures de live. Avec 2 repos, ils alternent.
- **Place :** un décalage X / Y (px) et une taille, appliqués à tous les états autour du premier point du premier repos. Départ : 0, 0, 1.
- **Foule :** acceptée dans un état, car `TimelineView` la dessine déjà (la description l'excluait). Elle suit le tempo fixe de la scène, pas la musique.
- **Élément pas à l'écran :** « Faire réagir » ne fait rien et l'écrit dans le journal.
- **Récompenses sans texte :** le chat ne les montre pas, donc K-OS ne les voit aujourd'hui que pour le Tir. Elles sont indispensables ici (« fais danser la plante »), donc elles sont ajoutées (tâche 5). Il faut que Twitch soit connecté dans K-OS et que la récompense ne saute pas la file.

## Review Focus

1. Horloge du PC en retard sur le serveur (temps écoulé négatif) : premier repos à 0, pas d'écran vide (tâche 1).
2. Rafale de 50 abonnements offerts : une seule réaction, pas 51 (tâche 5).
3. Élément retiré pendant qu'une réaction tourne ou attend : la recette qui attend continue, la file n'est pas bloquée (tâche 3).
4. État ou élément supprimé alors qu'un protocole l'utilise encore : message dans le journal, la recette continue (tâches 3 et 4).
5. Image supprimée ou lente à charger : l'élément change d'état après 1 s au plus, sans rester figé (navigateur, tâche 6).

---

### Task 1: Modèle et horloge (pur)

**Files:**
- Create: `kos/src/protocols/elements.ts`
- Test: `kos/src/protocols/elements.test.ts`
- Modify: `kos/package.json`

**Interfaces:**
- Consumes: `normalizeTimeline`, `publicTimeline`, `sample`, `Timeline` de `timeline.ts`.
- Produces:

```ts
export const MAX_ELEMENTS = 6, MAX_WAITING = 5, MAX_STATES = 10, MIN_STATE_MS = 500;
export interface ElementState { id: string; name: string; kind: "idle" | "reaction"; /** « reste » */ stay: boolean; timeline: Timeline }
export interface LivingElement { id: string; name: string; x: number; y: number; scale: number; states: ElementState[] }
export interface Reaction { state: string; seq: number; ts: number; /** "i{index du calque}" → texte rempli */ texts?: Record<string, string> }
export interface PublicElement { name: string; x: number; y: number; scale: number; seed: number; ts: number;
  states: { id: string; kind: "idle" | "reaction"; stay: boolean; tl: Timeline }[]; reaction?: Reaction }
export function normalizeElement(id: string, raw: unknown): LivingElement;
export function parsePublicElement(raw: unknown): PublicElement | null;
/** Sans source OBS, caméra, kill ni parole. */
export function stateTimeline(tl: Timeline): Timeline;
export function toPublic(e: LivingElement, seed: number): Omit<PublicElement, "ts" | "reaction">;
export function stateMs(tl: Timeline): number; // max(MIN_STATE_MS, length)
/** Ordre des repos (indices) du tour round. */
export function idleOrder(n: number, seed: number, round: number): number[];
export function elementClock(e: PublicElement, now: number): { state: string; t: number; since: number; reacting: boolean } | null;
/** Fin (heure serveur) de la réaction en cours, ou 0. */
export function reactionEnd(e: PublicElement): number;
export function anchorOf(e: PublicElement): { x: number; y: number };
/** Ce qu'un état contient et qui ne sera pas joué, en français ; [] = rien. */
export function stateWarnings(s: ElementState): string[];
export function newElement(id: string, name: string): LivingElement; // un repos : cookie-sub en (1650, 850), largeur 360, groove sway, 4 s
```

- [ ] **Step 1: Écrire les tests.** Aides : `st(id, length, kind = "idle", stay = false)` et `pub(states, reaction?)` avec `seed: 7, ts: 1000`.

```ts
test("idleOrder : tout le monde passe, jamais deux fois de suite, stable", () => {
  for (const n of [1, 2, 3, 5]) {
    let last = -1;
    for (let r = 0; r < 300; r++) {
      const o = idleOrder(n, 7, r);
      assert.deepEqual([...o].sort(), [...Array(n).keys()]);
      assert.deepEqual(o, idleOrder(n, 7, r));
      if (n > 1) assert.notEqual(o[0], last);
      last = o[n - 1];
    }
  }
  assert.ok(new Set(Array.from({ length: 50 }, (_, r) => idleOrder(4, 7, r).join())).size > 5);
});
test("elementClock : repos, réaction, puis retour au repos", () => {
  const states = [st("a", 2000), st("r", 3000, "reaction")];
  assert.deepEqual(elementClock(pub(states), 1500), { state: "a", t: 500, since: 500, reacting: false });
  const e = pub(states, { state: "r", seq: 1, ts: 5000 });
  assert.deepEqual(elementClock(e, 6000), { state: "r", t: 1000, since: 1000, reacting: true });
  assert.deepEqual(elementClock(e, 8100), { state: "a", t: 100, since: 100, reacting: false });
  assert.equal(reactionEnd(e), 8000);
});
test("elementClock : « reste » garde la dernière image", () => {
  const e = pub([st("a", 2000), st("r", 3000, "reaction", true)], { state: "r", seq: 1, ts: 5000 });
  const c = elementClock(e, 999999)!;
  assert.deepEqual([c.state, c.t, c.reacting], ["r", 3000, false]);
});
test("elementClock : horloge en retard, réaction inconnue, aucun repos", () => {
  assert.deepEqual(elementClock(pub([st("a", 2000)]), 0), { state: "a", t: 0, since: 0, reacting: false });
  assert.equal(elementClock(pub([st("a", 2000)], { state: "x", seq: 1, ts: 5000 }), 6000)!.state, "a");
  assert.equal(elementClock(pub([st("r", 3000, "reaction")]), 2000), null);
});
test("elementClock : encore juste et immédiat après 12 h", () => {
  const e = pub([st("a", 700), st("b", 900), st("c", 1100)]);
  const c = elementClock(e, 1000 + 12 * 3600e3)!;
  assert.ok(c.t >= 0 && c.t < 1100);
});
test("normalizeElement : valeurs bornées, 10 états, toujours un repos", () => {
  const e = normalizeElement("p", { name: "x".repeat(90), x: 9999, y: "?", scale: 50, states: Object.fromEntries(Array.from({ length: 14 }, (_, i) => [i, { id: `s${i}`, kind: "reaction" }])) });
  assert.deepEqual([e.name.length, e.x, e.y, e.scale, e.states.length], [60, 1920, 0, 4, 10]);
  assert.equal(e.states[0].kind, "idle");
});
test("stateTimeline et stateWarnings : OBS, caméra, kill et parole retirés et signalés", () => {
  const tl = normalizeTimeline({ layers: [{ id: "o", kind: "obs" }, { id: "i", kind: "image" }], actions: [{ id: "s", type: "speak", text: "x" }, { id: "k", type: "kill" }, { id: "b", type: "sound", sound: "b" }] });
  const out = stateTimeline(tl);
  assert.deepEqual([out.layers.map((l) => l.id), out.actions.map((a) => a.id)], [["i"], ["b"]]);
  assert.ok(stateWarnings({ id: "a", name: "A", kind: "idle", stay: false, timeline: tl }).some((w) => /son/i.test(w)));
  assert.deepEqual(stateWarnings({ id: "a", name: "A", kind: "reaction", stay: false, timeline: normalizeTimeline({ actions: [{ id: "b", type: "sound", sound: "b" }] }) }), []);
});
test("parsePublicElement : relit ce que toPublic écrit après un passage en JSON ; null si cassé", () => {
  const p = { ...toPublic(newElement("p", "Plante"), 7), ts: 1000 };
  assert.equal(elementClock(parsePublicElement(JSON.parse(JSON.stringify(p)))!, 1500)!.t, 500);
  assert.equal(parsePublicElement(null), null);
  assert.equal(parsePublicElement({ name: "x" }), null);
});
```

- [ ] **Step 2: Lancer.** `cd kos && node --test src/protocols/elements.test.ts` — Expected: FAIL, module introuvable.
- [ ] **Step 3: Implémenter.** Seul algorithme à fixer : `idleOrder`. n = 1 : `[0]`. n = 2 : toujours `[0, 1]` (alternance). n ≥ 3 : mélange de Fisher-Yates (mulberry32, graine `seed + round * 7919`) ; si son premier est le dernier du mélange brut du tour précédent, échanger les positions 0 et 1 (le dernier ne change pas, donc pas de récursion). Origine du repos : fin de la réaction « revient », sinon `ts`. Si les états n'ont aucun repos, `normalizeElement` transforme le premier en repos ; sans état du tout, il prend celui de `newElement`. X / Y bornés à ±1920, taille à 0,1–4.
- [ ] **Step 4: Relancer.** Expected: PASS, puis `npx tsc --noEmit` sans erreur.
- [ ] **Step 5: Commit** « Éléments vivants : modèle et horloge ».

### Task 2: Stockage et règles

**Files:**
- Create: `kos/src/protocols/elementStore.ts`
- Modify: `firebase/database.rules.json` (à côté de `mode`), `firebase/rules.test.mjs`

**Interfaces:**
- Produces: `watchElements(actor, cb: (e: Record<string, LivingElement>) => void)`, `saveElement(actor, e)`, `deleteElement(actor, id)`, `newElementId(actor): string` sur `relog/protocols/{membre}/elements` ; `watchLive(actor, cb: (e: Record<string, PublicElement>) => void)`, `publishElement(actor, id, p: Omit<PublicElement, "ts" | "reaction">, ts?: number)` (sans `ts` : heure du serveur), `publishReaction(actor, id, r: Omit<Reaction, "ts"> | null)`, `unpublishElement(actor, id)` sur `relog/elements/{membre}/{id}`.

`publishReaction(null)` efface `reaction` **et** remet `ts` à l'heure du serveur en une seule écriture.

- [ ] **Step 1: Test des règles** (`describe("éléments vivants")`, modèle : le bloc `mode`) : le membre écrit `{ name, x, y, scale, seed, ts: TS, states: [{ id, kind, stay, tl }] }` et tout le monde lit ; `reaction: { state: "r", seq: 1, ts: TS, texts: { i0: "Bob" } }` accepté ; refusés : autre membre, anonyme, `name` de 61 caractères, `scale` 5, `x` 1921, `ts` dans le futur, champ inconnu, `reaction` sans `state`, `texts.i0` de 501 caractères.
- [ ] **Step 2: Lancer** `cd firebase && npm test` — Expected: FAIL sur les écritures attendues.
- [ ] **Step 3: Règles** : `.read: true`, même `.write` que `mode`, `.validate` par champ, `$other: false`. `states` demande `hasChildren()`.
- [ ] **Step 4: Relancer.** Expected: PASS (tous les anciens tests aussi).
- [ ] **Step 5: `elementStore.ts`**, sur le modèle de `scenes.ts`, en passant par `normalizeElement` / `parsePublicElement`. `npx tsc --noEmit` propre.
- [ ] **Step 6: Commit** « Éléments vivants : stockage et règles » (règles non publiées).

### Task 3: Attente et lancement des réactions (pur)

**Files:**
- Create: `kos/src/protocols/elementRunner.ts`
- Test: `kos/src/protocols/elementRunner.test.ts`
- Modify: `kos/package.json`

**Interfaces:**
- Consumes: tâche 1.
- Produces:

```ts
export type ReactResult = "ok" | "missing" | "off" | "full";
export interface RunnerDeps {
  now(): number; // heure serveur
  later(fn: () => void, ms: number): () => void; // renvoie « annuler »
  publish(id: string, p: Omit<PublicElement, "ts" | "reaction">, ts?: number): Promise<void>;
  reaction(id: string, r: Omit<Reaction, "ts"> | null): Promise<void>;
  unpublish(id: string): Promise<void>;
  act(a: TlAction): void;
  log(kind: "info" | "error", text: string): void;
  seed(): number;
}
export class ElementRunner {
  library: Record<string, LivingElement>;
  live: Record<string, PublicElement>; // rempli par watchLive
  constructor(deps: RunnerDeps);
  show(id: string): "ok" | "missing" | "full";
  hide(id: string): void;
  /** Republie la définition d'un élément déjà à l'écran (après une modification), en gardant graine et ts. */
  refresh(id: string): void;
  /** done se résout à la fin de cette réaction, ou tout de suite si elle est refusée, retirée ou coupée. fill remplit les textes. */
  react(id: string, state: string, fill: (text: string) => string): { result: ReactResult; done: Promise<void> };
  /** Remettre au repos : arrête la réaction, vide l'attente. */
  rest(id: string): void;
  /** « Tout couper » : rest() sur tous ceux qui réagissent, attendent ou « restent ». */
  restAll(): void;
}
```

- [ ] **Step 1: Tests** avec une fausse horloge (`later` rangé dans une liste, `advance(ms)`), un élément « p » (repos 2 s, réaction « r » 3 s avec un son à 1 s et un texte « Merci {pseudo} ») :
  - `react` publie `{ state: "r", seq: 1, texts: { i0: "Merci Bob" } }` ; `act` reçoit le son à 1 s, pas avant ; `done` se résout à 3 s ;
  - deux `react` à la suite : la deuxième est publiée à 3 s, pas avant ;
  - une en cours et 5 en attente : la suivante rend `"full"` et écrit une ligne contenant le nom de l'élément ;
  - élément inconnu ou état inconnu : `"missing"` ; pas à l'écran : `"off"` ; les deux écrivent une erreur ;
  - `hide` pendant une réaction et une attente : les deux `done` se résolvent, aucun `act` ensuite, rien n'est republié ;
  - `rest` : `reaction(id, null)` publié, attente vide, le son prévu n'est pas joué ;
  - `restAll` ne publie rien pour un élément déjà au repos ;
  - page rechargée pendant une réaction (`live.p.reaction` déjà là, finit dans 2 s) : la nouvelle réaction attend ces 2 s et prend le `seq` suivant ;
  - `show` d'un 7e élément : `"full"` ;
  - `refresh` garde la graine et `ts`, et ne publie rien si l'élément n'est pas à l'écran.
- [ ] **Step 2: Lancer.** Expected: FAIL, module introuvable.
- [ ] **Step 3: Implémenter.** Les actions d'une réaction viennent de `stateTimeline` (les fumigènes sont dessinés par l'overlay, donc pas envoyés à `act`). L'attente est vérifiée contre `reactionEnd(live)`.
- [ ] **Step 4: Relancer.** Expected: PASS, `npx tsc --noEmit` propre.
- [ ] **Step 5: Commit** « Éléments vivants : attente et lancement des réactions ».

### Task 4: Blocs de recette

**Files:**
- Modify: `kos/src/protocols/recipe.ts`, `kos/src/protocols/runner.ts`, `kos/src/protocols/recipeView.ts`
- Test: `kos/src/protocols/recipe.test.ts`, `kos/src/protocols/runner.test.ts`

**Interfaces:**
- Produces:
  - `Block` : `{ type: "element-react"; element: string; state: string; wait: boolean }` (« Faire réagir », départ : vides, `wait: false`) et `{ type: "element"; op: "show" | "hide"; element: string }` (« Élément », départ : `show`) ;
  - `Runtime.react(element: string, state: string, wait: boolean): Promise<void>` et `Runtime.element(op: "show" | "hide", element: string): Promise<void>` (les messages d'erreur viennent d'`ElementRunner`) ;
  - `blockSummary(b, sceneName, elementName?: (id: string, state?: string) => string | null)` ;
  - `RecipeContext.elements: () => Record<string, LivingElement>`.

- [ ] **Step 1: Tests** : `normalizeRecipe` garde les deux blocs, remet `op` inconnu à `show` et `wait` absent à `false` ; `blockSummary` donne « Faire réagir « Plante » → « pousse » », « Faire réagir (à choisir) », « Retirer « Plante » » ; `runRecipe` appelle `react("p", "r", true)` et continue ensuite ; un bloc sans élément ou sans état choisi est sauté ; le temps passé dans `react` avec `wait: true` ne compte pas dans les 2 minutes de `MAX_LOGIC_MS`, comme une scène.
- [ ] **Step 2: Lancer** les deux fichiers. Expected: FAIL.
- [ ] **Step 3: Implémenter**, avec les cartes dans `recipeView.ts` sur le modèle du bloc `mode` : liste des éléments, puis liste de **ses réactions** ; une valeur supprimée reste affichée « ⚠ introuvable » ; liste vide : « Aucun élément : crée-en un dans la carte « Éléments ». »
- [ ] **Step 4: Relancer.** Expected: PASS. `tsc` signale seulement le `Runtime` d'`engine.ts` et le contexte de la page : y mettre provisoirement `react: async () => {}`, `element: async () => {}`, `elements: () => ({})`, remplacés aux tâches 5 et 7.
- [ ] **Step 5: Commit** « Protocoles : blocs Faire réagir et Élément ».

### Task 5: Moteur, abonnements, raids et récompenses sans texte

**Files:**
- Create: `kos/src/protocols/eventTrigger.ts`
- Modify: `kos/src/protocols/model.ts` (`Trigger`), `kos/src/protocols/engine.ts`
- Test: `kos/src/protocols/eventTrigger.test.ts`, `kos/package.json`

**Interfaces:**
- Consumes: `ElementRunner`, `elementStore`, `GiftBombFilter` (`barre/model.ts`), `ChatEvent`.
- Produces:

```ts
// model.ts : Trigger
| ({ kind: "event" } & EventRule)
// eventTrigger.ts
export interface EventRule { sub: boolean; gift: boolean; raid: boolean }
export function normalizeEventRule(raw: unknown): EventRule; // absent = les trois cochés
export function eventMessage(r: EventRule, e: ChatEvent): string | null; // null = ne se lance pas
/** Récompense sans texte : invisible dans le chat, donc lancée par la demande en direct. */
export function isTextless(r: Redemption): boolean;
// engine.ts
readonly elements: ElementRunner;
handleEvent(e: ChatEvent): void;
captureRedemption: ((r: Redemption) => void) | null; // pour lier une récompense sans texte
```

`{message}` vaut : texte de l'abonné, nombre d'abonnements offerts, nombre de viewers du raid.

- [ ] **Step 1: Tests** : `eventMessage` pour chacun des trois cas coché puis décoché (`sub` avec texte vide → `""`, pas `null`) ; cadeau groupé de 50 puis 50 cadeaux simples passés dans `GiftBombFilter` → un seul déclenchement ; `normalizeEventRule({})` et `normalizeEventRule({ sub: false })` ; `isTextless` vrai pour `""` et `"  "`.
- [ ] **Step 2: Lancer.** Expected: FAIL.
- [ ] **Step 3: Implémenter `eventTrigger.ts`**, relancer. Expected: PASS.
- [ ] **Step 4: Brancher le moteur.**
  - `handleEvent` : filtre des cadeaux, puis `trigger(p, e.user, message)` pour chaque protocole actif de type `event`.
  - `handleRedemption` : si `isTextless(r)`, `captureRedemption` d'abord ; sinon lancer les protocoles de cette récompense qui ne sont pas un Tir (`!this.isTir(p)`), après `claim(r.id)` et seulement si `channel` est renseigné, **sans** passer de `redemption` (K-OS ne valide ni ne rembourse). Le chemin du Tir ne change pas.
  - `elements` : `now: serverNow`, `act` → `runPlainAction` (son avec `wait: false`), textes remplis par `fillText` avec les variables de la recette puis coupés à 500.
  - `react` avec `wait` : se termine aussi dès que la recette est coupée.
  - `stopAll` appelle `elements.restAll()`.
- [ ] **Step 5: Vérifier** `npx tsc --noEmit` et `npm test`. Expected: tout passe, tests du Tir et d'EventSub compris.
- [ ] **Step 6: Commit** « Protocoles : réactions, abonnements, raids et récompenses sans texte ».

### Task 6: Affichage sur l'overlay

**Files:**
- Create: `kos/src/relog/elementDisplay.ts`
- Modify: `kos/overlay.html` (`#element-layer` entre `#mode-layer` et `#stage-layer`, et dans la règle CSS des couches), `kos/src/pages/overlay.ts` (branche sans `plan`)

**Interfaces:**
- Consumes: `watchLive`, `elementClock`, `anchorOf`, `TimelineView`, `mediaUrl`, `grooveClock`, `serverNow`.
- Produces: `mountElementDisplay(root: HTMLElement, actorId: string, source?: typeof watchLive): void` (`source` sert à l'essai sans connexion).

- [ ] **Step 1: Implémenter.** Par élément : un bloc placé (`translate` puis `scale`, origine = `anchorOf`) et **deux** `TimelineView` (`plan: "all"`, non modifiable). Au changement d'état : charger dans la vue cachée, attendre `mediaUrl` de ses images puis `decode()` de ses `<img>`, 1 s au plus, et échanger les deux vues dans la même image. Même état et même `seq` : ne pas recharger. Les textes de la réaction remplacent ceux des calques `i{index}` avant le chargement. `realMs` continue depuis `ts` de l'élément, pour que le balancement ne saute pas ; `fx: true`. Élément retiré : tout est enlevé du DOM. La boucle d'images s'arrête quand il n'y a plus d'élément.
- [ ] **Step 2: Essayer** avec une page temporaire `kos/zz-elements.html` (non commitée, supprimée ensuite) et une fausse `source` : deux repos avec des images différentes, une réaction « revient » avec un texte, une « reste », deux éléments ensemble, une image dont l'adresse ne répond pas.
  Expected : à chaque changement, exactement une vue visible par élément (relevé image par image) ; retour au repos ; la place et la taille bougent tous les états ; l'image absente ne bloque rien ; aucune erreur dans la console.
- [ ] **Step 3: Vérifier** `npx tsc --noEmit` et `npx vite build`. Commit « Éléments vivants : affichage sur l'overlay ».

### Task 7: Carte « Éléments » et déclencheur

**Files:**
- Create: `kos/src/protocols/elementsView.ts`
- Modify: `kos/protocoles.html`, `kos/src/pages/protocoles.ts`

**Interfaces:**
- Consumes: tout ce qui précède, `openStudio`.
- Produces: `mountElements(box: HTMLElement, ctx: { elements(): Record<string, LivingElement>; live(): Record<string, PublicElement>; save(e: LivingElement): Promise<void>; remove(id: string): Promise<void>; create(name: string): Promise<void>; show(id: string): void; hide(id: string): void; rest(id: string): void; play(id: string, state: string): void; openState(id: string, state: string): void }): { refresh(): void }`.

- [ ] **Step 1: Prévenir l'autre session**, puis vérifier avec `git status` que les deux fichiers partagés ne sont pas en cours de modification.
- [ ] **Step 2: La carte** (sous « Mode ») : champ « Nom » et « Créer » ; par élément, la maquette de la description, plus renommer, dupliquer et supprimer un état, « Ensuite : revient / reste », X, Y, taille, les avertissements de `stateWarnings`, et « Remettre au repos ». Suppression en deux clics, comme les scènes. Le dernier repos ne peut pas être supprimé. Un nouvel état copie la timeline du premier repos. Les noms passent par `textContent`.
- [ ] **Step 3: Brancher.** `openState` ouvre `openStudio` avec la timeline de l'état ; `onSave` enregistre l'élément puis `engine.elements.refresh(id)`. `onTest` : sur une réaction d'un élément à l'écran, la joue avec la version **enregistrée** et renvoie « Réaction jouée (version enregistrée) » ; sinon renvoie « Mets l'élément à l'écran pour l'essayer ». Supprimer un élément le retire d'abord de l'écran.
- [ ] **Step 4: Déclencheur** « Abonnement, cadeau ou raid » avec trois cases ; texte dans la liste : « 🎉 abonnement, cadeau, raid » selon les cases. `connectChat` reçoit `onEvent: (e) => engine.handleEvent(e)`. « Lier la récompense » écoute aussi `captureRedemption`, et son texte dit que les récompenses sans texte marchent si Twitch est connecté et si elles ne sautent pas la file.
- [ ] **Step 5: Essayer la carte** sur une page temporaire sans connexion (faux `ctx`) : créer, ajouter un état, régler, supprimer, à 738 px et 1400 px de large. Expected : rien ne déborde, aucune erreur.
- [ ] **Step 6: Vérifier** `npx tsc --noEmit`, `npm test`, `npx vite build`. Commit « Protocoles : carte Éléments et déclencheur abonnement, cadeau, raid ».

### Task 8: Vérification d'ensemble

- [ ] **Step 1:** Tous les tests (`cd kos && npm test`, `cd firebase && npm test`), `tsc`, `vite build`. Expected: tout passe.
- [ ] **Step 2:** Une relecture par un relecteur neuf de toute la tranche ; corriger les points importants avec un test d'abord.
- [ ] **Step 3:** Mettre à jour la mémoire du projet, prévenir l'autre session que les fichiers partagés sont libres.
- [ ] **Step 4:** Demander à Kashiro l'accord pour publier **les règles d'abord**, puis le site, en nommant les commits des autres sessions.
- [ ] **Step 5:** Essai en vrai par Kashiro : un élément avec deux repos, une réaction sur une récompense sans texte, une sur une commande, avec le DJ set allumé.
