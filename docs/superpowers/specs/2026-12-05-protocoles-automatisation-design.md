# Protocoles 2 : le système d'automatisation de K-OS (remplaçant de SAMMI)

Date : 2026-12-05 · Statut : en attente de validation de Kashiro

## Intention

Kashiro veut **son propre système d'automatisation et d'effets interactifs**
pour son stream, qui fasse ce que faisait SAMMI, sans repasser par Claude à
chaque nouvelle idée. Les Protocoles actuels sont « trop restreints » : pas
assez d'options pour modifier, choisir l'emplacement, choisir les mouvements,
les effets, la voix.

Inspiration : les streams de Shindigs (le chat transforme tout le stream :
mode tir, appel FaceTime, horreur… via SAMMI + OBS).

Kashiro n'a pas de cam : c'est un **vtuber veadotube mini** (source dans OBS).

Exemple rêvé : un **DJ set** où ses cookies et d'autres personnages bougent au
rythme de la musique, avec des effets de lumière.

Familles SAMMI prioritaires (dites par Kashiro) : **OBS (surtout déplacer des
sources), logique, mise en scène.** Pas prioritaire maintenant : bot qui écrit
dans le chat, nouveaux déclencheurs Twitch (follows, subs, raids, bits).

## Réussite

- Kashiro crée seul·e une nouvelle variante de Cookie TTS, un tirage au
  hasard entre plusieurs scènes, un compteur, ou une scène qui déplace son
  vtuber dans OBS, sans aide.
- Un mode « DJ set » qu'iel allume et éteint, où des éléments bougent sur les
  coups de la musique.
- Ses protocoles actuels (Cookie TTS, TTS du chat) marchent toujours sans
  rien refaire.

## Non-objectifs (ce chantier)

- API Twitch (créer, modifier ou rembourser des récompenses) : session
  suivante. Le modèle reste compatible (voir « Compatibilité API Twitch »).
- Le bot qui écrit dans le chat, les follows/subs/raids/bits (EventSub).
- Un graphe de nœuds façon blueprint.

## Anti-objectifs (échec même si « ça marche »)

- Un éditeur où il faut taper des coordonnées ou du code pour faire une chose
  simple.
- Casser les protocoles existants, ou forcer à tout refaire.
- Une page lente ou qui saccade pendant le live (le moteur tourne dans le
  dock OBS / Edge).
- Copier l'univers d'Omniscient Reader ou des médias sous droits d'auteur.

## Approches envisagées

- **A. Tout dans la timeline** : sources OBS et logique posées sur la timeline.
  Un seul écran, mais « si / sinon » et les boucles s'y rangent mal.
- **B. Deux étages : la recette (blocs) + les scènes (timelines)** — **choisie
  par Kashiro** : « ce qui se rapproche de SAMMI ». La logique reste lisible,
  le studio reste visuel, les scènes sont réutilisables.
- **C. Graphe de nœuds** : le plus puissant, trop long à construire et trop
  lourd pour les cas simples. Écartée.

## Décisions de Kashiro

- Approche B.
- Rythme du DJ set : **K-OS écoute vraiment le son** (niveaux audio donnés par
  OBS) et en tire les coups ; un tempo fixe (BPM) seulement en secours.
- Ordre : studio plus riche + logique d'abord, puis vtuber, puis modes (ordre
  proposé par Claude, voir tranches).
- Ce qu'iel veut dans le studio : choisir un élément, choisir ses
  mouvements, des effets, choisir la voix TTS et des effets de voix, plus de
  types d'éléments, plus de liberté de réglage.

## Studio pour tout le collectif et partage (ajout du 2026-12-05)

Demande de Kashiro : Protocoles devient un outil à part, utilisable par les
autres membres comme studio pour créer leurs animations, et **les créations
se partagent** : un membre reprend par exemple le Cookie TTS de Kashiro, le
remanie (image, effet, voix…), le lie à sa propre récompense et l'active sur
son stream. L'original ne change pas.

- **Menu :** Protocoles sort de « En live » et va dans **sa propre rubrique
  « Studio »** du menu (décision de Kashiro). Fait dès la tranche 1.
- Chaque membre a déjà son propre espace (`relog/protocols/{membre}`), son
  moteur et son overlay ; l'accès reste réglable par membre (`access.ts`).
