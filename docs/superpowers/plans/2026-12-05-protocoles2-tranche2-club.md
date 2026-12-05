# Protocoles 2 — Tranche 2 « Club » : plan de construction

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Kashiro construit seul·e un DJ set dans le studio : caméra sur la
scène « K-OS Club », vtuber (source OBS) animé, foule de cookies qui danse au
tempo, lumières de boîte de nuit, avec OBS remis en place à la fin.

**Architecture:** Logique pure et testée dans de nouveaux fichiers
(`motions.ts`, `crowd.ts`, `camera.ts`, `obsMotion.ts`, `obs/club.ts`) ; le
rendu reste dans `timelineView.ts` (même code pour le studio et les trois
overlays) ; le moteur pilote OBS à 30 im/s via un `ObsAnimator` injectable.
Pas de nouveau chemin Firebase.

**Tech Stack:** Vite + TypeScript, Firebase RTDB, obs-websocket v5, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-05-protocoles2-tranche2-club-design.md`
(spec mère : `docs/superpowers/specs/2026-12-05-protocoles-automatisation-design.md`).

## Global Constraints

- Pas de nouvelle bibliothèque. Pas de nouveau chemin Firebase → règles inchangées.
- Fichiers chargés par `node --test` : imports avec l'extension `.ts`.
- Chaque nouveau fichier de test est ajouté au script `test` de `kos/package.json`.
- Une ancienne scène (sans les nouveaux champs) se lit et se joue exactement comme avant.
- OBS : rien n'est créé ou modifié sans clic de Kashiro ou sans une scène qui le demande.
- L'overlay sans paramètre = plan `ecran` = comportement actuel inchangé.
- Interface en français simple (vouvoiement interdit, phrases courtes), identité K-OS.
- Ne pas toucher `kos/src/ui/shell.ts` ni `kos/src/pages/cockpit.ts` (autre session).
- Commits : `git add` fichier par fichier, message en français, fin
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` ; jamais
  `reports/`, `research_notes/`, ni les fichiers modifiés par d'autres
  sessions (`firebase/*`, `kos/src/access.ts`, `kos/src/toolsLive.ts`…).
- Coordonnées studio : écran 1920 × 1080, x/y = centre de l'élément.

## Review Focus

1. **Deux scènes à la suite sur la même source OBS** : la seconde ne doit pas
   garder comme « place d'origine » la pose animée laissée par la première
   (sinon la source ne revient jamais). → test Task 5.
2. **OBS déconnecté en pleine scène, ou page fermée** : à la reconnexion / au
   prochain démarrage, la source revient à sa place. → tests Task 5.
3. **Source avec cadre de délimitation** (`boundsType` ≠ `OBS_BOUNDS_NONE`) :
   on anime le cadre, pas l'échelle ; tout est remis. → test Task 4.
4. **Overlay `?plan=` mal reconnu par l'installeur** : il ne doit jamais être
   pris pour la source Re:log. → test Task 6.
5. **Caméra réduite à presque rien ou taille 0** (glisser trop loin) : pas de
   division par zéro ni d'échelle infinie envoyée à OBS. → test Task 4.

---

### Task 1 : Format des données (timeline)

**Files:**
- Modify: `kos/src/protocols/timeline.ts`
- Test: `kos/src/protocols/timeline.test.ts`

**Interfaces:**
- Produces (dans `timeline.ts`) :
  ```ts
  export type StagePlan = "fond" | "devant" | "ecran";
  export type GrooveKind = "jump" | "sway" | "pulse" | "float";
  export interface Groove { kind: GrooveKind; amount: number; mult: 0.5 | 1 | 2 }
  export type LightType = "beam" | "spot" | "wash" | "dark" | "flash";
  export interface CrowdFields { avatars: string[]; count: number; rows: 1 | 2 | 3; spread: number; seed: number; mirror: boolean }
  export interface LightFields { type: LightType; color: string; intensity: number; spread: number; length: number }
  // Layer : kind élargi à "avatar" | "text" | "image" | "obs" | "camera" | "crowd" | "light"
  //   + plan?: StagePlan; groove?: Groove;
  //   + obs?: { scene: string; source: string; keep: boolean };
  //   + camera?: { source: string };          // défaut "K-OS Club"
  //   + crowd?: CrowdFields; light?: LightFields;
  // Timeline : + bpm?: number
  export const DEFAULT_BPM = 120;
  export const CLUB_SCENE = "K-OS Club";
  export const layerPlan = (l: Layer): StagePlan => …;      // l.plan ?? "ecran"
  export function publicTimeline(tl: Timeline): Timeline;   // sans calques obs/camera
  ```
