# Barre K-OS, tranche 2 : pannes réparables et K-OS Défense — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La pluie de pop-ups et un nouveau captcha deviennent des pannes que Kashiro répare depuis une page « K-OS Défense », et chaque réparation se voit en stream.

**Architecture:** Le dock écrit l'achat et ses pannes dans une seule mise à jour Firebase. `barre.html` affiche les pannes qu'elle lit, `defense.html` les ferme ou y répond. La logique (places, durée, présence, comparaison d'états) est pure, dans `faults.ts`. Un magasin commun (`FaultStore`) a deux versions, Firebase et démo locale : les deux pages se vérifient ensemble sans compte.

**Tech Stack:** Vite, TypeScript (`erasableSyntaxOnly`), Firebase Realtime Database (`runTransaction`, `serverTimestamp`), `node --test`, émulateur pour les règles.

**Spec:** `docs/superpowers/specs/2026-12-18-barre-bugs-intrusion-design.md` (§1 `popups` et `captcha`, §3 étape A, §4 `faults` et `defense`, §5 témoin et « Tout arrêter »). L'intrusion et FLUX sont la tranche 3, Tauri la tranche 4.

## Global Constraints

- Aucun mot de Twitch à l'écran. Kashiro est le virus, les viewers sont les programmes. Pas de « iel » dans les textes : nommer Kashiro.
- Une panne = une fenêtre. Pluie de pop-ups : **8** fenêtres. Au plus **20** pannes en tout.
- Une panne disparaît d'elle-même au bout de **60 s**. Le dock nettoie ; `barre.html` et Défense la cachent de leur côté, même si tout le reste est fermé.
- Défense signale sa présence toutes les **20 s** ; absente au-delà de **45 s**.
- Sans Défense, les pop-ups se referment seules et le captcha affiche la bonne réponse au bout de **15 s**.
- `captcha` : **1000** points, une question, trois réponses, « ACCÈS AUTORISÉ » ou « ÉCHEC ». Une mauvaise réponse change la question et la panne reste. Une douzaine de questions.
- Les heures se comparent avec `serverNow()`, jamais `Date.now()`.
- `barre.html` n'écrit jamais dans Firebase. Lecture publique, écriture par le membre seul.
- `intensity: "reduced"` : ni tremblement ni flash.
- Ne pas modifier OBS. Ne rien publier sans l'accord de Kashiro.
- Une autre session modifie `kos/package.json`, `firebase/database.rules.json` et `kos/src/protocols/` : ne commiter que ses propres lignes, jamais un fichier entier qui contient le travail d'un autre.

## Review Focus

1. Défense cachée derrière le jeu : le navigateur ralentit ses minuteries à une par minute et elle passerait pour absente. Le signal part d'un Web Worker (tâche 4, essai navigateur).
2. Clic sur ✕ au moment où la panne expire, ou après réutilisation de sa place : rien n'est recréé, la mauvaise panne n'est pas fermée (tests `closeFault` et `answerFault`, tâche 1).
3. Source OBS rechargée pendant une panne : elle réapparaît pour son temps restant, sans rejouer l'effet (test `diffFaults`, tâche 1).
4. Troisième pluie de suite, places presque pleines : seulement les places libres ; aucune place, l'effet se joue sans panne (test `planFaults`, tâche 1).
5. Le signal de présence arrive toutes les 20 s : il ne doit ni redessiner les onglets pendant un plantage, ni réactiver un bouton « Créer » en cours (tâches 3 et 5).

## Choix faits dans ce plan

- Les pannes occupent 20 places fixes, `f00` à `f19` : la limite est garantie par les règles Firebase, pas seulement par le code. `at` distingue deux pannes passées par la même place.
- `attack` vaut `b{seq}` de l'événement. Si l'état reçu contient des pannes de cette attaque, la source affiche les pannes ; sinon elle joue l'effet qui se referme seul. Dock et source ne peuvent donc pas être en désaccord sur la présence de Défense.
- Si Défense se ferme avec des pannes ouvertes, elles restent jusqu'à leurs 60 s.
- « Tout arrêter » joue la même courte animation de fermeture qu'une réparation.

---

### Task 1: Logique des pannes

**Files:**
- Create: `kos/src/barre/faults.ts`, `kos/src/barre/faults.test.ts`
- Modify: `kos/src/barre/bugContent.ts` et son test (textes), `kos/package.json` (script de test)

**Interfaces:**
- Produces, dans `bugContent.ts` : `POPUP_LINES: string[]` (8 au moins, reprend les 6 de `popupRain`) ; `interface Question { q: string; choices: [string, string, string]; good: 0 | 1 | 2 }` ; `QUESTIONS: Question[]` (12).
- Produces, dans `faults.ts` :

```ts
export const MAX_FAULTS = 20, FAULT_MS = 60_000, BEAT_MS = 20_000, DEFENSE_LOST_MS = 45_000, POPUP_COUNT = 8;
export interface FaultData { kind: "popup" | "captcha"; attack: string; user: string; at: number; n: number }
export interface Fault extends FaultData { id: string }
export type NewFaults = Record<string, Omit<FaultData, "at">>;          // clé = place
export const attackOf: (seq: number) => string;                          // "b12"
export function normalizeFaults(raw: unknown): Fault[];                  // triées par place, invalides ignorées
export const isLive: (f: FaultData, now: number) => boolean;             // now - at < FAULT_MS
export const defensePresent: (seen: number, now: number) => boolean;     // seen > 0 && now - seen <= DEFENSE_LOST_MS
export function planFaults(bug: string, user: string, seq: number, s: { faults: Fault[]; defenseSeen: number }, now: number, rng?: () => number): NewFaults;
export function diffFaults(prev: Fault[], next: Fault[], now: number): { added: Fault[]; changed: Fault[]; repaired: Fault[]; expired: Fault[] };
export const isGood: (n: number, choice: number) => boolean;
export function nextQuestion(n: number, rng?: () => number): number;     // toujours différente de n
// Corps des transactions : undefined = abandonner, null = supprimer.
export function closeFault(cur: FaultData | null, f: Fault): null | undefined;
export function answerFault(cur: FaultData | null, f: Fault, choice: number, rng?: () => number): FaultData | null | undefined;
```

- [ ] **Step 1: Tests qui échouent.** `f(id, at, over?)` fabrique une panne `popup`, `attack: "b1"`, `user: "Bob"`, `n: 0`.

```ts
test("planFaults : 8 pop-ups, 1 captcha, rien sans Défense ni pour un autre bug", () => {
  const s = { faults: [], defenseSeen: 100_000 };
  const p = planFaults("popups", "Bob", 7, s, 120_000);
  assert.deepEqual(Object.keys(p), ["f00", "f01", "f02", "f03", "f04", "f05", "f06", "f07"]);
  assert.equal(new Set(Object.values(p).map((x) => x.n)).size, 8);
  assert.ok(Object.values(p).every((x) => x.attack === "b7" && x.user === "Bob" && x.kind === "popup"));
  assert.deepEqual(Object.values(planFaults("captcha", "Bob", 7, s, 120_000)).map((x) => x.kind), ["captcha"]);
  assert.deepEqual(planFaults("popups", "Bob", 7, s, 145_001), {});
  assert.deepEqual(planFaults("scan", "Bob", 7, s, 120_000), {});
});
test("planFaults : prend les places libres, une panne expirée libère la sienne", () => {
  const now = 120_000;
  const full = (n: number, at: number) => Array.from({ length: n }, (_, i) => f(`f${String(i).padStart(2, "0")}`, at));
  assert.equal(Object.keys(planFaults("popups", "Bob", 7, { faults: full(16, now), defenseSeen: now }, now)).length, 4);
  assert.deepEqual(planFaults("popups", "Bob", 7, { faults: full(20, now), defenseSeen: now }, now), {});
  assert.equal(Object.keys(planFaults("popups", "Bob", 7, { faults: full(20, now - 60_000), defenseSeen: now }, now)).length, 8);
});
test("diffFaults : ajout, réparation, expiration, question changée, place réutilisée", () => {
  const a = f("f00", 1000), b = f("f01", 1000);
  assert.deepEqual(diffFaults([], [a], 5000).added, [a]);             // source rechargée : on l'affiche
  assert.deepEqual(diffFaults([], [a], 61_000).added, []);            // trop vieille : jamais
  assert.deepEqual(diffFaults([a, b], [b], 5000).repaired, [a]);
  const late = diffFaults([a], [a], 61_000);
  assert.deepEqual([late.expired, late.repaired], [[a], []]);
  assert.deepEqual(diffFaults([a], [], 61_000).expired, [a]);         // nettoyée par le dock : pas une réparation
  const q = { ...a, n: 3 };
  assert.deepEqual(diffFaults([a], [q], 5000).changed, [q]);
  const again = f("f00", 4000);
  const r = diffFaults([a], [again], 5000);
  assert.deepEqual([r.repaired, r.added, r.changed], [[a], [again], []]);
});
test("closeFault et answerFault : jamais une autre panne, jamais une panne disparue", () => {
  const c = { ...f("f00", 1000), kind: "captcha" as const };
  const { id, ...cur } = c;
  assert.equal(closeFault(cur, c), null);
  assert.equal(closeFault(null, c), undefined);
  assert.equal(closeFault({ ...cur, at: 2000 }, c), undefined);
  const good = QUESTIONS[0].good;
  assert.equal(answerFault(cur, c, good), null);
  const wrong = answerFault(cur, c, (good + 1) % 3)!;
  assert.notEqual(wrong.n, 0);
  assert.equal(wrong.at, 1000);                                       // une erreur ne rallonge pas la panne
  assert.equal(answerFault(null, c, good), undefined);
  assert.equal(answerFault({ ...cur, n: 5 }, c, good), undefined);    // double clic : la question a déjà changé
});
```

  S'y ajoutent : `normalizeFaults` ignore `null`, une panne sans `at`, un `kind` inconnu et une place hors `f00`–`f19` ; `defensePresent` vaut vrai à 45 000 ms, faux à 45 001 et faux pour `seen = 0` ; `nextQuestion(n)` ne rend jamais `n` sur 200 tirages. Dans `bugContent.test.ts` : 12 questions au moins, toutes différentes, trois réponses distinctes et non vides, chaque position de bonne réponse utilisée, `POPUP_LINES.length >= 8`, et ces textes passent le contrôle des mots interdits, auquel on ajoute `iel`.
- [ ] **Step 2:** `node --test src/barre/*.test.ts` : échec, module absent.
- [ ] **Step 3: Implémenter.** Un `n` hors de la liste est ramené par modulo à l'affichage et dans `isGood`.
- [ ] **Step 4:** même commande : tout passe. **Step 5: Commit.**

### Task 2: Ids, données et règles

**Files:**
- Modify: `kos/src/barre/model.ts`, `kos/src/barre/data.ts`, `firebase/database.rules.json`
- Create: `kos/src/barre/faultStore.ts`
- Test: `kos/src/barre/model.test.ts`, `firebase/rules.test.mjs`

**Interfaces:**
- Consumes: `normalizeFaults`, `NewFaults`, `closeFault`, `answerFault`, `planFaults`.
- Produces:
  - `BugId` gagne `"captcha"` : `{ title: "Captcha", cost: 1000 }`, trois phrases dans `PHRASES.captcha`.
  - `BarreState` gagne `faults: Fault[]` et `defenseSeen: number` (0 si absent).
  - `fireBarreEvent(actorId, prevSeq, kind, text, user?, faults?: NewFaults)` : événement et pannes dans **un seul** `update`, `at: serverTimestamp()` partout.
  - `interface FaultStore { watch(cb: (s: BarreState) => void): () => void; close(f: Fault): Promise<void>; answer(f: Fault, choice: number): Promise<void>; stopAll(): Promise<void>; clean(f: Fault[]): Promise<void>; beat(): Promise<void> }`
  - `firebaseFaultStore(actorId: string): FaultStore` et `demoFaultStore(): FaultStore & { fire(bug: BugId, user: string): void }`.

- [ ] **Step 1: Tests qui échouent.** `BUGS` : ajouter `captcha: 1000` à l'attendu. `normalizeBarre(null)` rend `faults: []` et `defenseSeen: 0`. Règles, avec `ok = { kind: "popup", attack: "b1", user: "Bob", at: TS, n: 0 }` :
  - le membre peut écrire `ok` en `faults/f00` et `faults/f19`, un `captcha`, l'événement et huit pannes en une mise à jour, supprimer `faults`, écrire `defense/seen: TS` et `rewards/captcha` ;
  - un visiteur anonyme lit `faults`, mais ne peut écrire ni `faults/f00` ni `defense/seen` ; un autre membre non plus ;
  - refusés : place `f20`, `f1` ou `pirate` ; `kind: "virus"` ; `at` dans le futur ; `n` à −1, 1.5 ou 100 ; `user` ou `attack` de 41 caractères ; champ manquant ; champ en trop ; `defense/pirate` ; `defense/seen` dans le futur.
- [ ] **Step 2:** les deux suites échouent (Java d'Adoptium en tête du PATH pour `firebase/`).
- [ ] **Step 3: Implémenter.** La place se valide avec `$id.matches(/^f[01][0-9]$/)`. `close` et `answer` passent par `runTransaction` et les fonctions de la tâche 1. La version démo garde l'état dans `localStorage` (`kos.barre.demo`) et suit l'événement `storage`, pour que deux onglets se répondent.
- [ ] **Step 4:** les deux suites passent. **Step 5: Commit.**

### Task 3: Les pannes en stream

**Files:**
- Create: `kos/src/barre/faultDisplay.ts`
- Modify: `kos/src/barre/barreDisplay.ts`, `kos/src/pages/barre.ts`

**Interfaces:**
- Consumes: `diffFaults`, `attackOf`, `QUESTIONS`, `POPUP_LINES`, `demoFaultStore`.
- Produces: `FAULT_STYLE: string` ; `createFaultDisplay(ctx: { root: HTMLElement; bar: HTMLElement; reduced(): boolean }): { sync(faults: Fault[]): void; localPopups(user: string): Promise<void>; localCaptcha(user: string): Promise<void> }`. `BarreDisplay` ne change pas : `apply` appelle `sync`.

- [ ] **Step 1: Implémenter.** Décisions :
  - une panne apparaît à `at + 1100 ms + 220 ms × rang dans son attaque`, pour laisser la notification passer d'abord. Réparée avant, elle n'apparaît pas. Au rechargement, celles dont l'heure est passée s'affichent d'un coup ;
  - position fixée par la place, 20 positions différentes, au-dessus de la barre ;
  - réparée : bandeau vert « RÉPARÉ » 0,6 s puis fermeture. Expirée : fermeture simple. Captcha : question et trois réponses ; « ÉCHEC » en rouge 1 s à chaque `changed`, « ACCÈS AUTORISÉ » 1,2 s à la réparation ;
  - une minuterie d'une seconde rappelle `sync` avec le dernier état tant qu'une panne est affichée, pour les expirations ;
  - `listenBarreSources` n'appelle pas `onBug` si l'état contient des pannes de `attackOf(e.seq)` ;
  - `localPopups` remplace `popupRain`, avec 8 fenêtres ; `localCaptcha` montre la bonne réponse à 15 s puis se ferme 3 s plus tard ;
  - `apply` ne redessine les onglets que si les noms ont changé ;
  - `?demo=1` : `barre.ts` suit `demoFaultStore()` et expose `kosBarre.fire(bug, user)`.
- [ ] **Step 2:** `npx tsc --noEmit` sans erreur dans `src/barre` ni `src/pages/barre*.ts` ; tests de la Barre verts.
- [ ] **Step 3: Navigateur** (`barre.html?demo=1`, sans Défense) : pluie et captcha se referment seuls ; aucun élément ne reste ; rien ne bouge en `reduced` ; pseudo `<b>` de 40 caractères échappé. **Step 4: Commit.**

### Task 4: La page K-OS Défense

**Files:**
- Create: `kos/defense.html`, `kos/src/pages/defense.ts`, `kos/src/barre/heartbeat.ts`
- Modify: `kos/vite.config.ts` (entrée `defense`), `kos/src/tools.ts` (`pages` de l'outil `barre`)
- Test: `kos/src/tools.test.ts` (`toolOfPage("defense")?.id === "barre"`)

**Interfaces:**
- Consumes: `FaultStore`, `isLive`, `serverNow`, `requireMember`.
- Produces: `startHeartbeat(beat: () => void, everyMs: number): () => void` : premier appel immédiat, puis minuterie dans un Web Worker créé depuis un `Blob`.

- [ ] **Step 1:** test `toolOfPage` qui échoue.
- [ ] **Step 2: Implémenter.** Décisions :
  - au repos, un écran calme : « Système stable » et l'état de la connexion ;
  - chaque panne est une fenêtre K-OS avec l'attaquant et le temps restant. Pop-up : bouton ✕ large. Captcha : trois boutons, touches 1 à 3 sur le plus ancien. Après un clic, la fenêtre est bloquée jusqu'au prochain état reçu, et débloquée avec un message si l'écriture échoue ;
  - bouton « Tout arrêter », sans confirmation : c'est un arrêt d'urgence ;
  - le rendu se fait par fenêtre, sans tout reconstruire, pour ne pas perdre un clic ou le focus ;
  - `?demo=1` : pas de connexion, `demoFaultStore()`.
- [ ] **Step 3:** `tsc`, `npm test`, puis `vite build` vers un dossier temporaire : `defense.html` est produit.
- [ ] **Step 4: Navigateur**, `barre.html?demo=1` et `defense.html?demo=1` dans deux onglets : fermer un pop-up le répare en stream ; mauvaise réponse, « ÉCHEC » et nouvelle question ; bonne réponse, « ACCÈS AUTORISÉ » ; « Tout arrêter » vide les deux ; expiration à 60 s ; rechargement de la source en pleine panne ; onglet Défense caché plus de 6 minutes, présence toujours valide ; largeur mobile. **Step 5: Commit.**

### Task 5: Le dock

**Files:**
- Modify: `kos/src/pages/barreDock.ts`, `kos/barre-dock.html`

**Interfaces:**
- Consumes: `planFaults`, `defensePresent`, `firebaseFaultStore`, `fireBarreEvent(…, faults)`.

- [ ] **Step 1: Implémenter.** Décisions :
  - `fire` calcule `planFaults` avec le même `seq` que l'événement, pour les achats comme pour « Tester » ;
  - « Tester » n'appelle `preview.bug` que si aucune panne n'est prévue : sinon l'aperçu la reçoit par `apply` ;
  - le dock pilote nettoie les pannes expirées au démarrage puis toutes les 5 s ;
  - témoin « Défense : connectée / absente », recalculé toutes les 5 s, dans tous les docks ouverts ;
  - bouton « Tout arrêter » et lien « Ouvrir K-OS Défense ↗ » dans le panneau des bugs ;
  - `renderBugs` ne s'exécute que si les récompenses ont changé.
- [ ] **Step 2:** `tsc`, `npm test` et tests des règles. Le dock demande le compte de Kashiro : le dire dans le résumé, sans prétendre l'avoir vu tourner.
- [ ] **Step 3:** relire tout le diff de la tranche. **Step 4: Commit.**

### Après la tranche

Point avec Kashiro. Publication avec son accord : règles, puis site, puis récompense « Captcha » depuis le dock. Les règles et `master` contiennent aussi le travail « Éléments vivants » d'une autre session : vérifier qu'il est prêt avant de publier. La correction `d59aedc` part en même temps.
