# Barre K-OS, tranche 3 : l'Intrusion — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un viewer achète une intrusion de 90 s, lance les bugs avec des commandes dans le chat, et Kashiro répare depuis K-OS Défense pour garder la main.

**Architecture:** Toute la règle du jeu est dans un pilote pur, `IntrusionDriver`, qui reçoit son horloge et son écriture. Le dock pilote le fait tourner sur Firebase, la démo sur `localStorage`. `barre.html` et `defense.html` ne font que lire l'état : elles calculent elles-mêmes le temps et FLUX.

**Tech Stack:** Vite, TypeScript (`erasableSyntaxOnly`), Firebase Realtime Database (mises à jour à plusieurs chemins), `node --test`, émulateur pour les règles.

**Spec:** `docs/superpowers/specs/2026-12-18-barre-bugs-intrusion-design.md` (§2, en-tête de §3, §4 `intrusion`, §5). La coque Tauri est la tranche 4.

## Global Constraints

- Durée **90 s** ; **20 s** de plus pour réparer ; une commande toutes les **3 s** au maximum ; **4** attaques actives au plus ; FLUX = 100 − 20 par attaque active, minimum 0.
- Commandes : `!pub`, `!popups`, `!plantage`, `!projectile`, `!ecranbleu`, `!scan`, `!captcha`. Seul l'acheteur, reconnu par `login`, les lance. Pas de notification de coin.
- Pluie de pop-ups pendant une intrusion : **4** fenêtres.
- Récompense `intrusion` : **5000** points. Remboursée si une intrusion est en cours ou si Défense est absente, avec un message système (« CIBLE INJOIGNABLE »).
- Les achats des autres attendent le résultat, puis partent un par un, validés au lancement.
- Défense perdue en pleine intrusion : fin sans gagnant, tout s'efface.
- Sans dock, la source arrête l'affichage à `until` + 20 s, sans résultat ; le prochain dock efface l'intrusion périmée.
- Textes exacts : « ⚠ INTRUSION : *Pseudo*.exe », « SYSTÈME SATURÉ », « FLUX RÉTABLI », « *Pseudo*.exe a pris le contrôle ». Aucun mot de Twitch, pas de « iel » : nommer Kashiro.
- Une panne disparaît toujours au bout de 60 s. `barre.html` n'écrit jamais. Heures comparées avec `serverNow()`. `reduced` et `FlashGuard` s'appliquent.
- Ne pas modifier OBS. Ne rien publier sans l'accord de Kashiro. `git add` fichier par fichier.

## Review Focus

1. Dock caché derrière le jeu : ses minuteries tombent à une par minute, le résultat et la file d'attente seraient en retard. Le pilote bat avec `startHeartbeat` (tâche 4, essai navigateur).
2. Deux achats d'intrusion presque en même temps : une seule démarre, l'autre est remboursée (test `BugRedeemer`, tâche 3).
3. « Tout arrêter » au moment où une commande part : l'attaque ne recrée pas une intrusion à moitié effacée (test des règles, tâche 2).
4. Chat coupé ou dock mal connecté : l'acheteur paierait pour rien. Sans chat connecté, l'intrusion est refusée et remboursée (test `start`, tâche 1).
5. Commande écrite autrement (`!ÉcranBleu`, `!pub encore`) : acceptée. Le chat bloque deux messages identiques de suite, le pirate doit pouvoir ajouter un mot (test `parseHack`, tâche 1).

## Choix faits dans ce plan

- **L'écran bleu ne revient pas avant 10 s.** Il dure 3 s et couvre tout : avec une commande toutes les 3 s, le pirate pourrait cacher le live pendant 90 s. *(à valider par Kashiro)*
- Les attaques occupent quatre places fixes, `a0` à `a3` : la limite de 4 est garantie aussi par les règles Firebase.
- Une attaque du stream est active pendant la durée connue de son effet, une attaque PC tant qu'une de ses pannes est vivante. Dock, source et Défense font donc le même calcul sans se parler.
- « Tester l'intrusion » inscrit le `login` de la chaîne à la place de l'acheteur : les commandes de Kashiro comptent sans cas particulier. Il faut Défense ouverte, comme en vrai.
- Le résultat reste affiché 6 s. Les achats en attente partent ensuite, espacés de 6 s.
- Une intrusion coupée en route n'est pas remboursée : l'achat a été validé à son lancement.

---

