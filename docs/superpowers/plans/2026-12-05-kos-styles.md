# Styles K-OS (interface + overlay) — plan de construction

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** 9 styles au choix dans Mon compte. Le style choisi habille l'interface K-OS et tous les panneaux de l'overlay du streamer.

**Architecture :** un catalogue de styles sans Firebase (`styles.ts`), utilisé par `prefs.ts` (interface) et par un module overlay. Ce module lit le style du propriétaire de l'overlay et pose `data-ov-style` sur `<html>`. Les panneaux remplacent leurs valeurs en dur par des variables `--ov-*`, avec la valeur Cockpit actuelle en repli. Une feuille `ovStyles.css` définit ces variables par style, plus quelques ornements propres à chacun.

**Tech Stack :** Vite + TypeScript, Firebase RTDB, `node --test`, Google Fonts (OFL).

**Spec :** `docs/superpowers/specs/2026-12-05-kos-styles-design.md` (avec les maquettes `.superpowers/brainstorm/792-1796499256/content/styles-overlay.html` et `styles-extra.html`. Ne pas reproduire la carte « BD encrée » : elle est écartée).

## Global Constraints

- 9 ids, dans cet ordre : `cockpit`, `terminal`, `holo`, `fantasy`, `sobre`, `cloudy`, `minimal`, `arcade`, `cozy`. Valeur inconnue → `cockpit`.
- Noms affichés : Cockpit, Terminal, Holo verre, Fantasy, Sobre, Cloudy, Minimal, Arcade rétro, Cozy.
- Cockpit reste identique à aujourd'hui, au pixel près : chaque `var(--ov-x, …)` a pour repli la valeur actuelle exacte.
- Polices : liens Google Fonts uniquement, chargés seulement pour le style actif. Aucun fichier de police dans le dépôt.
- L'overlay suit le style du **propriétaire de l'overlay** (`kernel.actorId`), jamais celui de la personne connectée.
- Les couleurs qui ont un sens (ok vert, raté rouge, règle jaune, couleur du membre `--c`/`--uc`) restent distinctes dans chaque style.
- Hors périmètre : Bureau (`desk*`), Protocoles/Club (`protocols/*`, `stage`, `protocoles.html`), Forge, Starting soon, pages publiques.
- `git status` avant de toucher `prefs.ts`, `theme.css`, `overlay.ts`, `*Display.ts`. Commits fichier par fichier avec `git add`, terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Ne jamais ajouter `reports/`, `research_notes/`, `.superpowers/`.
- Règles Firebase : modifiées et testées, **jamais publiées**.
- Textes en français simple.

## Review Focus

1. Un overlay ouvert sur le PC d'un streamer A connecté (ou en aperçu Disposition) doit afficher le style de l'acteur de l'overlay, pas `getPrefs().theme` du navigateur. Test : `overlayStyle` n'importe pas `prefs.ts`, et Task 3 le vérifie à la main avec deux comptes dans l'émulateur.
2. Un changement de style pendant le live doit s'appliquer sans recharger la source, et l'ancienne police doit être retirée. Test : `fontHref` (Task 1). La vérification en direct se fait en Task 4.
3. Une valeur de style absente ou inconnue en base (ancien compte, faute de frappe) donne Cockpit, sans erreur. Test : `cleanStyle` (Task 1) et règles (Task 2).
4. Un message Terminal envoyé avec l'ancien skin (`classic`/`techwear`, ou sans skin) s'affiche toujours. `auto` + Cockpit = Classique au pixel près. Test : `termSkinClass` (Task 5).
5. Sur un style clair, les textes blancs en dur (overlay et interface) ne doivent pas devenir blanc sur blanc. Vérification visuelle en Tasks 4 et 7.

---

### Task 1 : catalogue des styles

**Files :**
- Create: `kos/src/styles.ts`, `kos/src/styles.test.ts`
- Modify: `kos/src/prefs.ts` (types et `THEMES` repris du catalogue), `kos/package.json` (ajouter `src/styles.test.ts` au script `test`)

