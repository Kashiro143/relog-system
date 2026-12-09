# Instances viewer — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** un viewer paie une récompense avec un code, son téléphone devient une instance de 60 s (projectiles, 1 GIF, 1 clip), l'overlay affiche, Kashiro garde « Tout couper ».

**Architecture :** logique pure dans `kos/src/instances/model.ts` (testée avec `node --test`). Accès Firebase dans `data.ts`. Gardien = moteur de fond du Cockpit (`pages/instances.ts`) qui lit le chat anonyme, ouvre les instances et fait les recherches GIPHY. Viewer = `pages/instance.ts` + composant `control.ts`. Overlay = `instancesDisplay.ts`. Les règles RTDB imposent durée, cadence et compteurs.

**Tech Stack :** Vite + TypeScript, Firebase RTDB (règles + émulateur), `qrcode-generator` déjà présent.

**Spec :** `docs/superpowers/specs/2026-12-09-kos-instances-design.md`

## Global Constraints

- Tout sous `relog/instances/{membre}` ; tout chemin nouveau → `firebase/database.rules.json` + `firebase/rules.test.mjs`.
- Ne pas modifier `kos/src/twitch/*` ni `kos/src/protocols/*`. `connectChat` s'utilise tel quel.
- Code : 4 caractères de `ACDEFHJKMNPRTUVWXY3479`, valable 15 min (900 000 ms).
- Défauts : `seconds 60 (20–300)`, `slots 3 (1–3)`, `gap 2 s (1–10)`, `aim true`, `volume 0.8 (0–1)`, `qr true`, `on false`.
- `until` ≤ `now + 300000`. GIF : 1, clip : 1 par instance ; 4 recherches GIPHY max ; 12 résultats max ; GIF affiché 6 s.
- Clips : MP4/WebM, ≤ 3 Mo (3 145 728 octets), ≤ 10 s ; lien accepté seulement `https://media*.giphy.com/…\.mp4` ou `https://i.imgur.com/…\.mp4`.
- GIPHY : `rating=g`, la clé ne sort jamais de la page du membre.
- Aucun e-mail affiché. Textes en français, phrases simples. Fonctionne dans les 9 styles (variables de `theme.css`).
- Commits : `git add` fichier par fichier, message terminé par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Jamais `reports/`, `research_notes/`, `.superpowers/`. `git status` avant de toucher un fichier partagé (`tools.ts`, `layout.ts`, `overlay.*`, `vite.config.ts`, `package.json`, règles) : la session twitch-api committe aussi sur `master`.

## Review Focus

