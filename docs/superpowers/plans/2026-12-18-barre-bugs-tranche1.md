# Barre K-OS, tranche 1 : nouveaux bugs du stream — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trois nouveaux bugs payés dans la source `barre.html` (projectile raté, écran bleu, scan antivirus) et des fausses pubs variées.

**Architecture:** Les ids, prix et textes de notification vont dans `model.ts`. Les textes des effets et la logique pure (tirage sans répétition, trajectoire) vont dans un nouveau `bugContent.ts`, testé par `node --test`. Le rendu DOM va dans un nouveau `bugEffects.ts` ; `barreDisplay.ts` ne fait plus que l'appeler. Le dock et les achats suivent `BUGS` sans modification.

**Tech Stack:** Vite, TypeScript (`erasableSyntaxOnly`), `node --test`, règles Firebase Realtime Database testées dans l'émulateur.

**Spec:** `docs/superpowers/specs/2026-12-18-barre-bugs-intrusion-design.md` (§1, §4 ; tranche 1 du découpage). `captcha`, `intrusion`, `faults` et `defense` appartiennent aux tranches suivantes.

## Global Constraints

- Aucun mot de Twitch à l'écran. Kashiro est le virus, les viewers sont les programmes.
- Prix : `projectile` 300, `ecranbleu` 750, `scan` 500 ; `fakead` 500, `popups` 1000, `crash` 750 ne changent pas.
- `projectile` : bord au hasard, passe au centre, ressort à l'opposé en environ 1,5 s, léger tremblement et fissure brève. Image `kos/public/barre/projectile.png`, sinon roquette originale en CSS.
- `ecranbleu` : plein écran 3 s, « Kashiro.exe a rencontré un problème… », pourcentage qui monte.
- `scan` : « Analyse en cours », environ 6 s, lignes qui défilent, puis « 97 % virus détecté : Kashiro ».
- `fakead` : plusieurs modèles tirés sans répétition, textes originaux, aucune image sous droits ; la croix fuit toujours.
- `intensity: "reduced"` : ni tremblement ni coupure, des fondus. Tout changement plein écran sec passe par le `FlashGuard` existant.
- Ne pas modifier OBS. Ne rien publier, ni règles, ni site, ni récompense, sans l'accord de Kashiro.
- `git add` fichier par fichier. Jamais `reports/`, `research_notes/`, `.superpowers/`.

## Review Focus

1. Image du projectile absente, illisible ou lente : la roquette CSS part quand même (navigateur, tâche 3).
2. Pseudo long ou avec `<` : texte échappé, rien ne déborde (navigateur, tâche 3).
3. Même bug lancé deux fois de suite : chaque effet retire ses propres éléments, rien ne reste à l'écran (navigateur, tâche 3).
4. Projectile venant de la droite : l'image n'est pas à l'envers (test `trajectory`, tâche 2).
5. Récompense au titre ou à la consigne trop longs pour Twitch : refusée à la création (test des limites, tâche 1).

---

### Task 1: Ids, prix, notifications et règles

**Files:**
- Modify: `kos/src/barre/model.ts` (`BugId`, `BUGS`, `PHRASES`), `firebase/database.rules.json` (`relog/barre/$actor/rewards`)
- Test: `kos/src/barre/model.test.ts`, `kos/src/barre/redeem.test.ts`, `firebase/rules.test.mjs`

**Interfaces:**
- Produces: `BugId = "fakead" | "popups" | "crash" | "projectile" | "ecranbleu" | "scan"` ; une entrée de `PHRASES` par id.

- [ ] **Step 1: Tests qui échouent.**

```ts
test("BUGS : prix, notification et limites de récompense", () => {
  assert.deepEqual(Object.fromEntries(BUGS.map((b) => [b.id, b.cost])), { fakead: 500, popups: 1000, crash: 750, projectile: 300, ecranbleu: 750, scan: 500 });
  for (const b of BUGS) {
    assert.ok(isBug(b.id));
    assert.ok([...b.title].length <= 45 && [...b.prompt].length <= 200);
    assert.match(bugNotif(b.id, "Bob").who, /Bob/);
  }
  assert.equal(new Set(BUGS.map((b) => b.title)).size, BUGS.length);
});
test("normalizeBarre : garde les récompenses des nouveaux bugs", () => {
  const rewards = { projectile: "a", ecranbleu: "b", scan: "c" };
  assert.deepEqual(normalizeBarre({ rewards: { ...rewards, virus: "x" } }).rewards, rewards);
});
```

`redeem.test.ts` : un achat de `{ scan: "R2" }` donne `["fire scan Bob", "FULFILLED R2 x"]`.
Règles : `rewards/projectile`, `rewards/ecranbleu`, `rewards/scan` acceptent `"abc"` ; une chaîne de 65 caractères est refusée ; `rewards/virus` reste refusé.

- [ ] **Step 2: Vérifier l'échec** : `npm test` dans `kos/` et dans `firebase/` (Java d'Adoptium en tête du PATH, celui d'Oracle est cassé sur ce PC).
- [ ] **Step 3: Implémenter.** Titres : « Projectile raté », « Écran bleu du K-OS », « Scan antivirus ». Trois phrases système par bug. Règles : même forme que `crash`.
- [ ] **Step 4: Vérifier le succès** des deux suites. Le commit se fait avec la tâche 3 : sans rendu, un bug acheté n'afficherait rien.

### Task 2: Contenu et logique pure des effets

**Files:**
- Create: `kos/src/barre/bugContent.ts`, `kos/src/barre/bugContent.test.ts`
- Modify: `kos/package.json` (ajouter le test au script)