### Task 1: Règles du jeu

**Files:**
- Create: `kos/src/barre/intrusion.ts`, `kos/src/barre/intrusion.test.ts`
- Modify: `kos/src/barre/faults.ts` (`planFaults` reçoit un nombre de pop-ups), `kos/package.json`

**Interfaces:**
- Consumes: `planFaults`, `isLive`, `defensePresent`, `attackOf`, `Fault`, `NewFaults`.
- Produces:

```ts
export const INTRUSION_MS = 90_000, GRACE_MS = 20_000, RESULT_MS = 6_000, HACK_GAP_MS = 3_000, BLUE_GAP_MS = 10_000, MAX_ATTACKS = 4, HACK_POPUPS = 4, STALE_MS = 5_000;
export type HackBug = "fakead" | "popups" | "crash" | "projectile" | "ecranbleu" | "scan" | "captcha";
export const HACKS: { cmd: string; bug: HackBug }[];                     // ordre des contraintes
export const EFFECT_MS: Record<"fakead" | "crash" | "projectile" | "ecranbleu" | "scan", number>; // 9000, 3500, 2500, 3500, 9500
export interface Attack { id: string; bug: HackBug; seq: number; at: number }
export interface Intrusion { user: string; login: string; until: number; attacks: Attack[]; fullAt: number; result?: "kashiro" | "pirate"; endedAt?: number }
export interface World { intrusion?: Intrusion; faults: Fault[]; defenseSeen: number }
export function normalizeIntrusion(raw: unknown): Intrusion | undefined; // incomplète = undefined
export function parseHack(text: string): HackBug | null;
export function activeAttacks(w: World, now: number): Attack[];
export function flux(w: World, now: number): number;
export function phase(i: Intrusion | undefined, now: number): "none" | "open" | "repair" | "result"; // "none" aussi après le résultat ou la péremption

export const STAMP = { ".sv": "timestamp" };                             // heure du serveur
export type Patch = Record<string, unknown>;                             // chemins relatifs à relog/barre/{membre}
export interface DriverDeps { world(): World; now(): number; nextSeq(): number; chatReady(): boolean; write(p: Patch): Promise<void>; rng?: () => number }
export class IntrusionDriver {
  constructor(deps: DriverDeps);
  start(user: string, login: string): Promise<"started" | "absent" | "busy">;
  command(login: string, text: string): Promise<"go" | "full" | "ignored">;
  tick(): Promise<"none" | "ended" | "cleared">;
}
```

`planFaults(bug, user, seq, s, now, rng?, popups = POPUP_COUNT)`.

