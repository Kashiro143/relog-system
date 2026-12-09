# Redeem « Tir » (timeout + kill effect) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deux protocoles Protocoles 2 (« Tir », « Tir surchargé ») liés à des récompenses avec texte. Chacun met la cible en timeout Twitch, puis joue un kill effect sur l'overlay.

**Architecture:** La logique pure va dans `kos/src/protocols/kill.ts` : lecture du message, mémoire du chat récent, vérification de la cible, requête et réponse de l'API ban. Un nouveau bloc de recette `timeout` appelle `rt.timeout()`, que le moteur implémente avec `helix()` (connexion de twitch-api). Une nouvelle action de timeline `kill`, en deux variantes `feed` et `surcharge`, est dessinée par `killFx.ts` dans `TimelineView`. Le moteur joue le son et, à l'impact, renvoie le ban avec 5 s.

**Tech Stack:** Vite + TypeScript, tests `node --test` (fichiers `*.test.ts` listés dans le script `test` de `kos/package.json`), Firebase RTDB (aucun changement de règles), Twitch Helix.

**Spec:** `docs/superpowers/specs/2026-12-09-kos-tir-timeout-design.md`

## Global Constraints

- Ne pas modifier `kos/src/twitch/*`. Utiliser seulement `helix(path, init)` et `current()` de `kos/src/twitch/auth.ts`.
- Scope requis : `moderator:manage:banned_users`. Le test : `current()?.scopes.includes("moderator:manage:banned_users")`.
- Ban : `POST moderation/bans?broadcaster_id={id}&moderator_id={id}`, avec `id = current().userId`. Corps `{"data":{"user_id","duration","reason"}}`. La durée est toujours un entier de 1 à 1 209 600, **jamais 0**. Le motif fait au plus 500 caractères.
- Durées : Tir 5 s. Tir surchargé 30 s au début, puis 5 s à l'impact. Fenêtre « a parlé récemment » de 10 min. Cri de 80 caractères au plus, sans liens. Si la voix dure plus de 15 s, l'impact part quand même.
- Liste protégée par défaut : `nightbot, streamelements, streamlabs, moobot, sery_bot, fossabot, wizebot, kashiro143`. Les broadcasters, modos et VIP sont toujours protégés.
- Les boutons Tester (studio, test de la page, « ▶ Tester ») ne font **jamais** d'appel API. Claude ne lance jamais un vrai timeout.
- Ne pas toucher `obsMotion.ts`, `camera.ts`, `crowd.ts`, `motions.ts`, `studioClub.ts`, `obs/club.ts`. Ne renommer aucun type existant de `timeline.ts`.
- La mémoire du chat est séparée de la boucle des protocoles dans `handleChat`.
- Profondeur du dessin : `z-index: 50002` dans l'overlay, et `44000` dans le studio (`.editable`).
- Couleurs : cyan `#00d4ff`, violet `#7a5aff` et `#b89cff`, rouge `#ff5470`, or `#ffcc33`. Polices : Michroma, Oxanium et Share Tech Mono.
- Textes de l'interface en français. Aucun média sous droits d'auteur. Aucun e-mail, aucun jeton affiché.
- `npm test` doit passer en entier dans `kos` avant chaque commit (111 tests au départ). `git add` fichier par fichier, et jamais `reports/`, `research_notes/` ni `.superpowers/`.
- Commits terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Nom d'affichage différent du login** (par ex. un pseudo en caractères non latins, ou `Moustik42` contre `moustik42`) : la cible tapée doit être trouvée par login **ou** par nom d'affichage, sans tenir compte des majuscules. Test dans la tâche 1.
2. **Message vide, juste `@`, ou juste un emoji ou de la ponctuation** : refus « vide », sans appel API. Test dans la tâche 1.
3. **Pas connecté·e à Twitch, ou ancien jeton sans le nouveau scope** : refus clair (« Reconnecte Twitch dans Mon compte… »), sans effet ni son. Test de `banPrecheck` dans la tâche 1.
4. **« Tout couper » ou annulation pendant un Tir surchargé**, après le timeout de 30 s : le moteur renvoie le ban avec `duration: 1` pour libérer la cible. Il ne doit pas la laisser 30 s muette. Étape dans la tâche 6.
5. **Cri qui contient un lien ou `{var:x}` ou `{message}`** : le lien est retiré, et les accolades ne sont pas interprétées comme des trous à remplir. Test dans la tâche 1 (`parseShot`) et dans la tâche 2 (`fillText` ne remplit pas une deuxième fois une valeur insérée).