- Retirer `Effect` et `Layer.effects` (jamais dessinés) ; mettre à jour les
  créations de calques dans `studio.ts` (`effects: []` supprimés) et
  `stepsToTimeline`.

- [ ] **Step 1 : tests qui échouent** dans `timeline.test.ts` :
  - `"ancienne timeline : rien ne change"` — une timeline avec un calque
    avatar sans `plan/groove` : `normalizeTimeline` donne `plan` absent,
    `layerPlan(l) === "ecran"`, `tl.bpm === undefined`, et les clés sont
    identiques à l'entrée.
  - `"nouveaux calques normalisés"` — entrée brute avec : un `crowd`
    (`count: 99, rows: 7, avatars: "x"`), un `light` (`type: "laser",
    intensity: 5, color: "rouge"`), un `obs` sans `keep`, une `camera` sans
    source, `groove: { kind: "jump", amount: 9, mult: 3 }`, `bpm: 999`,
    `plan: "devant"`. Attendu : `count 40`, `rows 3`, `avatars []`,
    `light.type "beam"`, `intensity 1`, `color "#ffffff"`, `keep false`,
    `camera.source "K-OS Club"`, `groove.amount 2`, `groove.mult 1`,
    `bpm 200`, `plan "devant"` ; un `plan: "nimporte"` devient absent.
  - `"publicTimeline retire obs et camera"` — 4 calques (avatar, obs, camera,
    light) → 2 calques restants (avatar, light), l'entrée n'est pas modifiée.
  Bornes : `count` 1–40, `rows` 1–3, `spread` 0–1 (défaut 0.5), `seed`
  entier (défaut 1), `intensity` 0–1 (défaut 0.8), `light.spread` 5–90
  (degrés d'ouverture, défaut 25), `length` 100–2500 (défaut 1100),
  `groove.amount` 0–2 (défaut 1), `bpm` 60–200, couleurs `#rrggbb`.
- [ ] **Step 2 :** `cd kos; npm test` → Expected : les 3 nouveaux tests FAIL.
- [ ] **Step 3 :** implémenter dans `timeline.ts` (types, `normalizeTimeline`,
  `layerPlan`, `publicTimeline`) ; retirer `Effect`.
- [ ] **Step 4 :** `npm test` et `npx tsc --noEmit -p .` → Expected : tout passe, 0 erreur.
- [ ] **Step 5 :** commit `timeline.ts`, `timeline.test.ts`, `studio.ts`
  (« Protocoles 2 : format des calques Club (plan, foule, lumière, OBS, caméra, groove) »).

### Task 2 : Mouvements (ponctuels et en boucle)

**Files:**
- Create: `kos/src/protocols/motions.ts`
- Test: `kos/src/protocols/motions.test.ts` (+ script `test` de `package.json`)

**Interfaces:**
- Consumes : `Pose`, `Key`, `Layer`, `Groove`, `sample` de `timeline.ts`.
- Produces :
  ```ts
  export type MotionKind = "enter-left" | "enter-right" | "enter-top" | "enter-bottom" | "enter-zoom"
    | "exit-left" | "exit-right" | "exit-top" | "exit-bottom" | "exit-zoom"
    | "jump" | "bounce" | "shake" | "spin" | "pulse";
  export const MOTION_LABELS: Record<MotionKind, string>;      // « Entrer par la gauche »…
  export interface MotionOpts { dur: number; amount: number; repeat: number }
  export function motionKeys(kind: MotionKind, base: Pose, t: number, o: MotionOpts, size: { w: number; h: number }): Key[];
  export function insertKeys(layer: Layer, keys: Key[]): void;  // remplace les clés de l'intervalle [premier.t, dernier.t]
  export const GROOVE_LABELS: Record<GrooveKind, string>;      // Sauter, Balancer, Battre, Flotter
  export function beatPhase(realMs: number, bpm: number, mult: number): number;   // battements écoulés
  export function grooveOffset(g: Groove, beats: number, member?: { phase: number; amp: number }): { dx: number; dy: number; dscale: number; drot: number };
  export function layerPose(l: Layer, t: number, realMs: number, bpm: number): Pose | null;   // sample + groove
  ```
- Valeurs fixées : `dur` borné 100–10000 ms, `repeat` 1–20, `amount` 0–2.
  Saut : hauteur `120 * amount` px. Groove : `jump` hauteur `40 * amount`,
  `sway` rotation `±8 * amount`° et `dx ±20 * amount` sur 2 battements,
  `pulse` `dscale = 0.12 * amount` au battement puis décroît, `float` `dy`
  sinus d'amplitude `15 * amount` sur 4 battements. `member` décale la phase
  (`phase` en battements) et multiplie l'amplitude (`amp`).

- [ ] **Step 1 : tests qui échouent** (`motions.test.ts`) :
  - `"entrer par la gauche : part hors écran, finit sur la pose"` — base
    `{x:960,y:540,scale:1,rot:0,opacity:1}`, `size {w:400,h:400}`, t=1000,
    dur 800 : première clé `t===1000` et `x + 200 < 0` ; dernière clé
    `t===1800` et pose égale à la base.
  - `"sortir par le haut : finit hors écran"` — dernière clé `y + 200 < 0`, première = base.
  - `"sauter ×3 : reste dans l'intervalle et retombe"` — `repeat 3, dur 500,
    amount 1` : toutes les clés dans `[t, t+1500]`, dernière = base,
    `min(y) === 540 - 120`.
  - `"tourner ×2 : +720°"` — dernière clé `rot === 720`.
  - `"battre : taille max 1.25 avec force 1"`.
  - `"insertKeys remplace l'intervalle"` — calque avec clés à 0, 1200, 3000 ;
    insérer des clés de 1000 à 2000 → la clé 1200 disparaît, 0 et 3000 restent, tri par t.
  - `"groove sauter : au sol sur le battement, en l'air entre deux"` —
    `grooveOffset({kind:"jump",amount:1,mult:1}, 2).dy === 0`, `…, 2.5).dy === -40`, `dy <= 0` pour 20 valeurs.
  - `"beatPhase"` — `beatPhase(1000, 120, 1) === 2`, `beatPhase(1000, 120, 0.5) === 1`.
  - `"layerPose sans groove = sample"` et `"layerPose avec groove décale y"`.
- [ ] **Step 2 :** `npm test` → Expected : FAIL (module absent).
- [ ] **Step 3 :** implémenter `motions.ts`. Courbes au choix tant que les tests passent et que ça « a l'air de danser » (vérifié à l'œil en Task 8).
- [ ] **Step 4 :** `npm test` → Expected : PASS.
- [ ] **Step 5 :** commit `motions.ts`, `motions.test.ts`, `package.json`.