- [ ] **Step 1: Tests qui échouent**, avec un faux monde en mémoire : `write` applique le patch (chemins à `/`, `null` supprime, `STAMP` devient l'heure du test), `world()` relit par `normalizeFaults` et `normalizeIntrusion`.

```ts
test("parseHack : casse, accents et texte après la commande", () => {
  for (const [t, b] of [["!pub", "fakead"], ["!POPUPS", "popups"], [" !plantage ", "crash"], ["!projectile vite", "projectile"], ["!ÉcranBleu", "ecranbleu"], ["!scan", "scan"], ["!captcha", "captcha"]]) assert.equal(parseHack(t), b);
  for (const t of ["pub", "!publicite", "!ensuite Lost Ark", "", "! pub"]) assert.equal(parseHack(t), null);
});
test("start : refuse sans Défense, sans chat, ou si une intrusion est en cours", async () => {
  // Défense absente → "absent" ; chatReady false → "absent" ; dans les deux cas, event { kind: "info", text: "injoignable" }
  // normal → "started", until = now + 90_000, event { kind: "bug", text: "intrusion", user: "Bob" } dans le même patch
  // seconde fois → "busy", event { kind: "info", text: "occupee" }, la première intrusion est intacte
});
test("command : seul l'acheteur, une toutes les 3 s, jamais après 90 s", async () => {
  // "zoe" → "ignored" ; "BOB" → "go" ; 2_999 ms plus tard → "ignored" ; 3_000 ms → "go" ; à until → "ignored"
  // l'attaque, ses pannes et event { kind: "hack" } partent dans un seul write ; "!popups" crée 4 pannes d'attaque b{seq}
});
test("command : quatre attaques au plus, une place se libère à la réparation", async () => {
  // !popups, !captcha, !scan, !popups espacées de 3 s → "go" ×4 et flux 20 ; à la cinquième → "full", fullAt écrit une fois par 3 s au plus
  // une fois les pannes du premier !popups supprimées → flux remonte et la suivante est "go"
  // plus aucune place de panne libre → "full", jamais une attaque PC sans panne
});
test("command : l'écran bleu ne revient pas avant 10 s, les autres si", async () => {});
test("flux : 100, 80, 60, 40, 20 ; une attaque du stream finit toute seule", () => {});
test("tick : les quatre fins possibles", async () => {
  // à until, rien d'actif → result "kashiro" ; à until + 5 s avec des pannes → rien ; réparées → "kashiro"
  // à until + 20 s avec une panne → result "pirate" ; result + 6 s → intrusion et pannes de ses attaques effacées, les autres pannes restent → "cleared"
  // Défense perdue avant la fin → tout effacé, aucun result ; perdue pendant le résultat → le résultat reste
  // dock rouvert à until + 25 s + 1 ms sans result → effacée, aucun result
  // intrusion disparue (« Tout arrêter ») → "cleared" une seule fois, puis "none"
});
test("phase et normalizeIntrusion", () => {
  // open, repair, result, none ; none à until + GRACE_MS + STALE_MS sans result ; attaque au bug inconnu ignorée ; sans until → undefined
});
```

  Les commentaires ci-dessus sont les assertions à écrire, avec ces valeurs.
- [ ] **Step 2:** `node --test src/barre/*.test.ts` : échec, module absent.
- [ ] **Step 3: Implémenter.** L'heure de la dernière commande acceptée et celle du dernier écran bleu restent dans le pilote. Place choisie : libre, la plus ancienne d'abord. `start` et `command` ne se chevauchent pas : un appel reçu pendant une écriture rend `"busy"` ou `"ignored"`. Une écriture refusée remonte l'erreur et libère le pilote.
- [ ] **Step 4:** tout passe. **Step 5: Commit.**

### Task 2: État, événements et règles Firebase

**Files:**
- Modify: `kos/src/barre/model.ts`, `kos/src/barre/data.ts`, `kos/src/barre/faultStore.ts`, `firebase/database.rules.json`
- Test: `kos/src/barre/model.test.ts`, `firebase/rules.test.mjs`

**Interfaces:**
- Produces: `BugId` gagne `"intrusion"` (`{ title: "Intrusion", cost: 5000 }`, trois phrases) ; `BarreEvent.kind` gagne `"hack"` et `"info"` ; `BarreState.intrusion?: Intrusion` ; `infoNotif(text: "injoignable" | "occupee", user: string): Notif` (titres « CIBLE INJOIGNABLE » et « CIBLE OCCUPÉE ») ; `stopAll()` efface `faults` et `intrusion` d'un coup ; `DemoFaultStore` gagne `driver: IntrusionDriver`.

- [ ] **Step 1: Tests qui échouent.** Modèle : prix, `normalizeBarre` garde `intrusion`, l'événement `hack` est lu, textes sans mot interdit. Règles :
  - le membre démarre une intrusion, ajoute `attacks/a0` à `a3` avec l'événement et les pannes en une mise à jour, écrit `fullAt`, `result` et `endedAt`, efface le tout ; la source anonyme lit ;
  - refusés : anonyme et autre membre ; `until` à plus de 120 s ; place `a4` ; bug `intrusion` ou `virus` dans une attaque ; `result: "chat"` ; champ en trop ; `user` ou `login` de 41 caractères ;
  - **refusé : écrire `intrusion/attacks/a0` avec ses pannes quand `intrusion` n'existe plus**, et aucune panne n'est alors créée.
- [ ] **Step 2:** échec. **Step 3: Implémenter.** La règle de `attacks/$id`, `fullAt`, `result` et `endedAt` exige que `intrusion/until` existe dans les nouvelles données. **Step 4:** tout passe. **Step 5: Commit.**

### Task 3: Achats

**Files:**
- Modify: `kos/src/barre/redeem.ts`
- Test: `kos/src/barre/redeem.test.ts`

**Interfaces:**
- Produces: `RedeemDeps` gagne `start(user: string, login: string): Promise<"started" | "absent" | "busy">`, `busy(): boolean` et `wait(ms: number): Promise<void>` ; `BugRedeemer` gagne `release(): Promise<void>`, à appeler quand l'intrusion est finie. `RELEASE_GAP_MS = 6_000`.

- [ ] **Step 1: Tests qui échouent.**
  - intrusion achetée : `started` → `FULFILLED` ; `absent` et `busy` → `CANCELED`, avec une ligne au journal ; `start` qui échoue → `CANCELED` ;
  - deux achats d'intrusion sans attendre le premier : un `FULFILLED`, un `CANCELED` ;
  - pendant l'intrusion, deux achats de bugs : ni `fire` ni `FULFILLED` ; après `release()` : chacun lancé puis validé, dans l'ordre, avec un `wait(6000)` entre les deux ;
  - une nouvelle intrusion pendant la reprise : le reste attend encore ;
  - un achat arrivé pendant la reprise passe après ceux déjà en attente ;
  - `release()` appelé deux fois ne lance rien en double.
- [ ] **Step 2:** échec. **Step 3: Implémenter**, avec une seule file de 50 achats. Au-delà, l'achat n'est ni lancé ni validé, et le journal le dit. **Step 4:** tout passe. **Step 5: Commit.**

### Task 4: Stream, Défense et dock

**Files:**
- Create: `kos/src/barre/intrusionDisplay.ts`
- Modify: `kos/src/barre/barreDisplay.ts`, `kos/src/barre/faultDisplay.ts`, `kos/src/pages/barre.ts`, `kos/defense.html`, `kos/src/pages/defense.ts`, `kos/barre-dock.html`, `kos/src/pages/barreDock.ts`

**Interfaces:**
- Produces: `INTRUSION_STYLE: string` ; `createIntrusionDisplay(ctx: { root: HTMLElement; reduced(): boolean }): { sync(w: World): void }` ; `BarreSources.onBug?(id, user, quiet?: boolean)` et `BarreDisplay.bug(id, user, quiet?)` : `quiet` supprime l'attente de 1,1 s et la notification.

- [ ] **Step 1: Stream.** Bandeau en haut de l'écran, au-dessus des pannes et de l'écran bleu : titre, compte à rebours, jauge FLUX, commandes. Pendant les 20 s de réparation, les commandes laissent place à « Réparation : N s ». « SYSTÈME SATURÉ » pendant 2 s si `fullAt` est récent. Résultat en grand pendant 6 s. Jauge verte, puis orange à 60, puis rouge à 40 et moins, toujours avec le chiffre. Les pannes d'une attaque d'intrusion apparaissent sans l'attente de 1,1 s. Deux plantages qui se chevauchent : la barre ne redémarre qu'à la fin du dernier.
- [ ] **Step 2: Démo.** `kosBarre.intrusion("Bob")` démarre, `kosBarre.chat("bob", "!popups")` joue un message. Le pilote de la démo tourne dans `barre.html?demo=1`.
- [ ] **Step 3: Défense.** En-tête pendant l'intrusion : pirate, temps restant, FLUX, puis résultat. « Tout arrêter » efface aussi l'intrusion.
- [ ] **Step 4: Dock.** Le pilote tourne dans le dock pilote, toutes les secondes par `startHeartbeat`, démarrage compris. `onMessage` essaie `driver.command(m.login, m.text)` avant le filtre des modos. `tick` qui rend `"cleared"` appelle `redeemer.release()`. `chatReady` suit l'état du chat. La liste des bugs montre « Tester l'intrusion » à la place de « Tester », et dit pourquoi si Défense est absente. Le journal note début, refus, résultat et achats en attente.
- [ ] **Step 5:** `npx tsc --noEmit`, `npm test`, tests des règles, `vite build` vers un dossier temporaire.
- [ ] **Step 6: Navigateur**, `barre.html?demo=1` et `defense.html?demo=1` : intrusion gagnée par Kashiro, puis par le pirate ; « SYSTÈME SATURÉ » ; quelqu'un d'autre que l'acheteur ignoré ; « Tout arrêter » en plein milieu ; Défense fermée pendant l'intrusion ; source rechargée au milieu ; écran bleu sous le bandeau ; `reduced` ; pseudo `<b>` de 40 caractères ; largeur mobile de Défense ; pilote en arrière-plan plus de 6 minutes.
- [ ] **Step 7:** relire tout le diff de la tranche. **Step 8: Commit.**

### Après la tranche

Point avec Kashiro. Publication avec son accord : règles, puis site, puis récompense « Intrusion » depuis le dock. Un vrai essai du chat demande « Tester l'intrusion » avec le compte de Kashiro.
