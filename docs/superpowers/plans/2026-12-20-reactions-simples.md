# Réactions simples — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sur la page Protocoles, Kashiro crée « quand on tape !danse, mon cookie saute » en une phrase, sans ouvrir le studio.

**Architecture:** Une phrase n'est pas un nouveau format : c'est un protocole dont la recette a une à trois actions simples. `phrase.ts` (pur) reconnaît ces recettes, les décrit et les vérifie ; la recette reste la seule vérité. `moves.ts` (pur) calcule les mouvements tout prêts à partir du premier repos de l'élément. `phraseView.ts` et `screenMap.ts` sont les vues ; la page les branche au moteur existant.

**Tech Stack:** Vite, TypeScript (imports `.ts` dans les fichiers testés), `node --test`, Firebase Realtime Database.

**Spec:** `docs/superpowers/specs/2026-12-20-reactions-simples-design.md`

## Global Constraints

- Textes de l'interface en français simple. Iel pour Kashiro.
- Aucun protocole, scène ou élément actuel n'est réécrit sans un clic sur « Enregistrer ».
- Rien n'est créé dans Firebase avant « Enregistrer » ; exceptions, sur clic exprès : « Personnaliser », « + Élément », import d'image.
- Une phrase : 1 à 3 actions. Limites des éléments inchangées (6 à l'écran, 10 états, 5 en attente).
- Nouvelle commande : `who: "all"`, délai 5 s. Emote spammée : délai 60 s. Autres : 0 s. `maxChars` 250.
- Les cartes cachées restent dans la page : chat, file, OBS, musique et mode continuent.
- Aucune règle Firebase ne change. Overlay et format publié inchangés.
- Tenir à 738 px de large ; tout au clavier ; noms venus de Kashiro ou du chat écrits avec `textContent`.
- Ne pas toucher `ui/shell.ts`, `auth.ts`, `cockpit.ts`, `studio*.ts`, `timeline.ts`, `timelineView.ts`, `motions.ts`, ni les pages des autres sessions.
- Commits fichier par fichier (`git add <chemins>`), jamais `reports/`, `research_notes/`, `.superpowers/`. Message terminé par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Chaque nouveau test va dans la liste `test` de `kos/package.json`. Commandes lancées depuis `kos/`.

## Décisions prises dans ce plan

- **Éditer sans perte :** la phrase modifie directement les blocs de la recette. Les réglages qu'elle n'affiche pas (volume, vitesse de la voix…) restent donc dans le bloc.
- **« Le message est lu » avec un cookie** est une scène. Elle est reconnue en la comparant à celle que le K-OS fabriquerait ; si Kashiro l'a changée dans le studio, la phrase dit « la scène … se joue ».
- **« Parler » avec un autre texte** que `{message}` reste une recette détaillée.
- **Mouvement de base :** état de l'élément, `id` = `mv-<mouvement>`, avec un champ `move`. Ce champ veut dire « recalculé depuis le premier repos ». Le studio l'enlève en enregistrant.
- **Essayer** ignore le délai et n'enregistre rien. Pour un mouvement nouveau, l'élément publié à l'écran reçoit l'état le temps de l'essai.

## Review Focus

1. Un ancien protocole (étapes ou timeline, jamais converti) ouvert comme phrase puis enregistré : sa scène convertie est enregistrée aussi (tâche 5).
2. Un élément, un mouvement, une scène ou un son supprimé mais encore utilisé : la phrase le dit, et « Modifier » marche (tâches 3 et 5).
3. Élément à 10 états, ou 6 éléments déjà à l'écran : message clair, rien d'enregistré à moitié (tâches 2 et 5).
4. Deux enregistrements ou essais rapides, ou une mise à jour Firebase pendant la saisie : pas de doublon, pas de saisie effacée (tâche 5).
5. Repos fait de plusieurs calques, ou calque absent au début : le mouvement bouge l'ensemble, rien ne saute ni ne disparaît (tâche 2).

---

### Task 1: Trois onglets

**Files:**
- Create: `kos/src/protocols/protoTabs.ts`, `kos/src/protocols/protoTabs.test.ts`
- Modify: `kos/protocoles.html`, `kos/src/pages/protocoles.ts`, `kos/package.json`

**Interfaces:**
- Produces:

```ts
export type ProtoTab = "reactions" | "ecran" | "reglages";
export function parseTab(raw: string | null): ProtoTab; // inconnu ou null → "reactions"
/** Boutons [data-tab] et panneaux [data-tabpanel] ; retient l'onglet (clé « kos.protocoles.tab »). */
export function mountTabs(root: ParentNode, store: Storage | null): { open(t: ProtoTab, focusId?: string): void };
```

- [ ] **Step 1: Test qui échoue** (`protoTabs.test.ts`)

```ts
test("onglet inconnu : Réactions", () => {
  assert.equal(parseTab(null), "reactions");
  assert.equal(parseTab("zz"), "reactions");
  assert.equal(parseTab("ecran"), "ecran");
});
```

- [ ] **Step 2:** `node --test src/protocols/protoTabs.test.ts` → FAIL, module introuvable.
- [ ] **Step 3: Écrire `protoTabs.ts`.** `role="tablist"`, `tab`, `tabpanel`, `aria-selected`, flèches gauche/droite, attribut `hidden` sur les panneaux. Un `localStorage` refusé ne casse rien.
- [ ] **Step 4: Déplacer les cartes dans `protocoles.html`**, sans changer aucun `id` :
  - barre du haut (toujours visible, passe à la ligne) : `chat-pill`, `voice-pill`, `obs-pill` en `<button>`, `pause`, `stop` ;
  - **Réactions :** Mes protocoles, Tester, la file, Journal ;
  - **À l'écran :** Éléments, Scènes, Mode, Médiathèque ;
  - **Réglages :** chaîne + `run-here` + volume, OBS + Club, Musique, Filtre, Tir, Variables.
- [ ] **Step 5: Brancher la page.** Un clic sur une pastille ouvre Réglages et place le focus sur `chan`, `vol` ou `obs-port`. Les textes « (à droite) » et « dans la carte … » disent maintenant l'onglet.
- [ ] **Step 6:** `node --test src/protocols/protoTabs.test.ts && npx tsc --noEmit && npm run build` → PASS, aucune erreur.
- [ ] **Step 7: Navigateur.** À 738 px et 1280 px : pas de débordement ; chaque `id` lu par la page existe une seule fois ; onglet retenu après rechargement.
- [ ] **Step 8: Commit** « Protocoles : trois onglets ».

---

### Task 2: Mouvements tout prêts (pur)

**Files:**
- Create: `kos/src/protocols/moves.ts`, `kos/src/protocols/moves.test.ts`
- Modify: `kos/src/protocols/elements.ts`, `kos/src/protocols/elements.test.ts`, `kos/package.json`

**Interfaces:**
- Consumes: `sample`, `normalizeTimeline`, `Timeline`, `Ease` de `timeline.ts`.
- Produces:

```ts
// moves.ts
export type MoveId = "saute" | "tourne" | "tremble" | "grossit" | "salue" | "tombe" | "disparait" | "danse";
export const MOVES: Record<MoveId, string>; // Saute, Tourne, Tremble, Grossit, Salue, Tombe et se relève, Disparaît et revient, Danse
export const isMove: (v: unknown) => v is MoveId;
export const moveStateId: (m: MoveId) => string; // "mv-saute"
export function moveTimeline(idle: Timeline, m: MoveId): Timeline;
// elements.ts
interface ElementState { /* … */ move?: MoveId }
/** Ajoute le mouvement s'il manque ; null = plus de place (MAX_STATES). Un mv-… personnalisé est gardé tel quel. */
export function withMove(e: LivingElement, m: MoveId): LivingElement | null;
/** Remet un mv-… personnalisé à sa version de base. */
export function resetMove(e: LivingElement, state: string): LivingElement;
```

Valeurs. `H` = largeur × taille du premier calque présent, bornée entre 80 et 600 px. `dx`, `dy` en `H`, `r` en degrés, `s` multiplie la taille, `o` l'opacité. Chaque ligne commence et finit au repos (0, 0, 0°, 1, 1) ; courbe `ease` sauf indication.

| Mouvement | Durée | Clés intermédiaires |
|---|---|---|
| saute | 900 | 150 : s 0,92 (`out`) · 450 : dy −0,7 (`in`) · 750 : s 0,94 |
| tourne | 1000 | fin à r 360 |
| tremble | 800 | toutes les 80 ms, dx ±0,06 et r ±4 en alternance, `linear` |
| grossit | 1200 | 350 : s 1,5 (`back`) · 800 : s 1,5 |
| salue | 1400 | 300 : r 22 · 550 : r 8 · 800 : r 22 · 1050 : r 8 |
| tombe | 2200 | 450 : r 90, dy 0,25 (`in` au départ) · 1500 : pareil |
| disparait | 2000 | 350 : s 0,2, o 0 · 1400 : pareil (`back`) |
| danse | 4000 | toutes les 500 ms : dx ±0,18, r ±9, et dy −0,12 à mi-chemin |

- [ ] **Step 1: Tests qui échouent**

```ts
test("chaque mouvement part de la place de l'élément et y revient", () => {
  for (const m of Object.keys(MOVES) as MoveId[]) {
    const tl = moveTimeline(idle, m); // idle : newElement("e", "Cookie").states[0].timeline
    const home = sample(idle.layers[0], 0)!;
    for (const t of [0, tl.length]) {
      const p = sample(tl.layers[0], t)!;
      assert.deepEqual([p.x, p.y, p.rot % 360, p.scale, p.opacity], [home.x, home.y, home.rot, home.scale, home.opacity], m);
    }
    assert.equal(tl.layers[0].groove, undefined);
    assert.deepEqual(tl.actions, []);
    assert.ok(tl.layers[0].keys.length > 2 || m === "tourne");
  }
});
```

Autres tests, même fichier :
  - `saute` monte : à 450 ms, `y` = y du repos − 0,7 × 360 ;
  - deux calques distants de 200 px : pendant `grossit` à 800 ms, leur écart vaut 300 px ; pendant `tourne`, leur distance reste 200 ± 2 px à chaque dixième ;
  - calque absent à 0 ms : pas dans le mouvement ; si tous sont absents, la première clé de chacun sert de place ;
  - largeur 5000 : `saute` ne monte pas de plus de 420 px.

  Dans `elements.test.ts` :
  - `normalizeElement` recalcule un état `move: "saute"` depuis le premier repos, même si sa timeline enregistrée est ancienne ;
  - un état `mv-saute` sans `move` garde sa timeline ; `move: "zz"` est ignoré ; un repos n'a jamais de `move` ;
  - `withMove` deux fois n'ajoute qu'un état ; avec 10 états, `null` ; `resetMove` remet `move`.
- [ ] **Step 2:** `node --test src/protocols/moves.test.ts src/protocols/elements.test.ts` → FAIL.
- [ ] **Step 3: Écrire le code.** L'ensemble tourne et grossit autour du premier calque présent. Avec plusieurs calques, les tours sont découpés en clés `linear` tous les 30° au plus ; avec un seul calque, garder les clés du tableau, pour un studio lisible. `normalizeElement` fait le recalcul.
- [ ] **Step 4:** même commande → PASS, puis `npx tsc --noEmit`.
- [ ] **Step 5: Commit** « Éléments : huit mouvements tout prêts ».

---

### Task 3: Phrases (pur)

**Files:**
- Create: `kos/src/protocols/phrase.ts`, `kos/src/protocols/phrase.test.ts`
- Modify: `kos/package.json`

**Interfaces:**
- Consumes: `Block`, `Scene`, `migrateProtocol` ; `cookieTtsProtocol`, `Trigger` ; `MOVES`, `moveStateId`.
- Produces:

```ts
export type PhraseKind = "move" | "read" | "sound" | "scene" | "rain";
export type PhraseBlock = Extract<Block, { type: "element-react" | "speak" | "sound" | "scene" | "emote-rain" }>;
export const MAX_ACTIONS = 3;
/** Les blocs si la recette est une phrase, sinon null. */
export function phraseOf(recipe: Block[]): PhraseBlock[] | null;
export function kindOf(b: PhraseBlock, scenes: Record<string, Scene>): PhraseKind;
export function newAction(kind: PhraseKind): PhraseBlock;
/** Scène « un cookie lit le message », et sa lecture inverse (null si elle a été changée). */
export function readScene(id: string, avatar: string, voice: string): Scene;
export function readSceneOf(s: Scene): { avatar: string; voice: string } | null;
export interface PhraseNames { scenes: Record<string, Scene>; elements: Record<string, LivingElement>; sounds: { id: string; name: string }[] }
export function whenText(t: Trigger): string;
export function thenText(blocks: PhraseBlock[], n: PhraseNames): string;
export function phraseName(t: Trigger, blocks: PhraseBlock[], n: PhraseNames): string; // 40 caractères
/** Premier oubli : « when » ou l'indice de l'action ; null = complet. */
export function missing(t: Trigger, blocks: PhraseBlock[], n: PhraseNames): { at: "when" | number; text: string } | null;
export function defaultCooldown(kind: Trigger["kind"]): number; // command 5, emote-spam 60, sinon 0
```

- [ ] **Step 1: Tests qui échouent**

```ts
test("phrase ou recette détaillée", () => {
  const jump: Block = { type: "element-react", element: "e", state: "mv-saute", wait: false };
  assert.deepEqual(phraseOf([jump]), [jump]);
  assert.equal(phraseOf([]), null);
  assert.equal(phraseOf([jump, jump, jump, jump]), null);
  assert.equal(phraseOf([jump, { type: "wait", ms: 10 }]), null);
  assert.equal(phraseOf([{ ...newBlock("speak"), text: "Bonjour" } as Block]), null);
});
test("lecture par un cookie : reconnue, et plus après un changement", () => {
  const s = readScene("x", "cookie-girly", DEFAULT_VOICE);
  assert.deepEqual(readSceneOf(s), { avatar: "cookie-girly", voice: DEFAULT_VOICE });
  assert.deepEqual(readSceneOf(migrateProtocol(cookieTtsProtocol("p")).scene!), { avatar: "cookie-sub", voice: DEFAULT_VOICE });
  s.timeline.layers[0].width += 50;
  assert.equal(readSceneOf(s), null);
});
```

Autres tests :
  - un bloc son à volume 0,3 ressort de `phraseOf` avec 0,3 ;
  - `whenText` : « Quand on tape !danse », « Quand un abonnement ou un raid arrive », « Quand on utilise « Hydrate-toi » », « Quand une emote est spammée », « Quand ximieart parle » ;
  - `thenText` : « Cookie saute + pluie d'emotes » ; élément supprimé → « élément supprimé » ; mouvement supprimé → « Cookie : mouvement supprimé » ; scène et son supprimés, pareil ;
  - un mouvement `mv-saute` absent de l'élément est valide pour `missing` (il sera ajouté) ; un autre état absent ne l'est pas ;
  - `missing` : commande vide ou « ! », récompense sans `rewardId`, aucune case d'événement, aucun pseudo, élément non choisi, son non choisi, aucune action ;
  - toutes les recettes des modèles (`cookieTtsProtocol`, `ttsCommandProtocol`, les deux `tirTemplate`) : phrase, phrase, détaillée, détaillée, et recette inchangée.
- [ ] **Step 2:** `node --test src/protocols/phrase.test.ts` → FAIL.
- [ ] **Step 3: Écrire `phrase.ts`.** `readScene` passe par `stepsToTimeline` des étapes de `cookieTtsProtocol` ; `readSceneOf` la refait avec l'avatar et la voix trouvés, puis compare les timelines normalisées.
- [ ] **Step 4:** PASS, puis `npx tsc --noEmit`.
- [ ] **Step 5: Commit** « Protocoles : reconnaître et décrire les phrases ».

---

### Task 4: Essayer sans enregistrer

**Files:**
- Modify: `kos/src/protocols/elementRunner.ts`, `elementRunner.test.ts`, `engine.ts`

**Interfaces:**
- Produces:

```ts
// ElementRunner : met à l'écran (ou met à jour) cette version, sans toucher à la bibliothèque enregistrée.
preview(e: LivingElement): "ok" | "full";
// ProtocolEngine : ignore le délai, n'en démarre pas ; scenes et elements = versions pas encore enregistrées.
tryProtocol(p: Protocol, message: string, scenes: Record<string, Scene>, elements: LivingElement[]): "ok" | "full";
```

- [ ] **Step 1: Tests qui échouent** (faux `RunnerDeps` du fichier)
  - `preview` d'un élément absent de l'écran : un `publish` sans `ts`, puis `react` sur l'état nouveau → `"ok"` ;
  - déjà à l'écran : `publish` avec le `ts` et la graine actuels, la réaction en cours continue ;
  - la bibliothèque remplacée par celle de Firebase juste après `preview` : la réaction en attente se joue quand même ;
  - 6 autres éléments à l'écran : `"full"`, aucun `publish`.
- [ ] **Step 2:** `node --test src/protocols/elementRunner.test.ts` → FAIL.
- [ ] **Step 3: Écrire le code.** Les versions d'essai vont dans une table à part, lue avant `library`. Une version est oubliée à `refresh(id)`, `hide(id)`, ou quand l'essai est fini. `tryProtocol` utilise l'identifiant `essai-<id>` et `cooldown: 0`, pour ne pas bloquer le vrai déclencheur.
- [ ] **Step 4:** PASS, puis `npx tsc --noEmit`.
- [ ] **Step 5: Commit** « Protocoles : essayer une phrase avant de l'enregistrer ».

---

### Task 5: La liste et l'éditeur de phrases

**Files:**
- Create: `kos/src/protocols/phraseView.ts`
- Modify: `kos/protocoles.html`, `kos/src/pages/protocoles.ts`

**Interfaces:**
- Consumes: tâches 2, 3 et 4 ; `listRewards`, `current`, `onTwitchChange`.
- Produces:

```ts
export interface PhraseContext {
  names(): PhraseNames;
  voices(): SpeechSynthesisVoice[];
  /** null = Twitch pas connecté ou liste refusée : la détection actuelle est proposée. */
  rewards(): Promise<{ id: string; title: string }[] | null>;
  capture(onReward: (id: string, title: string) => void): () => void;
  importSound(f: File): Promise<string>;
  createElement(): Promise<string | null>;
  customize(element: string, state: string): void;
  usage(element: string, state: string): number;
  save(d: PhraseDraft): Promise<void>;
  tryOut(d: PhraseDraft): string; // phrase à afficher sous le bouton
  openRecipe(d: PhraseDraft): void;
  close(): void;
}
export interface PhraseDraft { protocol: Protocol; scenes: Scene[]; moves: { element: string; move: MoveId }[] }
export function mountPhrase(box: HTMLElement, p: Protocol, pending: Scene | null, ctx: PhraseContext): { refresh(): void };
```

- [ ] **Step 1: La liste.** Chaque ligne : l'interrupteur, `whenText → thenText` (ou `nom → recette détaillée`), ▶, Modifier, ✕ en deux clics. Le nom reste en petit dessous. Une ligne dont un élément n'est pas à l'écran le dit, avec « Mettre à l'écran ». Une erreur de `missing` s'affiche en orange. La liste se redessine aussi quand les éléments, l'écran ou les sons changent.
- [ ] **Step 2: « + Ajouter ».** Ouvre une phrase vide en mémoire (commande vide, `who: "all"`, une action « un élément bouge »). Un menu discret à côté propose Tir, Tir surchargé et Recette détaillée, qui marchent comme aujourd'hui. L'ancien menu de modèles disparaît.
- [ ] **Step 3: L'éditeur.** « Quand » puis les champs du tableau de la spec ; une à trois lignes « Alors » avec « + Et aussi » ; « Plus d'options » replié ; Essayer, Enregistrer, Annuler, Voir la recette. Le délai suit `defaultCooldown` tant que Kashiro ne l'a pas changé ; le nom suit `phraseName` tant qu'iel ne l'a pas écrit.
  - Liste des mouvements : d'abord ceux de l'élément, puis les mouvements de base pas encore ajoutés.
  - « Personnaliser » ajoute le mouvement à l'élément puis ouvre le studio ; dessous, « utilisé par N réactions ». « Revenir au mouvement de base » sur un `mv-…` sans `move`.
  - Récompense déjà liée mais absente de la liste de Twitch : gardée, avec son nom.
- [ ] **Step 4: Enregistrer.** `missing` d'abord : message et focus sur le champ. Puis, dans l'ordre : éléments (`withMove`), scènes (dont l'ancienne scène convertie), protocole au format 2. Bouton bloqué pendant l'envoi. `withMove` = `null` : « Cookie a déjà 10 états : retires-en un dans À l'écran », rien n'est envoyé. Une scène de lecture partagée avec un autre protocole est copiée avant d'être changée.
- [ ] **Step 5: Sortie du studio** (`openState` de la page) : l'enregistrement enlève `move` de l'état.
- [ ] **Step 6:** `npm test && npx tsc --noEmit && npm run build` → PASS.
- [ ] **Step 7: Navigateur**, page d'essai `kos/zz-phrases.html` avec de fausses données et un faux `save`, supprimée ensuite :
  1. créer « !danse → cookie saute » au clavier seul ; `save` reçoit une recette d'un bloc et le mouvement `saute` ;
  2. un ancien Cookie TTS jamais converti : `save` reçoit aussi sa scène ;
  3. double clic sur Enregistrer : un seul `save` ; `refresh()` pendant la saisie : texte et focus gardés ;
  4. nom `<img src=x onerror=…>` : affiché tel quel ; 738 px : pas de débordement.
- [ ] **Step 8: Commit** « Protocoles : réactions en phrases ».

---

### Task 6: Écran miniature et nouvel élément

**Files:**
- Create: `kos/src/protocols/screenMap.ts`
- Modify: `kos/src/protocols/elements.ts`, `elements.test.ts`, `elementsView.ts`, `kos/protocoles.html`, `kos/src/pages/protocoles.ts`

**Interfaces:**
- Produces:

```ts
// elements.ts
export function newElement(id: string, name: string, image?: { src: string; ratio: number }): LivingElement; // sans image : cookie
export function placeOf(e: LivingElement): { x: number; y: number; w: number }; // centre à l'écran et largeur
export function movedTo(e: LivingElement, x: number, y: number): LivingElement; // centre gardé dans 1920 × 1080
// screenMap.ts
export function mountScreenMap(box: HTMLElement, ctx: { elements(): Record<string, LivingElement>; live(): Record<string, PublicElement>; image(e: LivingElement): Promise<string>; save(e: LivingElement): Promise<void> }): { refresh(): void };
```

- [ ] **Step 1: Tests qui échouent**
  - `placeOf(newElement("e", "C"))` → `{ x: 1650, y: 850, w: 360 }` ; avec `scale: 2`, `w` 720 ;
  - `placeOf(movedTo(e, 400, 300))` → centre 400, 300 ; `movedTo(e, -50, 5000)` → 0, 1080 ;
  - `newElement` avec une image : calque `image`, son `src` et son `ratio`, bas de l'image au plus à 1080.
- [ ] **Step 2:** `node --test src/protocols/elements.test.ts` → FAIL, puis **Step 3:** écrire les fonctions → PASS.
- [ ] **Step 4: `screenMap.ts`.** Cadre 16:9. Les éléments à l'écran sont pleins, les autres en transparence. Glisser (souris et doigt, `pointercancel` annule) ; flèches : 10 px, avec Maj 50 px, enregistrées 400 ms après la dernière ; curseur de taille 0,1 à 4 pour l'élément choisi. Enregistrement au lâcher. `refresh()` pendant un glissé ne le coupe pas. Image introuvable : un cadre avec le nom.
- [ ] **Step 5: Carte Éléments.** Ligne simple : nom, Mettre à l'écran ou Retirer, ses mouvements avec ▶. Sous « Détails » (replié, reste ouvert après un redessin) : repos, copie, « reste sur la dernière image », studio. Les champs X, Y et Taille disparaissent, remplacés par le cadre.
- [ ] **Step 6: « + Élément »**, utilisé aussi par `createElement` de la phrase : nom, puis cookie, image de la médiathèque ou import ; enregistré puis mis à l'écran.
- [ ] **Step 7:** `npm test && npx tsc --noEmit && npm run build` → PASS. Navigateur, page `kos/zz-ecran.html` supprimée ensuite : un glissé = un seul `save` à la bonne place, flèches, `refresh()` pendant un glissé, 738 px.
- [ ] **Step 8: Commit** « Éléments : écran miniature et création avec une image ».

---

### Task 7: Les mots, puis la vérification complète

**Files:**
- Modify: `kos/src/protocols/recipe.ts`, `recipe.test.ts`, `recipeView.ts`, `elementRunner.ts`, `elementRunner.test.ts`, `elementsView.ts`, `kos/src/pages/protocoles.ts`, `kos/protocoles.html`

- [ ] **Step 1: Tests changés d'abord :** « Faire réagir (élément) » devient « Faire bouger un élément », et les résumés « Faire bouger « Cookie » → « Saute » ». Lancer → FAIL.
- [ ] **Step 2: Changer les textes visibles** selon le tableau « Les mots » de la spec : boutons, aides, messages, journal. Les noms internes (`element-react`, `kind: "reaction"`) et le nom de la page ne changent pas.
- [ ] **Step 3:** `grep -nE "Faire réagir|[Pp]rotocole" protocoles.html src/pages/protocoles.ts src/protocols/*View.ts` : ne restent que des commentaires et le titre de la page.
- [ ] **Step 4: Tout vérifier :** `npm test && npx tsc --noEmit && npm run build`, sur la copie de travail puis sur le dernier commit seul (`git archive HEAD kos firebase` dans le dossier temporaire, car d'autres sessions modifient ce dossier).
- [ ] **Step 5: Commit** « Protocoles : mots plus simples ».
- [ ] **Step 6: Relecture** de toute la branche par un regard neuf, avec la section Review Focus ; corriger ce qui est important.
- [ ] **Step 7: Publication, seulement avec l'accord de Kashiro.** Partir d'`origin/main`, sans les documents K-Studio : ne jamais pousser `master` tel quel. Ensuite, essai avec Kashiro dans OBS et avec le vrai chat.