### Task 3 : Foule

**Files:**
- Create: `kos/src/protocols/crowd.ts`
- Test: `kos/src/protocols/crowd.test.ts` (+ `package.json`)

**Interfaces:**
- Produces :
  ```ts
  export interface CrowdMember { x: number; y: number; scale: number; avatar: string; flip: boolean; phase: number; amp: number; row: number; shade: number }
  export function crowdLayout(c: CrowdFields, width: number): CrowdMember[];   // coordonnées relatives au centre du calque
  export const crowdHeight = (width: number) => width * 0.45;
  ```
  Rangée 0 = devant. Rangées de derrière : `scale` plus petit, `y` plus haut,
  `shade` plus grand (0 = normal, ≤ 0.5 = assombri). Résultat trié de
  l'arrière vers l'avant (ordre de dessin). Tirage pseudo-aléatoire
  déterministe depuis `seed` (petit générateur type mulberry32, pas
  `Math.random`).

- [ ] **Step 1 : tests qui échouent** :
  - `"nombre de membres = count borné"` (count 12 → 12 ; count 0 → 1).
  - `"même graine = même foule, autre graine = autre foule"`.
  - `"rangée de devant plus grande que celle de derrière"` (rows 3 : moyenne des `scale` rangée 0 > rangée 2).
  - `"tout le monde dans la largeur"` (`|x| <= width/2`).
  - `"avatars pris dans la liste, cookie-sub si liste vide"`.
  - `"trié de l'arrière vers l'avant"` (`row` décroissant).
