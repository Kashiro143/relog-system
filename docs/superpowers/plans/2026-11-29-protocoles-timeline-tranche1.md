# Protocoles timeline — tranche 1 : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** une timeline jouée de bout en bout (moteur → Firebase → overlay) avec un éditeur minimal (écran, glisser, images clés, aperçu), le Cookie TTS passant par la même mécanique.

**Architecture :** logique pure dans `src/protocols/timeline.ts` (types, courbes, échantillonnage, traduction étapes → timeline) testée avec `node --test`. Un rendu DOM partagé `src/protocols/timelineView.ts` sert à l'overlay et à l'aperçu de l'éditeur. Le moteur traduit tout protocole en timeline au déclenchement et publie `relog/stage/{membre}` (`phase: "timeline"`, `tl`, `seg`, `hold`) ; l'overlay calcule chaque image localement.

**Tech Stack :** Vite + TypeScript, Firebase RTDB, Node 22 (`node --test`, types effacés nativement).

**Spec :** `docs/superpowers/specs/2026-11-29-protocoles-timeline-design.md`

## Global Constraints

- Coordonnées en px d'un écran 1920 × 1080 ; `x, y` = **centre** de l'élément.
- Un élément apparaît à sa première image clé et garde sa dernière pose jusqu'à la fin de la timeline.
- La courbe d'une image clé s'applique vers la suivante : `linear | ease | in | out | back | elastic | step`.
- Une action `speak` suspend le temps timeline (les pauses ne comptent pas dans `t`).
- Pas de variable utilisée avant sa déclaration dans les scripts de page.
- Nouveaux chemins/champs Firebase : règle + test dans `firebase/rules.test.mjs`.
- Mot de passe OBS jamais tapé par l'agent (hors tranche 1).

## Review Focus

- Protocole enregistré en Firebase sans `layers`/`keys`/`actions` (tableaux vides supprimés par RTDB) → doit se charger sans planter (`normalizeTimeline`).
- Message de chat arrivant pendant une timeline en cours → mis en file, pas superposé.
- Retard Firebase : l'overlay ne doit jamais dépasser une action `speak` non libérée (borne `clampToHold`).
- Élément sans aucune image clé → invisible, pas d'erreur.
- « Tout couper » pendant une pause voix → overlay vidé, file vide.

---

### Task 1 : modèle et calculs purs

**Files :** Create `kos/src/protocols/timeline.ts`, `kos/src/protocols/timeline.test.ts`; Modify `kos/package.json` (script `"test": "node --test src/protocols/"`).

**Produces :**
- types `Ease, Key, Layer, TlAction, Timeline, Pose`
- `ease(kind: Ease, k: number): number`
- `sample(layer: Layer, t: number): Pose | null`
- `normalizeTimeline(raw: unknown): Timeline`
- `stepsToTimeline(steps: Step[]): Timeline`
- `clampToHold(tl: Timeline, from: number, t: number, hold: boolean): number`
- `upsertKey(layer: Layer, t: number, patch: Partial<Pose>): void` (clé à ±20 ms = mise à jour)

- [ ] Tests : `sample` null avant la 1re clé, pose de la dernière après ; interpolation linéaire au milieu = moyenne ; `step` garde la valeur jusqu'à la clé suivante ; `normalizeTimeline({})` → tableaux vides ; `stepsToTimeline(cookieTtsProtocol().steps)` → 1 calque avatar, 1 action speak à 900 ms, 2 actions smoke ; `clampToHold` borne à la 1re action speak > from, gèle à `from` si `hold`.
- [ ] `npm test` échoue, puis implémenter, puis `npm test` passe.
- [ ] Commit.

### Task 2 : rendu partagé + overlay

**Files :** Create `kos/src/protocols/timelineView.ts`; Modify `kos/src/relog/stage.ts` (phase `"timeline"` déléguée).

**Produces :** `class TimelineView { constructor(root: HTMLElement, opts: { editable?: boolean }); load(tl: Timeline): void; render(t: number, live: { talking: boolean; caption?: { who: string; text: string } }): void; layerEl(id: string): HTMLElement | undefined; clear(): void }` — fumée tirée quand `t` franchit une action `smoke`.

- [ ] Vérif aperçu : `mountStage(...).apply({ phase: "timeline", tl, seg, hold })` montre le cookie qui monte, la fumée, la bulle pendant `hold`.
- [ ] Commit.

### Task 3 : moteur + règles

**Files :** Modify `kos/src/protocols/engine.ts`, `kos/src/protocols/model.ts` (`mode?`, `timeline?` sur `Protocol`), `firebase/database.rules.json`, `firebase/rules.test.mjs`.

- [ ] Test règles : `phase: "timeline"` avec `tl`, `seg {from, at}`, `hold` accepté ; `seg.from` non numérique refusé.
- [ ] Moteur : `trigger` → timeline (`p.mode === "timeline" ? normalizeTimeline(p.timeline) : stepsToTimeline(p.steps)`), `{message}`/`{pseudo}` remplis, actions `speak` jouées dans l'ordre avec `hold`/`seg`, scène retirée à la fin.
- [ ] `npm test` (firebase) : tests protocoles verts. Commit.

### Task 4 : studio (éditeur minimal)

**Files :** Create `kos/src/protocols/studio.ts`; Modify `kos/src/pages/protocoles.ts`, `kos/protocoles.html`.

- [ ] Bouton « 🎬 Studio timeline » dans l'éditeur ; si le protocole est en mode simple, conversion après confirmation.
- [ ] Studio plein écran : écran 1920×1080 à l'échelle, calques (+ Avatar, + Texte), timeline (règle, tête de lecture, losanges déplaçables, piste actions : + Parler, + Fumigène), propriétés (clé, calque, action), lecture d'aperçu (pause voix simulée 2 s), glisser = auto-clé, Suppr = supprimer la clé/action sélectionnée.
- [ ] Vérif aperçu : déplacer le cookie à deux instants crée deux clés ; lecture montre le mouvement. Commit, build, push, Actions OK.
