# Protocoles 2 — Tranche 2 : le studio « Club » (caméra, sources OBS, mouvements, foule, lumières)

Suite de `2026-12-05-protocoles-automatisation-design.md` (spec mère). Cette
tranche remplace la « tranche 2 » de la spec mère par une version resserrée,
choisie avec Kashiro pour arriver vite à son premier objectif : un **DJ set**.

## Intention

Kashiro (vtuber, veadotube mini, pas de caméra) veut animer seul·e un DJ set
inspiré du set « Club Firewalker » de Shindigs :

- une **foule** de cookies (ses viewers, ici en décor) qui sautent en rythme
  pour donner l'illusion de danser, en plusieurs rangées (devant / derrière) ;
- au centre, **son vtuber** qui bouge en rythme derrière les platines ;
- plusieurs **angles de caméra** qui se succèdent (plan large, gros plan sur
  le vtuber, vue de dos depuis la foule…), déclenchés par Kashiro ou les
  viewers ;
- des **lumières** de boîte de nuit (faisceaux, spot, voile de couleur, flash,
  moments sombres) ;
- plus tard : mèmes qui dansent dans la foule, effets comiques (tranche 3).

Pourquoi : Kashiro veut créer ses mises en scène sans demander à Claude à
chaque idée. Tout doit se régler dans le studio.

## Décisions de Kashiro (conversation du 2026-12-05)

- Premier objectif : un DJ set où le vtuber et les cookies dansent.
- Le DJ set est un **set complet** (pas un moment de 30 s) : il faudra boucle
  + rythme réel (tranche 4), avancée juste après cette tranche.
- Pour le DJ set, la foule est un **décor** (pas un cookie par viewer réel).
  Reconnaître les viewers (« le cookie de Kuro arrive quand il parle ») sera
  utile pour d'autres événements : idée notée pour plus tard, hors tranche.
- Approche **C** retenue : tout le « club » (overlay + vtuber + décor) est
  regroupé dans une scène OBS ; la **caméra** déplace/zoome cette scène comme
  une seule source. Aucun décalage entre la foule et le vtuber.
- Ordre validé : (1) cette tranche resserrée ; (2) tranche 4 avancée (boucle,
  rythme réel, déclencheur « emote spammée ») ; (3) mèmes/GIF (tranche 3),
  puis effets restants et effet de voix.

## Réussite

Kashiro construit seul·e, dans le studio, une scène où :
1. la caméra passe du plan large à un gros plan sur son vtuber puis revient ;
2. une foule de cookies sur deux rangées saute en rythme (tempo réglé à la
   main dans cette tranche), une rangée derrière le vtuber, une devant ;
3. son vtuber (source OBS) se balance en rythme et fait une entrée ;
4. deux faisceaux de lumière balaient la scène, un voile rouge s'allume ;
5. la scène se déclenche par une récompense ou une commande (recette de la
   tranche 1), et OBS revient à son état d'avant à la fin.

## Non-objectifs (cette tranche)

- Rythme réel de la musique, boucle infinie, déclencheur « emote spammée »
  (tranche 4). Ici le rythme vient d'un **tempo fixe (BPM)** réglé à la main.
- Mèmes / GIF / vidéos dans la foule, panneau K-OS, états veadotube (tranche 3).
- Effets visuels par élément (flou, lueur, contour, teinte), effet de voix.
- Foule de vrais viewers.
- API Twitch.

## Anti-objectifs

- Kashiro doit placer 30 cookies un par un → échec (la foule est **un**
  élément).
- La caméra fait « glisser » le vtuber par rapport à la foule → échec.
- Une scène laisse OBS dans un état différent (source déplacée, zoom resté)
  après la fin, après « Tout couper », ou si le moteur plante → échec.
