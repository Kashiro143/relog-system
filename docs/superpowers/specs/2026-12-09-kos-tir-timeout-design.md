# K-OS : redeem « Tir » (timeout Twitch avec kill effect)

## Pourquoi

C'est une blague entre habitués du chat de `kashiro143` : un viewer dépense des points de chaîne pour « tirer » sur un autre viewer. La cible prend un timeout Twitch de 5 s, et le stream montre l'action comme dans un FPS. Il y a deux niveaux : un **Tir** léger (kill feed) et un **Tir surchargé**, plus cher, qui fait un grand étalage de puissance avec le cri de guerre du tireur lu à voix haute.

Réussi = les habitués se tirent dessus pour rire, l'effet est lisible sans gêner le jeu, et personne n'est visé sans être là, ni hors des règles.

## Objectifs

- Deux récompenses avec texte, chacune liée à un protocole de Protocoles 2 : « Tir » et « Tir surchargé ».
- Le viewer tape `PseudoCible le reste du message`. Le premier mot est la cible (avec ou sans `@`). Le reste est le **cri de guerre**, utilisé seulement par le Tir surchargé.
- Timeout Twitch de **5 s** par défaut (réglable), via l'API Helix.
- Effet sur l'overlay :
  - **Tir** : kill feed en haut à droite (maquette A) : `Tireur ⌐ Cible 5 s`, la cible barrée.
  - **Tir surchargé** : effet violet en environ 9 s (maquette « essai 2/3 ») : assombrissement, particules qui convergent, viseur verrouillé avec « ⌁ SURCHARGE ⌁ » et le pseudo de la cible, cri de guerre affiché et lu par la voix grave, silence, impact (écran blanc, dôme, onde, fissures, secousse), « ANNIHILÉ·E par {tireur} », kill feed doré « ⚡ SURCHARGÉ ».
- Son : choisi par Kashiro dans sa bibliothèque de sons importés (IndexedDB, déjà existante), un son par protocole. S'il n'y en a pas, un son de secours synthétisé.

## Non-objectifs

- Pas de remboursement automatique ni d'EventSub dans cette tranche (voir Contraintes).
- Pas de message dans le chat (décision de Kashiro).
- Pas de création des récompenses depuis K-OS : Kashiro les crée sur Twitch pour l'instant.
- Pas de « power-up en réserve » ni de power-up pour tout le chat : le Tir surchargé est une récompense à part.

## Anti-objectifs

- Jamais de timeout sur un modo, un VIP, le broadcaster, un bot de la liste protégée, ou le tireur lui-même.
- Jamais de timeout sur quelqu'un qui n'a pas parlé dans le chat depuis 10 minutes (absent, ou pseudo mal tapé).
- Jamais de ban définitif : la durée est toujours ≥ 1 s, et le code refuse 0.
- Aucun média sous droits d'auteur dans le dépôt. Les sons de Kashiro restent dans son navigateur.
- Jamais de jeton dans Firebase ou à l'écran. Aucun e-mail.
- Claude ne lance jamais un vrai timeout. Le premier essai réel est fait par Kashiro, sur un compte qu'il ou elle choisit.

## Décisions de Kashiro (2026-12-09)

- But : blague entre habitués.
- Cible : n'importe qui ayant parlé récemment (choix A), pseudo tapé par le tireur.
- Automatique, sans validation de Kashiro avant chaque tir.
- Timeout de 5 s, **aucune limite de tir** (pas de délai entre deux tirs côté K-OS), **vengeance immédiate permise**.
- Effet du Tir : kill feed (A). Tir surchargé : récompense à part, plus chère (A), avec l'effet amplifié.
- Pas de son copié (« I Am Atomic » écarté du dépôt). Le son synthétisé n'a pas plu : le son vient de la bibliothèque de Kashiro.
- Cri de guerre en TTS : seulement pour le Tir surchargé.
- Pas de message dans le chat.
- Construit dans Protocoles 2 (approche 1).
- Remboursement à la main en attendant que twitch-api livre `resolveRedemption`.

## Contraintes vérifiées

