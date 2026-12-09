# Protocoles 2 — Tranche 4 (modes, vrai rythme, emote spammée) : plan de construction

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** une scène en boucle (« mode ») qui tourne à côté de la file, des
grooves calés sur le tempo réel de la musique (niveaux audio OBS), et un
déclencheur « Emote spammée » avec un bloc « Pluie d'emotes ».

**Architecture :** logique pure testée d'abord (`beats.ts`, `emoteSpam.ts`,
`rain.ts`), puis règles Firebase, puis les fichiers partagés (format, runner,
animateur OBS, moteur, overlay, interface). Le tempo voyage comme
`{ bpm, anchor }` (heure serveur d'un temps) ; l'overlay le transforme en
`(realMs, bpm)` pour le `beatPhase` existant, donc les calculs du Club ne
changent pas.

**Tech Stack :** Vite + TypeScript, Firebase RTDB, obs-websocket v5,
`node --test`.

**Spec :** `docs/superpowers/specs/2026-12-09-protocoles2-tranche4-modes-musique-design.md`

## Global Constraints

- Tests : `node --test` avec imports `.ts` ; chaque nouveau fichier de test
  est ajouté au script `test` de `kos/package.json`. Suite complète :
  `npm test` dans `kos/`.
- `erasableSyntaxOnly` : pas de propriétés de paramètre de constructeur, pas
  d'`enum`.
- Textes affichés en français simple ; K-OS garde son identité.
- OBS modifié seulement par les actions de Kashiro.
- Règles Firebase : ajoutées et testées (`firebase/`, `npm test`, Java),
  **redéployées seulement avec l'accord de Kashiro**.
- Ne pas toucher `kos/src/instances/*`, `kos/src/ui/shell.ts`,
  `kos/src/pages/cockpit.ts`, `.claude/`.
- **Porte :** les tâches 5 à 12 touchent des fichiers que la session
  « exclure un viewer » (Tir) modifie. Ne pas commencer la tâche 5 avant son
  message « fini, commité » ; à ce moment, relire ces fichiers (ils ont
  changé).
- Commits : `git add` fichier par fichier, message terminé par
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Pas de push sans
  l'accord de Kashiro.
- Valeurs de la spec : people 2–50 (défaut 5), seconds 3–60 (défaut 10),
  cooldown défaut 60 s pour ce déclencheur ; pluie count 1–150 (30),
  durationMs 1000–15000 (4000), size 0,5–3 (1) ; sensibilité 0–1 (0,5),
  minGapMs 150–600 (250) ; tempo détecté 70–180 BPM ; publication si |ΔBPM|
  > 1 ou décalage > 60 ms, au plus 1 fois/s ; silence 4 s = dernier tempo
  gardé ; tap ≥ 4 appuis, prioritaire 30 s ; boucle de 1 s minimum.

## Review Focus

1. **Décalage d'horloge** : `anchor` calculé avec `serverNow()` peut tomber
   quelques ms dans le futur → la règle `anchor <= now` refuse l'écriture.
   Attendu : l'anchor publié est toujours ≤ `serverNow() − 50` (tâche 1,
   test « anchor jamais dans le futur »).
2. **Emotes après un emoji** : les positions `start/end` de Twitch comptent en
   caractères Unicode ; `"😀 Kappa"` doit donner le nom `Kappa`, pas `appa`
   (tâche 2, test « positions Unicode »).
3. **Source musique silencieuse ou absente des niveaux** (coupée, mauvaise
   source) : pas de coups, le tempo reste celui de la scène, l'indicateur
   dit « Aucun son sur cette source » (tâche 1 : silence ; tâche 11 : texte).
4. **Scène du mode supprimée ou décochée « Boucle » pendant qu'il tourne** :
   le mode s'éteint proprement (sources OBS remises), journal « Mode arrêté :
   scène introuvable » (tâche 9).
5. **Action à la toute fin d'une boucle** (t = length) : jouée une seule fois
   par tour, jamais deux, jamais sautée (tâche 5, test `lapActions`).

---

### Task 1 : Coups et tempo (`beats.ts`)

**Files :**
- Create : `kos/src/protocols/beats.ts`, `kos/src/protocols/beats.test.ts`
- Modify : `kos/package.json` (script `test`)