1. **Code recopié depuis le chat** par un tiers après l'achat → la demande la plus ancienne, écrite avant le message, gagne (test `matchClaim` + règle `claims.at == now`).
2. **Gardien fermé en plein live** (onglet fermé, PC qui dort) → l'overlay affiche « hors ligne », la page viewer dit « Instances en pause », aucune action n'est acceptée après `until` (règles).
3. **Deux achats au même moment avec 3 instances ouvertes** → le 4ᵉ va en file, le chrono démarre à l'ouverture (test `planPurchase` / `nextFromQueue`).
4. **Clip de 30 s ou de 8 Mo ajouté par erreur** → refusé à l'ajout ; à la lecture, coupé à 10 s quoi qu'il arrive (test `checkClip` + `setTimeout` de coupure dans l'overlay).
5. **« Tout couper » pendant un clip** → le son s'arrête tout de suite, les instances se ferment, les nouvelles actions sont refusées jusqu'à réactivation (test règles : `settings/on == false` bloque `acts`).

---

### Task 1 : logique pure (`model.ts`)

**Files :**
- Create : `kos/src/instances/model.ts`, `kos/src/instances/model.test.ts`
- Modify : `kos/package.json` (ajouter `src/instances/model.test.ts` au script `test`)

**Interfaces — Produces :**
```ts
export const CODE_ALPHABET = "ACDEFHJKMNPRTUVWXY3479";
export const CODE_TTL = 900_000; export const HEARTBEAT = 20_000; export const GUARD_STALE = 60_000;
export const GIF_SECONDS = 6; export const MAX_SEARCHES = 4; export const MAX_RESULTS = 12;
export const CLIP_MAX_BYTES = 3 * 1024 * 1024; export const CLIP_MAX_SECONDS = 10;
export interface InstSettings { on: boolean; rewardId: string; seconds: number; slots: number; gap: number; aim: boolean; volume: number; qr: boolean }
export const DEFAULT_SETTINGS: InstSettings; // valeurs des Global Constraints
export interface Claim { code: string; at: number }
export interface OpenInst { name: string; login: string; startedAt: number; until: number; gifs: number; clips: number }
export interface QueueEntry { name: string; login: string; at: number }
export interface Used { gif?: number; clip?: number; last?: number; search?: number }
export type ActKind = "throw" | "gif" | "clip";
export interface Act { k: ActKind; item: string; x?: number; y?: number; at: number } // x, y ∈ [0,1] sur 1920×1080
export interface Projectile { id: string; emoji: string; label: string }
export const PROJECTILES: Projectile[]; // ids : tomate 🍅, oeuf 🥚, caca 💩, coeur 💖, poisson 🐟, chaussure 👟
export interface ClipMeta { name: string; kind: "file" | "link"; url?: string; dur: number; vol: number; size: number }
export function makeCode(rand?: () => number): string;
export function findCode(text: string): string | null;
export function matchClaim(claims: Record<string, Claim>, code: string, msgAt: number): string | null;
export function planPurchase(s: { open: Record<string, OpenInst>; queue: Record<string, QueueEntry>; banned: Record<string, boolean>; bannedLogins: Record<string, boolean> }, uid: string, login: string, slots: number): "open" | "queue" | "banned" | "dup";
export function nextFromQueue(open: Record<string, OpenInst>, queue: Record<string, QueueEntry>, slots: number): string | null;
export function expired(open: Record<string, OpenInst>, now: number): string[];
export function newInstance(name: string, login: string, now: number, seconds: number): OpenInst;
export function cleanSearch(q: string): string | null;
export function isBlockedText(t: string): boolean;
export function checkClip(f: { type: string; size: number; duration: number }): string | null;
export function isClipLink(url: string): boolean;
export function cleanSettings(raw: Partial<InstSettings> | null): InstSettings;
export function arc(t: number, from: { x: number; y: number }, to: { x: number; y: number }, lift: number): { x: number; y: number };
```

- [ ] **Step 1 : tests qui échouent** (`model.test.ts`, style de `console/model.test.ts`)
  - `makeCode` : 4 caractères, tous dans `CODE_ALPHABET` (200 tirages) ; `makeCode(() => 0) === "AAAA"`.
  - `findCode` : `"K7QF"`, `"voilà k7qf merci"` → `"K7QF"` ; `"BONJOUR"` → `null` (pas un mot de 4) ; `"K7QB"` → `null` (B hors alphabet) ; `"abc K7QF2"` → `null`.
  - `matchClaim` : `{a:{code:"K7QF",at:100}, b:{code:"K7QF",at:50}, c:{code:"K7QF",at:300}}`, `msgAt 200` → `"b"` (le plus ancien avant le message ; `c` écrit après est ignoré) ; demande plus vieille que `msgAt - CODE_TTL` ignorée ; aucun → `null`.
  - `planPurchase` : banni par uid ou login → `"banned"` ; uid déjà dans `open` ou `queue` → `"dup"` ; 2 ouvertes, slots 3 → `"open"` ; 3 ouvertes → `"queue"`.
  - `nextFromQueue` : places libres + file `{x:{at:5}, y:{at:2}}` → `"y"` ; pleine → `null`.
  - `expired` : renvoie les uid avec `until <= now`.
  - `newInstance("Bob","bob",1000,60)` → `{ name:"Bob", login:"bob", startedAt:1000, until:61000, gifs:1, clips:1 }` ; `seconds 999` borné à 300.
  - `cleanSearch` : `"  chat  "` → `"chat"` ; `""` → `null` ; 41 caractères → `null` ; mot interdit → `null`.
  - `isBlockedText` : insensible à la casse et aux accents ; vrai pour un mot de la liste, faux pour `"chat qui danse"`.
  - `checkClip` : `{type:"video/mp4",size:1e6,duration:5}` → `null` ; taille 3 145 729 → message contenant `"3 Mo"` ; durée 10.5 → message contenant `"10 s"` ; `image/gif` → message de format.
  - `isClipLink` : vrai pour `https://media2.giphy.com/media/x/giphy.mp4` et `https://i.imgur.com/abc.mp4` ; faux pour `http://…`, `https://evil.com/a.mp4`, `https://i.imgur.com/abc.gif`.
  - `cleanSettings({seconds:5, slots:9, volume:2})` → bornés à 20, 3, 1 ; `null` → `DEFAULT_SETTINGS`.
  - `arc(0,a,b,h)` = `a`, `arc(1,a,b,h)` = `b`, `arc(0.5,…)` au-dessus de la ligne droite de `h`.
- [ ] **Step 2 :** `cd kos && node --test src/instances/model.test.ts` → FAIL (module absent).
- [ ] **Step 3 :** implémenter `model.ts` (aucun import Firebase). Liste de mots interdits : ~40 mots FR/EN injurieux, sexuels ou haineux, comparés après `normalize("NFD")` sans accents ; c'est au constructeur de la choisir.
- [ ] **Step 4 :** `npm test` dans `kos` → tout PASS.
- [ ] **Step 5 :** commit `Instances : logique pure (codes, file, limites)`.

### Task 2 : règles Firebase

**Files :**
- Modify : `firebase/database.rules.json` (nouvelle clé `rules.relog.instances`), `firebase/rules.test.mjs` (nouveau `describe("instances viewer")`)

**Interfaces — Consumes :** les formes de Task 1 (`Claim`, `OpenInst`, `Used`, `Act`, `ClipMeta`, ids de `PROJECTILES`).

Notation : `M` = « membre propriétaire de `$actor` » (même expression que `relog/console/$actor/.write`). `I` = `root.child('relog/instances').child($actor)`. `V` = viewer anonyme (`auth.uid == $uid`) non banni (`!I.child('banned').child($uid).exists()`).

| Chemin | `.read` | `.write` | `.validate` (clés) |
|---|---|---|---|
| `$actor` | M | M | — |
| `settings`, `guard`, `kill`, `open`, `queue`, `results`, `clipIndex`, `clipData`, `used`, `acts` | true | (hérité M) | champs et bornes de Task 1 ; `$other: false` |
| `claims/$uid` | M ou `auth.uid == $uid` | `auth.uid == $uid` (`V` pour créer, effacement libre) | `code` matches `/^[ACDEFHJKMNPRTUVWXY3479]{4}$/`, `at == now` |
| `search/$uid` | M ou soi | V et `I/open/$uid/until > now` et `I/settings/on == true` | `q` 1–40, `n` entier = `(data n ?? 0) + 1` et ≤ 4, `at == now` |
| `leave/$uid` | M | `auth.uid == $uid` | `newData.val() == now` |
| `used/$uid` | true | M, ou V + instance ouverte + `on` | `last` : `== now` et `data` absent ou `≤ now - gap*1000` ; `gif`/`clip` : `== (data ?? 0) + 1` et `≤ I/open/$uid/gifs` (`clips`) |
| `acts/$uid/$id` | true | M (effacement), ou V + instance ouverte + `on`, création seulement | `k` dans les 3 ; `at == now` ; `throw` : `item` dans les 6 ids et `newData.parent().parent().parent().child('used/'+$uid+'/last').val() == now` ; `gif` : `I/results/$uid/{item}/url` existe et nouvelle `used/$uid/gif` == ancienne + 1 ; `clip` : `I/clipIndex/{item}` existe et `used/$uid/clip` incrémenté ; `x`,`y` ∈ [0,1] |
| `banned/$uid`, `bannedLogins/$login` | M ou soi (uid) | M | `true` |
| `open/$uid` | true | M | `until ≤ now + 300000`, `gifs`, `clips` ∈ 0–3, `name` ≤ 25 sans `<>` |
| `clipData/$id` | true | M | chaîne ≤ 4 500 000 commençant par `data:video/` |

Contrôle « nouvelle valeur de `used` » depuis `acts` : `newData.parent().parent().parent().child('used').child($uid).child('gif').val() == (root…used/$uid/gif ?? 0) + 1` (l'action et `used` partent **toujours** dans le même `update` multi-chemins).

- [ ] **Step 1 : tests qui échouent** (contexte viewer = `env.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } })`, état préparé avec `withSecurityRulesDisabled`, membre = `REINDAL` sur `relog/instances/Reindal`) :
  - V écrit `claims/v1 = {code:"K7QF", at: SERVER}` ✔ ; code `"K7QB"` ✘ ; écrit la demande d'un autre uid ✘.
  - Un autre viewer ne lit pas `claims/v1` ✘ ; le membre la lit ✔.
  - Sans `open/v1` : `acts` throw ✘. Avec `open/v1` (until futur, `settings/on` true) : update `{acts/v1/a1:{k:"throw",item:"tomate",at:SERVER}, used/v1/last:SERVER}` ✔ ; même chose tout de suite après ✘ (gap) ; item `"bombe"` ✘.
  - GIF : `results/v1/0` présent → update `{acts/v1/g:{k:"gif",item:"0",at}, used/v1/gif:1}` ✔ ; second GIF (`used gif 2`) ✘ ; `item:"5"` absent des résultats ✘.
  - Clip : `clipIndex/c1` présent → ✔ ; `item` inconnu ✘.
  - `open/v1` expiré → toute action ✘ ; `settings/on == false` → ✘ ; banni → ✘.
  - V écrit `open/v1` lui-même ✘ ; V écrit `results/v1` ✘ ; membre écrit `open/v1` avec `until = now + 400000` ✘.
  - `search/v1` : `{q:"chat", n:1, at}` ✔ ; puis `n:5` ✘ ; sans instance ✘.
  - Overlay non connecté lit `open`, `acts`, `clipIndex`, `settings` ✔ ; lit `claims` ✘.
  - Un autre membre (`OWNER` sur Reindal) écrit `settings` ✘.
- [ ] **Step 2 :** `cd firebase && npm test` → les nouveaux tests échouent.
- [ ] **Step 3 :** écrire la section (même format JSON indenté de 2 que le reste du fichier). Rappel : `numChildren()` n'existe pas dans les règles.
- [ ] **Step 4 :** `cd firebase && npm test` → tout PASS (anciens tests compris).
- [ ] **Step 5 :** commit `Instances : règles Firebase et tests`. **Ne pas déployer** (déploiement en Task 7, après accord de Kashiro).

### Task 3 : accès Firebase, bibliothèque de clips, enregistrement de l'outil

**Files :**
- Create : `kos/src/instances/data.ts`, `kos/src/instances/clips.ts`, `kos/instance.html`, `kos/instances.html` (squelettes : `#boot`, `#app`, script module)
- Modify : `kos/src/tools.ts` (outil), `kos/src/layout/layout.ts` (2 blocs), `kos/vite.config.ts` (2 entrées), `kos/src/tools.test.ts` si un test compte les outils

**Interfaces — Produces :**
```ts
// data.ts
export const base = (actor: string) => `relog/instances/${actor}`;
export function watchSettings(actor, cb: (s: InstSettings) => void): Unsubscribe;
export function saveSettings(actor, patch: Partial<InstSettings>): Promise<void>;
export function watchAllInst(actor, cb: (all: InstAll) => void): Unsubscribe; // membre : claims, open, queue, used, search, leave, banned, bannedLogins, guard, kill
export function watchOpen(actor, cb: (o: Record<string, OpenInst>) => void): Unsubscribe;
export function watchQueue(actor, cb): Unsubscribe; export function watchGuard(actor, cb: (at: number) => void): Unsubscribe;
export function watchKill(actor, cb: (at: number) => void): Unsubscribe;
export function watchNewActs(actor, cb: (uid: string, a: Act) => void): Unsubscribe; // onChildAdded, ignore at < ouverture
export function watchMine(actor, uid, cb: (m: { claim?: Claim; open?: OpenInst; queuePos?: number; used: Used; results: GifResult[]; banned: boolean }) => void): Unsubscribe;
export function claim(actor, uid, code): Promise<void>; export function leave(actor, uid): Promise<void>;
export function sendThrow(actor, uid, item, x?, y?): Promise<void>;   // update multi-chemins acts + used/last
export function sendGif(actor, uid, index: number, used: Used): Promise<void>;
export function sendClip(actor, uid, clipId, used: Used): Promise<void>;
export function askSearch(actor, uid, q, used: Used /* search compté via search/n */): Promise<void>;
export function openInst(actor, uid, inst: OpenInst): Promise<void>; // + efface claims/uid et queue/uid
export function enqueue(actor, uid, e: QueueEntry): Promise<void>;
export function closeInst(actor, uid): Promise<void>; // efface open, used, acts, search, results, leave, claims de cet uid
export function writeResults(actor, uid, r: GifResult[]): Promise<void>;
export function heartbeat(actor): Promise<void>; export function killAll(actor): Promise<void>; // kill.at = now, settings.on = false, ferme tout
export function setBan(actor, uid: string | null, login: string | null, on: boolean): Promise<void>;
export interface GifResult { url: string; preview: string; title: string }
// clips.ts
export function watchClips(actor, cb: (list: (ClipMeta & { id: string })[]) => void): Unsubscribe;
export async function addClipFile(actor, file: File, name: string, vol: number): Promise<void>; // checkClip après lecture de la durée (<video> preload=metadata)
export async function addClipLink(actor, url: string, name: string, vol: number): Promise<void>; // isClipLink + durée mesurée
export function removeClip(actor, id): Promise<void>;
export function clipSrc(actor, meta: ClipMeta & { id: string }): Promise<string>; // url du lien, ou clipData (mis en cache)
```
- Outil : `{ id: "instances", icon: "🎟", label: "Instances", line: "Le chat paie pour agir sur le live", group: "chat", defaultOn: false, href: "instances.html", pages: ["instances"], cockpit: { href: "instances.html", engine: true }, layers: ["inst-layer", "inst-fx-layer", "inst-target-layer"], blocks: ["instances", "avatar"] }` (ajouter `"instances"` à `ToolId`).
- Blocs : `instances` (« Instances », couleur `#3df0a0`, def `{x:1380,y:560,w:500,h:480,s:1}`, min `320×240`) ; `avatar` (« Cible avatar », hint « Place ce bloc sur ton avatar veadotube : les projectiles visent son centre. », couleur `#ff5d5d`, def `{x:1500,y:620,w:380,h:420,s:1}`, min `120×120`).

- [ ] **Step 1 :** mettre à jour les tests existants touchés (`tools.test.ts`) pour inclure `instances` ; `npm test` → FAIL.
- [ ] **Step 2 :** implémenter `data.ts`, `clips.ts`, enregistrements, squelettes HTML.
- [ ] **Step 3 :** `npm test` et `npx tsc --noEmit` dans `kos` → PASS.
- [ ] **Step 4 :** commit `Instances : accès Firebase, clips, outil et blocs`.

### Task 4 : le dock de Kashiro et le gardien (`pages/instances.ts`)

**Files :**
- Create : `kos/src/instances/guard.ts`, `kos/src/pages/instances.ts` ; remplir `kos/instances.html`

**Interfaces — Consumes :** Task 1, Task 3, `connectChat` (`twitch/chat.ts`), `requireMember`/`blockPage` (`auth.ts`), `searchGiphy` (`relog/gifs.ts`), `relog/settings/giphyKey`, `serverNow` (`relog/serverTime.ts`), `registry/users/{actor}/name` = nom de chaîne (comme `pages/directives.ts`).
**Produces :** `export function startGuard(actor: string, channel: string, log: (line: GuardLog) => void): () => void;` avec `GuardLog = { at: number; kind: "opened" | "queued" | "nocode" | "banned" | "dup" | "closed"; name: string }`.

Comportement du gardien (`guard.ts`) :
- `heartbeat` toutes les `HEARTBEAT` ms tant que `settings.on`.
- Message du chat avec `rewardId === settings.rewardId` → `findCode` → `matchClaim(claims, code, serverNow())` → `planPurchase` → `openInst(newInstance(m.user, m.login, serverNow(), settings.seconds))` / `enqueue` / log. Une demande consommée est effacée.
- Mode capture : bouton « Capturer la récompense » ; le prochain message du diffuseur avec `rewardId` enregistre `settings.rewardId` (même logique que `pages/directives.ts:398`).
- Toutes les secondes : `expired` → `closeInst` ; `leave/{uid}` présent → `closeInst` ; `nextFromQueue` → ouvrir.
- `search/{uid}` nouveau `n` → `cleanSearch(q)` ; si `null`, écrire des résultats vides ; sinon `searchGiphy(key, q, { limit: MAX_RESULTS })` avec `rating` forcé à `g` (passer par une fonction locale qui copie l'appel de `searchGiphy` avec `rating: "g"`, sans modifier `gifs.ts`), filtrer titres avec `isBlockedText`, ne garder que les URL `media*.giphy.com` / `i.giphy.com`, `writeResults`.
- `kill` reçu ou outil éteint → fermer tout.

Dock (`instances.ts`, style des autres docks, ex. `pages/console.ts`) : voyant « Instances : actives / en pause », interrupteur `on`, capture de récompense (affiche « Récompense : reconnue » sans l'id), réglages (`seconds`, `slots`, `gap`, `aim`, `volume`, `qr`), bouton rouge **Tout couper** toujours en haut, listes « Ouvertes » (pseudo, chrono, Fermer, Bannir) et « En attente », journal des refus (« Bob a payé, code introuvable : à rembourser sur Twitch »), bibliothèque de clips (ajout fichier ou lien, nom, volume, aperçu, supprimer, rappel : « Tu es responsable des droits. La musique déclenche souvent des alertes DMCA sur Twitch. »), lien viewer + QR (`qrSvg` de `console/qr.ts` sur `appUrl("instance.html?u=" + actor)`).

- [ ] **Step 1 :** tests purs ajoutés à `model.test.ts` pour toute décision du gardien qui n'y est pas encore (aucune si Task 1 complète) ; `npm test` PASS.
- [ ] **Step 2 :** implémenter `guard.ts` et `pages/instances.ts`.
- [ ] **Step 3 :** vérif navigateur avec l'émulateur RTDB (voir Task 7, Step 1, pour la mise en place) : ouvrir `instances.html`, ajouter un clip fichier de 2 s, vérifier le refus d'un fichier de 4 Mo.
- [ ] **Step 4 :** `npx tsc --noEmit` PASS ; commit `Instances : dock et gardien`.

### Task 5 : page du viewer et télécommande

**Files :**
- Create : `kos/src/instances/control.ts`, `kos/src/pages/instance.ts` ; remplir `kos/instance.html` (style de `agent.html`, mobile)

**Interfaces — Produces :**
```ts
export interface InstanceApi {
  watch(cb: (v: { state: "code" | "queue" | "open" | "closed" | "paused" | "banned"; code: string; queuePos?: number; until?: number; used: Used; results: GifResult[]; clips: (ClipMeta & { id: string })[]; aim: boolean }) => void): () => void;
  throwAt(item: string, x?: number, y?: number): Promise<void>;
  search(q: string): Promise<void>;
  pickGif(index: number): Promise<void>;
  pickClip(id: string): Promise<void>;
  leave(): Promise<void>;
}
export function mountControl(root: HTMLElement, api: InstanceApi): void;
```
- `pages/instance.ts` : vérifie `?u=` (`/^[A-Za-z0-9_-]{1,40}$/`), lit `registry/users/{u}/name`, connexion anonyme (même code que `pages/agent.ts`, sans jamais déconnecter), code conservé dans `localStorage` `kos.inst.code.{u}` tant qu'il a moins de 15 min, sinon `makeCode` + `claim`. Construit l'`InstanceApi` sur `data.ts` et appelle `mountControl`. `paused` = `settings.on` faux ou `guard` plus vieux que `GUARD_STALE`.
- `control.ts` ne connaît ni Firebase ni la page : écrans ① code, ② file, ③ instance (maquette `.superpowers/brainstorm/…/parcours-viewer.html`) ; mini image 16:9 seulement si `aim` ; bouton projectile désactivé `gap` s après un tir ; GIF : champ de recherche (compteur 4), grille des résultats ; clips : liste des noms ; « Me retirer ».

- [ ] **Step 1 :** implémenter `control.ts` puis `pages/instance.ts`.
- [ ] **Step 2 :** vérif navigateur (émulateur) en taille `mobile` : écran ① affiche un code de 4 caractères ; recharger garde le même code.
- [ ] **Step 3 :** `npx tsc --noEmit` PASS ; commit `Instances : page du viewer`.

### Task 6 : affichage dans l'overlay

**Files :**
- Create : `kos/src/instances/instancesDisplay.ts`
- Modify : `kos/overlay.html` (3 calques : `inst-fx-layer` plein écran, `inst-layer`, `inst-target-layer`, ajoutés à la règle CSS `position:absolute; inset:0`), `kos/src/pages/overlay.ts` (monter + `mountLayout` : `instances: inst-layer`, `avatar: inst-target-layer`), `kos/src/pages/agent.ts` (bouton « Instance » vers `instance.html?u=…`, seulement si l'outil `instances` est actif chez ce membre — via `watchActorTools`)

**Interfaces — Produces :** `export function mountInstancesDisplay(fx: HTMLElement, zone: HTMLElement, target: HTMLElement, actor: string): { setMuted(m: boolean): void };`

- Projectile : part d'un bord tiré au hasard, suit `arc` sur 700 ms vers le centre de `target.getBoundingClientRect()` (ou `x*1920, y*1080` si visé), tache 3 s, tremblement 300 ms de la tache.
- GIF : dans `zone`, 6 s, pseudo dessous. Clip : file locale, un à la fois, `<video>` muet jusqu'à `volume = clip.vol * settings.volume`, coupé à 10 s par `setTimeout`, pseudo dessous.
- Bloc `zone` : pseudos des instances ouvertes avec chrono ; QR (`qrSvg`) si `settings.qr` ; « Instances hors ligne » si `guard` est plus vieux que `GUARD_STALE` et `settings.on`.
- `kill` ou `setMuted(true)` (outil coupé / `watchMuted`) → tout retirer, `video.pause()`, vider la file.
- Ne réagir qu'aux actions dont `uid` est dans `open` (double contrôle).

- [ ] **Step 1 :** implémenter ; brancher dans `overlay.ts` à côté de `mountReactionsDisplay`, et `setMuted` dans `watchMuted` comme `gifs.setMuted`.
- [ ] **Step 2 :** vérif navigateur (émulateur) : `overlay.html?…` ; écrire à la main `open` + une action throw → la tomate vole vers le bloc avatar ; écrire `kill` → tout disparaît.
- [ ] **Step 3 :** `npx tsc --noEmit` et `npm test` PASS ; commit `Instances : affichage overlay et lien depuis la Console`.

### Task 7 : bout en bout, déploiement

- [ ] **Step 1 :** émulateur RTDB + config vite de test (exemples dans le dossier `emu` cité par la session mère : `C:\Users\kamal\AppData\Local\Temp\claude\e41676e50259a51e\d847db3e-5bd1-40d4-a91a-c5c56e13798d\scratchpad\emu\`). Ajouter une entrée temporaire dans `.claude/launch.json`, noter son état d'avant.
- [ ] **Step 2 :** parcours complet dans le navigateur : onglet dock (membre de test de l'émulateur), onglet viewer (mobile), onglet overlay. Simuler l'achat en appelant le gestionnaire du gardien avec un `ChatMessage` factice (`rewardId` capturé, texte = code) depuis la console du dock (exposer `window.__instTest` **seulement** si `import.meta.env.DEV`). Vérifier : ouverture, tir, recherche GIF (sans clé : résultats vides, message « Recherche GIF indisponible »), clip, fin du chrono, file à 4 viewers, « Tout couper », bannir. Capture d'écran.
- [ ] **Step 3 :** remettre `.claude/launch.json` dans son état, arrêter l'émulateur.
- [ ] **Step 4 :** `npm test` dans `kos` et dans `firebase` → PASS ; `npm run build` dans `kos` → OK.
- [ ] **Step 5 :** **demander l'accord de Kashiro** puis `npx firebase deploy --only database --project relog-system`.
- [ ] **Step 6 :** `git fetch` ; `git log origin/main..master` ; ne publier que si tous les commits listés sont les miens ou ont l'accord de Kashiro ; `git push origin master:main`.
- [ ] **Step 7 :** `https://api.github.com/repos/kashiro143/relog-system/actions/runs?per_page=1` jusqu'à `conclusion: success`, puis `https://kashiro143.github.io/relog-system/kos/instance.html?u=Kashiro` et `…/instances.html` répondent 200.
- [ ] **Step 8 :** rapport court en français : ce qui reste à essayer en vrai (vraie récompense Twitch avec texte, vrai téléphone, OBS avec le bloc avatar placé, son d'un clip dans OBS, clé GIPHY).