---

### Task 1: Logique pure du tir

**Files:**
- Create: `kos/src/protocols/kill.ts`
- Create: `kos/src/protocols/kill.test.ts`
- Modify: `kos/package.json` (ajouter `src/protocols/kill.test.ts` au script `test`)

**Interfaces:**
- Produces:
  - `export interface Shot { target: string; cry: string }`. `target` est en minuscules, sans `@`.
  - `export function parseShot(message: string): Shot`
  - `export interface Seen { login: string; userId: string; user: string; broadcaster: boolean; moderator: boolean; vip: boolean; at: number }`
  - `export class RecentChat { constructor(max = 2000); note(m: { login: string; userId: string; user: string; broadcaster: boolean; moderator: boolean; vip: boolean }, now: number): void; find(name: string, now: number, windowMs: number): Seen | null; prune(now: number, windowMs: number): void }`. `find` compare `name` au login et au nom d'affichage en minuscules.
  - `export const DEFAULT_PROTECTED: string[]` (liste des contraintes globales)
  - `export interface KillSettings { windowMin: number; protected: string[] }` et `export const KILL_DEFAULTS: KillSettings = { windowMin: 10, protected: DEFAULT_PROTECTED }`
  - `export type Refusal = "vide" | "soi-meme" | "absent" | "protege" | "connexion" | "scope" | "twitch"`
  - `export function checkTarget(shooterLogin: string, shot: Shot, recent: RecentChat, now: number, s: KillSettings): { ok: true; who: Seen } | { ok: false; reason: Refusal; text: string }`
  - `export function banPrecheck(session: { userId: string; scopes: string[] } | null): { ok: true; id: string } | { ok: false; reason: "connexion" | "scope"; text: string }`
  - `export function banRequest(broadcasterId: string, userId: string, duration: number, reason: string): { path: string; body: string }`. La durée est arrondie et bornée de 1 à 1 209 600, et le motif coupé à 500 caractères.
  - `export function banOutcome(status: number): "ok" | "retry" | "refused"`. 200 donne `ok`, 409 donne `retry`, tout le reste donne `refused`.
  - `export const REFUSAL_TEXT: Record<Refusal, string>` : les textes en français, par exemple `absent: "n'a pas parlé dans le chat depuis 10 min"`.

- [ ] **Step 1: Write the failing tests** (`kill.test.ts`, `node:test` + `assert/strict`, même style que `runner.test.ts`)
  - `parseShot("@Moustik42 prépare-toi !")` → `{ target: "moustik42", cry: "prépare-toi !" }`
  - `parseShot("Moustik42, ")` → `{ target: "moustik42", cry: "" }` (virgule de fin retirée)
  - `parseShot("")`, `parseShot("@")` et `parseShot("!!!")` → `target === ""`
  - `parseShot("x " + "a".repeat(200)).cry.length === 80`
  - `parseShot("x va voir https://evil.tld/a et www.b.fr").cry` ne contient ni `http` ni `www.`
  - `RecentChat` : `note` d'un login `moustik42` avec `user: "Moustik42"` à t=0. Ensuite `find("MOUSTIK42", 9*60000, 600000)` le trouve, `find("moustik42", 11*60000, 600000)` donne `null`, et un nom d'affichage `"ムスティク"` avec le login `musutiku` est trouvé par `find("ムスティク")`.
  - `RecentChat(3)` : après 4 `note`, la plus ancienne a disparu.
  - `checkTarget` donne chaque raison dans un cas : vide, soi-même (le login du tireur, et aussi son nom d'affichage), absent, protégé (modo, VIP, broadcaster, et `nightbot` de la liste), ok.
  - `banPrecheck(null).reason === "connexion"`, `banPrecheck({ userId: "1", scopes: ["channel:manage:redemptions"] }).reason === "scope"`, et le cas ok renvoie `id: "1"`.
  - `banRequest("9","7",0,"r")` → le corps parsé a `data.duration === 1`, `banRequest("9","7",5e9,"r")` donne `1209600`, et `path === "moderation/bans?broadcaster_id=9&moderator_id=9"`. Avec un motif de 600 caractères, le motif est coupé à 500.
  - `banOutcome(200) === "ok"`, `banOutcome(409) === "retry"`, `banOutcome(400) === "refused"`, `banOutcome(429) === "refused"`.

- [ ] **Step 2: Run** `npm test` dans `kos`. Attendu : échec, car `kill.ts` est introuvable.
- [ ] **Step 3: Implement** `kill.ts` avec les signatures ci-dessus. C'est du code pur, sans import du DOM ni de Firebase. `RecentChat` utilise une `Map` (ordre d'insertion : `delete` puis `set` à chaque `note`, et on retire la première clé quand on dépasse `max`). On indexe aussi le nom d'affichage en minuscules vers le login.
- [ ] **Step 4: Run** `npm test`. Attendu : tout passe.
- [ ] **Step 5: Commit** `kill.ts`, `kill.test.ts` et `package.json` avec le message « Tir : logique pure (cible, mémoire du chat, requête ban) ».