**Interfaces :**
- Produces :
  - `type StyleId = "cockpit" | "terminal" | "holo" | "fantasy" | "sobre" | "cloudy" | "minimal" | "arcade" | "cozy"`
  - `interface StyleDef { id: StyleId; label: string; hint: string; light: boolean; fonts: string | null }`. `fonts` = paramètre `family=…` de Google Fonts, ou `null`.
  - `STYLES: StyleDef[]`, `isStyle(v: unknown): v is StyleId`, `cleanStyle(v: unknown): StyleId`, `fontHref(id: StyleId): string | null`. Ce dernier renvoie `https://fonts.googleapis.com/css2?<fonts>&display=swap`, ou null.
  - Dans `prefs.ts` : `KosTheme = StyleId`, `THEMES = STYLES` (garder ces noms exportés, ils sont utilisés par `compte.ts`).
- Valeurs fixées :
  - `light: true` pour cloudy, minimal et cozy.
  - `fonts` : terminal `family=VT323`, fantasy `family=Cinzel:wght@500;700`, sobre `family=Shippori+Mincho:wght@500;700`, cloudy `family=Quicksand:wght@400;600`, arcade `family=Press+Start+2P`, cozy `family=Fredoka:wght@500;600`, minimal `family=Inter:wght@600;800`.
  - Cockpit et holo : `null`.

- [ ] **Step 1 : écrire `styles.test.ts`** (node:test, `assert/strict`) :
  - `STYLES.map(s => s.id)` est égal à la liste des 9 ids, dans l'ordre ;
  - `cleanStyle("rose") === "cockpit"`, `cleanStyle(undefined) === "cockpit"`, `cleanStyle("sobre") === "sobre"` ;
  - `fontHref("cockpit") === null`, `fontHref("sobre") === "https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@500;700&display=swap"` ;
  - les styles clairs sont exactement `["cloudy","minimal","cozy"]` ;
  - chaque `label` et `hint` est non vide, et chaque `hint` fait moins de 80 caractères.
- [ ] **Step 2 :** `cd kos && node --test src/styles.test.ts` → échoue (module absent).
- [ ] **Step 3 :** écrire `styles.ts`, sans import Firebase. Chaque hint tient en une ligne simple. Brancher `prefs.ts` : `clean()` utilise `cleanStyle`, et on supprime `isTheme` et l'ancien tableau.
- [ ] **Step 4 :** `npm test` dans `kos` → tout passe. `npx tsc --noEmit` → 0 erreur.
- [ ] **Step 5 :** commit « Styles : catalogue des 9 styles ».

### Task 2 : règles Firebase

**Files :**
- Modify: `firebase/database.rules.json` (bloc `relog/prefs/$actor/theme`, vers la ligne 741), `firebase/rules.test.mjs` (vers les lignes 458-473)

- [ ] **Step 1 : tests.** Remplacer `assertFails(anon().ref("relog/prefs/Reindal/theme").get())` par `assertSucceeds`. Garder `assertFails(anon().ref("relog/prefs/Reindal").get())` : le reste des prefs reste privé. Ajouter :
  - `assertSucceeds(db.ref("relog/prefs/Reindal/theme").set("sobre"))` ;
  - la même chose pour `"cozy"` ;
  - `assertFails(db.ref("relog/prefs/Titou/theme").set("sobre"))` ;
  - garder le test qui refuse `"rose"`.
- [ ] **Step 2 :** `cd firebase && npm test` → les nouveaux tests échouent.
- [ ] **Step 3 :** dans les règles, `theme` reçoit `".read": true`, et son `.validate` accepte les 9 ids (regex `^(cockpit|terminal|holo|fantasy|sobre|cloudy|minimal|arcade|cozy)$`).
- [ ] **Step 4 :** `cd firebase && npm test` → tout passe.
- [ ] **Step 5 :** commit « Styles : style du compte lisible par l'overlay (règles + tests, non publiées) ».

### Task 3 : module de style de l'overlay

