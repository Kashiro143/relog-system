# K-OS « Mes outils » — plan de mise en œuvre

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** un catalogue unique d'outils, des tuiles qu'on allume d'un clic sur l'Accueil, et ce choix appliqué au menu, au Cockpit, à l'overlay, à Disposition, au Tableau de bord et à Installer OBS.

**Architecture :** `kos/src/tools.ts` (pur, testé avec `node --test`) décrit les 11 outils et calcule les états. `kos/src/toolsLive.ts` lit/écrit le choix dans `relog/prefs/{membre}/tools` et le combine avec `registry/access`. Chaque page lit `toolsLive.ts` au lieu de sa propre liste.

**Tech Stack :** Vite + TypeScript, Firebase RTDB, `node --test` (kos), `@firebase/rules-unit-testing` (firebase).

**Spec :** `docs/superpowers/specs/2026-12-05-kos-mes-outils-design.md`

## Global Constraints

- Ne pas toucher `kos/protocoles.html`, `kos/src/pages/protocoles.ts`, `kos/src/protocols/*` (autre session).
- Avant de modifier `kos/src/ui/shell.ts` ou `kos/src/pages/cockpit.ts` : `git status` + `git log -3` ; si la session protocoles-refonte a des changements non commités dessus, lui écrire avant.
- Jamais d'e-mail à l'écran. Ne jamais publier les règles Firebase.
- Garder le thème `theme.css` (panneaux `.panel`, police display, coins coupés, néon seulement sur ce qui est actif). Pas de texte d'aide ajouté au-delà d'une phrase par outil.
- Commits : `git add` fichier par fichier, message terminé par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Jamais `reports/`, `research_notes/`, `.superpowers/`.
- Le live de Kashiro ne doit rien perdre au déploiement (propriétaire sans choix enregistré = tout allumé).

## Review Focus

1. **Premier chargement après déploiement, propriétaire sans nœud `tools`** : tout reste allumé (menu, Cockpit, moteurs, overlay). Test : `seedChoice(true)` et `isOn(null, …)` dans Task 1.
2. **Overlay OBS anonyme** (pas de connexion) : il lit `tools` sans erreur de permission ; nœud absent = tout affiché. Test règles « anonyme lit tools » dans Task 2.
3. **Membre à qui Kashiro ferme un outil qu'il avait allumé** : tuile 🔒, onglet et moteur retirés, couche d'overlay cachée. Test `toolState(…, open=false) === "locked"` même si allumé, Task 1.
4. **Watch-party éteinte pendant une vidéo** : la couche disparaît ET le son se coupe (pas de son fantôme dans OBS). Vérif navigateur Task 6.
5. **Clic rapide répété sur une tuile** : l'état final affiché = l'état enregistré (affichage optimiste puis suivi de Firebase). Vérif navigateur Task 4.

---

### Task 1 : Catalogue pur `tools.ts`

**Files :**
- Create : `kos/src/tools.ts`, `kos/src/tools.test.ts`
- Modify : `kos/package.json` (ajouter `src/tools.test.ts` au script `test`)

**Interfaces — Produces :**
```ts
export type ToolId = "gif" | "room" | "watch" | "reactions" | "knet" | "directives" | "console" | "protocoles" | "bureau" | "terminal" | "startingsoon";
export type ToolGroup = "groupe" | "chat" | "ecran";
export interface ToolDef {
  id: ToolId; label: string; icon: string; line: string; group: ToolGroup; defaultOn: boolean;
  href: string;                 // lien du menu / de la tuile
  pages: string[];              // fichiers HTML (sans .html) couverts par l'accès
  cockpit?: { href: string; engine?: boolean };
  layers?: string[];            // id des couches dans overlay.html
  blocks?: string[];            // id des blocs de layout.ts
}
export const TOOL_GROUPS: { id: ToolGroup; label: string }[];
export const CATALOG: ToolDef[];
export type ToolChoice = Partial<Record<ToolId, boolean>> | null;   // null = aucun nœud enregistré
export type ToolState = "on" | "off" | "locked";
export function isOn(choice: ToolChoice, id: ToolId): boolean;
export function seedChoice(isOwner: boolean): Record<ToolId, boolean>;
export function toolState(choice: ToolChoice, id: ToolId, open: boolean): ToolState;
export function toolById(id: ToolId): ToolDef;
export function toolOfPage(page: string): ToolDef | undefined;
export function toolOfBlock(block: string): ToolDef | undefined;
export type ObsItemId = "overlay" | "module" | "bureau" | "startingsoon";
export interface ObsItem { id: ObsItemId; wanted: boolean; reason: string }
export function obsItems(active: (id: ToolId) => boolean, hasModule: boolean): ObsItem[];
```

