# Barre K-OS — conception

Date : 2026-12-10. Discussion avec Kashiro (iel), session Bureau.

## Pourquoi

La scène OBS « Footer » de Kashiro montre en bas de l'écran une barre noire : bouton power cyan à gauche, puis des onglets inclinés — l'activité en cours (ex. « JUST CHATTING », plus lumineuse), puis ce qui est prévu ensuite (« LOST ARK », « GAME ») — et un coin noir à droite. Aujourd'hui tout est tapé à la main dans OBS. Le programme change souvent pendant le live.

Kashiro veut l'automatiser et en faire une vraie barre des tâches du système K-OS : elle se met à jour toute seule, se modifie en direct, et le coin de droite affiche des notifications « comme un vrai ordinateur ».

## Objectifs

1. **Une barre à part, source OBS dédiée** (pas une couche de l'overlay Re:log), comme le starting soon : sa propre page, son propre dock. Elle reprend le look du footer actuel (power, onglets inclinés, coin à droite).
2. **Le programme du stream** en onglets : en cours, puis la suite, dans l'ordre.
3. **Modifiable en direct** par Kashiro (dock) et par ses modos (commandes du chat).
4. **Notifications dans le coin droit** : le coin se remplit d'une couleur selon le type, affiche le message, puis se vide. Une à la fois, en file.
5. **Notifications « qui dérapent »** : raid et bugs achetés en points de chaîne.
6. **Une petite fenêtre de notifications pour Kashiro**, hors stream : voir les notifications sans regarder le retour du stream. Elle s'ouvre comme fenêtre à part ou se garde en dock OBS.
7. **Une seule barre partout** : la même dans toutes les scènes, Bureau compris.
8. C'est un **outil du K-OS** (catalogue « Mes outils », Cockpit), qui utilise la connexion Twitch de Kashiro.

## Non-objectifs (pour l'instant)

- Votes du chat sur le programme (prévu plus tard : la liste « ensuite » doit pouvoir être modifiée par un autre mécanisme sans tout refaire).
- Follows (demanderaient une autorisation Twitch de plus et une reconnexion).
- Notification de premier message d'un viewer.
- Bugs composés soi-même (bloc Protocoles) : seulement des bugs tout faits.
- Notifications des autres outils K-OS (K-NET, Directives, Instances…) : la file doit l'accepter plus tard, mais rien n'est branché maintenant.

## Anti-objectifs

- Une barre qui clignote fort ou vite : le garde-fou photosensible du Bureau s'applique (3 flashs/s au plus ; intensité réduite = fondus, ni tremblements ni glitchs).
- Des notifications qui s'arrêtent dès que le Cockpit est fermé : les notifications lues dans le chat (sub, bits, lurk, raid) doivent marcher avec la source seule.
- Une deuxième barre dans la scène Bureau.

## Contraintes

- Vite + TypeScript (`erasableSyntaxOnly`), Firebase Realtime Database, site GitHub Pages, overlay 1920 × 1080.
- Une source OBS est anonyme : elle lit la base, n'y écrit jamais. Tout ce qui écrit (programme, commandes des modos, bugs payés) passe par une page connectée : le dock de la barre, qui tourne aussi en fond dans le Cockpit (outil « engine »).
- Règles Firebase **publiées** : nouveau chemin = règles + tests dans `firebase/`, republication seulement avec l'accord de Kashiro.
- Jeton Twitch dans le navigateur (localStorage), jamais dans Firebase. Scopes actuels : `channel:manage:redemptions`, `moderator:manage:banned_users`. Lire la catégorie (`GET /helix/channels`) ne demande pas de scope — à vérifier dans la doc Twitch avant de s'appuyer dessus. Twitch ne laisse rembourser/valider que les récompenses créées par l'app K-OS.
- EventSub : une seule connexion partagée (`kos/src/twitch/eventsub.ts`, `onRedemption`).
- Chat anonyme déjà disponible : `kos/src/twitch/chat.ts` (`connectChat`, `onEvent` sub/gift/raid, `bits`, badges modo).
- Plusieurs sessions travaillent dans le même dossier : ne commiter que ses fichiers.
- Ne modifier OBS que sur demande de Kashiro.

## Approches considérées

- **A. Couche de l'overlay Re:log** : apparaît partout sans rien ajouter dans OBS. Écartée par Kashiro : iel veut une barre seule.
- **B. Outil K-OS à part avec sa propre source (choisie)** : `barre.html` en source OBS, un dock connecté, une fenêtre de notifications. Kashiro la place ou la cache scène par scène dans OBS.
- **B'. Outil indépendant comme le starting soon (sans compte)** : écartée par Kashiro — sans connexion Twitch, pas de catégorie automatique ni de bugs en points de chaîne.
- **C. Tout via le Cockpit** (même les notifications du chat) : écartée, plus rien ne marche si le Cockpit est fermé.

## Ce que Kashiro a décidé

- **Programme** : l'onglet en cours suit tout seul la catégorie Twitch du live. La suite est une liste modifiable en direct. Quand la catégorie Twitch correspond au prochain élément de la liste, celui-ci devient « en cours » et la barre avance d'un cran.
- **Qui modifie** : Kashiro (dock) et ses modos (commandes du chat, reconnus au badge modo ou diffuseur, sans compte K-OS).
- **Une seule barre**, aussi dans la scène Bureau (la barre des tâches propre au Bureau ne s'affiche plus quand la Barre est allumée).
- **Notifications simples** (le coin se remplit puis se vide) : sub et resub, sub offert, bits, `!lurk`.
- **Raid** : la notification arrive puis « perd le contrôle » : le coin bugue, puis des pop-ups s'ouvrent un peu partout sur l'écran, avant que tout se referme.
- **Bugs achetés en points de chaîne** : des bugs tout faits (ex. « fausse pub », « pluie de pop-ups », « barre qui plante »), qui commencent par une notification normale puis partent en fausse pub ou pop-ups. Kashiro en fait des récompenses en un clic.
- **Fenêtre de notifications** pour Kashiro, en fenêtre à part ou en dock.
- **Outil du K-OS** avec ses propres pages.
- **La Barre prend le relais du Bureau** : quand elle est allumée, `desk.html` n'affiche plus ses alertes ERREUR SYSTÈME ni sa barre des tâches. Toutes les notifications passent par la Barre.
- **La Barre complète les alertes Twitch existantes de Kashiro** (iel a déjà un outil d'alertes pour follows, subs, etc.) : pour sub/resub, sub offert et bits, la Barre remplit seulement son coin, sans pop-up, pendant que l'alerte habituelle s'affiche. Les pop-ups (ci-dessous) sont réservées au raid, aux bugs payés et à `!lurk`.
- **Une notification à pop-up « s'ouvre »** : le coin se remplit de couleur, puis une pop-up apparaît sur l'écran comme si la notification avait été ouverte (dans l'esprit des pop-ups ERREUR SYSTÈME du Bureau, dessinée par `barre.html`), puis se referme. Le raid, lui, en ouvre plusieurs partout (« perte de contrôle »).

## Propositions de l'auteur (à confirmer en lisant)

- **Pages** : `kos/barre.html?u={membre}` (source OBS, 1920 × 1080 transparente pour que les pop-ups du raid puissent couvrir l'écran ; la barre en bas, environ 56 px), `kos/barre-dock.html` (dock connecté : programme, bugs, réglages), `kos/notifs.html` (fenêtre de notifications, ouvrable en petite fenêtre `window.open` ou en dock OBS).
- **Données** : `relog/barre/{membre}` — `current {name, from: "twitch" | "dock"}`, `next [ {id, name} ]` (20 au plus, 40 caractères), `event {seq, kind, text?, at}` pour les bugs payés et les tests, `intensity`, `enabled`. Lecture publique, écriture par le membre seulement, `$other` refusé, sur le modèle de `relog/desk`.
- **Catégorie Twitch** : le dock (et donc le Cockpit) lit la catégorie toutes les 30 s via `helix` ; un changement est enregistré dans `current`. Si le Cockpit est fermé, l'onglet en cours reste le dernier connu et se modifie à la main depuis le dock.
- **Commandes des modos** (lues par le dock dans le chat) : `!ensuite <nom>` (ajoute à la fin), `!passer` (le premier de la suite devient en cours), `!retirer <nom>`. Mots fixes en v1.
- **Notifications du chat** : lues directement par la source (et par la fenêtre de notifications), comme le Bureau aujourd'hui ; les bugs payés arrivent par `event`.
- **Couleurs** : sub/resub/offert rose, bits violet, lurk bleu pâle, raid orange, bug rouge. Message : type + pseudo (+ nombre de mois, de bits, de viewers).
- **Coin droit au repos** : noir et vide, comme le footer. Pas d'horloge, de signal ni d'icônes d'outils en v1.
- **Bugs tout faits v1** : « Fausse pub » (une fausse publicité K-OS plein écran ou en grande pop-up avec un faux bouton « fermer » qui fuit), « Pluie de pop-ups » (des fenêtres d'erreur qui s'empilent), « Barre qui plante » (onglets qui se mélangent, barre qui glitche puis redémarre). Créés comme récompenses depuis le dock (`createReward`), validés automatiquement à la lecture de la demande.
- **Style** : le look Cockpit du footer de Kashiro en v1. Les 9 styles de l'overlay viendront plus tard.
- **Bureau** : quand l'outil Barre est allumé, `desk.html` masque sa propre barre des tâches (mais garde la bande du bas libre).
- **Intégration** : entrée `barre` dans le catalogue `kos/src/tools.ts` (groupe « écran », moteur dans le Cockpit), élément `barre` dans l'installation OBS (`obsItems`), entrées Vite.

## Choix de l'auteur après relecture

- **Catégorie Twitch contre changements à la main** : la barre ne réagit qu'à un *changement* de catégorie (nouvelle valeur différente de la précédente lue), jamais à la valeur elle-même. Un `!passer` ou une modif du dock tient donc jusqu'au prochain vrai changement de jeu sur Twitch. Une catégorie absente de la liste remplace « en cours » sans toucher à la suite.
- **`!lurk`** : une notification au premier `!lurk` d'un viewer pendant la session de la source ; les suivants sont ignorés. Le compteur de veille du Bureau disparaît (la Barre ne garde que la notification).
- **Pour qui** : comme le Bureau, l'outil est disponible pour chaque membre (éteint par défaut) ; la catégorie, les commandes et les bugs marchent pour un membre qui a relié sa chaîne Twitch dans Mon compte.
- **Historique de `notifs.html`** : seulement les notifications reçues depuis l'ouverture de la fenêtre (les 50 dernières, en mémoire). Rien de nouveau dans Firebase.
- **Anti-spam** : au plus 1 notification de bits par viewer toutes les 30 s ; la file garde 20 notifications au plus.

## Laissé au constructeur

- Les animations exactes (remplissage du coin, perte de contrôle, pop-ups), en respectant le garde-fou photosensible.
- Les textes des notifications et des fausses pubs.
- La durée d'affichage d'une notification et la taille de la file.
- La comparaison catégorie ↔ élément de la liste (majuscules, accents, espaces).
- Le découpage en tranches et l'ordre de livraison.