**Files :**
- Create: `kos/src/overlay/overlayStyle.ts`, `kos/src/overlay/ovStyles.css`
- Modify: `kos/src/pages/overlay.ts` (appel au montage, dans les deux branches `plan` et normale : le Club ne s'habille pas, mais la police ne gêne pas)

**Interfaces :**
- Consumes : `cleanStyle`, `fontHref`, `StyleId` (Task 1).
- Produces :
  - `mountOverlayStyle(actorId: string): () => void`. Il écoute `relog/prefs/{actorId}/theme`, pose `document.documentElement.dataset.ovStyle = id`, et pose ou remplace `<link id="ov-style-font">` (supprimé quand `fontHref` vaut null).
  - Variables CSS (sur `:root[data-ov-style="…"]`, toutes optionnelles) :
    - `--ov-bg` (fond de panneau, valeur CSS complète, dégradé autorisé) ;
    - `--ov-bg2` (fond secondaire : posts, notes) ;
    - `--ov-accent` (triplet RGB, ex. `0, 212, 255`) ;
    - `--ov-text`, `--ov-dim`, `--ov-strong` (couleurs de texte : principal, secondaire, mis en avant) ;
    - `--ov-font`, `--ov-head` (police des titres), `--ov-num` (police des chiffres et du chrono), `--ov-res` (police des gros résultats) ;
    - `--ov-radius`, `--ov-shadow` (ombre extérieure complète) ;
    - `--ov-ok`, `--ov-bad`, `--ov-warn` (triplets RGB) ;
    - `--ov-tag-bg`, `--ov-tag-fg` (étiquette noire « K-NET », tag GIF).
- `ovStyles.css` ne contient **aucun** bloc pour `cockpit` : les replis suffisent. Il y a un bloc de variables par autre style, à partir des valeurs des maquettes. Les ornements sont regroupés par style, en sélecteurs `:root[data-ov-style="x"] .kdir .win` et équivalents :
  - fantasy : `clip-path` gemme + filet rose `::before` ;
  - sobre : filets or haut/bas sans bord latéral, sceau rouge « 令 » en `::after` sur `.kdir .win` ;
  - terminal : lignes d'écran, `> ` devant `.tx`, curseur qui clignote ;
  - arcade : bord 3 px + `box-shadow: 4px 4px 0` rose, majuscules ;
  - cozy : ombre « bouton » `0 5px 0` ;
  - cloudy et holo : `backdrop-filter: blur`.

- [ ] **Step 1 :** écrire `overlayStyle.ts` et `ovStyles.css` (variables seules ; les ornements sont ajoutés en Task 4, en même temps que les panneaux), et l'importer dans `overlay.ts`. `overlayStyle.ts` n'importe pas `prefs.ts`.
- [ ] **Step 2 : vérifier dans l'émulateur** (config vite de test, voir les exemples `…\scratchpad\emu\`). Écrire `relog/prefs/A/theme = "sobre"`, ouvrir `overlay.html` pour l'acteur A : `<html data-ov-style="sobre">` et le lien de police sont présents. Changer en `cockpit` : l'attribut vaut `cockpit` et le lien disparaît. Connecté en tant que B (style `cozy`), l'overlay de A reste `sobre`.
- [ ] **Step 3 :** `npx tsc --noEmit` → 0 erreur. Commit « Styles : l'overlay lit le style de son propriétaire ».

### Task 4 : panneaux de l'overlay

**Files :**
- Modify: `kos/src/directives/directivesDisplay.ts`, `kos/src/knet/knetDisplay.ts`, `kos/src/reactions/reactionsDisplay.ts`, `kos/src/console/consoleDisplay.ts`, `kos/src/relog/gifDisplay.ts` (seulement `.kos-gif-tag` et le cadre), `kos/src/overlay/ovStyles.css` (ornements)

**Interfaces :** consomme les variables `--ov-*` (Task 3).

- [ ] **Step 1 : capture de référence Cockpit.** Avant toute modification, ouvrir `overlay.html` dans l'émulateur avec des données d'essai : une directive en cours, une règle, 2 posts K-NET, une note de réaction, un panneau Console. Enregistrer une capture.
- [ ] **Step 2 :** dans chaque `STYLE`, remplacer chaque couleur, fond, police, arrondi et ombre en dur par `var(--ov-…, <valeur actuelle exacte>)`. Exemples :
  - `--k: 0, 212, 255` devient `--k: var(--ov-accent, 0, 212, 255)` ;
  - `.won` → `var(--ov-ok, 61, 255, 176)`, `.lost` et `.no` → `--ov-bad`, `.rules` → `--ov-warn`.
  Les animations ne changent pas. Les couleurs de membre (`--c`, `--uc`, `--c-rgb`) restent prioritaires.
- [ ] **Step 3 :** recapturer en Cockpit et comparer avec la référence : aucune différence visible.
- [ ] **Step 4 :** ajouter les ornements de chaque style dans `ovStyles.css`. Capturer les 8 autres styles et les comparer aux maquettes. Points à vérifier :
  - le texte reste lisible sur les styles clairs (Cloudy, Minimal, Cozy) ;
  - ok, raté et règle restent distincts ;
  - le blur de texte de K-NET pour les spoilers fonctionne toujours.
- [ ] **Step 5 :** changer le style dans l'émulateur pendant que l'overlay est ouvert : les panneaux changent sans rechargement.
- [ ] **Step 6 :** commit par fichier de panneau (« Styles : Directives suit le style », etc.), puis commit `ovStyles.css`.

### Task 5 : Terminal « Style du compte »

**Files :**
- Modify: `kos/src/modules/terminal/data.ts` (`Skin` gagne `"auto"`), `terminalDisplay.ts`, `terminalPanel.ts` (ligne 22 + `<select id="term-skin">`), `masterSignal.ts` (ligne 8 + `<select id="ms-skin">`)
- Create: `kos/src/modules/terminal/skin.ts`, `skin.test.ts` (sans Firebase). Les ajouter à `npm test`.

**Interfaces :**
- Produces : `termSkinClass(skin: string | undefined, ovStyle: string | undefined): string`. Il renvoie le nom de classe à poser sur `.kos-term-root` :
  - `"skin-techwear"` si skin = techwear ;
  - `"skin-classic"` si skin = classic, si skin est absent ou inconnu, ou si skin = auto avec un style cockpit ou absent ;
  - sinon `"skin-ov"`.
- Consomme : `document.documentElement.dataset.ovStyle` (Task 3). Le panneau se réapplique quand cet attribut change (MutationObserver sur `<html>`, ou un événement émis par `mountOverlayStyle` ; c'est au choix du builder).

- [ ] **Step 1 : tests de `termSkinClass`.**
  - `("auto","cockpit")` → `skin-classic` ; `("auto",undefined)` → `skin-classic` ; `("auto","sobre")` → `skin-ov` ;
  - `("classic","sobre")` → `skin-classic` ; `("techwear","cockpit")` → `skin-techwear` ;
  - `(undefined,"arcade")` → `skin-classic` ; `("bidon","arcade")` → `skin-classic`.
- [ ] **Step 2 :** `node --test src/modules/terminal/skin.test.ts` → échoue.
- [ ] **Step 3 :** écrire `skin.ts` et l'utiliser dans `terminalDisplay.ts`. Ajouter les règles `.kos-term-root.skin-ov` avec les variables `--ov-*`, et les ornements Terminal et Arcade dans `ovStyles.css` si besoin. Dans les deux sélecteurs, ajouter en premier `<option value="auto">Style du compte</option>`, et mettre `let skin: Skin = "auto"`.
- [ ] **Step 4 :** `npm test` passe. Dans l'émulateur, envoyer un message en `auto` : Cockpit est identique au Classique, Sobre prend le style du compte. Un raid fonctionne toujours.
- [ ] **Step 5 :** commit « Styles : Terminal, choix Style du compte ».

### Task 6 : interface — 6 nouveaux thèmes et Mon compte

**Files :**
- Modify: `kos/src/theme.css` (après le bloc `holo`, avant `data-motion`), `kos/src/prefs.ts` (`applyPrefs` pose ou remplace `<link id="kos-style-font">` via `fontHref`), `kos/compte.html` (aperçus `.mini.<id>` pour les 6 nouveaux styles)

- [ ] **Step 1 :** écrire un bloc `:root[data-kos-theme="<id>"]` par nouveau style, sur le modèle de `holo`. Il redéfinit toutes les variables de `:root` (fond, panneaux, accent, textes, statut, bordures, polices, `--radius`, `--chevron`, `--stripes` aux bonnes couleurs), plus les règles `body`, `.panel`, titres, boutons, champs et `.kos-shell`.
  - Les styles clairs mettent `color-scheme: light`.
  - Les valeurs viennent des maquettes. On ne touche pas aux blocs `terminal` et `holo` existants.
- [ ] **Step 2 :** dans `applyPrefs`, gérer le lien de police (créer, remplacer ou supprimer).
- [ ] **Step 3 :** `compte.html` : un `.mini` par nouveau style, aux couleurs de la maquette.
- [ ] **Step 4 :** `npm run dev` (preview `kos-dev`). Dans Mon compte, cliquer chaque style : la page change tout de suite, la police se charge, et les 9 aperçus s'affichent.
- [ ] **Step 5 :** commits « Styles : 6 nouveaux thèmes d'interface », « Styles : police du style chargée à la demande », « Styles : aperçus dans Mon compte ».

### Task 7 : lisibilité des styles clairs

**Files :** les pages listées dans la spec (Accueil, Tableau de bord, Cockpit, Mon compte, Disposition, Installer OBS, K-NET, Directives, Console, Terminal, GIF, Salons, Watch, Bureau) : leur `.html` et `src/pages/*.ts`, et `src/ui/shell.ts`. **Pas** de `protocoles*`, `forge*`, `src/protocols/*`.

- [ ] **Step 1 :** pour chaque page, en Cloudy puis en Cozy, faire une capture et repérer les textes ou fonds illisibles.
- [ ] **Step 2 :** remplacer les couleurs en dur faites pour fond sombre (`#fff`, `#eef2ff`, `rgba(3,8,50,…)`, etc.) par les variables du thème (`--text-main`, `--panel-bg`, …). En Cockpit, le rendu ne change pas, puisque les variables ont les mêmes valeurs.
- [ ] **Step 3 :** recapturer en Cloudy, Minimal, Cozy et Cockpit : tout est lisible, et Cockpit n'a pas changé.
- [ ] **Step 4 :** un commit par page touchée.

### Task 8 : vérification finale et mise en ligne

- [ ] **Step 1 :** `cd kos && npm test`, `npm run build` (tsc + vite) → tout passe. `cd firebase && npm test` → tout passe.
- [ ] **Step 2 :** arrêter l'émulateur et remettre `.claude/launch.json` dans son état d'origine.
- [ ] **Step 3 :** `git fetch`, puis `git log origin/main..master`. Il ne doit y avoir que des commits de cette tâche. Si une autre session a des commits non publiés, ne pas pousser : prévenir la session parente.
- [ ] **Step 4 :** **demander l'accord de Kashiro**, puis `git push origin master:main`.
- [ ] **Step 5 :** vérifier `https://api.github.com/repos/kashiro143/relog-system/actions/runs?per_page=1` : `head_sha` = le commit poussé, `conclusion` = success. Puis `https://kashiro143.github.io/relog-system/compte.html` doit répondre 200.
- [ ] **Step 6 :** écrire un rapport court en français : ce qui a changé, et ce qui reste à essayer en vrai dans OBS.
  - Les règles ne sont pas publiées, donc l'overlay en ligne reste Cockpit jusqu'à leur publication.
  - Les polices doivent se charger dans la source navigateur OBS.
  - Les suites à faire : Protocoles et Forge en style clair, le Bureau.