- **API Twitch** (doc lue le 2026-12-09) : `POST https://api.twitch.tv/helix/moderation/bans?broadcaster_id=…&moderator_id=…`, corps `{"data":{"user_id","duration","reason"}}`. La durée va de 1 à 1 209 600 s, et 0 ou une durée absente donne un ban définitif. Le motif fait au plus 500 caractères. Il faut le scope `moderator:manage:banned_users`. Avec le jeton de Kashiro, `moderator_id = broadcaster_id = current().userId`. Erreurs : 400 (cible introuvable, « may not be banned / put in a timeout », déjà bannie), 401, 403, 409 (réessayer une fois), 429.
- **Connexion** (session twitch-api) : `helix(path, init)` et `current()` dans `kos/src/twitch/auth.ts`. On ne modifie pas `kos/src/twitch/*`. twitch-api ajoute le scope à `TWITCH_SCOPES` après validation de cette conception, puis Kashiro se reconnecte. Le test du scope : `current()?.scopes.includes("moderator:manage:banned_users")`.
- **Remboursement** : il demande une récompense créée par le Client ID de K-OS, plus l'id d'achat (EventSub). Rien de cela n'existe encore, et le chat IRC ne donne pas l'id d'achat. En attendant, un tir refusé est noté « à rembourser » dans le journal du moteur. Kashiro rembourse à la main dans la file des récompenses Twitch, donc la récompense ne doit pas sauter la file.
- **Détection** : les récompenses avec texte arrivent déjà par le chat IRC anonyme (`ChatMessage.rewardId`), et le déclencheur « reward » de Protocoles 2 marche déjà.
- **Rôles** : `ChatMessage` porte `userId`, `login`, `broadcaster`, `moderator`, `vip`. Comme la cible doit avoir parlé récemment, son id et ses rôles sont connus sans autre appel API.
- **Règles Twitch** : les règles des points de chaîne n'interdisent pas ce type de récompense (pas de jeu d'argent, respect des Community Guidelines). Le harcèlement reste interdit, d'où les protections.
- **Effet de bord Twitch** : un timeout efface les derniers messages de la cible du chat pour tout le monde. Kashiro le sait.
- **Firebase** : `relog/stage/{actor}` ne valide pas le contenu de `tl`. Une nouvelle action de timeline ne demande **aucun changement de règles**. Les pseudos de viewers y sont publics (ils le sont déjà sur Twitch). Pas d'id utilisateur dans le stage.

## Approches

1. **Dans Protocoles 2** (choisie) : un bloc de recette « Timeout » et une action de scène « Kill », avec deux protocoles tout prêts. On réutilise la file, les sons, la voix, le lien avec les récompenses et l'overlay. Tout reste modifiable dans le Studio. Contrainte : s'accorder avec la session protocoles-refonte.
2. **Outil « Kill » séparé** : panneau, calque d'overlay et chemin Firebase à lui. Il est indépendant, mais il refait la file, les sons et la voix, il demande de nouvelles règles, et il ne se modifie pas dans le Studio. Écarté.
3. Effets codés en dur dans le bloc, sans scène : plus simple, mais rien de réglable. Écarté.

## Conception

### Mémoire du chat (moteur)
`ProtocolEngine.handleChat` garde, pour chaque `login`, ce qu'on sait de son dernier message : `{ userId, user, broadcaster, moderator, vip, at }`. Ce sont les messages normaux et les récompenses avec texte. La fenêtre est de 10 minutes (réglable), avec un nettoyage régulier et au plus 2 000 entrées. La mémoire est seulement en RAM : un rechargement de la page la vide, ce qui est acceptable.

### Logique pure : `kos/src/protocols/kill.ts` (+ `kill.test.ts`)
- `parseShot(message) → { target: string (login, minuscules, sans @), cry: string }`. Le premier mot sert de cible : on retire `@` et la ponctuation de fin, et une cible vide est refusée. Le cri est coupé à 80 caractères, sans les liens.
- `checkTarget(shooterLogin, target, recent, now, settings) → { ok: true, who } | { ok: false, reason }`. Les raisons possibles : `vide`, `soi-meme`, `absent` (pas vu depuis la fenêtre), `protege` (broadcaster, modo, VIP, ou pseudo dans la liste protégée), avec un message lisible pour chacune.
- La liste protégée par défaut contient `nightbot, streamelements, streamlabs, moobot, sery_bot, fossabot, wizebot` et `kashiro143`, et Kashiro peut la modifier.

