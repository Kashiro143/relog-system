# L'Atelier, étape 1 : les pubs des viewers — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un viewer crée sa pub sur une page, l'achète avec un code, Kashiro la juge dans le dock, et elle rejoint les fausses pubs du stream.

**Architecture:** La page `atelier.html` écrit un brouillon et son code sous une connexion anonyme. Le dock pilote rapproche l'achat Twitch du brouillon et en garde une copie privée. La décision de Kashiro est écrite d'un seul coup, puis le dock pilote règle l'achat ; une coupure entre les deux se reprend. La source OBS lit les créations acceptées et reçoit leur identifiant dans l'événement de la Barre.

**Tech Stack:** Vite, TypeScript (`erasableSyntaxOnly`), Firebase Realtime Database, API Twitch Helix, `node --test`, émulateur pour les règles. Aucune nouvelle dépendance.

**Spec:** `docs/superpowers/specs/2026-12-24-atelier-viewers-design.md`, approuvée par Kashiro le 24/12/2026. Étape 1 seulement : les pubs.

## Global Constraints

- Textes en français, phrases simples. Nommer Kashiro, jamais « iel » seul. Aucun mot de Twitch **sur le stream** ; la page du viewer et le dock peuvent dire « points » et « récompense ».
- Rien d'écrit par un viewer n'est public avant l'accord de Kashiro. Texte seul : ni image, ni son, ni couleur libre.
- Tout texte de viewer passe par `esc()` ou `textContent`, et jamais par `texte()` (pas de `{moi}` ni `{u}`).
- Longueurs : titre 40, texte 140, bouton 24, autocollant 28, 6 autocollants au plus. Styles : `gold`, `love`, `clean`, `coin`, `vpn`, `meme`.
- Une proposition en attente par viewer, 20 en tout, 60 créations gardées. Code valable 15 minutes. Brouillons effacés après 7 jours.
- Récompense « Créer une pub », 2 000 points, texte obligatoire, sans validation automatique.
- `barre.html` n'écrit jamais. Heures comparées avec `serverNow()`. Seul le dock qui a le verrou parle à Twitch pour les achats.
- Mode réduit et « Tout arrêter » marchent comme pour les autres pubs.
- Les Instances gardent exactement leur comportement.
- Seul le personnage actuel apparaît (`coeur`, `salut`, `boit`).
- Ne pas modifier OBS. Ne créer aucune vraie récompense, ne publier ni règles ni site sans l'accord de Kashiro. Ne jamais publier les documents du studio.
- Rester sur `master`. `git status` avant de toucher un fichier, `git add` fichier par fichier, jamais de stash, de reset ni de changement de branche.

## Review Focus

1. **Dock fermé pendant l'achat :** Twitch ne renvoie pas ces achats tout seul. Ils sont relus à la réouverture (tests `catchUp`, tâche 4).
2. **Dock fermé juste après la décision :** l'achat est réglé au retour, sans deuxième proposition ni deuxième création (test `settle`, tâche 4).
3. **Texte piégé :** caractères invisibles, écriture inversée, accents empilés, mot de 40 lettres, `<b>`, `{moi}` (tests `cleanAd`, tâche 1 ; écran, tâche 7).
4. **Deux achats du même viewer en même temps :** une proposition, un remboursement (test `handle`, tâche 4).
5. **Création retirée pendant qu'elle passe, ou inconnue d'une source :** elle s'arrête, ou une pub maison la remplace (test `adOf`, tâche 1 ; écran, tâche 7).

## Choix faits dans ce plan, à vérifier

- **Intrusion :** `!pub` montre toujours une pub maison. Les créations passent seulement par l'achat « Fausse pub » et par « Accepter et lancer ».
- **« C'est la sienne »** se décide avec le pseudo affiché, car rien d'autre de Twitch n'est public. S'il a plusieurs créations, une au hasard.
- **Le portrait** à côté de la pub est choisi par le style. Le viewer ne le choisit pas.
- **Un viewer qui change sa création après l'achat, dock fermé,** perd le lien avec son code : il est remboursé. La page le prévient.
- **Dans l'Atelier, l'aperçu du téléphone est une image fixe** du moment où tout est collé. Dans le dock, « Voir en entier » joue la vraie animation, sans son.
- **« Accepter et lancer »** attend la fin d'une intrusion, 10 minutes au plus. Ensuite la pub reste acceptée, sans passer.

---

### Task 1: Code partagé et logique de l'Atelier