### Task 2: Bloc de recette « Timeout » et trous {cible} {tireur} {cri}

**Files:**
- Modify: `kos/src/protocols/recipe.ts` (`Block`, `BLOCK_LABELS`, `newBlock`, `normalizeRecipe`, `blockSummary`, `sceneIdsUsed`, `TextVars`, `fillText`)
- Test: `kos/src/protocols/recipe.test.ts`

**Interfaces:**
- Produces:
  - Le bloc `{ type: "timeout"; duration: number; impact: number; reason: string; onFail: Block[] }`. `impact` vaut 0 pour « pas de second appel ».
  - `BLOCK_LABELS.timeout = "Twitch : timeout (tir)"`
  - `newBlock("timeout")` → `{ type: "timeout", duration: 5, impact: 0, reason: "Tir K-OS de {tireur}", onFail: [] }`
  - `TextVars.shot?: { cible: string; tireur: string; cri: string }`. `fillText` remplace `{cible}`, `{tireur}` et `{cri}` par `shot`, ou laisse le trou tel quel si `shot` est absent.

- [ ] **Step 1: Write the failing tests**
  - `normalizeRecipe([{ type: "timeout", duration: 0, impact: -3, reason: 7, onFail: { a: { type: "stop" } } }])` → `[{ type: "timeout", duration: 1, impact: 0, reason: "7", onFail: [{ type: "stop" }] }]`
  - Une durée de `9e9` est ramenée à `1209600`, et un impact de `9e9` aussi. Une durée non entière (`5.6`) est arrondie à 6.
  - `fillText("{tireur} > {cible} : {cri}", { user: "A", message: "", vars: {}, shot: { cible: "B", tireur: "A", cri: "{message} {var:x}" } })` → `"A > B : {message} {var:x}"` (pas de second remplissage).
  - `sceneIdsUsed([{ type: "timeout", ..., onFail: [{ type: "scene", scene: "s1", wait: true }] }])` contient `"s1"`.
- [ ] **Step 2: Run** `npm test`. Attendu : échec.
- [ ] **Step 3: Implement.** Dans `normalizeRecipe`, il faut un `case "timeout"` à part, à cause du `onFail` imbriqué (`sub(item.onFail)`) et des bornes entières. Dans `fillText`, on remplace en un seul passage : on ajoute `cible|tireur|cri` à l'alternative de la regex existante. `blockSummary` donne `Timeout {duration} s` (avec `· impact {impact} s` si l'impact est rempli). `sceneIdsUsed` parcourt `onFail`.
- [ ] **Step 4: Run** `npm test`. Attendu : tout passe.
- [ ] **Step 5: Commit** avec le message « Tir : bloc de recette Timeout ».

### Task 3: Runner : exécuter le bloc Timeout

**Files:**
- Modify: `kos/src/protocols/runner.ts`
- Test: `kos/src/protocols/runner.test.ts`

