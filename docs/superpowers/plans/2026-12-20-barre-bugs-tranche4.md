# Barre K-OS, tranche 4 : K-OS Défense en vraies fenêtres (Tauri) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un programme Windows léger ouvre chaque panne achetée dans une vraie fenêtre, par-dessus le jeu de Kashiro.

**Architecture:** La coque Tauri (`kos/src-tauri/`) est une petite fenêtre qui affiche la page `defense.html` déjà en ligne. Dans la coque, cette page ouvre une fenêtre Windows par panne au lieu de la dessiner dans la page. Elle reste seule reliée à Firebase : les fenêtres de panne reçoivent leur contenu et renvoient les clics par les événements Tauri. Le côté Rust se limite aux fenêtres et à la liste des adresses permises.

**Tech Stack:** Tauri 2 (Rust stable MSVC, WebView2, déjà présent), `@tauri-apps/api` 2.13, `@tauri-apps/cli` 2.13, `tauri-plugin-single-instance`, Vite, TypeScript, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-18-barre-bugs-intrusion-design.md` (§3, étape B ; non-objectifs ; contraintes).

## Global Constraints

- Une panne = une fenêtre **sans bordure, toujours au premier plan**, placée au hasard sur l'**écran principal**. Au plus 20.
- Le programme ouvre des fenêtres K-OS et rien d'autre : ni souris, ni clavier, ni fichiers, ni micro, ni fond d'écran, ni jeu. Pas de démarrage avec Windows.
- Fermer le programme rend la main au mode « Défense absente », sans casser le live. La page web `defense.html` continue de marcher seule dans un navigateur, à l'identique.
- Une panne disparaît au bout de 60 s. Présence toutes les 20 s. Heures comparées avec `serverNow()`.
- Limite connue : rien ne passe par-dessus un jeu en plein écran **exclusif**. En plein écran fenêtré, ça marche.
- **Ne pas déguiser la webview** : si Google refuse la connexion, pas de faux navigateur (user-agent), on passe au jumelage (tâche 3).
- Textes : pas de « iel », nommer Kashiro ; aucun mot de Twitch.
- Ne pas modifier OBS. Ne rien publier sans l'accord de Kashiro. `git add` fichier par fichier. `kos/src-tauri/target/` et `kos/src-tauri/gen/` ne sont pas commités.

## Review Focus

1. La webview ralentit les minuteries d'une page cachée derrière le jeu : une panne de 60 s resterait affichée. Le rendu de la coque bat avec `startHeartbeat` (tâche 2, essai à 6 minutes).
2. Kashiro tape au clavier dans son jeu quand 8 fenêtres s'ouvrent : aucune touche ne doit partir dans une fenêtre, le jeu garde le focus (`focusable: false`, essai en tâche 1).
3. La fenêtre principale se recharge ou perd la connexion Google : les fenêtres de panne ouvertes ne doivent pas rester orphelines (tâche 2, étape 4).
4. Une fenêtre ne s'ouvre pas : la panne s'affiche dans la fenêtre principale, sinon elle serait irréparable (test `planWindows`, `failed`, tâche 2).
5. Écran à 125 ou 150 %, ou deuxième écran à gauche : la fenêtre reste entière dans l'écran principal (test `placeWindow`, tâche 2).

## Choix faits dans ce plan

- **La coque affiche le site en ligne**, pas une copie embarquée. Une mise à jour du site suffit, il ne faut pas réinstaller le programme, et Firebase accepte déjà ce domaine. En contrepartie, seules les pages sous `https://kashiro143.github.io/relog-system/` ont le droit de piloter les fenêtres, et seulement pour les ouvrir, les montrer et les fermer.
- **Les fenêtres de panne n'ont ni Firebase ni compte.** Vingt connexions en plein live seraient lourdes, et un seul endroit décide.
- **Le programme est pour le PC de Kashiro.** Il n'est ni signé ni distribué aux autres membres.

## File Structure

- `kos/src-tauri/` : `Cargo.toml`, `build.rs`, `tauri.conf.json`, `capabilities/defense.json`, `icons/`, `src/main.rs`, `src/urls.rs` (adresses permises, avec ses tests Rust).
- `kos/src/barre/faultView.ts` : dessine une panne (sorti de `defense.ts`), partagé par la page et les fenêtres.
- `kos/src/barre/shellWindows.ts` : logique pure, quelles fenêtres ouvrir ou fermer, et où. Testée.
- `kos/src/barre/shell.ts` : pont Tauri (ouvrir, montrer, détruire, événements). Chargé seulement dans la coque.
- `kos/defense-fault.html`, `kos/src/pages/defenseFault.ts` : contenu d'une fenêtre de panne.

---

### Task 0 : Installer les outils (Kashiro)