**Interfaces :**
- Produces :
  - `export interface Tempo { bpm: number; anchor: number }` (anchor = ms, même horloge que les entrées)
  - `export function levelOf(inputLevelsMul: number[][]): number` — max des `c[0]` (magnitude×volume), 0 si vide/invalide.
  - `export interface DetectOpts { sensitivity: number; minGapMs: number }` ; `export const DEFAULT_DETECT: DetectOpts = { sensitivity: 0.5, minGapMs: 250 }`
  - `export class TempoTracker` : `constructor(opts?: DetectOpts)`, `setOpts(o: DetectOpts): void`, `push(level: number, at: number): { beat: boolean; tempo: Tempo | null }` (tempo = estimation courante, null tant que < 4 coups réguliers ; gardée après 4 s de silence), `tap(at: number): Tempo | null` (≥ 4 appuis → tempo prioritaire 30 s).
  - `export function shouldPublish(prev: Tempo | null, next: Tempo, now: number, lastPublishAt: number): boolean`
  - `export function safeAnchor(t: Tempo, serverNow: number): Tempo` — recule l'anchor d'un nombre entier de temps jusqu'à ≤ serverNow − 50.
  - `export function grooveClock(sceneStart: number, sceneBpm: number, tempo: Tempo | null | undefined, now: number): { realMs: number; bpm: number }` — sans tempo : `{ realMs: now − sceneStart, bpm: sceneBpm }` ; avec : `{ realMs: now − anchor, bpm: tempo.bpm }`.

- [ ] **Step 1 : tests** dans `beats.test.ts`. Aide de test : `pulses(bpm, ms, frame = 50)` = suite de `{ level, at }` toutes les 50 ms, niveau 0,8 sur la trame la plus proche de chaque temps, 0,05 ailleurs.
  - « 120 BPM → 120 ± 2 », idem 90 et 150 (après 8 s de trames).
  - « 240 coups/min ramené dans 70–180 » → 120 ± 2.
  - « silence → aucun coup, tempo null ».
  - « coups irréguliers (écarts aléatoires 200–900 ms, graine fixe) → tempo null ou instable » : deux estimations à 2 s d'écart diffèrent de plus de 5 BPM ou sont null.
  - « délai minimal : deux pics à 100 ms → un seul coup ».
  - « silence 4 s après 120 BPM → tempo gardé ».
  - « tap : 4 appuis à 500 ms → 120 ; prioritaire 30 s sur la détection à 90 ».
  - « shouldPublish » : ΔBPM 0,5 et décalage 20 ms → false ; ΔBPM 2 → true ; décalage 80 ms → true ; < 1000 ms depuis la dernière → false.
  - « anchor jamais dans le futur » : `safeAnchor({bpm:120, anchor: 10_030}, 10_000).anchor <= 9_950` et reste sur la grille de 500 ms.
  - « grooveClock » : avec tempo `{120, anchor: 1000}` à now 2000 → `{ realMs: 1000, bpm: 120 }` ; sans → depuis sceneStart.
  - « levelOf » : `[[0.2,0.5,0.6],[0.4,0.6,0.7]]` → 0,4 ; `[]` → 0.
- [ ] **Step 2 :** `npm test` → les nouveaux tests échouent (module absent).
- [ ] **Step 3 :** écrire `beats.ts`. Détection : coup quand le niveau dépasse la moyenne des ~1 s précédentes × `(1,3 + (1 − sensibilité) × 1,2)` et dépasse 0,02, et que `minGapMs` est passé. Tempo : écarts entre coups des 8 dernières secondes ramenés dans 70–180 (×2 / ÷2), histogramme par pas de 1 BPM, pic gagnant si ≥ 4 écarts y tombent ; anchor = dernier coup. Le reste est libre.
- [ ] **Step 4 :** `npm test` → tout passe.
- [ ] **Step 5 :** commit `Protocoles 2 : détection des coups et du tempo (beats.ts)`.

### Task 2 : Compteur d'emotes (`emoteSpam.ts`)

**Files :**
- Create : `kos/src/protocols/emoteSpam.ts`, `kos/src/protocols/emoteSpam.test.ts`
- Modify : `kos/package.json`