**Files:**
- Create: `kos/src/viewers/code.ts`, `kos/src/viewers/words.ts`, `kos/src/atelier/model.ts`, `kos/src/atelier/model.test.ts`
- Modify: `kos/src/instances/model.ts` (réexporte ce qui part), `kos/package.json` (ajoute `src/atelier/model.test.ts` au script `test`)

**Interfaces (Produces):**

```ts
// viewers/code.ts : déplacés tels quels d'instances/model.ts, qui les réexporte
CODE_ALPHABET, CODE_TTL, Claim, makeCode, isCode, findCode, matchClaim
// viewers/words.ts : déplacé tel quel, réexporté aussi
isBlockedText(t: string): boolean

// atelier/model.ts
export const MAX = { title: 40, text: 140, cta: 24, bit: 28, bits: 4 };
export const MAX_PENDING = 20, MAX_POOL = 60, DRAFT_MS = 7 * 86_400_000, PLAY_MS = 600_000;
export interface ViewerAd { look: Ad["look"]; title: string; text: string; cta: string; bits: string[] }
export interface Draft extends Claim { ad: ViewerAd }                  // code, at, ad
export type Why = "closed" | "full" | "banned";
export interface Status { state: "pending" | "ok" | "fixed" | "no" | "refund"; at: number; why?: Why }
export interface Pending { uid: string; cid: string; user: string; login: string; rewardId: string; at: number; ad: ViewerAd; decision?: "ok" | "no" }
export interface Creation { ad: ViewerAd; by: string; at: number; on: boolean }
export type Pool = Record<string, Creation>;
export interface AtelierSettings { on: boolean; rewardId: string }

export function cleanAd(raw: unknown): ViewerAd;                       // nettoie et coupe
export function checkAd(ad: ViewerAd): string | null;                  // premier problème, en français
export function newCid(rng?: () => number): string;                    // « c » + 10 caractères [a-z0-9]
export function normalizePool(raw: unknown): Pool;                     // jette ce qui est illisible
export function normalizePending(raw: unknown): Record<string, Pending>;
export type PurchasePlan = { kind: "take"; uid: string } | { kind: "refund"; why: Why | "nocode" | "dup"; uid?: string };
export function planPurchase(p: { input: string; login: string; at: number }, s: { on: boolean; drafts: Record<string, Draft>; pending: Record<string, Pending>; banned: Record<string, boolean>; bannedLogins: Record<string, boolean> }, now: number): PurchasePlan;
export function pickCreation(pool: Pool, user: string, last: string | null, rng?: () => number): string | null; // null : pub maison
export function adOf(c: Creation | undefined): Ad | null;              // Ad complète, avec `by`
export function acceptPatch(id: string, p: Pending, ad: ViewerAd, launch: boolean, now: number): Record<string, unknown>;
export function refusePatch(id: string, p: Pending, now: number): Record<string, unknown>;
export type Step = "banned" | "closed" | "edit" | "code" | "expired" | "pending" | "result";
export function viewerStep(s: { on: boolean; banned: boolean; editing: boolean; draftAt: number | null; status: Status | null; seenAt: number }, now: number): Step;
```

`Ad` (dans `barre/bugContent.ts`) gagne `by?: string` à la tâche 3. Ici, l'ajouter au type suffit.

- [ ] **Step 1: Déplacer le code partagé**, sans changer une ligne de logique, puis lancer `node --test src/instances/model.test.ts`. Expected: PASS sans avoir touché ce test.

- [ ] **Step 2: Écrire les tests qui échouent** (`model.test.ts`)