- **Partage = copie** (tranche 5) : « Publier » met une copie figée d'un
  protocole (recette + scènes utilisées + liste des images et variables) dans
  une galerie lisible par les membres ; « Copier chez moi » crée chez l'autre
  membre un protocole et des scènes à lui, modifiables, avec ses propres ids.
  Les images sont recopiées dans ses médias (elles sont déjà en lecture
  publique). La récompense n'est jamais copiée : à relier.
- Ce qui ne voyage pas et doit être signalé à la copie (« à régler ») : les
  **sons** (gardés dans le navigateur de l'auteur ; à réimporter *(choix de
  Claude, pour ne pas mettre de sons en ligne)*), les **noms de sources et
  filtres OBS**, l'état veadotube.
- Les avatars Cookie font partie du site : on peut les copier tels quels ou
  les remplacer par ses propres images.
- Conséquence dès la tranche 1 : une scène ne contient que des références
  copiables (ids de médias, noms OBS, ids de sons) — pas de chemin propre à un
  membre.

## Conception

### Vocabulaire (affiché à Kashiro)

- **Protocole** = déclencheur + **recette** (liste de blocs). Comme un bouton
  SAMMI.
- **Scène** = une timeline du studio (éléments animés + actions). Rangée dans
  une **bibliothèque**, utilisable par plusieurs protocoles.
- **Mode** = une scène jouée en boucle, allumée/éteinte (bouton, bloc ou
  commande), qui peut réagir à la musique.
- **Variable** = une valeur gardée (nombre ou texte), ex. `morts`.

### Données (Firebase, privé au membre)

Tout reste sous `relog/protocols/{membre}/` (règle actuelle : lecture/écriture
par le membre seulement) :

- `list/{id}` : protocoles. Nouveau champ `recipe: Block[]`. Les anciens
  champs `steps`, `mode`, `timeline` restent lus (migration ci-dessous).
- `scenes/{id}` : `{ name, timeline, loop?: boolean, music?: MusicSettings }`.
- `vars/{nom}` : `{ initial: number | string, value: number | string, persist: boolean }`.
  Variable persistante : `value` est écrite à chaque changement. Non
  persistante : remise à `initial` à l'ouverture du moteur. *(choix de Claude)*
- `settings` : inchangé (+ `obsVoiceSource` : source OBS qui capte la voix).

Le chemin public `relog/stage/{membre}` (lu par l'overlay) garde son format
pour la file ; il gagne de nouveaux types de calques et d'effets dans `tl`.
Les **modes** ont leur propre chemin public `relog/mode/{membre}` (même forme :
`tl`, `seg`, + réglages musique et battements), pour qu'un mode et un
protocole de la file s'affichent **en même temps** ; l'overlay dessine les
deux (le mode en dessous). *(choix de Claude)*

Règles Firebase : la base en ligne a encore des règles ouvertes (les règles
écrites ne sont pas publiées), donc les nouveaux chemins marchent en ligne
dès le déploiement. Le fichier `firebase/database.rules.json` et ses tests
sont quand même mis à jour pour chaque nouveau chemin ou champ, **sans
publier**.

### Migration (automatique, à la lecture)

- Protocole en mode simple (`steps`) → recette : les étapes deviennent une
  scène intégrée « jouer cette scène » (scène créée dans la bibliothèque,
  nommée comme le protocole).
- Protocole en mode timeline → même chose avec sa timeline.
- La migration écrit le nouveau format seulement quand Kashiro enregistre ;
  avant ça, le moteur sait lire les deux. Rien n'est supprimé.
- Identifiant de la scène migrée = `m-{idDuProtocole}` : ouvrir plusieurs
  fois ne crée pas de doublon. C'est une scène normale de la bibliothèque ;
  si elle sert à plusieurs protocoles, l'éditeur le signale (« utilisée par
  2 protocoles ») et propose « dupliquer ». *(choix de Claude)*

### La recette : les blocs

Une liste verticale, chaque bloc a un résumé lisible (« Si morts ≥ 10 »).
Les blocs « si », « au hasard » et « répéter » contiennent des sous-listes
(indentées, repliables). Glisser pour réordonner.

Blocs (tranche 1) :