- [ ] **Step 2 :** `npm test` → FAIL.
- [ ] **Step 3 :** implémenter `crowd.ts`.
- [ ] **Step 4 :** `npm test` → PASS.
- [ ] **Step 5 :** commit.

### Task 4 : Calculs caméra et OBS

**Files:**
- Create: `kos/src/protocols/camera.ts`
- Test: `kos/src/protocols/camera.test.ts` (+ `package.json`)

**Interfaces:**
- Produces :
  ```ts
  export interface ObsXform { positionX: number; positionY: number; scaleX: number; scaleY: number; rotation: number;
    alignment: number; boundsType: string; boundsWidth: number; boundsHeight: number; boundsAlignment: number;
    cropLeft: number; cropRight: number; cropTop: number; cropBottom: number; sourceWidth: number; sourceHeight: number }
  export interface Canvas { cw: number; ch: number }
  export const MIN_CAMERA = 0.05;
  export function cameraToClubPose(cam: Pose): Pose;              // inverse, en coordonnées studio
  export function toObsTransform(p: Pose, studioWidth: number, orig: ObsXform, c: Canvas): Partial<ObsXform>;
  export function studioWidthOf(orig: ObsXform, c: Canvas): number;
  export function poseOfObs(orig: ObsXform, c: Canvas): Pose;     // centre réel, toute alignement
  ```
  `cameraToClubPose` : échelle `k = 1 / max(MIN_CAMERA, cam.scale)`, rotation
  `-cam.rot`, position `P = (960,540) − R(−rot)·k·((cam.x,cam.y) − (960,540))`.
  `toObsTransform` : alignement centre (`0`) ; position × `cw/1920`, `ch/1080` ;
  sans cadre : `scaleX = studioWidth·p.scale·(cw/1920) / sourceWidth`,
  `scaleY = scaleX · orig.scaleY/orig.scaleX` ; avec cadre (`boundsType !==
  "OBS_BOUNDS_NONE"`) : `boundsWidth = studioWidth·p.scale·cw/1920`,
  `boundsHeight = boundsWidth · orig.boundsHeight/orig.boundsWidth`, échelle
  non envoyée ; `rotation = p.rot`. Aucune valeur non finie renvoyée.
  Alignement OBS : bits gauche 1, droite 2, haut 4, bas 8 ; 0 = centre.

- [ ] **Step 1 : tests qui échouent** :
  - `"caméra plein écran = club à sa place"` → `{960,540,1,0}`.
  - `"gros plan en haut à gauche"` — cam `{x:480,y:270,scale:0.5,rot:0}` → club `{x:1920,y:1080,scale:2,rot:0}`.
  - `"caméra tournée de 90°"` — cam `{x:960,y:270,scale:1,rot:90}` : le point (960,270) du club arrive au centre (vérifier en appliquant la transform obtenue).
  - `"caméra taille 0 : bornée"` — cam scale 0 → club scale `20`, valeurs finies.
  - `"toObsTransform sans cadre"` — source 1000×500, orig scale 1/1, canevas 1920×1080, studioWidth 500, pose scale 2 → `scaleX 1, scaleY 1`, `alignment 0`, position = pose.
  - `"toObsTransform canevas 2560×1440"` — position × 4/3.
  - `"toObsTransform avec cadre"` — orig bounds 800×400 → `boundsWidth = 500·2·1 = 1000`, `boundsHeight 500`, pas de `scaleX`.
  - `"poseOfObs alignement haut-gauche"` — orig `positionX 100, positionY 50, alignment 5, sourceWidth 400, sourceHeight 200, scale 1, rotation 0` → centre `{x:300,y:150}`.
- [ ] **Step 2 :** `npm test` → FAIL.
- [ ] **Step 3 :** implémenter `camera.ts`.
- [ ] **Step 4 :** `npm test` → PASS.
- [ ] **Step 5 :** commit.

### Task 5 : Animateur OBS (30 im/s, garde et remise en place)

**Files:**
- Create: `kos/src/protocols/obsMotion.ts`, `kos/src/protocols/ticker.ts`
- Test: `kos/src/protocols/obsMotion.test.ts` (+ `package.json`)