```ts
const AD = { look: "gold", title: "Mon titre", text: "Ma blague", cta: "Clique", bits: [] };
const draft = (code: string, at: number) => ({ code, at, ad: AD });
const base = { on: true, drafts: { u1: draft("K7RF", 100) }, pending: {}, banned: {}, bannedLogins: {} };
const buy = { input: "voilà K7RF", login: "bob", at: 200 };
const P = { uid: "u1", cid: "cabcdefghij", user: "Bob", login: "bob", rewardId: "R", at: 200, ad: AD };

test("cleanAd : espaces, caractères invisibles, écriture inversée et accents empilés", () => {
  assert.equal(cleanAd({ ...AD, title: "  a \n b\u200b\u202ec " }).title, "a bc");
  assert.equal(cleanAd({ ...AD, title: "e" + "\u0301".repeat(9) }).title.length <= 3, true);
  assert.equal(cleanAd({ ...AD, title: "x".repeat(60) }).title.length, 40);
  assert.equal(cleanAd({ ...AD, title: "x".repeat(39) + "😀" }).title, "x".repeat(39)); // jamais un demi-emoji
  assert.equal(cleanAd({ ...AD, look: "pirate" }).look, "gold");
  assert.deepEqual(cleanAd({ ...AD, bits: ["a", "", "b", "c", "d", "e"] }).bits, ["a", "b", "c", "d"]);
  assert.equal(cleanAd({ ...AD, title: "<b>{moi}" }).title, "<b>{moi}");
});
test("checkAd : champs vides, mots, liens, adresses, téléphones et pseudos", () => {
  assert.equal(checkAd(cleanAd(AD)), null);
  for (const bad of ["", "nazi", "va sur truc.com", "https://x.fr", "www.truc", "a@b.fr", "suis @bob", "06 12 34 56 78", "+33612345678"]) assert.ok(checkAd(cleanAd({ ...AD, title: bad })), bad);
  for (const ok of ["1 000 000 € en RAM", "48 212 fichiers", "Très bien. Merci.", "À 3 h 20"]) assert.equal(checkAd(cleanAd({ ...AD, title: ok })), null, ok);
  assert.ok(checkAd(cleanAd({ ...AD, bits: ["nazi"] })));
});
test("planPurchase : prend le brouillon, sinon rembourse avec la raison", () => {
  assert.deepEqual(planPurchase(buy, base, 300), { kind: "take", uid: "u1" });
  assert.deepEqual(planPurchase({ ...buy, input: "salut" }, base, 300), { kind: "refund", why: "nocode" });
  assert.deepEqual(planPurchase({ ...buy, at: 50 }, base, 300), { kind: "refund", why: "nocode" }); // création changée après l'achat, ou code volé
  assert.deepEqual(planPurchase(buy, { ...base, on: false }, 300), { kind: "refund", why: "closed", uid: "u1" });
  assert.deepEqual(planPurchase(buy, { ...base, banned: { u1: true } }, 300), { kind: "refund", why: "banned", uid: "u1" });
  assert.deepEqual(planPurchase({ ...buy, login: "Bob" }, { ...base, bannedLogins: { bob: true } }, 300), { kind: "refund", why: "banned", uid: "u1" });
  assert.deepEqual(planPurchase(buy, { ...base, pending: { r1: { ...P, uid: "autre" } } }, 300), { kind: "refund", why: "dup", uid: "u1" }); // même viewer, autre appareil
  assert.deepEqual(planPurchase(buy, { ...base, pending: { r1: { ...P, decision: "ok" } } }, 300), { kind: "take", uid: "u1" });
  const full = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`r${i}`, { ...P, uid: `x${i}`, login: `x${i}` }]));
  assert.deepEqual(planPurchase(buy, { ...base, pending: full }, 300), { kind: "refund", why: "full", uid: "u1" });
});
test("planPurchase : l'heure de l'achat compte, pas celle du dock", () => {
  assert.equal(planPurchase(buy, base, 200 + 3 * 86_400_000).kind, "take");
  assert.equal(planPurchase({ ...buy, at: 100 + CODE_TTL + 1 }, base, 9e9).kind, "refund");
});
test("pickCreation : la sienne d'abord, sinon une fois sur deux, jamais deux fois la même", () => {
  const c = (by: string, on = true) => ({ ad: AD, by, at: 1, on });
  const pool = { ca: c("Bob"), cb: c("Ana"), cz: c("Zed", false) };
  assert.equal(pickCreation(pool, "bob", "ca", () => 0.99), "ca");
  assert.equal(pickCreation(pool, "Leo", null, () => 0.5), null);
  assert.equal(pickCreation(pool, "Leo", "ca", () => 0), "cb");
  assert.equal(pickCreation({ ca: c("Bob") }, "Leo", "ca", () => 0), null);
  assert.equal(pickCreation({ cz: pool.cz }, "Zed", null, () => 0), null);
});
test("adOf : complète les autocollants et nomme l'auteur", () => {
  const ad = adOf({ ad: { ...AD, bits: ["à moi"] }, by: "Bob", at: 1, on: true })!;
  assert.equal(ad.by, "Bob");
  assert.equal(ad.bits.length, 4);
  assert.equal(ad.bits[0], "à moi");
  assert.equal(adOf(undefined), null);
});
test("acceptPatch et refusePatch : tout part en une seule écriture", () => {
  const p = acceptPatch("r1", P, { ...AD, title: "Corrigé" }, true, 500);
  assert.deepEqual(Object.keys(p).sort(), ["pending/r1/decision", "play/cabcdefghij", "pool/cabcdefghij", "status/u1"]);
  assert.equal((p["status/u1"] as Status).state, "fixed");
  assert.equal((acceptPatch("r1", P, AD, false, 500)["status/u1"] as Status).state, "ok");
  assert.equal("play/cabcdefghij" in acceptPatch("r1", P, AD, false, 500), false);
  assert.deepEqual(refusePatch("r1", P, 500), { "pending/r1/decision": "no", "status/u1": { state: "no", at: 500 } });
});
test("viewerStep : où en est la page", () => {
  const s = { on: true, banned: false, editing: false, draftAt: null, status: null, seenAt: 0 };
  assert.equal(viewerStep(s, 1000), "edit");
  assert.equal(viewerStep({ ...s, on: false }, 1000), "closed");
  assert.equal(viewerStep({ ...s, banned: true }, 1000), "banned");
  assert.equal(viewerStep({ ...s, draftAt: 900 }, 1000), "code");
  assert.equal(viewerStep({ ...s, draftAt: 900, editing: true }, 1000), "edit");
  assert.equal(viewerStep({ ...s, draftAt: 0 }, CODE_TTL + 1), "expired");
  assert.equal(viewerStep({ ...s, on: false, status: { state: "pending", at: 950 } }, 1000), "pending");
  assert.equal(viewerStep({ ...s, draftAt: 900, status: { state: "no", at: 950 } }, 1000), "result");
  assert.equal(viewerStep({ ...s, status: { state: "no", at: 950 }, seenAt: 950 }, 1000), "edit");
});
```