| Bloc | Rôle |
|---|---|
| Jouer une scène | joue une scène de la bibliothèque ; option « attendre la fin » (oui par défaut). Sans attendre, la recette continue avec les blocs suivants ; une nouvelle scène lancée ensuite **remplace** celle en cours (une scène à la fois dans la file ; les superpositions passent par les modes). *(choix de Claude)* |
| Attendre | pause en ms/s |
| Parler (TTS) | voix, vitesse, hauteur, sous-titre, effet de voix (tranche 2) |
| Son | comme aujourd'hui |
| Message Terminal | comme aujourd'hui |
| OBS rapide | scène, afficher/masquer, filtre (existants) |
| Variable | mettre à / ajouter / retirer (nombre ou texte) |
| Si / sinon | condition : variable ou `{message}` ou `{pseudo}` comparé (=, ≠, <, >, ≤, ≥, contient) ; plusieurs conditions avec « et » / « ou » |
| Au hasard | plusieurs branches avec un poids (ex. 3 / 1 / 1) ; une seule est jouée |
| Répéter | N fois (N fixe ou variable), avec garde-fou (max 100) |
| Arrêter | stoppe la recette ici |
| Allumer / éteindre un mode | (tranche 4) |

Variables dans les textes : `{pseudo}`, `{message}`, `{var:morts}`,
`{hasard:1-6}`. Un texte inconnu reste tel quel (pas d'erreur).

Garde-fous : profondeur maximale d'imbrication 5 ; une recette s'arrête si
elle dépasse 2 minutes hors scènes (sécurité anti-boucle) ; le bouton
« Tout couper » arrête aussi les recettes.

File d'attente : inchangée (un protocole à la fois). La recette entière
occupe la file.

### Le studio (scènes)

Le studio actuel (`studio.ts`) devient l'éditeur de scène, ouvert depuis la
bibliothèque ou depuis un bloc « Jouer une scène ». Ajouts :

1. **Mouvements tout prêts** (tranche 2) : sur un élément sélectionné,
   « + Mouvement » → liste : entrer (gauche, droite, haut, bas, zoom),
   sortir (idem), sauter, rebondir, danser (balancement), trembler, tourner,
   flotter, battre (pulsation). Durée et intensité réglables. Un mouvement
   **génère des images clés normales** (modifiables ensuite à la main) ou un
   effet existant ; pas de nouveau moteur d'animation.
2. **Effets visuels en plus** (tranche 2) : flash, couleur (teinte), flou,
   ombre/lueur, contour, en plus de secousse/glitch/pulsation/fondu/rotation.
3. **Nouveaux éléments** :
   - **Source OBS** (tranche 2) : choisie dans la liste des sources de la
     scène OBS en cours. Elle s'anime avec les mêmes images clés et
     mouvements que les éléments K-OS (position, taille, rotation ; pas
     d'opacité ni d'effets visuels, OBS ne les fait pas par transform).
     Rendu dans le studio : un cadre nommé (pas d'image en direct). À la fin
     de la scène, la source revient à sa place d'avant (option « garder la
     nouvelle place »).
   - **Lumières** (tranche 2) : spot (cercle de lumière), faisceau, flash
     plein écran, voile de couleur ; dessinés par l'overlay K-OS, animables.
   - **GIF de la bibliothèque** et **panneau K-OS** (style « message
     indirect » des Réactions) (tranche 3).
   - **Vtuber veadotube** (tranche 3) : c'est une source OBS (déplaçable
     comme ci-dessus) + une action « changer d'état veadotube » sur la piste.
4. **Voix** (tranche 2) : choix de la voix (déjà là), vitesse, hauteur, et
   **effet de voix** = un filtre audio OBS choisi dans une liste, allumé
   pendant la phrase sur la source qui capte la voix (réglée une fois dans
   les réglages). Limite : la voix du navigateur ne peut pas être traitée
   dans la page.
   **Décision de Kashiro :** les TTS ont **leur propre source audio** dans
   OBS, jamais mélangée à l'audio du bureau (capture d'application du
   navigateur qui fait tourner le moteur — Chrome ou Edge — ou câble virtuel
   type Voicemeeter). Le moteur ne doit pas dépendre d'Edge : il marche dans
   n'importe quel navigateur ; seule la liste des voix change selon le
   navigateur (les voix « Natural » françaises sont surtout dans Edge), et
   l'éditeur affiche les voix disponibles là où la page est ouverte.
   L'effet de voix agit donc seulement sur les TTS (et les sons joués par le
   moteur, qui sortent par la même source).