**Interfaces:**
- Consumes: le bloc `timeout` et `TextVars.shot` de la tâche 2.
- Produces:
  - `Runtime.timeout(b: Extract<Block, { type: "timeout" }>, reason: string): Promise<{ ok: true; shot: { cible: string; tireur: string; cri: string } } | { ok: false; text: string }>`. `reason` est déjà rempli.
  - `RunResult` gagne `"refused"`.
  - Après un timeout réussi, `tv()` porte `shot`, pour tous les blocs suivants et pour les scènes. Le runner l'expose aussi en `rt.shot` (champ optionnel `shot?` du Runtime, écrit par le runner) pour que le moteur le lise dans `buildTimeline`.

- [ ] **Step 1: Write the failing tests** (le faux Runtime de `makeRt` gagne une option `timeout?: "ok" | "fail"`, et sa méthode `timeout` note `timeout {duration}`)
  - ok : `[timeout, speak "{tireur} vise {cible}"]` avec un shot `{ cible: "B", tireur: "A", cri: "" }` → les appels donnent `["timeout 5", "act speak A vise B"]`, et le résultat est `"done"`.
  - échec : `[timeout(onFail: [speak "raté {user}"]), speak "jamais"]` → les appels donnent `["timeout 5", "act speak raté Test"]`, le résultat est `"refused"`, et un log contient le texte de refus.
  - Un timeout dans un `repeat` de 2 avec échec s'arrête au premier passage.
- [ ] **Step 2: Run** `npm test`. Attendu : échec.
- [ ] **Step 3: Implement** le `case "timeout"` dans `runBlock`. Il remplit `reason` avec `fillText`, appelle `rt.timeout`, et en cas de succès il écrit `rt.shot`. En cas d'échec, il fait `rt.log("info", text)`, puis `runList(b.onFail)`, puis `return "refused"`.
- [ ] **Step 4: Run** `npm test`. Attendu : tout passe.
- [ ] **Step 5: Commit** avec le message « Tir : le runner exécute le bloc Timeout ».

### Task 4: Action de timeline « kill »

**Files:**
- Modify: `kos/src/protocols/timeline.ts` (`TlAction`, `normalizeTimeline`, `endOf`, nouvelles constantes et fabrique)
- Test: `kos/src/protocols/timeline.test.ts`

**Interfaces:**
- Produces:
  - `TlAction` gagne `Base & { type: "kill"; variant: "feed" | "surcharge"; shooter: string; target: string; cry: string; duration: number } & SoundFields`. `SoundFields` est le son joué à l'impact (feed : à `t`), avec `sound: ""` pour le son de secours.
  - `export const KILL_MS = { feed: 4000, surcharge: 9000 }`, `export const KILL_IMPACT_MS = 3600` (surcharge, temps de timeline après `a.t`) et `export const KILL_VOICE_MAX_MS = 15000`
  - `export function killAt(id: string, t: number, variant: "feed" | "surcharge"): TlAction` → `shooter: "{tireur}"`, `target: "{cible}"`, `cry: "{cri}"`, `duration: 5`, `sound: ""`, `name: ""`, `volume: 1`, `wait: false`
  - `isHold` ne change pas (`kill` ne suspend pas la timeline).

- [ ] **Step 1: Write the failing tests**
  - `normalizeTimeline({ actions: [{ id: "k", t: -5, type: "kill", variant: "x" }] })` → l'action a `t: 0`, `variant: "feed"`, les textes par défaut de `killAt` et `duration: 5`.
  - Avec `variant: "surcharge"`, `length >= 9000` (`endOf` compte `KILL_MS[variant]`).
  - `publicTimeline` garde les actions `kill`.
- [ ] **Step 2: Run** `npm test`. Attendu : échec.
- [ ] **Step 3: Implement** la branche `kill` dans la normalisation des actions (textes coupés à 120 caractères, `cry` à 80). Ajouter `endOf`, et `killAt` à côté de `smokeAt`.
- [ ] **Step 4: Run** `npm test`. Attendu : tout passe.
- [ ] **Step 5: Commit** avec le message « Tir : action de timeline kill ».

### Task 5: Dessin du kill effect (overlay et studio)

**Files:**
- Create: `kos/src/protocols/killFx.ts`
- Modify: `kos/src/protocols/timelineView.ts` (créer `killFx` dans le constructeur, appeler `render` dans `render()`, et `clear` dans `load`/`clear`)