**Interfaces :**
- Produces :
  - `export interface SpamRule { emote: string; people: number; seconds: number }`
  - `export function normalizeSpamRule(raw: unknown): SpamRule` (bornes et défauts de la spec ; emote coupé à 40).
  - `export function emotesOf(text: string, emotes: { id: string; start: number; end: number }[] | undefined): { id: string; name: string }[]` — positions en caractères Unicode (`[...text]`), sans doublons d'id.
  - `export class EmoteSpamCounter` : `see(login: string, text: string, emotes: ChatMessage["emotes"], at: number): void` ; `check(rule: SpamRule, at: number): { id: string; name: string } | null` ; `reset(id: string): void` ; `idOf(name: string): string | null` (dernier id vu pour ce nom, casse respectée).

- [ ] **Step 1 : tests** :
  - « 5 personnes en 10 s → déclenché » (renvoie id et nom) ; « 4 → null ».
  - « 1 personne × 20 messages → null ».
  - « même emote 3 fois dans un message = 1 personne ».
  - « fenêtre dépassée : 5 personnes sur 12 s avec seconds 10 → null ».
  - « reset(id) : il faut 5 nouvelles personnes ».
  - « emote précise : rule.emote "kashirLove" ignore "Kappa" ; vide = n'importe laquelle ».
  - « positions Unicode : "😀 Kappa" avec {start:2,end:6} → nom Kappa ».
  - « idOf("Kappa") → dernier id vu ; inconnu → null ».
  - « normalizeSpamRule({people: 1, seconds: 999}) → {people: 2, seconds: 60} ».
- [ ] **Step 2 :** tests rouges.
- [ ] **Step 3 :** écrire `emoteSpam.ts` (garder seulement les vues des 60 dernières s).
- [ ] **Step 4 :** tests verts.
- [ ] **Step 5 :** commit `Protocoles 2 : compteur d'emotes spammées (emoteSpam.ts)`.

### Task 3 : Pluie d'emotes (logique + affichage overlay)

**Files :**
- Create : `kos/src/protocols/rain.ts`, `kos/src/protocols/rain.test.ts`, `kos/src/relog/rainDisplay.ts`
- Modify : `kos/package.json`