**Interfaces:**
- Produces:
  - `interface Ad { look: "gold" | "love" | "clean" | "coin" | "vpn" | "meme"; title: string; text: string; cta: string; small: string }`, `ADS: Ad[]`
  - `class Deck<T> { constructor(items: readonly T[], rng?: () => number); next(): T }`
  - `trajectory(w: number, h: number, rng?: () => number): { x0: number; y0: number; x1: number; y1: number; angle: number; flip: boolean }` : centre de l'image au départ et à l'arrivée, `angle` en degrés, `flip` pour un miroir vertical ; l'image pointe vers la droite.
  - `PROJECTILE_MARGIN = 420`, `SCAN_LINES: string[]`, `SCAN_RESULT`, `BLUE: { title; text; hints: string[] }`

- [ ] **Step 1: Tests qui échouent.**

```ts
test("Deck : tout passe une fois avant de revenir, jamais deux fois de suite", () => {
  for (const rng of [() => 0, () => 0.999, Math.random]) {
    const d = new Deck(["a", "b", "c", "d"], rng);
    const seen = Array.from({ length: 40 }, () => d.next());
    for (let i = 0; i < 40; i += 4) assert.equal(new Set(seen.slice(i, i + 4)).size, 4);
    for (let i = 1; i < 40; i++) assert.notEqual(seen[i], seen[i - 1]);
  }
  const one = new Deck(["a"]);
  assert.deepEqual([one.next(), one.next()], ["a", "a"]);
});
test("trajectory : d'un bord à l'opposé par le centre, jamais à l'envers", () => {
  const edges = new Set<string>();
  for (let i = 0; i < 400; i++) {
    const t = trajectory(1920, 1080);
    assert.ok(Math.abs((t.x0 + t.x1) / 2 - 960) < 1e-6 && Math.abs((t.y0 + t.y1) / 2 - 540) < 1e-6);
    const out = (x: number, y: number) => x <= -M || x >= 1920 + M || y <= -M || y >= 1080 + M;
    assert.ok(out(t.x0, t.y0) && out(t.x1, t.y1));
    assert.equal(t.flip, t.x1 < t.x0);
    edges.add(t.x0 <= -M ? "gauche" : t.x0 >= 1920 + M ? "droite" : t.y0 < 0 ? "haut" : "bas");
  }
  assert.equal(edges.size, 4);
});
```

`M` vaut `PROJECTILE_MARGIN`. Un troisième test vérifie `ADS.length >= 8`, des titres uniques, `SCAN_RESULT === "97 % virus détecté : Kashiro"`, `BLUE.title` qui commence par « Kashiro.exe a rencontré un problème », et l'absence des mots `sub|subs|bits?|raid|lurk|prime|twitch|cheer|follow|stream|viewer|chat` dans tous les textes.

- [ ] **Step 2: Vérifier l'échec**, **Step 3: implémenter**, **Step 4: vérifier le succès** (`npm test`).

### Task 3: Rendu des effets

**Files:**
- Create: `kos/src/barre/bugEffects.ts`
- Modify: `kos/src/barre/barreDisplay.ts` (retirer `fakeAd` et son CSS, appeler les effets dans `bug`)

**Interfaces:**
- Consumes: `ADS`, `Deck`, `trajectory`, `SCAN_LINES`, `SCAN_RESULT`, `BLUE` (tâche 2), `appUrl`.
- Produces: `BUG_STYLE: string` (ajouté au `<style>` de la barre) et `createBugEffects(ctx: { root: HTMLElement; bar: HTMLElement; reduced(): boolean; hardCut(): boolean }): { preload(): void; projectile(): Promise<void>; blueScreen(user: string): Promise<void>; scan(user: string): Promise<void>; fakeAd(): Promise<void> }`. `hardCut()` vaut `!reduced() && guard.take()`.

- [ ] **Step 1: Implémenter.** Décisions :
  - projectile : l'image se charge pendant la notification de 1,1 s (`preload`), 1 s d'attente au plus ensuite, puis roquette CSS. Un échec n'est pas mis en cache. Fissure en SVG tiré au hasard au passage du centre ; en `reduced`, pas de tremblement et fissure plus pâle en fondu.
  - écran bleu : au-dessus de la barre. Entrée et sortie sèches seulement si `hardCut()`, sinon fondu de 0,4 s. Nomme l'acheteur comme programme en cause.
  - scan : fenêtre sous la barre, 6 s de progression jusqu'à 97 %, puis 2,5 s de résultat en rouge.
  - fausse pub : un `Deck` par affichage ; positions de la croix calculées sur la taille réelle de la pub.
- [ ] **Step 2: `npx tsc --noEmit` et `npm test`** : aucune erreur.
- [ ] **Step 3: Navigateur**, `barre.html?demo=1`, avec `kosBarre.bug(id, user)` : captures des trois bugs et de chaque pub ; `&intensity=reduced` ; pseudo `<b>` de 40 caractères ; deux lancements rapprochés ; plus aucun élément d'effet à la fin ; roquette CSS sans image, puis image servie par interception (aucun fichier ajouté au dépôt).
- [ ] **Step 4: Relire le diff et commiter** les fichiers des tâches 1 à 3, un par un.

### Après la tranche

Faire le point avec Kashiro. Publication, dans cet ordre, avec son accord : règles Firebase, puis site, puis création des récompenses depuis le dock. L'ordre compte : si les règles manquent, le dock crée la récompense sur Twitch mais ne peut pas enregistrer son id.