- [ ] **Step 3: Vérifier l'échec.** Run: `node --test src/atelier/model.test.ts`. Expected: FAIL, module absent.
- [ ] **Step 4: Écrire `model.ts`.** Nettoyage : NFC, retours et espaces réunis, `\p{Cc}` et `\p{Cf}` retirés sauf U+200D entre deux emojis, deux accents combinants de suite au plus, coupe par caractère complet sans dépasser la limite en `.length`. Portrait : `gold` et `clean` → `boit` ; `love` et `coin` → `coeur` ; `vpn` et `meme` → `salut`. Autocollants manquants pris dans `ADS` du même style, dans l'ordre et sans `{moi}`.
- [ ] **Step 5: Vérifier.** Run: `npm test` puis `npx tsc --noEmit`. Expected: PASS, aucune erreur.
- [ ] **Step 6: Commit** des six fichiers : « Atelier : code partagé et logique des créations ».

---

### Task 2: Données et règles Firebase

**Files:**
- Create: `kos/src/atelier/data.ts`
- Modify: `firebase/database.rules.json` (`relog/atelier`, et `event/creation` dans `relog/barre`), `firebase/rules.test.mjs`

**Interfaces (Produces):**

```ts
export interface AtelierStore {
  watchSettings(cb: (s: AtelierSettings) => void): () => void;
  watchPool(cb: (p: Pool) => void): () => void;
  // Viewer
  watchMine(uid: string, cb: (m: { draft: Draft | null; status: Status | null; banned: boolean }) => void): () => void;
  saveDraft(uid: string, code: string, ad: ViewerAd): Promise<void>;       // `at` = heure du serveur
  // Kashiro
  watchPending(cb: (p: Record<string, Pending>) => void): () => void;
  watchPlay(cb: (p: Record<string, number>) => void): () => void;
  readDrafts(): Promise<Record<string, Draft>>;
  readBans(): Promise<{ banned: Record<string, boolean>; bannedLogins: Record<string, boolean> }>; // relog/instances/{membre}
  patch(p: Record<string, unknown>): Promise<void>;                        // chemins relatifs, null supprime
}
export function firebaseAtelier(actor: string): AtelierStore;
export function demoAtelier(): AtelierStore;                               // localStorage, clé kos.atelier.demo
```

Règles de `relog/atelier/$actor` : le membre lit et écrit tout, comme `relog/instances/$actor`. `settings` et `pool` sont publics en lecture. `drafts/$uid` et `status/$uid` sont lus par leur auteur. `drafts/$uid` est écrit par son auteur si `settings/on` est vrai, si `relog/instances/$actor/banned/$uid` n'existe pas et si `status/$uid/state` n'est pas `pending` ; `at` vaut `now`. Clés de `pending` : `^[A-Za-z0-9-]{1,64}$`. Clés de `pool` et `play` : `^c[a-z0-9]{10}$`. `play/$cid` est une heure passée. Longueurs, styles et champs inconnus : comme dans Global Constraints, `$other` refusé partout. `bits` accepte les clés `0` à `3`. `by` et `user` : 1 à 40 caractères ; `login` : 1 à 40. Dans la Barre, `event/creation` suit la forme des clés de `pool`.

- [ ] **Step 1: Écrire les tests de règles qui échouent**, groupe « Atelier des viewers », avec les aides `viewer`, `as`, `anon` du fichier.