**Interfaces:**
- Consumes : `layerPose` (Task 2), `cameraToClubPose`, `toObsTransform`, `ObsXform`, `Canvas` (Task 4), `Timeline`, `Layer`, `CLUB_SCENE`, `DEFAULT_BPM` (Task 1).
- Produces :
  ```ts
  export interface ObsPort { request<T = any>(type: string, data?: Record<string, unknown>): Promise<T> }
  export interface MotionClock { t(): number; realMs(): number; now(): number }
  export type Ticker = (fn: () => void, ms: number) => () => void;     // renvoie « arrêter »
  export class ObsAnimator {
    constructor(deps: { obs: () => ObsPort | null; store: Pick<Storage, "getItem" | "setItem" | "removeItem">; key: string;
      log: (kind: "info" | "error", text: string) => void; ticker?: Ticker; onSlow?: (fps: number) => void });
    start(tl: Timeline, clock: MotionClock): Promise<void>;
    frame(): Promise<void>;        // une image : un SetSceneItemTransform par cible
    restore(): Promise<void>;      // remet les cibles non « keep », vide le stockage
    restorePending(): Promise<void>; // remet ce qui est dans le stockage (démarrage, reconnexion)
    stop(): void;                  // arrête la cadence sans rien remettre
  }
  // ticker.ts (navigateur seulement, non testé par node) :
  export function workerTicker(): Ticker;   // setInterval dans un Web Worker (Blob URL), repli setInterval
  ```
- Comportement :
  - `start` : cible = calques `obs` (scène = `obs.scene`, ou scène programme
    si vide) et `camera` (scène = `GetCurrentProgramScene` au départ,
    source = `camera.source`). `GetSceneItemId` puis `GetSceneItemTransform`
    → garde l'original **seulement si cet élément n'a pas déjà un original en
    attente** (clé `scene|itemId`) ; les originaux en attente d'éléments qui
    ne sont plus ciblés sont remis. Stockage : JSON sous `key` à chaque
    changement. `GetVideoSettings` → canevas.
  - OBS absent : une ligne « OBS non connecté : sources OBS ignorées. » ;
    source introuvable : « Source OBS « X » introuvable dans « Y » : ignorée. ».
  - `frame` : pose = `layerPose` (obs) ou `cameraToClubPose(layerPose(cam))`
    (caméra, sans groove) ; envoie `SetSceneItemTransform` avec
    `toObsTransform`. Erreur d'envoi : ignorée (pas de boucle de logs).
  - Cadence : `ticker(frame, 33)` ; mesure : si moins de 20 images en 1 s
    pendant 2 s de suite → `onSlow(fps)` (une fois par scène).
  - `restore` : `SetSceneItemTransform` avec la transform d'origine complète
    (y compris alignement, cadre, rognage) pour chaque cible non `keep` ;
    échec (OBS parti) → reste dans le stockage pour `restorePending`.

- [ ] **Step 1 : tests qui échouent** (faux OBS qui enregistre les requêtes, horloge manuelle, `ticker` manuel, stockage en mémoire) :
  - `"anime puis remet la source à sa place"` — timeline avec un calque obs
    (2 clés), `start`, `frame` ×2, `restore` : dernier `SetSceneItemTransform`
    = transform d'origine ; stockage vide.
  - `"deux scènes à la suite : l'original reste celui d'avant la première"` —
    `start(A)`, `frame` (le faux OBS mémorise la pose envoyée), `start(B)`
    sur la même source, `restore` → transform remise = original initial, pas la pose animée.
  - `"élément plus ciblé par la scène suivante : remis tout de suite"`.
  - `"OBS parti pendant la remise : remis à la reconnexion"` — `restore`
    échoue → stockage non vide ; nouvel animateur même stockage,
    `restorePending` → original remis, stockage vide.
  - `"keep : pas remis"`.
  - `"caméra : vise la scène programme au départ"` — `GetCurrentProgramScene`
    renvoie « Live » ; un changement ensuite ne change pas la scène visée.
  - `"cadence trop lente : onSlow appelé une fois"`.
  - `"OBS absent : message, aucune requête"`.
- [ ] **Step 2 :** `npm test` → FAIL.
- [ ] **Step 3 :** implémenter `obsMotion.ts` et `ticker.ts`.
- [ ] **Step 4 :** `npm test` → PASS.
- [ ] **Step 5 :** commit.

### Task 6 : Plans d'overlay et installeur