### Bloc de recette « Timeout »
- Type : `{ type: "timeout"; duration: number (s, 1..1209600, défaut 5); reason: string (défaut "Tir K-OS de {user}") ; onFail: Block[] }`.
- Le bloc lit le message déclencheur, l'analyse et vérifie la cible. Il remplit les variables de la recette : `{cible}` (pseudo d'affichage), `{tireur}` (= `{user}`) et `{cri}`.
- Si la cible est valable : le bloc attend la réponse de `POST moderation/bans`. Si Twitch accepte (200), la suite de la recette s'exécute.
- Si la cible n'est pas valable, ou si l'API refuse (400/403, pas de connexion Twitch, scope manquant) : le journal du moteur note « ✗ Tir de {tireur} sur {cible} refusé : {raison} · à rembourser ». Les blocs `onFail` s'exécutent (vides par défaut), puis la recette s'arrête. Il n'y a ni effet, ni son.
- 409 : un nouvel essai après 1 s. 429 : refus noté.
- Le bloc a un champ `impact?: number` (s, défaut absent). S'il est rempli, le moteur garde la cible en mémoire pour ce tir. Quand l'action Kill surchargée atteint l'impact, il renvoie `POST moderation/bans` avec `duration = impact`.
- Référence des maquettes et du son « Nucléaire » : `.superpowers/brainstorm/1313-1796810351/content/tir-surcharge-v3.html` (visuel) et `tir-surcharge-v4.html` (fonction `boom`, variante `nuke`). Ce dossier est local et non commité : le code est à reprendre dans `kos`.
- Dans le Runtime, ça devient un nouvel appel `rt.timeout(...)`. Le faux Runtime des tests le simule, et **aucun test n'appelle la vraie API**.
- Mode test du Studio (bouton « Tester ») : le bloc ne fait **jamais** d'appel API. Il note « (test) timeout simulé » et continue avec des noms d'exemple.

### Moment du timeout
Décision de Kashiro (2026-12-09) : pour les deux protocoles, **le timeout part au début**, et l'effet ne joue que si Twitch l'a accepté. Il n'y a donc jamais de faux kill, ni de branche d'échec au milieu d'une scène.
- Tir : bloc Timeout de 5 s, puis le son, puis la scène feed.
- Tir surchargé : **l'explosion attend que le cri de guerre soit fini** (décision de Kashiro). Comme la durée du cri varie, le timeout se fait en deux appels :
  1. Au début, un timeout « d'attente » de 30 s. L'effet ne joue que si Twitch l'accepte.
  2. Au moment de l'impact, un second appel ramène la durée à **5 s** à partir de l'impact. L'API permet de changer la durée d'un timeout en cours.
  
  Si le second appel échoue, la cible reste au plus 30 s en timeout, ce qui est sans gravité : le journal le note, et l'effet n'est pas coupé. La charge se prolonge (boucle de particules et de viseur) tant que la voix parle, puis viennent le silence et l'impact. Le cri est déjà limité à 80 caractères. Si la voix ne finit pas en 15 s, l'impact part quand même. (Choix de Claude.)

### Action de scène « Kill » (timeline)
- `TlAction` `{ type: "kill"; variant: "feed" | "surcharge"; shooter: string; target: string; cry?: string; duration?: number }`, avec des textes remplis par `fillText` comme les actions `speak` et `terminal` (`{tireur}`, `{cible}`, `{cri}`).
- Elle est dessinée par l'overlay (`timelineView` et `relog/stage`), comme le fumigène, sur le plan « écran ». L'animation suit les maquettes, aux couleurs K-OS (cyan `#00d4ff`, violet `#7a5aff`/`#b89cff`, rouge `#ff5470`, or `#ffcc33`), avec les polices Michroma, Oxanium et Share Tech Mono.
- Feed : environ 4 s, sans son propre. Surchargé : environ 9 s. Le dessin est en CSS/DOM ou en canvas, au choix du builder, et l'image doit rester fluide dans OBS.