### Déplacer des sources OBS : fonctionnement

- Le moteur (page Protocoles, connectée à OBS) envoie
  `SetSceneItemTransform` à **30 images/s** pendant que la source bouge, en
  calculant la pose avec `sample()` de `timeline.ts` (même calcul que
  l'overlay).
- Les coordonnées du studio (1920 × 1080) sont converties vers la taille du
  canevas OBS (comme `canvasScale` dans `obsDesk.ts`).
- Avant de bouger une source, le moteur lit et garde sa transform ; il la
  remet à la fin, sur « Tout couper », ou si OBS se déconnecte puis revient.
- OBS pas connecté : la scène joue quand même le reste ; un message dans le
  journal dit que les sources OBS ont été ignorées.

### Modes et réaction à la musique (tranche 4)

- Une scène marquée « boucle » devient un mode ; un mode tourne en dehors de
  la file (sinon il la bloquerait), un seul mode à la fois.
- Réaction musique : le moteur s'abonne aux niveaux audio d'OBS
  (`InputVolumeMeters`) d'une source choisie (celle de la musique). Il détecte
  les coups (montée brusque du **volume** : OBS ne donne pas les basses à
  part, seulement le niveau ; seuil et délai minimal réglables) et publie un « battement » léger sur
  `relog/stage/{membre}` ; l'overlay applique sur chaque battement les
  réactions choisies (un mouvement ou effet par élément : sauter, battre,
  flash de lumière…). Les sources OBS peuvent aussi réagir (via le moteur).
- Secours : tempo fixe (BPM) ou bouton « taper le rythme ».
- Abonnement aux niveaux : seulement la connexion OBS du moteur Protocoles
  le demande (option de `ObsClient`, les autres pages ne changent pas).
- Firebase est-il assez rapide pour chaque battement ? À vérifier au début
  de la tranche 4 par un petit essai de latence ; repli : le moteur publie
  seulement les réglages et l'overlay suit un tempo calculé.
- Amélioration possible plus tard : analyser les basses dans le navigateur
  (capture audio) si le volume seul ne suffit pas.

### Compatibilité API Twitch (pour la session suivante)

- Le déclencheur « récompense » garde `rewardId` + `label`. On ajoutera plus
  tard des champs optionnels (`cost`, `prompt`, `managed: boolean`) sans rien
  casser.
- Bloc futur prévu : « Rembourser / valider la récompense » (simplement
  absent de la liste tant que l'API n'est pas branchée).

## Tranches

1. **Recette + logique + bibliothèque de scènes** : blocs ci-dessus,
   variables, migration, studio actuel ouvert comme éditeur de scène.
2. **Studio plus riche** : sources OBS animées, mouvements tout prêts, effets
   en plus, lumières, effet de voix par filtre OBS.
3. **Vtuber et éléments K-OS** : états veadotube (websocket de veadotube
   mini, protocole à vérifier sur la doc officielle), GIF de la
   bibliothèque, panneau K-OS.
4. **Modes + musique** : boucle, allumer/éteindre, réaction aux coups.
5. **Partage** : publier une création, galerie des membres, « Copier chez
   moi » avec la liste de ce qui est à régler. Nouveau chemin partagé →
   règles Firebase + tests mis à jour (sans publier).

Le premier plan détaille la tranche 1 ; les tranches 2 à 4 sont planifiées
chacune à leur tour. *(choix de Claude)*

Chaque tranche : tests (`npm test` dans `kos`, et `firebase` si règles),
déploiement, vérification, petit rapport. Kashiro peut changer l'ordre des
tranches 2 à 4.

## Laissé au constructeur

- Découpage des fichiers (probable : `recipe.ts` pur et testé, `recipeView.ts`,
  `scenes.ts`, `obsMotion.ts`, `motions.ts` pour les mouvements tout prêts).
- Rendu exact des nouveaux effets et lumières sur l'overlay.
- Choix de l'interface de glisser-déposer des blocs (sans nouvelle
  bibliothèque si possible).