| Test | Accepté | Refusé |
|---|---|---|
| Brouillon | `v1` écrit et relit le sien, Atelier ouvert | `v2` lit ou écrit celui de `v1` ; un anonyme sans connexion ; `at` à une autre heure que `now` ; code `K7QB` |
| Contenu | titre de 40, 4 autocollants, aucun autocollant | titre de 41 ou vide, texte de 141, bouton de 25, autocollant de 29, 5ᵉ autocollant, style `pirate`, champ `image` |
| Moments | nouveau brouillon après `status` = `no` | Atelier fermé ; viewer bloqué dans les Instances ; `status` = `pending` |
| Vie privée | tous lisent `settings` et `pool` ; `v1` lit `status/v1` | anonyme ou `v2` lit `drafts`, `pending`, `play`, `status/v1`, ou la racine |
| Pouvoirs | le membre écrit `pool`, `pending`, `status`, `play`, efface un brouillon | un viewer écrit `pool`, `pending`, `status/v1`, `settings/on` ; un autre membre écrit chez Reindal |
| Barre | événement avec `creation: "cabcdefghij"` | `creation: "<b>"` ou de 41 caractères |

- [ ] **Step 2: Vérifier l'échec.** Run, dans `firebase/` : `export PATH="/c/Program Files/Eclipse Adoptium/jdk-21.0.7.6-hotspot/bin:$PATH"; npm test`. Expected: les nouveaux tests échouent, les 85 anciens passent.
- [ ] **Step 3: Écrire les règles et `data.ts`.** `normalizePool` et `normalizePending` passent sur tout ce qui est lu.
- [ ] **Step 4: Vérifier.** Même commande, Expected: tout passe ; puis `npx tsc --noEmit` dans `kos/`, Expected: aucune erreur.
- [ ] **Step 5: Commit** des trois fichiers : « Atelier : données et règles ». **Ne pas publier les règles.**

---

### Task 3: Une création sur le stream

**Files:**
- Create: `kos/src/barre/fx/pubFixe.ts`
- Modify: `kos/src/barre/bugContent.ts` (`Ad.by`), `fx/pub.ts`, `fx/kit.ts` (`Fx.ad`), `fx/run.ts`, `bugEffects.ts`, `barreDisplay.ts`, `model.ts`, `model.test.ts`, `data.ts`, `pages/barre.ts`

**Interfaces:**
- Consumes: `Pool`, `adOf` (tâche 1), `watchPool` (tâche 2).
- Produces:

```ts
// model.ts : BarreEvent gagne creation?: string, gardé seulement s'il suit /^c[a-z0-9]{10}$/
// fx/run.ts : RunOpts gagne creation?: string et ad?: Ad ; le lanceur gagne stopCreation(id: string): void
// barreDisplay.ts : BarreDisplay gagne
creations(pool: Pool): void;   // retient les créations ; arrête celle à l'écran si elle n'y est plus
// data.ts : fireBarreEvent gagne un dernier paramètre, après extra : creation?: string
// fx/pubFixe.ts
export function pubFixe(root: HTMLElement, ad: Ad): void;  // image fixe 1920 × 1080 dans root, réduite à sa largeur
```

- [ ] **Step 1: Écrire le test qui échoue** dans `model.test.ts` : `normalizeBarre({ event: { seq: 1, kind: "bug", text: "fakead", at: 1, creation: "cabcdefghij" } }).event?.creation` vaut `"cabcdefghij"` ; avec `creation: "<b>"` ou `3`, le champ est absent et l'événement reste.
- [ ] **Step 2: Vérifier l'échec.** Run: `node --test src/barre/model.test.ts`. Expected: FAIL sur ce test.
- [ ] **Step 3: Modèle et envoi.** Écrire `creation` dans l'événement seulement s'il est donné.
- [ ] **Step 4: L'effet.** `pub.ts` exporte `corpsPub(ad, t)` (le HTML de la grande fenêtre), utilisé aussi par `pubFixe`. Quand `ad.by` existe : `t` est `esc` seul, et le titre de la fenêtre est « Une création de Bob ». `EFFECTS.fakead` joue `fx.ad ?? ADS[fx.variant] ?? ADS[0]`. `pubFixe` montre la fenêtre, le portrait et 6 autocollants à des places fixes, sans animation ni son.
- [ ] **Step 5: La source.** En direct, `mountBarre` suit `watchPool`. Au lancement, `creation` donne `adOf(pool[creation])` ; inconnue, une pub maison passe. Une création désactivée peut être jouée (test) ; une création **retirée** est arrêtée par `stopCreation`, sans toucher aux autres bugs. Les pages en démo n'ouvrent aucune connexion.
- [ ] **Step 6: Démo.** `kosBarre.creation(ad, "Bob")` joue une création complète ; `kosBarre.creations({})` la retire.
- [ ] **Step 7: Vérifier.** Run: `npm test`, `npx tsc --noEmit`. Expected: PASS. À l'écran avec `barre.html?demo=1` : titre et texte `<b>{moi}</b>` affichés tels quels, retrait en pleine pub sans reste, pubs maison inchangées.
- [ ] **Step 8: Commit** des fichiers touchés : « Atelier : une création passe comme fausse pub ».