- [ ] **Step 1 :** Kashiro lance ces deux commandes l'une après l'autre dans PowerShell. La première ouvre une demande d'administrateur, dure plusieurs minutes et prend plusieurs Go sur C: (55 Go libres le 2026-12-20).

```powershell
winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

```powershell
winget install --id Rustlang.Rustup -e
```

- [ ] **Step 2 :** vérifier. Run : `~/.cargo/bin/rustc -vV`. Expected : `host: x86_64-pc-windows-msvc`. Et `vswhere -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64` nomme Build Tools 2022.

### Task 1 : L'essai court

**Files:** Create `kos/src-tauri/**` ; Modify `kos/package.json` (devDependency `@tauri-apps/cli`, dependency `@tauri-apps/api`, script `"tauri": "tauri"`), `kos/.gitignore`.

**Interfaces — Produces:** fenêtre `main` (420 × 260, titre « K-OS Défense », barre de titre normale, pas au premier plan) ; `urls::is_kos(&Url) -> bool` et `urls::is_sign_in(&Url) -> bool` ; capacité pour les fenêtres `main` et `fault-*`.

- [ ] **Step 1 : tests Rust de `urls.rs`, d'abord en échec** (`cargo test` dans `kos/src-tauri`) :
  - `is_kos` : vrai pour `https://kashiro143.github.io/relog-system/defense.html` ; faux pour `https://kashiro143.github.io/autre/`, `https://kashiro143.github.io.evil.com/relog-system/`, `http://kashiro143.github.io/relog-system/` ; `http://localhost:5173/` seulement en debug.
  - `is_sign_in` : vrai pour `https://relog-system.firebaseapp.com/__/auth/handler` et `https://accounts.google.com/…` ; faux pour `https://accounts.google.com.evil.com/`.
- [ ] **Step 2 : `main.rs`.** Crée `main` en Rust avec `WebviewUrl::External` : `http://localhost:5173/defense.html` en debug, l'adresse en ligne en release. `on_navigation` : `is_kos` seul. `on_new_window` : crée une fenêtre `signin-{n}` avec `window_features(features)` si `is_sign_in`, sinon refuse. Single-instance : un second lancement remet `main` devant. À la destruction de `main`, le programme se termine.
- [ ] **Step 3 : `capabilities/defense.json`.** `windows: ["main", "fault-*"]`, `remote.urls: ["https://kashiro143.github.io/relog-system/*"]`, permissions : `core:event:default`, `core:window:default`, `core:webview:default`, `core:webview:allow-create-webview-window`, `core:window:allow-show`, `core:window:allow-destroy`. Une capacité à part pour `http://localhost:5173/*`, incluse seulement en debug. Les fenêtres `signin-*` n'ont aucun droit.
- [ ] **Step 4 : `cargo test` et `npx tauri build --debug --no-bundle`.** Expected : tests verts, un `.exe` dans `target/debug`. La première compilation est longue : la lancer en tâche de fond.
- [ ] **Step 5 : répondre à quatre questions, résultats écrits dans ce plan.**

| Question | Comment | Réussi si | Sinon |
|---|---|---|---|
| A. Google accepte la connexion ? | Kashiro se connecte dans la fenêtre, puis ferme et relance | connecté, et toujours connecté au relancement | tâche 3 (jumelage) |
| B. La page en ligne peut ouvrir une fenêtre ? | build release, ouverture demandée par `eval` depuis Rust | la fenêtre s'ouvre | les pages sont embarquées (`frontendDist: ../dist`), et la tâche 3 devient nécessaire |
| C. 8 fenêtres d'un coup, c'est léger ? | mesurer le temps et la mémoire de `msedgewebview2.exe` | 8 visibles en moins de 3 s, moins de 500 Mo de plus | réserve de 8 fenêtres créées au démarrage, cachées puis réutilisées |
| D. Par-dessus le jeu, sans voler le clavier ? | Kashiro, jeu en plein écran fenêtré, tape pendant l'ouverture, puis clique ✕ | fenêtres visibles, aucune touche perdue, le clic marche | si le clic ne passe pas avec `focusable: false`, garder `focus: false` seul et le dire à Kashiro |

**Résultats (2026-12-20)**
- **A : oui.** Kashiro a réussi à se connecter dans le programme. La tâche 3 (jumelage) est abandonnée.
- **B : oui.** Tauri ne compare que le domaine d'une page distante, jamais son chemin : la capacité vise `https://kashiro143.github.io`, et un garde de navigation dans `main.rs` tient toutes les fenêtres (sauf `signin-*`, sans droits) sous `/relog-system/`. Vérifié : une navigation vers un autre chemin est refusée.
- **C : oui.** 8 fenêtres créées en 1,4 s, +231 Mo (95 → 326). Mais chaque page animée coûte du processeur (environ 1,2 s par seconde pour 9 pages `defense.html` entières, chargement compris) : les fenêtres de panne n'importent pas le fond animé de `theme.css`, à remesurer en tâche 2.
- **D : oui.** Essayé par Kashiro avec un vrai jeu ; le clic sur ✕ marche avec `focusable: false`.
- **Tâche 2, remesuré :** 8 pannes ouvertes = 244 Mo en tout (109 au repos) et 0,24 s de processeur par seconde (0,02 au repos).

- [ ] **Step 6 :** commit (`kos/src-tauri` sans `target` ni `gen`, `package.json`, `package-lock.json`, `.gitignore`). **Arrêt : dire les quatre résultats à Kashiro** avant de continuer.

### Task 2 : Une vraie fenêtre par panne

**Files:** Create `faultView.ts`, `shellWindows.ts`, `shellWindows.test.ts`, `shell.ts`, `defense-fault.html`, `pages/defenseFault.ts` ; Modify `pages/defense.ts`, `defense.html`, `vite.config.ts` (entrée `defenseFault`), `package.json` (test).

**Interfaces — Produces:**

```ts
// faultView.ts
export interface FaultView { el: HTMLElement; update(f: Fault, left: number, busy: boolean, error: string): void }
export function createFaultView(f: Fault, on: { close(): void; answer(choice: number): void }): FaultView;

// shellWindows.ts (pur)
export const SIZE = { popup: { w: 380, h: 190 }, captcha: { w: 640, h: 300 } };
export interface Area { x: number; y: number; w: number; h: number }   // zone de travail, pixels logiques
export const labelOf: (f: Fault) => string;                              // "fault-f03-b17"
export function logicalArea(m: { position: XY; size: WH; scaleFactor: number }): Area;
export function planWindows(open: ReadonlySet<string>, failed: ReadonlySet<string>, live: Fault[]): { open: Fault[]; close: string[]; inPage: Fault[] };
export function placeWindow(kind: Fault["kind"], area: Area, taken: Area[], rng: () => number): { x: number; y: number };

// shell.ts
export function createShell(act: { close(f: Fault): Promise<void>; answer(f: Fault, i: number): Promise<void> }): { sync(live: Fault[], now: number): Fault[] };  // rend les pannes à dessiner dans la page
```

Événements : fenêtre → `main` : `fault:ready` `{label}`, `fault:close` `{label}`, `fault:answer` `{label, choice}` ; `main` → fenêtre : `fault:state` `{f, left, busy, error}`.

- [ ] **Step 1 : tests de `shellWindows.ts`, d'abord en échec** (`node --test src/barre/shellWindows.test.ts`) :
  - `labelOf` ne contient que `[a-zA-Z0-9-]` ; la même place avec une autre attaque donne un autre nom.
  - `planWindows` : ouvre les nouvelles, ne rouvre pas celles déjà ouvertes, ferme celles qui ne sont plus dans `live` ; une panne de `failed` est dans `inPage`, jamais dans `open`.
  - `placeWindow` : avec `rng` à 0 et à 0,999, la fenêtre est entière dans la zone, y compris pour une zone à `x: -1920` et une zone 1280 × 680.
  - `placeWindow` : 8 pop-ups sur 1920 × 1040 ne se cachent jamais à plus de 50 % (12 essais au hasard, garder le moins recouvert).
  - `logicalArea` : 2880 × 1620 à 1,5 donne 1920 × 1080.
- [ ] **Step 2 :** implémenter, tests verts, `npx tsc --noEmit`.
- [ ] **Step 3 : sortir `faultView.ts` de `defense.ts`** sans rien changer à la page : mêmes classes, mêmes textes, focus gardé, « ÉCHEC. Nouvelle question. ». Vérifier avec `barre.html?demo=1` et `defense.html?demo=1` dans le navigateur.
- [ ] **Step 4 : `shell.ts`.**
  - Au démarrage, détruit toute fenêtre `fault-*` restée d'un chargement précédent.
  - Options : `url` absolue vers `defense-fault.html`, `decorations: false`, `alwaysOnTop: true`, `skipTaskbar: true`, `resizable: false`, `focus: false`, `focusable: false`, `visible: false`, `backgroundColor` du panneau, `shadow: false`.
  - Sur `fault:ready` : envoie l'état, puis `show()`. Sans `fault:ready` au bout de 5 s, ou sur `tauri://error` : détruit la fenêtre et passe la panne dans `failed`.
  - `sync` renvoie l'état à chaque fenêtre ouverte. Un clic pendant une réparation en cours est ignoré.
- [ ] **Step 5 : `defense-fault.html` et `defenseFault.ts`.** Aucun import Firebase. Dessine `createFaultView` en plein cadre. Un pseudo de 40 caractères et le texte le plus long tiennent sans défilement. Pas de menu au clic droit.
- [ ] **Step 6 : `defense.ts` dans la coque** (`isTauri()`, `shell.ts` chargé par import dynamique) : `body.shell` cache l'intro, garde les témoins, l'en-tête d'intrusion, « Tout arrêter » et « Système stable » ; les pannes passent par `shell.sync`, celles rendues s'affichent dans la page. Le rendu bat avec `startHeartbeat(render, 1000)` au lieu de `setInterval`.
- [ ] **Step 7 : essais en démo dans la coque de debug** : `defense.html?demo=1` dans `main` et une deuxième fenêtre `barre.html?demo=1` ouverte par `main.rs` en debug seulement. Vérifier : `popups` ouvre 8 fenêtres, ✕ en ferme une et le stream montre « RÉPARÉ » ; captcha faux puis juste ; intrusion, les deux fins ; « Tout arrêter » ferme tout ; F5 sur `main` pendant une panne, aucune fenêtre en double ni orpheline ; programme caché plus de 6 minutes, une panne disparaît bien à 60 s ; fermer `main` ferme tout.
- [ ] **Step 8 :** `npx tsc --noEmit`, `npm test`, `vite build` vers un dossier temporaire, `cargo test`. Commit.

### Task 3 : Le jumelage par code *(seulement si A ou B échoue)*

**Files:** Create `kos/src/barre/pair.ts`, `pair.test.ts` ; Modify `firebase/database.rules.json`, `firebase/rules.test.mjs`, `pages/defense.ts`, `pages/barreDock.ts`, `barre-dock.html`.

**Principe :** le programme se connecte en anonyme et affiche un code. Kashiro le tape dans le dock, déjà connecté. Ce programme peut ensuite **réparer des pannes et rien d'autre**.

**Interfaces — Produces:** `newCode(rng): string` (8 caractères parmi `ABCDEFGHJKMNPQRSTUVWXYZ23456789`) ; `cleanCode(text): string | null` (minuscules, espaces et tiret acceptés) ; données `relog/barrePair/{code}` = `{uid, at, actor?}` et `relog/barre/{membre}/defense/device` = `uid`.

- [ ] **Step 1 : tests des règles, d'abord en échec** :
  - un anonyme crée un code pour son propre `uid` ; il ne peut ni prendre le code d'un autre, ni lister `barrePair`, ni écrire `actor` ;
  - le membre lit le code, écrit son propre `actor` et `defense/device` ; refusé si le code a plus de 5 minutes ;
  - l'appareil jumelé écrit `defense/seen`, supprime une panne, change `n` d'un captcha existant, et supprime `faults` et `intrusion` (« Tout arrêter ») ;
  - il ne peut pas créer une panne, ni écrire `event`, `rewards`, `current` ou `intrusion`, ni toucher un autre membre ; un anonyme non jumelé ne peut rien ; après « Dissocier », l'appareil ne peut plus rien.
- [ ] **Step 2 :** règles, puis `pair.ts` avec ses tests (`newCode`, `cleanCode("ab2d-ef3g")` → `"AB2DEF3G"`, `cleanCode("O0I1")` → `null`).
- [ ] **Step 3 :** coque : écran « Tape ce code dans le dock », nouveau code toutes les 5 minutes, retour à cet écran après une dissociation. Dock : champ « Relier le programme » et bouton « Dissocier ».
- [ ] **Step 4 :** `npm test`, `tsc`, tests des règles. Commit. Les règles attendent l'accord de Kashiro.

### Task 4 : L'installateur et la mise en service

**Files:** Modify `kos/src-tauri/tauri.conf.json` (`bundle.targets: ["nsis"]`, `nsis.installMode: "currentUser"`, nom « K-OS Défense », icônes) ; Modify `kos/src/pages/barreDock.ts` (le message « Ouvre d'abord K-OS Défense » cite la page et le programme).

- [ ] **Step 1 :** icônes avec `npx tauri icon` à partir d'un dessin K-OS original (bouclier).
- [ ] **Step 2 :** relire tout le diff (auto-relecture, le dire à Kashiro). Vérifications complètes. Commit.
- [ ] **Step 3 : demander à Kashiro** avant de publier le site (et les règles si la tâche 3 a eu lieu). Le site part **avant** l'installateur : la coque affiche les pages en ligne.
- [ ] **Step 4 :** `npx tauri build`. Kashiro lance lui-même l'installateur, dans `kos/src-tauri/target/release/bundle/nsis/`.
- [ ] **Step 5 : essai réel par Kashiro** : programme ouvert, témoin « Défense : connectée » dans le dock, « Tester » sur la pluie de pop-ups et le captcha, une intrusion en jouant, puis programme fermé : le témoin passe à « absente » en moins de 45 s et le live continue.