**Interfaces:**
- Consumes: l'action `kill`, `KILL_MS` et `KILL_IMPACT_MS` de la tâche 4.
- Produces: `export function killFx(root: HTMLElement): { render(actions: TlAction[], t: number, realMs: number, held: boolean): void; clear(): void }`

- [ ] **Step 1: Implement `killFx`.** On reprend les maquettes `.superpowers/brainstorm/1313-1796810351/content/kill-effet-v3.html` (carte A) et `tir-surcharge-v3.html` (visuel), en éléments DOM créés une seule fois par action active. C'est piloté par le temps local `lt = t - a.t` : le dessin est **déterministe en `lt`**, sans animations CSS lancées une fois, pour que l'overlay qui se reconnecte reprenne au bon endroit.
  - Feed : on entre de 0 à 300 ms, on reste, on sort de `KILL_MS.feed - 400` à `KILL_MS.feed`. Le texte : `shooter` en cyan, une icône SVG d'arme simple, `target` en rouge barré, et `{duration} s`.
  - Surcharge : charge de 0 à 3000 (voile sombre, 40 particules qui convergent, viseur et `⌁ SURCHARGE ⌁ ⌖ {target}`, cri en haut en Michroma), silence de 3000 à `KILL_IMPACT_MS`, puis impact : écran blanc qui s'éteint en 2,5 s, dôme, onde, fissures SVG, secousse de 1,6 s sur la racine du calque, « ANNIHILÉ·E / par {shooter} » à `+600`, et kill feed doré `⚡ SURCHARGÉ`, jusqu'à `KILL_MS.surcharge`.
  - Quand `held` est vrai (la voix parle) et que `lt < 3000`, les particules et le viseur bouclent sur `realMs`, et la charge ne s'arrête pas.
  - `z-index` : 50002, ou 44000 si la racine a `.editable`. Les polices et les couleurs viennent des contraintes globales.
- [ ] **Step 2: Brancher dans `TimelineView.render`** : `this.kill.render(this.tl.actions, t, real, live.talking)` quand `this.plan === "all" || live.fx`.
- [ ] **Step 3: Verify in browser** : `preview_start kos-dev`, puis ouvrir le studio Protocoles. Ajouter une action Kill à la main (après la tâche 7), ou passer temporairement par la console sur une scène de test. Vérifier les deux variantes à 0, 1,5, 3,8, 5 et 8,5 s avec des captures, et que la console n'a pas d'erreur.
- [ ] **Step 4: Run** `npm test` (rien ne doit casser).
- [ ] **Step 5: Commit** avec le message « Tir : dessin du kill effect ».

### Task 6: Moteur : mémoire du chat, appel Twitch, impact, son de secours

**Files:**
- Create: `kos/src/protocols/boomSynth.ts`
- Modify: `kos/src/protocols/engine.ts`

**Interfaces:**
- Consumes: `RecentChat`, `checkTarget`, `parseShot`, `banPrecheck`, `banRequest`, `banOutcome`, `KILL_DEFAULTS` et `REFUSAL_TEXT` (tâche 1), `Runtime.timeout` et `rt.shot` (tâche 3), l'action `kill`, `KILL_IMPACT_MS` et `KILL_VOICE_MAX_MS` (tâche 4).
- Produces:
  - `export function playNukeBoom(volume: number): void` dans `boomSynth.ts`. C'est le portage de `boom()` en variante `nuke`, avec `master()`, `verb()`, `brown()`, `dist()`, `env()`, `sub()`, `crack()`, `body()`, `rumble()` et `crackles()` de `tir-surcharge-v4.html`. Un seul `AudioContext` paresseux.
  - `EngineSettings.kill: KillSettings` (défaut `KILL_DEFAULTS`).
  - `ProtocolEngine.trigger(p, user, message, extraScenes?, chat?: ChatMessage)`. Le `Job` gagne `chat?: ChatMessage` et `shot?: { userId: string; impact: number }`.