### Protocoles tout prêts
- **Tir** : déclencheur récompense (liée par « capturer la récompense », comme Cookie TTS). Recette : Timeout (5 s), Son (choisi par Kashiro), Scène « Kill · feed ». Délai du protocole 0.
- **Tir surchargé** : déclencheur récompense. Recette : Timeout (30 s d'attente, ramené à 5 s à l'impact), puis la scène « Kill · surchargé ». Pendant la charge, la Voix lit `{cri}` (grave et lente), et l'impact attend la fin de la voix. Le Son part à l'impact. Si le cri est vide, la charge dure environ 3 s.
- **Son de secours** : si aucun son importé n'est choisi, le Tir surchargé joue l'explosion synthétisée « Nucléaire » de la maquette (coup grave saturé, deuxième vague, grondement de 7 s avec crépitements). Décision de Kashiro : c'est « la moins pire », gardée pour l'instant. Le Tir normal n'a pas de son de secours.
- Ils sont proposés comme modèles à ajouter (comme les modèles existants), pas créés d'office.

### File
Il n'y a pas de limite de tir. Les tirs passent l'un après l'autre dans la file du moteur, qui existe déjà. La cible est vérifiée **au moment où le tir se joue**, pas à l'achat. Si la cible est encore en timeout à ce moment-là, l'API accepte une nouvelle durée, ce qui est sans gravité.

### Messages et réglages
- Dans l'onglet du moteur : la fenêtre « a parlé récemment » (10 min) et la liste des pseudos protégés.
- Le journal du moteur affiche les tirs réussis et refusés, avec « à rembourser ».
- Si le scope manque : « Reconnecte Twitch dans Mon compte pour autoriser les timeouts. »

## Tests

- Vitest dans `kos` : `parseShot` (avec `@`, ponctuation, majuscules, cri trop long, lien, message vide), `checkTarget` (chaque raison, fenêtre de 10 min, liste protégée, soi-même), runner (bloc timeout réussi / refusé / onFail / mode test sans appel), normalisation de la nouvelle `TlAction` (valeurs bornées, durée jamais 0).
- Navigateur : jouer « Tester » dans le Studio pour les deux protocoles et vérifier l'overlay (aperçu `kos-dev`, et l'émulateur RTDB si besoin pour le stage).
- `firebase` : pas de changement de règles prévu, donc pas de nouveau test.

## Coordination

- **twitch-api** : on code contre `current()?.scopes`, sans attendre. L'invitation à se reconnecter dans Mon compte est son travail. Elle ajoute `moderator:manage:banned_users` à `TWITCH_SCOPES` après la validation, et affiche « reconnexion nécessaire ». Livrera ensuite `resolveRedemption`. Le bloc Timeout appellera le remboursement dans `onFail` dès que ce sera disponible.
- **protocoles-refonte** : accord donné (2026-12-09) : ce travail passe en premier, et elle attend le message « fini, commité » avant de toucher ces fichiers. Ses demandes :
  - Mémoire du chat dans une fonction ou un fichier séparé, branché à côté de la boucle des protocoles dans `handleChat`. Son futur déclencheur « emote-spam » s'y branchera aussi.
  - Ajouter la TlAction `kill` sans renommer les types existants (`Layer`, `StagePlan`, champs Club, `publicTimeline`).
  - Profondeur : plan écran (30000+) ou entre 50001 et 60000 dans l'overlay (fumée à 50000, légende à 50001), et jamais au-dessus de `.st-zone` (45000) dans le Studio.
  - Ne pas toucher `obsMotion.ts`, `camera.ts`, `crowd.ts`, `motions.ts`, `studioClub.ts`, `obs/club.ts`.
  - Toute la suite `npm test` doit passer avant le commit (111 tests à ce jour).
- **instance-viewer** : son effet de projectile pourra réutiliser l'impact (flash, onde, fissures) de l'action Kill s'il est écrit comme un module réutilisable (choix laissé au builder).

## Laissé au builder

Le texte exact des messages, la découpe CSS/canvas de l'animation, l'emplacement des réglages dans l'onglet du moteur, et la voix exacte (la plus grave des voix françaises disponibles dans Edge).

## À essayer en vrai (après livraison)

Kashiro se reconnecte à Twitch, crée les deux récompenses (sans « ignorer la file »), les lie, puis fait **un vrai timeout sur un compte de test qu'il ou elle choisit**. Il faut aussi vérifier l'effet dans OBS.