---

### Task 4: Les achats

**Files:**
- Create: `kos/src/atelier/redeem.ts`, `kos/src/atelier/redeem.test.ts`
- Modify: `kos/src/twitch/rewards.ts`, `kos/package.json`

**Interfaces:**
- Consumes: `planPurchase`, `newCid`, `DRAFT_MS`, `PLAY_MS` (tâche 1) ; `AtelierStore` (tâche 2) ; `toRedemption` (existant).
- Produces:

```ts
// twitch/rewards.ts
export async function listWaiting(rewardId: string): Promise<Redemption[]>;
export async function pauseReward(id: string, paused: boolean): Promise<void>;  // PATCH { is_paused }

// atelier/redeem.ts
export interface AtelierDeps {
  readDrafts(): Promise<Record<string, Draft>>;
  readBans(): Promise<{ banned: Record<string, boolean>; bannedLogins: Record<string, boolean> }>;
  patch(p: Record<string, unknown>): Promise<void>;
  resolve(rewardId: string, id: string, status: "FULFILLED" | "CANCELED"): Promise<void>;
  listWaiting(rewardId: string): Promise<Redemption[]>;
  launch(cid: string, by: string): Promise<void>;
  busy(): boolean;               // intrusion en cours
  now(): number;
  log(text: string): void;
}
export class AtelierRedeemer {
  constructor(deps: AtelierDeps);
  set(s: { settings?: AtelierSettings; pending?: Record<string, Pending>; pool?: Pool; play?: Record<string, number> }): void;
  handle(r: Redemption): Promise<void>;
  catchUp(): Promise<void>;      // achats faits dock fermé, puis ménage des vieux brouillons
  tick(): Promise<void>;         // chaque seconde : règle les décisions, lance ce qui est demandé
  /** Décisions que Twitch n'a pas acceptées, avec sa réponse. */
  readonly failed: ReadonlyMap<string, string>;
  retry(id: string): void;
  forget(id: string): Promise<void>;  // « C'est fait » : Kashiro a réglé à la main
}
```

`listWaiting` appelle `channel_points/custom_rewards/redemptions` avec `status=UNFULFILLED`, `sort=OLDEST`, `first=50`, et suit `after` jusqu'à une page de moins de 50 (vérifié dans la documentation Twitch ; le droit `channel:manage:redemptions` déjà demandé suffit). Chaque ligne passe par `toRedemption`.

- [ ] **Step 1: Écrire les tests qui échouent**, avec de fausses dépendances qui notent chaque appel, comme `barre/redeem.test.ts`.

| Test | Attendu |
|---|---|
| `handle` : achat valide | un seul `patch` avec `pending/{achat}` (copie du brouillon, `cid` neuf), `status/u1` = `pending`, `drafts/u1` = null ; aucun appel à Twitch |
| `handle` : arrivé avant les réglages ou avant `pending` | attend, puis traité une seule fois |
| `handle` : autre récompense | rien |
| `handle` : deux achats du même viewer, lancés sans attendre le premier | une proposition, un `CANCELED` ; `status/u1` reste `pending` |
| `handle` : même achat reçu deux fois | une proposition, aucun remboursement |
| `handle` : sans code | `CANCELED`, aucun `status` écrit, raison dans le journal |
| `handle` : fermé, plein ou bloqué | `CANCELED` et `status/u1` = `refund` avec `why` |
| `handle` : `patch` échoue | ni remboursement ni validation ; `catchUp` le reprend |
| `catchUp` : achat fait dock fermé, brouillon de 3 jours | proposition créée |
| `catchUp` : achat déjà dans `pending`, avec ou sans décision | ignoré |
| `catchUp` : liste illisible | aucun brouillon effacé, erreur au journal |
| `catchUp` : réussi | brouillons de plus de 7 jours effacés, les autres gardés |
| `settle` : décision `ok` puis `no` | `FULFILLED` puis `CANCELED`, puis `pending/{achat}` = null |
| `settle` : repris après un rechargement | un seul appel Twitch par achat, aucune création en double |
| `settle` : « Demande déjà traitée sur Twitch » | `pending/{achat}` = null et message au journal |
| `settle` : autre refus de Twitch | `failed` contient l'achat, aucun nouvel essai avant `retry` |
| `tick` : `play` demandé | `play/{cid}` = null **avant** `launch` ; attend si `busy()` ; après 10 min, effacé sans lancer |
| `tick` : appelé pendant qu'il travaille | ne fait rien |