**Files:**
- Modify: `kos/src/pages/overlay.ts`, `kos/src/relog/stage.ts`, `kos/src/obs/installer.ts` (import `../appUrl.ts`)
- Test: `kos/src/obs/installer.test.ts` (+ `package.json`)

**Interfaces:**
- Consumes : `layerPlan`, `StagePlan` (Task 1), `layerPose` (Task 2).
- Produces :
  - `partOfUrl(url, actorId)` renvoie `null` si l'URL porte `plan=`.
  - `mountStage(root, actorId, opts?: { plan?: StagePlan })` : avec un plan,
    ne monte que la vue de timeline filtrée (pas d'ancien avatar, pas de bulle) ;
    `StageState` gagne `t0?: number` (heure serveur du début de scène).
  - `overlay.ts` : `?plan=fond|devant` → `new Kernel("overlay", { container, modules: false, presence: false })`
    et **seulement** `mountStage(document.getElementById("stage-layer")!, actorId, { plan })` ;
    rien d'autre n'est monté (pas de salle/vidéo, GIF, knet, console, réactions, directives, disposition).
  - `TimelineView` (Task 7) reçoit le plan ; ici on lui passe l'option.

- [ ] **Step 1 : tests qui échouent** (`installer.test.ts`) :
  - `"overlay de plan ignoré"` — `partOfUrl("https://x/relog-system/overlay.html?u=abc&plan=fond", "abc") === null`.
  - `"overlay normal reconnu"` — sans `plan` → `"relog"` ; `module.html?u=abc` → `"module"`.
- [ ] **Step 2 :** `npm test` → FAIL.
- [ ] **Step 3 :** implémenter (installer, stage, overlay). Le temps du
  groove côté overlay : `realMs = serverNow() − (s.t0 ?? s.ts)`.
- [ ] **Step 4 :** `npm test` + `npx tsc --noEmit -p .` → PASS / 0 erreur.
- [ ] **Step 5 :** commit.

### Task 7 : Rendu (timelineView) : plans, foule, lumières, groove, cadres OBS

**Files:**
- Modify: `kos/src/protocols/timelineView.ts`

**Interfaces:**
- Consumes : `crowdLayout`, `crowdHeight` (Task 3), `layerPose` (Task 2), `layerPlan` (Task 1).
- Produces :
  - `new TimelineView(root, { editable?, mediaUrl?, plan?: StagePlan | "all" })` — défaut `"all"` pour le studio ; l'overlay passe son plan (`"ecran"` sans paramètre).
  - `LiveState` gagne `realMs?: number` (temps réel depuis le début de scène ; défaut = `t`).
  - `layerHeight` gère `crowd` (`crowdHeight`), `light` (selon type : plein écran pour `wash`/`dark`/`flash`), `obs`/`camera` (16:9 pour la caméra, ratio de la source pour obs : champ `ratio`).
  - Rendu : `crowd` = un conteneur avec un `img` par membre (avatar idle), saut par membre via `grooveOffset(g, beats, member)` ; `light` en CSS (`beam` dégradé conique/linéaire dans un triangle, `spot` dégradé radial, `wash` couleur pleine, `dark` noir avec `mix-blend-mode`, `flash` blanc/couleur) avec `mix-blend-mode: screen` sauf `dark` ;
    `flash` avec groove `pulse` = **stroboscope** (allumé un court instant à chaque battement, éteint entre) ;
    `obs` / `camera` dessinés **seulement si `editable`** : cadre en pointillés nommé (caméra : cadre 16:9 cyan « 🎥 Caméra »).
  - Ordre d'empilement dans le studio (`"all"`) : plan `fond`, puis un repère « vtuber » (cadres obs), puis `devant`, puis `ecran`.

- [ ] **Step 1 :** implémenter.
- [ ] **Step 2 :** `npm test` + `npx tsc --noEmit -p .` → PASS / 0 erreur.
- [ ] **Step 3 : vérification navigateur** (page d'essai non commitée sous `kos/`, serveur `kos-dev`) : timeline avec une foule 2 rangées groove `jump` à 120 BPM, un faisceau groove `sway`, un voile rouge, un noir ; `render` à t=0…4000 : les cookies sautent décalés, le faisceau balaie ; `plan: "fond"` ne montre que les calques fond. Capture d'écran. Supprimer la page.
- [ ] **Step 4 :** commit.

### Task 8 : Studio : nouveaux éléments, mouvements, angles, aperçu caméra

**Files:**
- Create: `kos/src/protocols/studioClub.ts` (panneaux de propriétés des nouveaux types, menus « + Mouvement » et « + Angle »)
- Modify: `kos/src/protocols/studio.ts` (boutons d'ajout, branchement de `studioClub`, BPM, « Voir par la caméra », temps réel de l'aperçu)

**Interfaces:**
- Consumes : tout ce qui précède ; `obsSceneSources`, `obsScenes` (`obsActions.ts`) ; `studioWidthOf`, `poseOfObs` (Task 4).
- Produces :
  ```ts
  export function clubProps(l: Layer, ctx: { t: number; tl: Timeline; obs: () => ObsClient | null; changed: () => void; rebuild: () => void; feedback: (s: string) => void }): HTMLElement[];
  export function motionMenu(l: Layer, ctx: …): HTMLElement;   // liste MOTION_LABELS + durée/force/répétitions → insertKeys(motionKeys(...))
  export function angleMenu(tl: Timeline, cam: Layer, ctx: …): HTMLElement;   // plan large, gros plan vtuber (1er calque obs), gros plan gauche, gros plan droite, vue basse ; coupe ou glissé
  ```
  - Boutons d'ajout : « + Foule », « + Lumière », « + Source OBS », « + Caméra »
    (désactivé s'il y en a déjà une). Caméra créée avec une clé plein écran
    à t=0 `{960,540,1,0,1}`.
  - Propriétés communes : sélecteur **Plan** (fond / devant / écran ; masqué
    pour obs et caméra), **Mouvement en boucle** (aucun + `GROOVE_LABELS`,
    force, ½ ×1 ×2). Dans « Scène » : **Tempo (BPM)** 60–200.
  - Source OBS : scène + source (listes OBS), « Prendre la place actuelle
    dans OBS » (lit la transform, règle `width` = `studioWidthOf`, `ratio`,
    crée une clé `poseOfObs` à t), « garder la nouvelle place à la fin ».
    Opacité grisée pour obs/caméra.
  - Aperçu : `realMs = t` ; « Voir par la caméra » applique au conteneur de
    l'aperçu la transform `cameraToClubPose(pose caméra)` (sauf plan `ecran`).

- [ ] **Step 1 :** implémenter.
- [ ] **Step 2 :** `npm test` + `npx tsc --noEmit -p .` + `npx vite build` → PASS.
- [ ] **Step 3 : vérification navigateur** avec l'émulateur Firebase (comme en
  tranche 1 : `.claude/launch.json` temporaire, remis à la fin) : créer une
  scène DJ (foule fond + foule devant, faisceaux, voile, caméra avec 3 angles,
  « + Mouvement » sauter ×4 sur un cookie) ; enregistrer, rouvrir : tout est
  là ; « Voir par la caméra » cadre bien ; largeur 460 px lisible. Console propre.
- [ ] **Step 4 :** commit `studioClub.ts`, `studio.ts`.

### Task 9 : Moteur : publication, temps réel, animateur OBS

**Files:**
- Modify: `kos/src/protocols/engine.ts`, `kos/src/pages/protocoles.ts`

**Interfaces:**
- Consumes : `ObsAnimator`, `workerTicker`, `MotionClock` (Task 5), `publicTimeline` (Task 1), `serverNow` (`relog/serverTime.ts`).
- Produces :
  - `playTimeline` publie `publicTimeline(tl)` avec `t0: serverTimestamp()` ;
    garde localement `seg = { from, at: serverNow(), hold }` mis à jour à
    chaque `update` de `hold/seg` ; si la scène a des calques obs/caméra,
    `animator.start(tl, clock)` avec `clock.t = clampToHold(...)` sur ce seg,
    `clock.realMs = serverNow() − t0local`.
  - Fin normale (`alive()`) → `animator.restore()` ; scène remplacée → le
    `start` suivant s'en charge ; `stopAll` → `animator.restore()`.
  - `ProtocolEngine` crée l'animateur avec `store = localStorage`,
    `key = "kos-obs-restore-" + actor`, `onSlow` → journal « Le moteur
    ralentit (N im/s) : garde la fenêtre Protocoles ouverte ou réduite, pas
    cachée par un onglet en veille. » + voyant `#obs-pill` en orange.
  - `protocoles.ts` : après chaque connexion OBS réussie →
    `engine.restorePendingObs()` (appelle `animator.restorePending()`).

- [ ] **Step 1 :** implémenter.
- [ ] **Step 2 :** `npm test` + `npx tsc --noEmit -p .` + `npx vite build` → PASS.
- [ ] **Step 3 : vérification** (émulateur) : tester une scène avec caméra
  sans OBS connecté → journal « sources OBS ignorées », la scène joue ;
  `relog/stage/{membre}` ne contient aucun calque obs/caméra et a `t0` ;
  l'overlay `?plan=fond` montre la foule fond seule, l'overlay normal ne
  montre pas les calques fond/devant.
- [ ] **Step 4 :** commit.

### Task 10 : Bouton « Créer le Club dans OBS »

**Files:**
- Create: `kos/src/obs/club.ts`
- Test: `kos/src/obs/club.test.ts` (+ `package.json`)
- Modify: `kos/protocoles.html`, `kos/src/pages/protocoles.ts`

**Interfaces:**
- Consumes : `CLUB_SCENE` (Task 1), `ObsPort` (Task 5, importé de `../protocols/obsMotion.ts`), `partOfUrl` (Task 6), `appUrl` (import `../appUrl.ts`).
- Produces :
  ```ts
  export interface ClubCheck { scene: boolean; fond: boolean; vtuber: boolean; devant: boolean }
  export function clubUrl(actorId: string, plan: "fond" | "devant"): string;   // overlay.html?u=…&plan=…
  export async function checkClub(obs: ObsPort, actorId: string, vtuber: string): Promise<ClubCheck>;
  export async function ensureClub(obs: ObsPort, actorId: string, vtuber: string): Promise<string[]>;   // étapes faites, en français
  ```
  Création (seulement ce qui manque, jamais de suppression) : `CreateScene`
  « K-OS Club » ; sources navigateur « K-OS Club fond » / « K-OS Club devant »
  (`browser_source`, 1920×1080, `url = clubUrl`) ; vtuber par
  `CreateSceneItem` (pas de copie) ; ordre de bas en haut fond → vtuber →
  devant (`SetSceneItemIndex`). La scène Club n'est pas ajoutée à la scène de
  stream : un message dit à Kashiro de l'ajouter en plein écran.
  UI (réglages OBS de la page Protocoles) : liste des sources pour le vtuber,
  bouton « Créer le Club dans OBS », bilan `checkClub` affiché.

- [ ] **Step 1 : tests qui échouent** (faux OBS) :
  - `"Club absent : tout est créé dans l'ordre"` — requêtes attendues dans
    l'ordre : `CreateScene`, `CreateInput` fond, `CreateSceneItem` vtuber,
    `CreateInput` devant, puis index fond < vtuber < devant.
  - `"Club déjà complet : aucune création"`.
  - `"Club sans le vtuber : seul le vtuber est ajouté, rien n'est supprimé"`.
  - `"clubUrl porte plan et u"` ; et `partOfUrl(clubUrl(...)) === null`.
- [ ] **Step 2 :** `npm test` → FAIL.
- [ ] **Step 3 :** implémenter `club.ts` + UI.
- [ ] **Step 4 :** `npm test` + `npx vite build` → PASS.
- [ ] **Step 5 :** commit.

### Task 11 : Vérification d'ensemble et mise en ligne

- [ ] **Step 1 :** `cd kos; npm test` → tout passe ; `npx tsc --noEmit -p .` → 0 erreur ; `npx vite build` → OK.
- [ ] **Step 2 :** relecture finale de toute la tranche (relecteur neuf), corrections Critical/Important avec test RED→GREEN.
- [ ] **Step 3 :** mise en ligne `git push origin master:main` depuis `E:\Dev\Twitch` **seulement avec l'accord de Kashiro** (le push emporte aussi les commits d'autres sessions présents sur master : les nommer avant). Vérifier
  `https://api.github.com/repos/kashiro143/relog-system/actions/runs?per_page=1` (completed/success) puis `protocoles.html` → 200.
- [ ] **Step 4 :** rapport court en français : testé / à essayer en vrai (OBS
  réel : Club, caméra, vtuber avec et sans cadre, fenêtre réduite, reconnexion
  OBS en pleine scène).