- Le studio montre une chose et le live en montre une autre (le rendu du
  studio et de l'overlay reste le même code, `timelineView.ts`).
- Il faut aller dans OBS pour régler chaque angle à la main → échec (c'est
  l'approche B, refusée).

## Approches envisagées (caméra)

- **A. Tout dans l'overlay** : la caméra zoome l'overlay ; le vtuber (source
  OBS) bougé à part en même temps. Rejeté : 0,1–0,3 s de décalage
  (Firebase → overlay contre websocket → OBS), le vtuber glisse.
- **B. Un angle = une scène OBS faite à la main.** Rejeté : travail OBS pour
  chaque angle, le studio ne contrôle presque rien.
- **C. Le Club comme une seule source (choisi).** La scène OBS « K-OS Club »
  contient overlay + vtuber + décor ; la scène de stream la contient comme une
  source ; la caméra = le moteur déplace/zoome cette source. Le même mécanisme
  sert à bouger le vtuber dans le Club.

## Conception

### 1. Trois « plans » d'overlay

Le vtuber est **entre** deux rangées de foule (captures Shindigs). Un seul
overlay (une source navigateur) ne peut pas être à la fois derrière et devant
lui. Chaque élément du studio reçoit donc un **plan** :

| Plan | Où il est dans OBS | Bouge avec la caméra ? | Usage |
|---|---|---|---|
| `fond` | dans le Club, sous le vtuber | oui | rangée de foule du fond, décor |
| `devant` | dans le Club, au-dessus du vtuber | oui | rangée de devant, mains levées, lumières |
| `ecran` | overlay actuel, dans la scène de stream | non | flash plein écran, bulles, Terminal, tout l'existant |

- L'overlay actuel (sans paramètre) = plan `ecran` : **rien ne change pour
  l'existant**. Les éléments existants n'ont pas de plan → `ecran`.
- L'overlay avec `?plan=fond` ou `?plan=devant` ne monte **que** la vue de
  timeline filtrée sur ce plan (même lecture de `relog/stage/{membre}`, même
  horloge). Tout le reste de `overlay.ts` (module, salle/vidéo et son audio,
  GIF, knet, console, réactions, directives, présence, ancien avatar,
  Terminal, bulles) reste seulement sur l'overlay `ecran` — sinon l'audio
  jouerait trois fois.
- **L'installeur doit ignorer ces overlays** : aujourd'hui
  `installer.partOfUrl()` et `obsDesk.findBrowserInput()` prennent toute URL
  `overlay.html?u=…` pour la partie « Re:log ». Une URL qui porte `plan=` doit
  être exclue (sinon `applyPlan` réécrirait son URL ou la réutiliserait comme
  source Re:log). Fichiers en plus à modifier : `obs/installer.ts`,
  `desk/obsDesk.ts`.
- Dans le studio, l'aperçu montre tous les plans empilés (fond, vtuber,
  devant, écran) ; un sélecteur « Plan » est dans les propriétés de
  l'élément.

### 2. La scène « K-OS Club » (créée sur demande)

Bouton « Créer le Club dans OBS » (réglages de la page Protocoles, seulement
quand Kashiro clique ; rien n'est créé tout seul) :

1. Kashiro choisit la source de son vtuber dans la liste des sources OBS.
2. K-OS crée la scène `K-OS Club` (1920 × 1080 au canevas) avec, de bas en
   haut : source navigateur « K-OS Club fond » (overlay `?plan=fond`), le
   vtuber (élément de scène ajouté par `CreateSceneItem`, la source n'est pas
   dupliquée), source navigateur « K-OS Club devant » (overlay
   `?plan=devant`).
3. Kashiro ajoute lui-même/elle-même la scène `K-OS Club` dans sa scène de
   stream (ou K-OS l'ajoute à la scène en cours sur un second clic, au choix
   du constructeur), en plein écran.
4. Si la scène existe déjà : K-OS dit ce qui manque et propose de compléter,
   sans rien supprimer.

Le décor (image de fond, platines) : Kashiro l'ajoute dans le Club comme il
veut, ou comme élément image du plan `fond`.

### 3. Élément « Source OBS »

Nouveau type d'élément (`kind: "obs"`) : `{ scene, source }` choisis dans les
listes OBS (fonctions existantes de `obsActions.ts`).

- Animé avec les **mêmes images clés** (x, y, taille, rotation). L'opacité
  n'est pas envoyée à OBS (pas faisable par transform) : la clé garde
  l'opacité pour l'aperçu seulement, grisée dans les propriétés.
- Aperçu du studio : un cadre nommé à la taille réelle de la source (pas
  d'image en direct). Taille lue dans OBS à l'ajout (`GetSceneItemTransform` :
  `sourceWidth/sourceHeight` × échelle actuelle, ramenée en 1920 × 1080) ;
  bouton « Prendre la place actuelle dans OBS » qui crée une clé avec la pose
  actuelle.
- Moteur (page Protocoles connectée à OBS) : pendant la scène, une boucle à
  **30 images/s** calcule la pose (`sample()` + mouvement en boucle, §5) et
  envoie `SetSceneItemTransform`. Conversion 1920 × 1080 → canevas OBS comme
  `canvasScale` de `obsDesk.ts`. La pose du studio est le **centre** : le
  moteur pose l'alignement de l'élément au centre pendant l'animation et
  remet l'alignement d'origine à la fin.
- **Cadre de délimitation** *(choix de Claude)* : si l'élément OBS a un cadre
  de délimitation (`boundsType` ≠ aucun), OBS ignore l'échelle ; le moteur
  anime alors `boundsWidth/boundsHeight` au lieu de `scaleX/scaleY`. La
  transform gardée et remise inclut tout (position, échelle, rotation,
  alignement, cadre, rognage).
- **Retour à la place d'avant** : avant le premier envoi, le moteur lit et
  garde la transform complète ; il la remet à la fin de la scène, sur « Tout
  couper », quand une scène remplace la précédente (`sceneToken`), et à la
  reconnexion OBS si une remise était en attente. Option par élément
  « garder la nouvelle place à la fin ». Les transforms gardées sont aussi
  écrites en `localStorage` pour être remises si la page a été fermée en plein
  milieu (au prochain démarrage du moteur).
- OBS pas connecté : la scène joue le reste ; une ligne dans le journal dit
  que les sources OBS ont été ignorées. Source introuvable : idem, nommée.
- Les pauses « parler » (la timeline attend la voix) s'appliquent aussi : le
  moteur suit le même temps que l'overlay (`clampToHold`).

### 4. La caméra

Un élément spécial **Caméra** (au plus un par scène, `kind: "camera"`), qui
cible la source `K-OS Club` (nom de source modifiable, pour d'autres usages).
*(choix de Claude)* La scène visée est **la scène en direct (programme) au
moment où la scène K-OS démarre** : Kashiro a plusieurs scènes de stream et
peut en changer. Si la source n'y est pas, la caméra est ignorée (ligne dans
le journal). Si Kashiro change de scène OBS pendant la scène K-OS, la caméra
continue sur la scène de départ et la remise en place se fait sur cette même
scène.

- Dans le studio, la caméra est un **cadre 16:9** posé sur l'aperçu : on le
  place et on le redimensionne sur ce qu'on veut montrer. Taille 1 = cadre
  plein écran (plan large). Plus petit = gros plan.
- Le moteur calcule la transform **inverse** de la source Club pour que le
  cadre remplisse l'écran : échelle = 1 / taille du cadre, position telle que
  le centre du cadre arrive au centre de l'écran, rotation opposée. Fonction
  pure et testée.
- Les éléments du plan `ecran` ne bougent pas avec la caméra (normal : ils
  sont hors du Club).
- **Angles tout prêts** (« + Angle ») : plan large, gros plan vtuber (sur
  l'élément Source OBS du vtuber s'il existe), gros plan gauche, gros plan
  droite, vue basse. Chaque angle ajoute une clé de caméra à l'instant
  courant, en **coupe** (ease `step`) ou en **glissé** (au choix).
- Aperçu : bouton « Voir par la caméra » qui affiche l'aperçu du studio cadré
  comme le live (même calcul inverse appliqué au conteneur de l'aperçu).

### 5. Mouvements

Deux sortes, pour tous les éléments (cookie, image, texte, foule, lumière,
source OBS, mais pas la caméra pour les mouvements en boucle) :

**a. Mouvements ponctuels** (« + Mouvement ») : génèrent des **images clés
normales** à l'instant courant, modifiables ensuite à la main. Pas de nouveau
moteur d'animation. Liste : entrer (gauche, droite, haut, bas, zoom), sortir
(idem), sauter, rebondir, trembler, tourner, battre (pulsation). Réglages :
durée, force, répétitions (1–20). Fonction pure
`motionKeys(kind, base: Pose, t, opts) → Key[]`, testée.

**b. Mouvement en boucle** (propriété de l'élément, `groove`) : tant que
l'élément est visible, il bouge en continu au tempo : `sauter`, `balancer`
(danse gauche-droite avec rotation), `battre` (pulsation de taille),
`flotter`. Réglages : force, et **tempo** (BPM de la scène, réglé dans la
scène, 60–200, défaut 120 ; demi/double tempo par élément). Le décalage est
**ajouté** à la pose des images clés au moment du rendu (fonction pure
`grooveOffset(groove, beatPhase) → Pose partielle`, testée), donc pas de
milliers de clés. En tranche 4, la phase viendra des vrais battements de la
musique au lieu du tempo fixe : le format ne change pas.

Pourquoi pas uniquement des clés : un set de plusieurs minutes demanderait
des centaines de clés par élément et ne pourrait pas suivre la musique.

L'ancien type `Effect` (déclaré dans `timeline.ts` mais jamais dessiné ni
édité) est retiré au profit de ces deux sortes de mouvement.

### 6. Élément « Foule »

Nouveau type `kind: "crowd"` : un seul élément qui dessine beaucoup de
cookies.

- Réglages : quels cookies (plusieurs avatars de `AVATARS`, tirés au hasard),
  nombre (1–40), largeur de la zone, nombre de rangées (1–3), écart,
  « mains levées » (non dans cette tranche : pas d'image de mains ; prévu
  avec les images de la tranche 3), miroir aléatoire.
- **Profondeur** : à l'intérieur de la foule, les rangées de derrière sont
  plus petites, plus hautes et un peu plus sombres. Pour avoir une rangée
  derrière le vtuber et une devant, Kashiro met **deux** foules, une par plan.
- Chaque cookie a un léger décalage (position, taille, phase du saut, hauteur
  du saut) tiré d'une **graine** stockée dans l'élément : même foule à chaque
  fois, dans le studio et en live. Fonction pure
  `crowdLayout(crowd, seed) → membres[]`, testée.
- La foule entière s'anime avec les images clés (déplacer, zoomer) et le
  mouvement en boucle s'applique à **chaque** cookie avec sa propre phase
  (l'illusion de danse).
- Bouche : pas de bouche qui parle dans la foule.

### 7. Lumières

Nouveau type `kind: "light"`, dessiné par l'overlay (DOM/CSS ou canvas, au
choix du constructeur), animable par images clés (position, rotation =
direction du faisceau, opacité = intensité) et par le mouvement en boucle
(`balancer` = le faisceau balaie).

Sortes :
- **faisceau** : cône depuis un point (couleur, largeur d'ouverture,
  longueur) ;
- **spot** : cercle de lumière au sol ;
- **voile** : couleur sur tout le plan (rouge, bleu…), avec intensité ;
- **noir** : assombrit tout le plan sauf les faisceaux et spots (ambiance
  boîte de nuit) ;
- **flash** : éclair blanc ou coloré, court ; en mouvement en boucle
  « battre », il devient un **stroboscope** au tempo.

Réglages communs : couleur, intensité. Mélange : les lumières s'ajoutent à ce
qui est dessous dans le même plan (mode de fusion CSS `screen`/`lighten`) ;
elles n'éclairent pas le vtuber qui est dans OBS, sauf si elles sont sur le
plan `devant` (elles passent alors par-dessus, en transparence).

### 8. Format des données

Tout reste dans la timeline d'une scène (`relog/protocols/{membre}/scenes/{id}`,
chemin privé déjà couvert par les règles) et dans `relog/stage/{membre}`
(public, format existant : on ajoute des champs aux calques, on n'en retire
pas). **Pas de nouveau chemin Firebase → règles inchangées.**

Ajouts à `Layer` (tous optionnels, `normalizeTimeline` les remet d'aplomb) :
`plan`, `groove`, et selon le `kind` : `obs { scene, source, keep }`,
`camera { scene, source }`, `crowd { avatars, count, rows, spread, seed,
mirror }`, `light { type, color, intensity, spread, length }`. Ajout à
`Timeline` : `bpm`. Les clés gardent leur format.

Une ancienne scène sans ces champs se lit et se joue exactement comme avant.

### 9. Ce que le moteur fait en plus

- Une boucle 30 images/s par scène en cours, seulement si la scène contient
  des éléments `obs` ou `camera` et qu'OBS est connecté.
- **Fenêtre réduite** (décision de Kashiro : la page du moteur est d'habitude
  visible sur son deuxième écran, mais il/elle veut pouvoir la réduire) : la
  cadence de la boucle vient d'un minuteur dans un **Web Worker** (le
  navigateur ralentit beaucoup moins les minuteurs d'un worker que ceux d'une
  page cachée), pas de `requestAnimationFrame`. Le moteur mesure sa cadence
  réelle ; si elle tombe sous 20 images/s pendant une scène, une ligne dans
  le journal et un voyant dans la page le disent. Réduire la fenêtre
  économise surtout le dessin de la page ; le travail du moteur lui-même est
  léger.
- Lecture/garde/remise des transforms (§3).
- Le reste (overlay, foule, lumières, mouvements en boucle des éléments
  K-OS) est calculé par chaque overlay à partir de la timeline et de
  l'horloge serveur, comme aujourd'hui.
- **Deux horloges** *(choix de Claude)* :
  - les **images clés** suivent le temps de la timeline (qui s'arrête pendant
    « parler », comme aujourd'hui, `clampToHold`) ;
  - les **mouvements en boucle** suivent le **temps réel** depuis le début de
    la scène : la foule continue de danser pendant qu'une voix parle, et la
    tranche 4 (vrais battements) utilise aussi le temps réel. Le moteur
    publie ce départ une fois dans `relog/stage/{membre}` (champ `t0`, heure
    serveur). Dans le studio, l'aperçu donne au tempo le temps de la tête de
    lecture (pas de pauses voix dans l'aperçu).
  - Le moteur calcule avec `serverNow()` (`relog/serverTime.ts`) et non
    `Date.now()`, pour rester en phase avec les overlays.
- *(choix de Claude)* Avant de publier la timeline dans `relog/stage`
  (lecture publique), le moteur **retire** les éléments `obs` et `camera` :
  les overlays n'en ont pas besoin, et les noms de scènes/sources OBS de
  Kashiro ne sont pas publiés.

## Contraintes

- Vite + TypeScript, Firebase RTDB ; tests `node --test` (`npm test` dans
  `kos`), imports `.ts` dans les fichiers chargés par les tests.
- Pas de nouvelle bibliothèque.
- OBS : rien n'est créé ou modifié sans clic de Kashiro (bouton Club) ou sans
  qu'une scène qu'il/elle a construite le demande.
- Pas de média sous droits dans le dépôt (les cookies sont à Kashiro).
- Interface en français simple ; identité K-OS gardée.
- Commits fichier par fichier ; jamais `reports/`, `research_notes/`.
- `shell.ts` et `cockpit.ts` sont en cours de modification par une autre
  session : prévenir avant d'y toucher (a priori inutile ici).

## Laissé au constructeur

- Rendu exact des lumières (CSS ou canvas) et de la profondeur de la foule.
- Courbes exactes des mouvements ponctuels et en boucle (doivent « avoir l'air
  de danser » ; valeurs par défaut testées à l'œil dans le studio).
- Liste exacte des angles tout prêts au-delà de plan large / gros plan vtuber.
- Si K-OS ajoute lui-même le Club dans la scène de stream (second clic) ou
  laisse Kashiro le faire.
- Découpage des fichiers (probable : `motions.ts`, `crowd.ts`, `lights.ts`,
  `camera.ts` purs et testés ; `obsMotion.ts` pour la boucle 30 im/s et la
  remise en place ; ajouts dans `timelineView.ts`, `studio.ts`, `overlay.ts`).

## Idées notées pour plus tard

- Foule de vrais viewers (cookie qui arrive quand un viewer parle, pseudo).
- Gag « écran de 3DS » : cadre image sur le plan `ecran` + caméra dézoomée.
- Images « mains levées » au premier plan (avec la bibliothèque d'images de
  la tranche 3).