- [ ] **Step 2: Vérifier l'échec.** Run: `node --test src/atelier/redeem.test.ts`. Expected: FAIL, module absent.
- [ ] **Step 3: Écrire `redeem.ts`, `listWaiting` et `pauseReward`.** `handle` et `catchUp` passent dans une même file, un achat à la fois, et l'achat tout juste écrit compte aussitôt dans `pending`.
- [ ] **Step 4: Vérifier.** Run: `npm test`, `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** des quatre fichiers : « Atelier : achats, remboursements et reprise ».

---

### Task 5: La page du viewer

**Files:**
- Create: `kos/atelier.html`, `kos/src/pages/atelier.ts`, `kos/src/atelier/atelier.css`
- Modify: `kos/vite.config.ts` (entrée `atelier`)

**Interfaces:**
- Consumes: `viewerStep`, `cleanAd`, `checkAd`, `adOf`, `MAX` ; `firebaseAtelier`, `demoAtelier` ; `pubFixe` ; `makeCode` ; la connexion anonyme et les contrôles d'adresse de `pages/instance.ts`.
- Produces: `atelier.html?u={membre}` ; `atelier.html?demo=1` en développement.

Textes par étape :

| Étape | Texte principal |
|---|---|
| `closed` | « L'Atelier est fermé. N'achète rien maintenant : tes points seraient rendus. » Le brouillon reste modifiable, « C'est prêt » est grisé. |
| `code` | Le code en grand, puis « 1. Achète la récompense « Créer une pub ». 2. Écris ce code dedans. » et « Valable jusqu'à 21 h 14. Ne change plus ta pub après l'achat. » Bouton « Modifier ». |
| `expired` | « Ce code est trop vieux. Si tu as déjà acheté, attends la réponse ici. Sinon, prends un nouveau code. » |
| `pending` | « Reçue ! Kashiro va la lire. Tu peux fermer la page et revenir plus tard avec cet appareil. » |
| `result` | `ok` : « Acceptée ! Ta pub peut passer sur le stream. » `fixed` : « Acceptée, avec une petite correction. » `no` : « Refusée. Tes points sont rendus. » `refund` : la raison, puis « Tes points sont rendus. » Bouton « Créer une autre pub ». |
| `banned` | « L'Atelier n'est pas ouvert pour toi. » |

- [ ] **Step 1: Page et formulaire.** L'aperçu est au-dessus et reste visible pendant qu'on écrit. Compteurs « 21/40 ». Le brouillon est gardé dans `localStorage` à chaque frappe. `checkAd` parle sous le champ fautif au clic sur « C'est prêt ». La frappe n'est jamais réécrite : le nettoyage ne touche que l'aperçu et l'envoi.
- [ ] **Step 2: Étapes et code.** « C'est prêt » écrit le brouillon avec un code neuf. Une écriture refusée garde le texte et dit « Envoi impossible, réessaie. » Un changement d'étape est annoncé aux lecteurs d'écran (`role="status"`).
- [ ] **Step 3: Vérifier.** Run: `npx tsc --noEmit && npm run build`. Expected: aucune erreur, `dist/atelier.html` existe. Navigateur en démo, 375 px et 1240 px : chaque étape du tableau, saisie au clavier seul, mot de 40 lettres, texte de 140, bouton visible quand le clavier du téléphone est ouvert (hauteur 420 px).
- [ ] **Step 4: Commit** des quatre fichiers : « Atelier : la page des viewers ».

---

### Task 6: La zone Atelier du dock

**Files:**
- Create: `kos/src/atelier/panel.ts`
- Modify: `kos/barre-dock.html`, `kos/src/pages/barreDock.ts`

**Interfaces:**
- Consumes: tout ce qui précède ; `setBan` (`instances/data.ts`), `createReward`, `faultStore.close`, `preview`.
- Produces:

```ts
export function mountAtelierPanel(root: HTMLElement, d: {
  store: AtelierStore;
  link: string;
  now(): number;
  openAtelier(on: boolean): Promise<void>;
  createReward(): Promise<void>;
  play(ad: Ad): void;                                   // « Voir en entier », dans l'aperçu du dock
  test(cid: string): Promise<void>;                     // sur le stream
  removed(cid: string): Promise<void>;                  // ferme aussi son bouton dans Défense
  ban(uid: string, login: string): Promise<void>;
  failed(): ReadonlyMap<string, string>; retry(id: string): void; forget(id: string): Promise<void>;
}): { refresh(): void };
```

- [ ] **Step 1: La zone.** Placée après « Bugs payés ». En haut : ouvert ou fermé, nombre à lire, lien à copier, « Créer la récompense ». Phrase fixe : « Ces textes ne sont pas encore lus : ne montre pas ce dock en stream. » Chaque proposition a son aperçu fixe, le pseudo, « Voir en entier », « Accepter », « Accepter et lancer », « Corriger », « Refuser », et « Bloquer Bob » sous un volet. « Corriger » ouvre les mêmes champs que la page, avec l'aperçu, puis « Accepter ma version ».
- [ ] **Step 2: Les décisions.** Un seul `patch` (`acceptPatch` ou `refusePatch`). Boutons grisés pendant l'envoi. À 60 créations, accepter dit « Retire d'abord une création. » `checkAd` s'affiche comme avertissement et ne bloque pas Kashiro. Bloquer refuse la proposition, demande une confirmation et dit qu'il vaut aussi pour les Instances.
- [ ] **Step 3: « Mes créations ».** Volet avec activer, tester, retirer. Retirer demande une confirmation, puis arrête la pub si elle passe.
- [ ] **Step 4: Ouvrir et fermer.** Ouvrir demande Twitch connecté et une récompense créée : écrire `on: true`, puis `pauseReward(false)`. Fermer : `pauseReward(true)`, puis `on: false` même si Twitch refuse, avec le message. Récompense supprimée sur Twitch : vider `rewardId` et proposer de la recréer. Consigne : « Crée ta pub ici : {lien} puis écris ton code. Kashiro lit chaque pub avant de l'afficher. », 200 caractères au plus, lien compris.
- [ ] **Step 5: Brancher le dock.** Le dock pilote donne ses achats à `AtelierRedeemer` en plus de `BugRedeemer`, appelle `catchUp` au démarrage et à chaque retour d'EventSub à `on`, et `tick` à chaque battement. À l'achat de « Fausse pub », `pickCreation(pool, user, last)` choisit la création ; `null` laisse le tirage actuel, sans répéter la dernière pub maison. Le bouton « Tester » de « Fausse pub » garde les pubs maison. `!pub` ne change pas.
- [ ] **Step 6: Vérifier.** Run: `npm test`, `npx tsc --noEmit`, `npm run build`. Expected: PASS. En démo, `atelier.html?demo=1` montre aussi la zone du dock et un faux achat : proposition, correction, refus, « Accepter et lancer », refus de Twitch simulé, « C'est fait ».
- [ ] **Step 7: Commit** des trois fichiers : « Atelier : Kashiro accepte, corrige ou refuse dans le dock ».

---

### Task 7: Vérification complète

**Files:** aucun, sauf corrections.

- [ ] **Step 1:** `npm test`, `npx tsc --noEmit`, `npm run build` dans `kos/` et les tests de `firebase/`. Lancer en parallèle ce qui est indépendant. Expected: tout passe, et les tests des Instances n'ont pas changé.
- [ ] **Step 2:** Parcours complet en démo dans Edge sans fenêtre, du téléphone (375 px) au stream : créer, acheter, corriger, lancer, retirer pendant la pub. Mêmes essais en effets réduits et avec `&jeu=1`. Expected: aucune erreur de console, aucun reste à l'écran.
- [ ] **Step 3:** Textes piégés dans la page, le dock et le stream : `<img src=x onerror=alert(1)>`, `{moi}`, mot de 40 lettres, emojis, arabe. Expected: affichés comme du texte, rien ne déborde des boutons.
- [ ] **Step 4:** Chercher « Twitch » dans les textes du stream et « iel » seul dans les nouveaux fichiers. Expected: aucun.
- [ ] **Step 5:** Relire toute la différence, corriger, noter ce qui n'est pas testé.

**Avec Kashiro, après son accord seulement :**
1. Publier les Bugs v2 et l'Atelier : les règles d'abord, le site ensuite, sans les documents du studio. Les deux jeux de règles sont dans le même fichier et partent ensemble.
2. Recharger la source OBS et le dock. Créer la récompense « Créer une pub », ouvrir l'Atelier.
3. Trois vrais achats : un accepté, un refusé avec points rendus, un fait dock fermé.