Valeurs du catalogue (ordre = ordre d'affichage) :

| id | icon | label | line | group | defaultOn | href | pages | cockpit | layers | blocks |
|---|---|---|---|---|---|---|---|---|---|---|
| gif | 💬 | GIF | Envoyer un GIF chez les autres | groupe | true | relog.html | relog | relog.html | gif-layer | gifs |
| room | 🎨 | Salons | Dessiner ensemble | groupe | true | room.html | room | room.html | room-layer | |
| watch | 📺 | Watch-party | Regarder une vidéo ensemble | groupe | false | watch.html | watch | watch.html | video-layer | |
| reactions | 😂 | Réactions | Le chat lance des emojis | chat | false | master.html#rx-panel | | | react-layer | reactions |
| knet | 📡 | K-NET | Le chat poste, tu valides | chat | false | knet.html | knet | knet.html, engine | knet-layer | knet |
| directives | 📜 | Directives | Le chat propose des défis | chat | false | directives.html | directives | directives.html, engine | directives-layer | directives |
| console | 🛰 | Console agent | Le chat joue sur son téléphone | chat | false | console.html | console | console.html, engine | console-layer | console |
| protocoles | ⚙ | Protocoles | Commandes et mises en scène | chat | false | protocoles.html | protocoles | protocoles.html | stage-layer | |
| bureau | 🖥 | Bureau | Fenêtres autour du jeu | ecran | false | bureau.html | bureau | bureau.html, engine | | |
| terminal | 💻 | Terminal | Messages du virus | ecran | false | kashiro-terminal.html | kashiro-terminal | kashiro-terminal.html | signal-layer | signal |
| startingsoon | ⏳ | Starting soon | Écran d'attente | ecran | false | starting-soon/controller.html | | starting-soon/controller.html | | |

`TOOL_GROUPS` : `groupe` → `// AVEC LE GROUPE`, `chat` → `// AVEC TON CHAT`, `ecran` → `// SUR TON ÉCRAN`.

`obsItems` renvoie toujours les 4 éléments dans l'ordre overlay, module, bureau, startingsoon. `overlay` voulu si au moins un outil actif a des `layers` (raison sinon : `aucun outil allumé`) ; `module` voulu si `hasModule` (sinon `aucun module choisi`) ; `bureau` / `startingsoon` voulus si l'outil est actif (sinon `outil éteint`). `reason` = `""` quand voulu.

- [ ] **Step 1 : tests dans `kos/src/tools.test.ts`** (import `./tools.ts`)
```ts
test("nœud absent = tout allumé (overlay, ancien compte)", () => { for (const t of CATALOG) assert.equal(isOn(null, t.id), true); });
test("choix enregistré, clé absente = valeur de départ", () => { assert.equal(isOn({}, "gif"), true); assert.equal(isOn({}, "knet"), false); assert.equal(isOn({ knet: true }, "knet"), true); assert.equal(isOn({ gif: false }, "gif"), false); });
test("graine : propriétaire tout allumé, membre GIF + Salons", () => {
  assert.ok(Object.values(seedChoice(true)).every(Boolean));
  const m = seedChoice(false); assert.deepEqual(CATALOG.filter((t) => m[t.id]).map((t) => t.id), ["gif", "room"]);
});
test("verrou du propriétaire l'emporte", () => { assert.equal(toolState({ knet: true }, "knet", false), "locked"); assert.equal(toolState({ knet: true }, "knet", true), "on"); assert.equal(toolState({}, "knet", true), "off"); });
test("pages et blocs retrouvent leur outil", () => { assert.equal(toolOfPage("relog")?.id, "gif"); assert.equal(toolOfPage("disposition"), undefined); assert.equal(toolOfBlock("signal")?.id, "terminal"); });
test("OBS : seulement ce qui sert", () => {
  const only = (ids: ToolId[]) => (id: ToolId) => ids.includes(id);
  assert.deepEqual(obsItems(only(["bureau"]), false).map((i) => [i.id, i.wanted, i.reason]), [["overlay", false, "aucun outil allumé"], ["module", false, "aucun module choisi"], ["bureau", true, ""], ["startingsoon", false, "outil éteint"]]);
  assert.equal(obsItems(only(["gif"]), true).find((i) => i.id === "overlay")!.wanted, true);
});
test("11 outils, ids uniques, chaque groupe non vide", () => { assert.equal(new Set(CATALOG.map((t) => t.id)).size, 11); for (const g of TOOL_GROUPS) assert.ok(CATALOG.some((t) => t.group === g.id)); });
```
- [ ] **Step 2 :** `npm test` dans `kos` → échec (module introuvable).
- [ ] **Step 3 :** écrire `kos/src/tools.ts` (aucun import Firebase), ajouter le test au script.
- [ ] **Step 4 :** `npm test` dans `kos` → tout passe.
- [ ] **Step 5 :** commit `Outils : catalogue unique des outils du K-OS`.

### Task 2 : Données — choix enregistré, règles et tests

**Files :**
- Create : `kos/src/toolsLive.ts`
- Modify : `firebase/database.rules.json` (sous `relog/prefs/$actor`), `firebase/rules.test.mjs`

**Interfaces — Consumes :** Task 1. `Member` de `kos/src/auth.ts` (`actorId: string | null`, `isOwner: boolean`), `watchAccess`/`allowed` de `kos/src/access.ts`.
**Produces :**
```ts
export interface MyTools { state(id: ToolId): ToolState; active(id: ToolId): boolean }   // active = state === "on"
export function watchMyTools(member: Member, cb: (t: MyTools) => void): () => void;
export function setTool(actorId: string, id: ToolId, on: boolean): Promise<void>;
export function watchActorTools(actorId: string, cb: (active: (id: ToolId) => boolean) => void): () => void;
```
- `watchMyTools` : suit `relog/prefs/{actorId}/tools` et `registry/access`. Si connecté avec `actorId` et nœud absent au premier lecture, écrit `seedChoice(member.isOwner)` une fois. Sans `actorId` (propriétaire non relié) : tout `on`. `open` = `allowed(access, actorId, "tools", id, isOwner)`.
- `watchActorTools` (overlay, desk, anonyme) : même calcul avec `isOwner = false` pour l'accès et `choice` tel quel (null = tout actif).
- `setTool` : `set(ref(db, \`relog/prefs/${actorId}/tools/${id}\`), on)`.

Règles, dans `relog/prefs/$actor`, à côté de `motion` (avant `$other`) :
```json
"tools": {
  ".read": true,
  "$id": { ".validate": "newData.isBoolean() && $id.matches(/^(gif|room|watch|reactions|knet|directives|console|protocoles|bureau|terminal|startingsoon)$/)" }
}
```

- [ ] **Step 1 : tests dans `firebase/rules.test.mjs`**, à côté du bloc prefs existant (même membre `Reindal`, même helpers) :
  - `assertSucceeds(db.ref("relog/prefs/Reindal/tools").set({ gif: true, knet: false }))`
  - `assertFails(db.ref("relog/prefs/Reindal/tools/bidon").set(true))`
  - `assertFails(db.ref("relog/prefs/Reindal/tools/gif").set("oui"))`
  - `assertFails(db.ref("relog/prefs/Titou/tools/gif").set(true))` (connecté comme Reindal)
  - `assertSucceeds(anon().ref("relog/prefs/Reindal/tools").get())`
  - `assertFails(anon().ref("relog/prefs/Reindal/theme").get())`
- [ ] **Step 2 :** `npm test` dans `firebase` → les nouveaux tests échouent.
- [ ] **Step 3 :** ajouter le bloc de règles ; écrire `kos/src/toolsLive.ts`.
- [ ] **Step 4 :** `npm test` dans `firebase` → tout passe ; `npx tsc --noEmit` dans `kos` → OK.
- [ ] **Step 5 :** commit `Outils : choix enregistré par membre (règles + tests, non publiées)`.

### Task 3 : Accès lit le catalogue

**Files :** Modify `kos/src/access.ts`, `kos/src/pages/master.ts` (lignes ~140 et ~315 qui utilisent `TOOLS`).

- `TOOLS` devient `CATALOG.map(({ id, label, icon, pages }) => ({ id, label, icon, pages }))` ; `toolOfPage` réexporte celui de `tools.ts`. Disposition sort de la liste (toujours là) ; Réactions et Starting soon y entrent.
- Le tableau Accès du Tableau de bord affiche donc 11 colonnes outils, sans Disposition.
- [ ] Step 1 : `npx tsc --noEmit` dans `kos` → OK. Step 2 : `npm test` → OK. Step 3 : commit `Accès : liste des outils tirée du catalogue`.

### Task 4 : Accueil — panneau « Mes outils »

**Files :** Modify `kos/index.html`, `kos/src/pages/index.ts`.

**Consumes :** `CATALOG`, `TOOL_GROUPS`, `watchMyTools`, `setTool`.

- Retirer : la grille `.tools` « Re:log — avec le groupe », le bloc `#owner-tools` (Gestion), le panneau « Mes liens OBS » et le code qui les remplit (`links`, `tool-player`).
- Ajouter, après `#status` : `<section class="panel" id="my-tools"><h4>Outils</h4>…</section>` rendu depuis le catalogue : par groupe, une ligne `.grp` (`// AVEC LE GROUPE`…) puis une grille `.tiles` de `<button class="tile-t" data-tool=… aria-pressed=…>` avec `.st` (ON / OFF / 🔒), `.ic`, `<b>` label, `<small>` line. Styles : reprendre exactement ceux de la maquette V4 (`.tiles`, `.tile-t`, `.tile-t.on`, `.tile-t.lock`, `.grp`, `.bar-obs`) dans le `<style>` de la page.
- Clic sur une tuile `on`/`off` : basculer l'affichage tout de suite puis `setTool` ; l'état final suit `watchMyTools`. Tuile `locked` : `disabled`, `title="Fermé par Kashiro"`.
- En bas : `.bar-obs` « Allumé = dans ton menu, ton Cockpit et ton overlay. » + `<a class="btn-primary" href="obs.html">🧩 Mettre à jour OBS</a>`.
- Sans `actorId` (compte non relié) : panneau caché.
- [ ] Step 1 : `npx tsc --noEmit` → OK. Step 2 : vérification navigateur faite en Task 9. Step 3 : commit `Accueil : Mes outils, un clic pour allumer un outil`.

### Task 5 : Menu et Cockpit suivent les outils ; Mon player retiré

**Files :** Modify `kos/src/ui/shell.ts`, `kos/src/pages/cockpit.ts`, `kos/player.html`, `kos/src/pages/player.ts`. (Vérifier `git status`/`git log` juste avant, voir Global Constraints.)

**Consumes :** `CATALOG`, `watchMyTools`.

- `shell.ts` : le groupe « En live » = Tableau de bord + outils du catalogue des groupes `chat` et `ecran` ; « Ensemble » = outils du groupe `groupe` + Salle de contrôle (propriétaire seulement). Liens générés depuis `ToolDef` (`href`, `icon`, `label`, `line` en `title`). « Mon player » retiré. `guardAccess` garde l'écran « Accès fermé » (verrou du proprio), et en plus cache les liens dont `!tools.active(id)`. Groupe vide caché (comportement existant).
- `cockpit.ts` : `TABS` = `{ id: "live", … master.html }` puis un onglet par outil du catalogue qui a `cockpit` (séparateur `group: true` devant le premier outil du groupe `groupe`). `visible` = `live` + outils `active`. Tout le reste (cadres, moteurs, retrait de cadre) inchangé.
- `player.html` : la page redirige vers `master.html` en gardant `?cockpit` si présent (`location.replace`).
- [ ] Step 1 : `npx tsc --noEmit` → OK. Step 2 : commit `Menu et Cockpit : seulement les outils allumés ; Mon player renvoie au tableau de bord`.

### Task 6 : Overlay, Bureau et Disposition

**Files :** Modify `kos/src/pages/overlay.ts`, `kos/src/pages/desk.ts`, `kos/src/pages/disposition.ts`, `kos/disposition.html`, `kos/bureau.html`, `kos/src/pages/bureau.ts`.

**Consumes :** `watchActorTools`, `watchMyTools`, `toolOfBlock`, `CATALOG`.

- `overlay.ts` (hors `?preview=1` qui suit pareil) : `watchActorTools(actorId, active)` → pour chaque outil, chaque élément de `layers` reçoit `style.display = active(id) ? "" : "none"`. La vidéo : `roomDisplay.setMuted(muted || !active("watch"))` (combiner avec le bouton panique existant).
- `desk.ts` (hors démo) : `#desk` caché si `!active("bureau")`.
- `disposition.ts` : la liste des blocs, l'aperçu et les collisions n'utilisent que les blocs dont `toolOfBlock(id)` est actif (`watchMyTools`). Retirer le panneau « Adresse de la source » (`#url`, `#url-hint`, `#url-copy`) du HTML et du TS.
- `bureau.html` / `bureau.ts` : retirer le panneau « Source OBS » (`#desk-link`, `#desk-copy`) ; garder les deux conseils d'ordre des sources en les déplaçant dans le panneau « Synchro OBS ».
- [ ] Step 1 : `npx tsc --noEmit` → OK. Step 2 : commit `Overlay, Bureau, Disposition : un outil éteint ne s'affiche plus`.

### Task 7 : Tableau de bord

**Files :** Modify `kos/src/pages/master.ts`.

- Panneau Réactions (`#rx-panel`) affiché seulement si `active("reactions")` (au lieu de toujours pour le proprio) ; un membre qui allume Réactions le voit aussi.
- Raccourcis (`links`, ~ligne 140) : outils `active`, depuis le catalogue ; retirer la ligne ajoutée à part pour Starting soon.
- Le lien de la Disposition dans le panneau Réactions reste.
- [ ] Step 1 : `npx tsc --noEmit` → OK. Step 2 : commit `Tableau de bord : Réactions et raccourcis suivent les outils`.

### Task 8 : Installer dans OBS — une seule page, ce qui sert

**Files :** Modify `kos/obs.html`, `kos/src/pages/obs.ts`, `kos/src/obs/installer.ts`.

**Consumes :** `obsItems`, `watchMyTools`, `watchActors`/`watchModes` (module choisi = mode de l'acteur différent de « aucun », comme `master.ts`).
**Produces (installer.ts) :**
```ts
export const STARTING_SCENE = "K-OS · Starting soon";
export async function ensureStartingScene(obs: ObsClient): Promise<boolean>; // true si créée
```
`ensureStartingScene` crée la scène (si absente) et une source navigateur `K-OS · Starting soon` 1920×1080 vers `appUrl("starting-soon/display.html")` (même placement plein cadre que `applyPlan`).

- Nouveau panneau en tête de page `#obs-summary` : « Ce qui sera ajouté dans tes scènes » = les 4 `obsItems` (voulu : ligne normale ; non voulu : ligne barrée + raison), et « Panneau » = 🎛 Cockpit.
- Bureau voulu : la ligne porte un lien « Régler dans Bureau → » (la scène Bureau a besoin du jeu et de la cam, elle reste créée par la page Bureau).
- Starting soon voulu : au clic sur « Appliquer dans OBS », appeler aussi `ensureStartingScene`. (Écart assumé avec la spec : l’écran Starting soon est une page autonome sans Firebase, il ne peut pas se vider tout seul quand l’outil est éteint ; il ne s’affiche que dans sa propre scène.)
- Étape 2 (grille des scènes) : la colonne Module n'apparaît que si `module` est voulu. Rien n'est retiré des scènes à cause d'un outil éteint.
- Étape 3 : la liste des 10 docks est remplacée par une seule ligne « K-OS Cockpit » (nom + adresse + Copier). Puis `<details>` « Je préfère copier les liens moi-même » : seulement les éléments voulus (overlay `…overlay.html?u=…&module=0`, module, starting soon display), plus le Cockpit.
- Le texte de l'étape 1 qui parle de la ligne « K-OS Installer » : remplacer par « ouvre cette page dans le Cockpit ».
- [ ] Step 1 : `npx tsc --noEmit` → OK. Step 2 : commit `Installer OBS : seulement ce qui sert, un seul panneau Cockpit`.

### Task 9 : Vérification, déploiement, rapport

- [ ] Step 1 : `npm test` dans `kos` et dans `firebase` → tout passe ; `npm run build` dans `kos` → OK.
- [ ] Step 2 : émulateur RTDB (`npx firebase emulators:start --only database --project demo-relog` dans `firebase`, en fond) + config vite de test (modèle : `C:\Users\kamal\AppData\Local\Temp\claude\e41676e50259a51e\d847db3e-5bd1-40d4-a91a-c5c56e13798d\scratchpad\emu\vite.config.mjs` et `seed.sh`), une fois en propriétaire, une fois en membre.
- [ ] Step 3 : vérifier dans le navigateur : Accueil (tuiles, clic, clic rapide répété, cadenas), menu et Cockpit (onglets suivent), overlay (couche K-NET cachée quand éteint ; watch éteinte = plus de son), Disposition (blocs), Tableau de bord (Réactions), Installer OBS (résumé, liens repliés), `player.html` redirige. Captures.
- [ ] Step 4 : remettre `.claude/launch.json` dans son état, arrêter l'émulateur.
- [ ] Step 5 : `git status` / `git log` ; `git push origin master:main` depuis `E:\Dev\Twitch` ; vérifier `https://api.github.com/repos/kashiro143/relog-system/actions/runs?per_page=1` (head_sha = dernier commit, `completed`/`success`) et `https://kashiro143.github.io/relog-system/` → 200.
- [ ] Step 6 : rapport court en français (ce qui a changé, ce qui reste à essayer en vrai : OBS réel, Starting soon dans OBS, premier membre).