- [ ] **Step 1: Mémoire du chat.** Dans `handleChat`, la première ligne est `this.noteChat(m)` (méthode privée séparée qui appelle `recent.note(m, Date.now())`, plus un `prune` au plus une fois par minute). Elle s'exécute avant le `captureReward` et la boucle. Le `trigger` du chat passe `m` en dernier argument.
- [ ] **Step 2: `Runtime.timeout` dans `runJob`.**
  - Sans `job.chat` (test) : log `"(test) timeout simulé : {cible} {duration} s"`, puis renvoyer ok avec le shot venant de `parseShot(job.message)`. Le `cible` est la cible tapée, ou `"Cible"` si elle est vide.
  - Avec chat : `parseShot`, puis `checkTarget(job.chat.login, …)` (le nom d'affichage du tireur est aussi refusé comme cible), puis `banPrecheck(current())`. Ensuite `helix(path, { method: "POST", headers: { "Content-Type": "application/json" }, body })` avec `banRequest(id, who.userId, b.duration, reason)`. Pour `retry`, un seul nouvel essai après 1 s.
  - Un refus donne `{ ok: false, text: "✗ Tir de {tireur} sur {cible} refusé : {raison} · à rembourser" }`.
  - Un succès donne un log `"🎯 {tireur} → {cible} : timeout {duration} s"`, et si `b.impact > 0`, `job.shot = { userId, impact: b.impact }`.
- [ ] **Step 3: Textes et son des scènes.** `buildTimeline` remplit `shooter`, `target` et `cry` des actions `kill` avec `fillText`, en passant `shot: rt.shot`. Il faut donc passer `rt.shot` jusqu'à `buildTimeline`, depuis `playScene`.
- [ ] **Step 4: Impact dans `playTimeline`.**
  - Pour chaque action `kill`, on calcule le moment de son son : feed à `a.t`, surcharge à `a.t + KILL_IMPACT_MS`. On l'insère dans la boucle des actions comme une action virtuelle propre au moteur, triée par `t`, jamais publiée.
  - À ce moment-là : jouer `a.sound` avec `playSound`, ou à défaut, pour surcharge seulement, `playNukeBoom(this.settings.volume * a.volume)`. Si `job.shot?.impact`, renvoyer le ban avec `duration: job.shot.impact`. En cas d'échec, seulement un log : on ne coupe pas l'effet.
  - Une voix (`speak`) qui suspend la timeline plus de `KILL_VOICE_MAX_MS` pendant une charge de surcharge est coupée (`speechSynthesis.cancel()`), et la timeline reprend.
- [ ] **Step 5: Libérer la cible à l'annulation.** Dans `stopAll()` et à l'annulation d'un job qui a `shot` non consommé (impact pas encore joué) : renvoyer le ban avec `duration: 1`, et consigner « cible libérée ».
- [ ] **Step 6: Run** `npm test` et `npx tsc --noEmit` dans `kos`. Attendu : tout passe, sans erreur de type.
- [ ] **Step 7: Commit** `engine.ts` et `boomSynth.ts` avec le message « Tir : le moteur lance le timeout, l'impact et le son ».

### Task 7: Éditeurs, réglages et modèles

**Files:**
- Modify: `kos/src/protocols/recipeView.ts` (formulaire du bloc `timeout` : durée en s, impact en s avec « 0 = aucun », motif, sous-liste « Si refusé »)
- Modify: `kos/src/protocols/studio.ts` (bouton `+ Kill` à côté de `+ Fumigène`, champs de l'action : variante, tireur, cible, cri, durée affichée, son avec le même sélecteur que l'action son de `actionFields.ts`, et un bouton « Essayer » qui joue l'effet dans l'aperçu)
- Modify: `kos/src/protocols/model.ts` (modèles)
- Modify: `kos/src/pages/protocoles.ts` et `kos/protocoles.html` (options `tir` et `tir-surcharge` dans `#new-tpl`, réglages du tir)

**Interfaces:**
- Consumes: `newBlock("timeout")`, `killAt`, `KillSettings`, `KILL_DEFAULTS`.
- Produces: `export function tirTemplate(id: string, variant: "feed" | "surcharge"): { protocol: Protocol; scene: Scene }` dans `model.ts`.
  - **Tir** : déclencheur `{ kind: "reward", rewardId: "", label: "Tir" }`, `cooldown: 0`, `maxChars: 250`, `format: 2`. La recette est `[timeout(5, impact 0), scene(s, wait)]`. La scène `Kill · feed` contient `killAt(…, 0, "feed")`.
  - **Tir surchargé** : label `"Tir surchargé"`. La recette est `[timeout(30, impact 5), scene(s, wait)]`. La scène `Kill · surchargé` contient `killAt(…, 0, "surcharge")` et une action `speak` à `t: 800`, avec le texte `"{cri}"`, `DEFAULT_VOICE`, `rate: 0.8`, `pitch: 0.6` et `caption: false`.

- [ ] **Step 1: Write the failing test** dans `recipe.test.ts` :
  - `tirTemplate("x","surcharge")` : la recette normalisée est inchangée.
  - La scène contient une action `kill` `surcharge` et un `speak` `{cri}`.
  - `sceneIdsUsed(recette)` contient `scene.id`.
- [ ] **Step 2: Run** `npm test`. Attendu : échec, puis implémenter `tirTemplate`, puis relancer. Attendu : tout passe.
- [ ] **Step 3: Implement les éditeurs** (recipeView, studio) en suivant les formulaires voisins (`repeat` pour la sous-liste, `smoke` pour le bouton et les champs).
- [ ] **Step 4: Réglages.**
  - Dans le panneau des réglages du moteur : « Tir : a parlé depuis (min) » (de 1 à 60, défaut 10) et une zone « Pseudos jamais visés » (un par ligne, au plus 200).
  - Les deux s'enregistrent dans `settingsRef` sous `kill: { windowMin, protected }`, et se lisent dans `onValue(settingsRef)` vers `engine.settings.kill`, avec `KILL_DEFAULTS` si absent.
  - Un texte d'aide sous le modèle : « Crée la récompense sur Twitch avec texte obligatoire, sans "ignorer la file", puis lie-la. »
  - Si `current()?.scopes` n'inclut pas le scope, un avertissement apparaît : « Reconnecte Twitch dans Mon compte pour autoriser les timeouts. »
- [ ] **Step 5: Verify in browser** (émulateur RTDB et config vite de test, comme dans les exemples du dossier `emu` du scratchpad cité dans la consigne de la session).
  - Créer les deux modèles et les tester avec « ▶ Tester » et le texte `Moustik42 prépare-toi`.
  - Vérifier le journal « (test) timeout simulé », l'effet feed puis l'effet surchargé dans l'aperçu (attente de la voix, puis impact, puis son « Nucléaire »), et l'enregistrement des réglages.
  - Prendre des captures. Ensuite, remettre `.claude/launch.json` en état et arrêter l'émulateur.
- [ ] **Step 6: Run** `npm test` et `npx tsc --noEmit`. Attendu : tout passe.
- [ ] **Step 7: Commit** les fichiers modifiés, un par un, avec le message « Tir : éditeurs, réglages et modèles Tir / Tir surchargé ».

### Task 8: Mise en ligne et rapport

- [ ] **Step 1:** `git fetch`, puis `git log origin/main..master`. Il ne doit y avoir **que** les commits de ce plan, plus 0f2ae06 et ceux d'autres sessions déjà publiés. S'il y a un commit non publié d'une autre session, demander à Kashiro avant de pousser.
- [ ] **Step 2:** Demander à Kashiro l'accord pour la mise en ligne, puis `git push origin master:main`.
- [ ] **Step 3:** Vérifier `https://api.github.com/repos/kashiro143/relog-system/actions/runs?per_page=1` (`conclusion: success`), puis que `protocoles.html` sur le site répond 200.
- [ ] **Step 4:** Envoyer « fini, commité » à protocoles-refonte (`local_841dc3a2-4098-4e1b-895a-28ccca0ec4fd`). Noter dans le dossier de notes partagé ce qui a été livré.
- [ ] **Step 5:** Rapport court en français. Il dit ce qui reste à essayer en vrai :
  - la reconnexion Twitch (nouveau scope, quand twitch-api l'a livré) ;
  - la création et le lien des deux récompenses ;
  - **un vrai timeout sur un compte de test que Kashiro choisit** ;
  - l'effet dans OBS ;
  - un son importé.