**Interfaces :**
- Produces :
  - `export interface RainFields { emote: string; count: number; durationMs: number; size: number }` ; `export const RAIN_DEFAULTS: RainFields = { emote: "", count: 30, durationMs: 4000, size: 1 }` ; `export function normalizeRain(raw: unknown): RainFields`.
  - `export interface RainState extends RainFields { seq: number; ts: number }` (dans `relog/rain/{membre}`, `emote` = id Twitch).
  - `export interface Drop { x: number; delay: number; fall: number; rot: number; spin: number; scale: number }` ; `export function rainDrops(seed: number, f: RainFields): Drop[]` (count gouttes, delay dans [0, durationMs − fall], x dans 0–1920).
  - `export function dropPose(d: Drop, t: number, size: number): { x: number; y: number; rot: number } | null` (null avant delay et après delay + fall ; y de −112×size à 1080 + 112×size).
  - `export function mountRainDisplay(root: HTMLElement, actorId: string): void` (rainDisplay.ts) — écoute `relog/rain/{actorId}`, une nouvelle `seq` remplace la pluie en cours, images `emoteUrl(id, 3)` de 112 px × size, rAF, rien après la fin. Ignore un état plus vieux que `durationMs + 2000` (rechargement de l'overlay).
- [ ] **Step 1 : tests** (`rain.test.ts`, pur) : « même graine → mêmes gouttes » ; « count gouttes » ; « toutes finissent avant durationMs » ; « dropPose null avant delay et après fin, y croissant pendant » ; « normalizeRain borne count 500 → 150, size 0,1 → 0,5 ».
- [ ] **Step 2 :** rouges. **Step 3 :** `rain.ts` puis `rainDisplay.ts` (style comme `stage.ts`, `pointer-events: none`). **Step 4 :** verts + `npx tsc --noEmit`.
- [ ] **Step 5 :** commit `Protocoles 2 : pluie d'emotes (rain.ts, affichage overlay)`.

### Task 4 : Règles Firebase (mode, pluie, tempo)

**Files :**
- Modify : `firebase/database.rules.json`, `firebase/rules.test.mjs`

Règles (écriture = même expression que `stage`, lecture `true`) :
- `relog/mode/$actor` : `hasChildren(['seq','on','ts'])` ; `seq` nombre ;
  `on` booléen ; `ts` nombre ≤ now ; `name` texte ≤ 60 ; `tl` `hasChildren()` ;
  `tempo` (voir ci-dessous) ; `$other: false`.
- `relog/rain/$actor` : `hasChildren(['seq','ts','emote','count','durationMs','size'])` ;
  `emote` texte 1–40 ; `count` 1–150 ; `durationMs` 1000–15000 ; `size`
  0,5–3 ; `ts` ≤ now ; `$other: false`.
- `tempo` (dans `mode` et ajouté à `stage`) : `hasChildren(['bpm','anchor'])`,
  `bpm` 40–240, `anchor` nombre ≤ now, `$other: false`.
- [ ] **Step 1 : tests** dans un nouveau `describe("mode, pluie et tempo")` : Reindal écrit son mode `{seq, on:true, ts, name, tl, tempo}` → OK ; `on: "oui"` → refusé ; Titou (non invité) → refusé ; anonyme lit → OK ; anchor futur (`TS + 60000`) → refusé ; stage `update({tempo})` → OK ; pluie valide → OK, count 200 → refusé, champ inconnu → refusé.
- [ ] **Step 2 :** `cd firebase && npm test` → nouveaux tests rouges (port libre : `RTDB_PORT` si 9000 est pris).
- [ ] **Step 3 :** règles. **Step 4 :** suite verte.
- [ ] **Step 5 :** commit `Protocoles 2 : règles Firebase du mode, de la pluie et du tempo (non publiées)`.

---

**PORTE : attendre le message « fini, commité » de la session Tir, puis
relire `recipe.ts`, `runner.ts`, `engine.ts`, `timeline.ts`, `model.ts`,
`recipeView.ts`, `studio.ts`, `protocoles.ts`, `protocoles.html`.**

### Task 5 : Format (scène, blocs, déclencheur, boucle)

**Files :**
- Modify : `kos/src/protocols/timeline.ts`, `kos/src/protocols/recipe.ts`, `kos/src/protocols/model.ts`
- Test : `timeline.test.ts`, `recipe.test.ts`

**Interfaces :**
- Consumes : `RainFields`, `normalizeRain` (T3) ; `SpamRule`, `normalizeSpamRule` (T2).
- Produces :
  - `Timeline.rhythm?: "bpm" | "music"` (normalisé ; absent = bpm, pas écrit quand bpm).
  - `TlAction` + `(Base & { type: "emote-rain" } & RainFields)`.
  - `Block` + `{ type: "mode"; op: "on" | "off"; scene: string }` et `({ type: "emote-rain" } & RainFields)` ; `BLOCK_LABELS` « Mode », « Pluie d'emotes » ; `newBlock`, `normalizeRecipe`, `blockSummary` (« Allumer le mode « X » » / « Éteindre le mode » / « Pluie d'emotes (30) »), `sceneIdsUsed` (inclut la scène d'un bloc mode on).
  - `TextVars.emote?: string` ; `fillText` remplit `{emote}`.
  - `Trigger` + `{ kind: "emote-spam" } & SpamRule`.
  - `export const MIN_LOOP_MS = 1000` ; `export function loopLength(tl: Timeline): number` = max(length, 1000) ; `export function lapActions(tl: Timeline, fromT: number, toT: number): TlAction[]` — actions avec `fromT < a.t <= toT` sur un tour, et `a.t === 0` inclus quand `fromT < 0` (début de tour).
- [ ] **Step 1 : tests** : normalisation de `rhythm` ("music" gardé, "x" → absent) ; action et bloc `emote-rain` bornés ; bloc mode sans scène → `op: "off"` gardé, scène vide ; `fillText("{emote} !", {emote:"Kappa", ...})` ; `lapActions` : action à t = length jouée une fois (`lapActions(tl, length − 10, length)` la contient, `lapActions(tl, -1, 10)` du tour suivant non) ; `loopLength` d'une timeline de 300 ms → 1000.
- [ ] **Step 2–4 :** rouge → code → vert (suite complète + `npx tsc --noEmit`).
- [ ] **Step 5 :** commit `Protocoles 2 : format des modes, du rythme musique, de la pluie et du déclencheur emote`.

### Task 6 : Runner (blocs Mode et Pluie)

**Files :** Modify `kos/src/protocols/runner.ts` ; Test `runner.test.ts`

**Interfaces :**
- Produces : `Runtime.mode(op: "on" | "off", sceneId: string): Promise<"ok" | "missing" | "not-loop">` ; `Runtime.rain(f: RainFields): Promise<void>` ; `ActionBlock` inchangé.
- [ ] **Step 1 : tests** : bloc mode on → `rt.mode("on", id)` appelé, la recette continue sans attendre ; résultat "missing" → `log("error", "Mode : scène introuvable.")` ; "not-loop" → `log("error", "Mode : la scène « … » n'est pas en boucle.")` (nom via la scène si dispo, sinon l'id) ; bloc pluie → `rt.rain` avec les champs.
- [ ] **Step 2–4 :** rouge → code → vert. **Step 5 :** commit `Protocoles 2 : blocs Mode et Pluie d'emotes dans le runner`.

### Task 7 : Deux animateurs OBS qui se partagent les sources

**Files :** Modify `kos/src/protocols/obsMotion.ts` ; Test `obsMotion.test.ts`

**Interfaces :**
- Produces : `AnimatorDeps.skip?: (key: string) => boolean` (frame n'écrit pas ces clés) ; `AnimatorDeps.original?: (key: string) => ObsXform | undefined` (consulté avant `GetSceneItemTransform` quand rien n'est en attente) ; méthodes `holds(key: string): boolean` (vrai entre `start` et la fin du `restore` pour les clés visées) et `originalOf(key: string): ObsXform | undefined` (original en attente).
- [ ] **Step 1 : tests** (faux OBS existant) :
  - « skip : la clé tenue par la file n'est pas écrite par le mode ».
  - « relâchée après la remise de la file : le mode réécrit sa pose à l'image suivante ».
  - « original emprunté : le mode démarre pendant que la file a déplacé la source → l'original sauvegardé est celui d'avant la file » (aucun `GetSceneItemTransform` ne lit la pose déplacée).
  - « arrêt du mode (`restore(true)`) → original remis ».
- [ ] **Step 2–4 :** rouge → code → vert (les 12 tests existants restent verts).
- [ ] **Step 5 :** commit `Protocoles 2 : animateurs OBS de la file et du mode qui se partagent les sources`.

### Task 8 : Niveaux audio d'OBS

**Files :** Modify `kos/src/obs/obsClient.ts` ; Create `kos/src/obs/obsClient.test.ts` ; Modify `kos/package.json`

**Interfaces :**
- Produces : `export const EV_INPUT_VOLUME_METERS = 1 << 16` ; `export function identifyPayload(events: number): { rpcVersion: 1; eventSubscriptions: number }` ; `ObsClient` : champ `events = 0` (à régler avant `connect`) et `onEvent?: (type: string, data: any) => void` (messages `op === 5`).
- [ ] **Step 1 : test** : `identifyPayload(EV_INPUT_VOLUME_METERS).eventSubscriptions === 65536` ; `identifyPayload(0)` → 0. (Le fichier doit rester importable sous node : aucune référence à `window` au niveau du module.)
- [ ] **Step 2–4 :** rouge → code (Identify utilise `identifyPayload(this.events)`, op 5 → `onEvent`) → vert.
- [ ] **Step 5 :** commit `OBS : abonnement aux niveaux audio (seulement si demandé)`.

### Task 9 : Moteur (mode, tempo, emote, pluie)

**Files :** Modify `kos/src/protocols/engine.ts`

**Interfaces :**
- Consumes : T1 (`Tempo`, `safeAnchor`, `shouldPublish`, `grooveClock`), T2 (`EmoteSpamCounter`, `normalizeSpamRule`), T3 (`RainFields`), T5 (`loopLength`, `lapActions`, `rhythm`), T6 (`Runtime.mode/rain`), T7 (`skip`, `original`, `holds`, `originalOf`).
- Produces (utilisés par T10–T11) :
  - `startMode(sceneId: string): "ok" | "missing" | "not-loop"` ; `stopMode(): void` ; `get modeScene(): string | null` ; `onMode?: (sceneId: string | null) => void`.
  - `setTempo(t: Tempo | null): void` (garde la valeur, publie selon `shouldPublish`, sur `relog/mode` si le mode est en "music", sur `relog/stage` si la scène de la file l'est) ; `get tempo(): Tempo | null`.
  - `rain(f: RainFields, emoteId?: string): Promise<void>` (écrit `relog/rain`).

Comportement (de la spec) :
- Constructeur : `set(relog/mode/{actor}, { seq, on: false, ts })` ; second `ObsAnimator` clé `kos-obs-restore-{actor}-mode`, `skip: (k) => this.animator.holds(k)`, `original: (k) => this.animator.originalOf(k)` ; l'animateur de la file reçoit `original: (k) => this.modeAnimator.originalOf(k)`.
- `startMode` : éteint le mode en cours ; publie `{ seq, on: true, ts, name, tl: publicTimeline(...), tempo? }` ; horloge `t = (serverNow() − ts) % loopLength(tl)`, `realMs`/bpm via `grooveClock` ; boucle d'actions (≈ 50 ms) qui joue `lapActions` du tour courant sans les `speak` (journal « La parole est ignorée dans un mode » une fois) ; les `smoke` restent dessinés par l'overlay. Le mode ne touche ni `runToken` ni la file.
- Sources : `modeAnimator.start(tl, clock)` une fois ; il rejoue grâce à l'horloge en boucle.
- `stopMode` : arrête la boucle, `modeAnimator.restore(true)`, publie `on: false`.
- `stopAll` appelle aussi `stopMode`. Bibliothèque mise à jour (setter ou méthode appelée par la page) : scène du mode absente ou `loop` faux → `stopMode()` + journal « Mode arrêté : scène introuvable ».
- `restorePendingObs` restaure aussi le mode.
- `handleChat` : `counter.see(...)` pour chaque message ; pour chaque protocole `emote-spam` actif, `check(rule)` → `trigger(p, m.user, name, …)` avec `emote: name` et l'id pour la pluie, puis `reset(id)`. `Job` gagne `emote?: { id: string; name: string }`.
- Runtime : `mode` → `startMode/stopMode` ; `rain(f)` → id = `f.emote` résolu par `counter.idOf(f.emote)` si non vide, sinon `job.emote?.id` ; aucun id → journal « Pluie d'emotes : emote inconnue, rien ne tombe. ». Action de timeline `emote-rain` → même chemin.
- `playTimeline` : si `tl.rhythm === "music"` et tempo connu, l'écrit dans `stage.tempo` au départ ; l'horloge de l'animateur utilise `grooveClock`.

- [ ] **Step 1 :** écrire le code (pas de test node : le moteur importe Firebase ; la logique est dans T1/T2/T5/T7).
- [ ] **Step 2 :** `npm test` (suite verte) + `npx tsc --noEmit` + `npm run build`.
- [ ] **Step 3 :** commit `Protocoles 2 : moteur — mode en boucle, tempo publié, emote spammée, pluie`.

### Task 10 : Overlay (mode sous la file, tempo, pluie)

**Files :** Create `kos/src/relog/modeDisplay.ts` ; Modify `kos/src/relog/stage.ts`, `kos/src/protocols/timelineView.ts`, `kos/src/pages/overlay.ts`, `kos/overlay.html`

**Interfaces :**
- Consumes : `grooveClock`, `Tempo` (T1) ; `loopLength` (T5) ; `mountRainDisplay` (T3).
- Produces : `LiveState.bpm?: number` (remplace `tl.bpm` dans `render`) ; `export function mountModeDisplay(root: HTMLElement, actorId: string, opts: { plan?: StagePlan }): void`.
- [ ] **Step 1 :** `timelineView.render` utilise `live.bpm ?? tl.bpm ?? DEFAULT_BPM`.
- [ ] **Step 2 :** `stage.ts` : `StageState.tempo?: Tempo` ; `realMs`/`bpm` via `grooveClock(ts, tl.bpm, tempo, serverNow())`.
- [ ] **Step 3 :** `modeDisplay.ts` : lit `relog/mode/{actor}`, `on` vrai → `TimelineView` (même plan) avec `t = (serverNow() − ts) % loopLength`, grooves via `grooveClock`, `fx` seulement sur l'écran ; `on` faux → vide. Fumigènes rejoués à chaque tour (le `lastT` repasse sous t).
- [ ] **Step 4 :** `overlay.html` : une couche `#mode-layer` **sous** `#stage-layer` ; une couche `#rain-layer` au-dessus. `overlay.ts` : `mountModeDisplay` pour l'écran et pour `?plan=…` ; `mountRainDisplay` seulement pour l'écran.
- [ ] **Step 5 :** `npm test` + `npx tsc --noEmit` + build ; commit `Protocoles 2 : overlay — mode sous la file, tempo de la musique, pluie d'emotes`.

### Task 11 : Interface (studio, recette, déclencheur, cartes Mode et Musique)

**Files :** Modify `kos/src/protocols/studio.ts`, `kos/src/protocols/recipeView.ts`, `kos/src/pages/protocoles.ts`, `kos/protocoles.html`

- [ ] **Step 1 : studio** : case « Boucle (mode) » près du nom (écrit `scene.loop`) ; choix « Rythme : tempo fixe / musique » près du BPM ; avec Boucle cochée et une action `speak` : « La parole est ignorée dans un mode. » ; bouton `+ Pluie` (action `emote-rain` à la tête de lecture, champs emote / quantité / durée / taille ; repère visuel dans l'aperçu seulement).
- [ ] **Step 2 : recette** : formulaires des blocs Mode (Allumer / Éteindre, liste des scènes **en boucle**) et Pluie d'emotes (emote vide = « celle du déclencheur »).
- [ ] **Step 3 : déclencheur** : option « Emote spammée » dans `#e-trigger` : champs emote (vide = n'importe laquelle), personnes, secondes ; au choix de ce déclencheur, le délai passe à 60 s s'il était à 0.
- [ ] **Step 4 : carte Mode** : liste des scènes en boucle, Allumer / Éteindre, mode en cours (via `engine.onMode`).
- [ ] **Step 5 : carte Musique** : liste des entrées audio OBS (`GetInputList`, entrées avec audio), sensibilité, délai minimal (enregistrés dans `settings.music`), barre de volume, voyant de coup, BPM trouvé, bouton « Taper le rythme », texte « Si ta voix fait clignoter le voyant, capture seulement l'appli musique dans une source à part. » ; « Aucun son sur cette source » après 3 s sans niveau. Câblage : `obs.events = EV_INPUT_VOLUME_METERS` avant `connect` ; `obs.onEvent` → `levelOf` → `TempoTracker.push` → `engine.setTempo`.
- [ ] **Step 6 :** `npm test`, `npx tsc --noEmit`, build ; commit `Protocoles 2 : studio et page — boucle, rythme musique, pluie, emote spammée, cartes Mode et Musique`.

### Task 12 : Vérification, règles, rapport

- [ ] **Step 1 :** émulateur (comme la tranche 2 : Firebase sur un port libre, vite à part) : créer une scène Club en boucle avec rythme musique, l'allumer depuis la carte Mode, lancer un protocole de la file pendant ce temps → les deux s'affichent (`overlay.html` et `?plan=fond`) ; tempo simulé via `engine.setTempo` → foule recalée ; protocole « Emote spammée » simulé avec 5 messages `handleChat` → pluie visible ; Tout couper → mode éteint.
- [ ] **Step 2 :** relecture finale indépendante, corrections (chacune avec un test rouge → vert).
- [ ] **Step 3 :** demander à Kashiro l'accord pour **redéployer les règles** (`npx firebase deploy --only database --project relog-system` depuis `firebase/`) et **pousser** (`git push origin master:main`, en nommant les commits des autres sessions) ; après : run GitHub Actions réussi, `protocoles.html` et `overlay.html` en 200, lecture anonyme de `relog/mode/{membre}` permise.
- [ ] **Step 4 :** rapport court en français : fait, testé, pas testé (vrai OBS, vraie musique), choix faits, points laissés.
