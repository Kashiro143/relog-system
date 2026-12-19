# Studio : confort — plan

**But :** rendre le studio de scènes agréable sans changer le format des scènes.
**Architecture :** logique pure et testée dans deux nouveaux fichiers ; branchement dans `studio.ts`.
**Spec :** `docs/superpowers/specs/2026-12-19-studio-confort-design.md`

## Contraintes
- Aucun changement de `engine.ts`, `recipe*.ts`, `runner.ts`, `pages/protocoles.ts`, `protocoles.html` (autre session).
- `openStudio(opts: StudioOptions)` garde sa signature (deux appels dans `pages/protocoles.ts`).
- Tests : `npm test` dans `kos`, imports en `.ts`.

## À surveiller
- Annuler pendant qu'on glisse : ignoré.
- Annuler jusqu'à l'état enregistré : « Fermer » ne demande plus rien.
- Élément choisi qui disparaît en annulant : la sélection se vide sans erreur.
- Élément pas encore apparu à cet instant : pas de poignées.
- Poignée hors de l'écran : ramenée au bord.

## Tâche 1 : `history.ts`
- [x] Tests : annuler/rétablir, état identique ignoré, nouvelle modification efface le « rétablir », limite.
- [x] `class History { constructor(initial: string, max = 100); commit(s: string): boolean; undo(): string | null; redo(): string | null; canUndo; canRedo }`

## Tâche 2 : `studioEdit.ts`
- [x] Tests : copie indépendante, caméra refusée, source OBS vidée, nom « X 2 », graduations, poignées tournées et bornées, taille et rotation.
- [x] `duplicateLayer(tl, id, newId): Layer | null`, `duplicateAction(tl, id, newId): TlAction | null`, `tickStep(spanMs, widthPx): number`, `handlePoints(box, screen): {tl,tr,br,bl,rot}`, `dragScale(start, d0, d1)`, `angleDelta(a0, a1)`

## Tâche 3 : `studio.ts`, `timelineView.ts`
- [x] Historique branché : tout passe par `touch()` ; étape fermée au relâchement ou après 400 ms.
- [x] Dupliquer, zoom, poignées, menu, bugs.
- [x] Vérification dans le navigateur, puis tests et `npm run build`.
