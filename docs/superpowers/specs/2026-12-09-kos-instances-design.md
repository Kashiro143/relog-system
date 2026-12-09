# K-OS · Instances viewer — conception

Date : 2026-12-09. Statut : validé par Kashiro le 2026-12-09.

## Pourquoi

Kashiro veut que les viewers aient **plus d'impact sur le live** et plus d'interactivité.
Un viewer paie en points de chaîne et obtient une « instance » : un petit moment à lui,
sur son téléphone, pour agir sur le live. Il peut lancer des projectiles (comme TITS),
envoyer un GIF ou passer un clip très court (un meme).

## Objectifs

- Un achat de récompense ouvre une instance sur le téléphone de celui qui a payé, et sur aucun autre.
- Pendant l'instance (60 s par défaut), le viewer lance des projectiles, envoie 1 GIF et passe 1 clip.
- On voit tout dans l'overlay OBS, donc aussi dans les VOD et les clips.
- Kashiro garde le contrôle : bouton « Tout couper », bannir un viewer, couper l'outil.

## Non-objectifs (pour cette version)

- Pas de remboursement de points : il dépend de la session twitch-api (voir Dépendances).
- Pas de récompense sans texte : sans API Twitch, K-OS ne la voit pas.
- L'avatar ne réagit pas (pas de lien avec veadotube mini).
- Pas d'extension Twitch (voir Évolutions).
- Pas de vidéo envoyée librement par les viewers.

## Anti-objectifs (échec même si ça « marche »)

- Un contenu choquant, un son trop fort ou une vidéo longue passe à l'écran sans que Kashiro puisse l'arrêter.
- Quelqu'un ouvre une instance sans payer, ou en vole une.
- L'e-mail de Kashiro, un jeton ou une clé apparaît à l'écran ou dans une page publique.
- Un média sous droits d'auteur est ajouté au dépôt public.

## Décisions de Kashiro

| Sujet | Choix |
|---|---|
| Ouverture | **Par code.** La page du viewer affiche un code (ex. `K7QF`). Le viewer achète la récompense et tape ce code dans le texte. K-OS lit le chat, reconnaît le code et ouvre l'instance sur ce téléphone. |
| Contenu d'un achat | **Temps limité.** 60 s, projectiles sans limite de nombre (1 toutes les 2 s), 1 GIF, 1 clip. |
| Sources | **GIF :** recherche GIPHY, filtrée. **Clips :** seulement la liste de Kashiro. **Projectiles :** une liste fixe. |
| Ajout d'un clip | **Fichier envoyé depuis le PC, ou lien collé (GIPHY / Imgur).** |
| Limites des clips | 10 s au plus, 3 Mo au plus, volume plafonné et réglable par clip, rappel sur les droits d'auteur à l'ajout. |
| Cible du projectile | **La zone de l'avatar VTuber par défaut** (veadotube mini, pas de webcam). Le viewer peut viser ailleurs en touchant une mini image du live. |
| Réaction de l'avatar | **Non** : seulement l'impact (tache et petit tremblement). |
| Plusieurs viewers | **Jusqu'à 3 instances en même temps**, avec **un seul clip à la fois** (les autres attendent). Au-delà de 3, file d'attente. |
| Architecture | **Le « gardien » est dans la page K-OS de Kashiro** (voir Approches). |

## Approches considérées

1. **Gardien dans la page K-OS de Kashiro (retenue).** Le Cockpit fait tourner un moteur de fond, comme Directives et la Console. Il lit le chat en anonyme, repère la récompense et le code, puis ouvre l'instance dans Firebase. Les règles Firebase font respecter tout le reste. Plus tard, l'API Twitch se branche au même endroit. Contrainte : la page K-OS doit rester ouverte pendant le live.
2. **L'overlay OBS fait le gardien.** Rejetée : il faudrait connecter le compte de Kashiro dans OBS, et l'e-mail risquerait d'apparaître à l'écran.
3. **Faire confiance au téléphone du viewer.** Rejetée : n'importe qui pourrait ouvrir une instance sans payer.

## Comment ça marche

### Parcours du viewer

1. Il ouvre `kos/instance.html?u={membre}`. Trois accès possibles : le QR code du bloc Instances sur le stream, un bouton dans la Console agent, ou le lien dans la description de la récompense.
2. La page se connecte en anonyme sur Firebase (comme la Console agent) et affiche un code de 4 caractères, valable 15 minutes.
3. Il achète la récompense sur Twitch et tape le code dans le texte.
4. Sa page passe à « Instance ouverte » avec un chrono, ou bien à « Tu passes dans 0:35 » s'il y a déjà 3 instances.
5. Il lance des projectiles, choisit 1 GIF et 1 clip. À la fin du chrono, l'instance se ferme.

Le nom affiché sur le live vient du message Twitch (pseudo de celui qui a payé). Le viewer ne le tape pas lui-même.

### Le gardien (moteur de fond dans le Cockpit)

- Il lit le chat avec `connectChat` (`kos/src/twitch/chat.ts`, sans modifier ce fichier).
- **Récompense de l'instance :** elle se reconnaît par son `custom-reward-id`. Kashiro l'enregistre une fois en l'achetant lui·elle-même, avec le mode « capture » déjà utilisé par Directives (`pages/directives.ts`).
- **Quand un message porte cet identifiant :** le gardien cherche dans le texte un code de demande encore valide. Il ouvre alors l'instance, ou bien met le viewer dans la file d'attente.
- **Vol de code :** le code apparaît en clair dans le chat. Une demande ne compte donc que si elle a été écrite **avant** le message d'achat (heure du serveur, `at == now` imposé par les règles). Si deux demandes antérieures ont le même code, la plus **ancienne** gagne. Une même demande n'ouvre qu'une seule instance, puis elle est effacée. *(Choix de Claude.)*
- **Code inconnu ou absent :** rien ne s'ouvre. Une ligne apparaît dans le dock (« Bob a payé, code introuvable »), pour que Kashiro puisse rembourser à la main sur Twitch.
- **Viewer banni** (par son identifiant anonyme ou par son login Twitch) : il est refusé, avec la même ligne dans le dock.
- **Ouverture de la file :** une place se libère, le suivant passe. Le chrono démarre à l'ouverture, pas à l'achat.
- **Nettoyage :** à la fin du chrono, le gardien efface l'instance et ses actions.
- **Voyant :** « Instances : actives » s'affiche dans le dock. L'overlay affiche aussi « hors ligne » dans le bloc Instances si le gardien ne donne plus signe de vie (battement de cœur toutes les 20 s).

### Ce que fait le viewer (la télécommande)

- **Projectile :** il choisit dans la liste fixe (🍅 🥚 💩 et quelques autres, dessinés en emoji ou en SVG). Un appui simple l'envoie sur la zone de l'avatar. S'il touche la mini image (un rectangle 16:9 : c'est un schéma des blocs, pas une vraie image du live), le projectile tombe là. Kashiro peut couper la visée dans ses réglages.
- **GIF :** le viewer écrit sa recherche, et c'est **le gardien qui interroge GIPHY** (filtre `rating=g`, liste de mots interdits sur la recherche et les titres, adresses GIPHY seulement). Le gardien écrit 12 résultats au plus dans `results/{uid}`, puis le viewer en choisit un. Les règles n'acceptent que l'un de ces résultats. La clé GIPHY ne quitte donc jamais la page de Kashiro, et le filtre ne peut pas être contourné. 4 recherches au plus par instance. Le GIF s'affiche 6 s dans le bloc Instances, avec le pseudo. *(Choix de Claude.)*
- **Clip :** il choisit dans la liste de Kashiro (titre et vignette). Le clip passe dans le bloc Instances, ou attend son tour si un autre clip est en cours.
- **Bouton « Me retirer » :** le viewer efface sa demande et écrit `leave/{uid}`. Le gardien ferme alors l'instance et efface le reste. *(Choix de Claude.)*

La télécommande est un composant séparé (`src/instances/control.ts`). Elle reçoit une interface d'accès (lire mon instance, envoyer une action) et ne sait pas quelle page l'héberge. Une extension Twitch pourra la réutiliser plus tard.

### L'overlay

- Il ajoute deux blocs dans Disposition (`layout.ts`) :
  - **« Instances »** : la zone des GIF et des clips, les pseudos des instances ouvertes, le QR code (on peut le masquer) ;
  - **« Cible avatar »** : là où ton avatar se trouve dans OBS.
- Le projectile part d'un bord et vole en arc jusqu'à la cible. Il s'écrase avec une tache qui s'efface en 3 s et un petit tremblement de la zone.
- Clips : un seul à la fois, volume = réglage du clip × plafond général. Un clip qui dure plus de 10 s est coupé.
- **« Tout couper »** : tout ce qui est affiché disparaît, et le gardien ferme toutes les instances.
- L'outil coupé par l'overlay (`watchMuted`) coupe aussi les instances.

### Le dock de Kashiro (`instances.html`, onglet du Cockpit)

- Allumer / éteindre, capturer la récompense, régler la durée, le nombre d'instances en même temps, l'écart entre deux projectiles, la visée et le volume maximum.
- Gros bouton **« Tout couper »**, toujours visible.
- Liste des instances ouvertes et de la file, avec un bouton **« Fermer »** et un bouton **« Bannir »**. Les lignes « payé mais refusé » servent au remboursement à la main.
- Bibliothèque de clips : ajouter un fichier (MP4 / WebM, 3 Mo et 10 s au plus, durée vérifiée à l'ajout) ou un lien GIPHY / Imgur, avec un nom et un volume. Rappel sur les droits d'auteur. Prévisualiser, supprimer.
- Pas d'e-mail affiché, nulle part.

## Données Firebase

Tout est sous `relog/instances/{membre}`. Tout nouveau chemin va dans `firebase/database.rules.json`, avec ses tests.

| Chemin | Qui écrit | Qui lit | Contenu |
|---|---|---|---|
| `settings` | membre | tous | `on, rewardId, seconds (20–300), slots (1–3), gap (1–10 s), aim, volume (0–1), qr` |
| `guard` | membre | tous | heure du dernier battement de cœur du gardien |
| `kill` | membre | tous | `{ at }`, pour « Tout couper » |
| `claims/{uid}` | le viewer (son uid anonyme) | membre et le viewer lui-même | `{ code: /^[ACDEFHJKMNPRTUVWXY3479]{4}$/, at }` |
| `open/{uid}` | membre | tous | `{ name, login, startedAt, until, gifs, clips }`. `until` ≤ maintenant + 5 min. |
| `queue/{uid}` | membre | tous | `{ name, login, at }` |
| `used/{uid}` | le viewer, sous condition | tous | `{ gif: n, clip: n, last: heure }` |
| `acts/{uid}/{id}` | le viewer, sous condition | tous | `{ k: "throw"\|"gif"\|"clip", item, x?, y?, at: now }` |
| `search/{uid}` | le viewer, sous condition | membre et le viewer lui-même | `{ q (1–40 car.), n (1–4), at: now }` |
| `results/{uid}` | membre | tous | jusqu'à 12 `{ url, preview, title }` |
| `leave/{uid}` | le viewer | membre | heure |
| `banned/{uid}`, `bannedLogins/{login}` | membre | membre, et le viewer pour lui-même | `true` |
| `clipIndex/{id}` | membre | tous | `{ name, kind: "file"\|"link", url?, dur, vol, size }` |
| `clipData/{id}` | membre | tous | adresse du fichier encodé (comme `relog/media`) |

Les règles imposent à une action de viewer :
- `open/{uid}` existe, n'est pas expirée (`until > now`), et le viewer n'est pas banni ;
- **projectile :** l'écriture se fait avec `used/{uid}/last` dans la même mise à jour, et `last` doit être à au moins `gap` secondes de la valeur précédente ;
- **GIF ou clip :** le compteur `used/{uid}/gif` ou `clip` augmente de 1, sans dépasser `open/{uid}/gifs` ou `clips` ;
- l'objet est contrôlé : identifiant de projectile dans la liste, `item` d'un GIF = index d'un résultat existant dans `results/{uid}`, `item` d'un clip présent dans `clipIndex`.
- **important :** l'action et la modification de `used` partent toujours dans une seule mise à jour multi-chemins. La règle de `acts` vérifie la nouvelle valeur de `used`, et la règle de `used` vérifie l'ancienne.

La clé GIPHY (`relog/settings/giphyKey`) ne change pas : elle reste lisible par les membres seulement.

**Pour qui :** c'est un outil du catalogue, comme Console et Directives. Il est éteint au départ et fonctionne pour chaque membre sous `relog/instances/{membre}`. *(Choix de Claude.)*

## Limites et protections

- **Chrono :** 60 s par défaut. Une instance ne dure jamais plus de 5 min, et les règles le contrôlent.
- **3 instances au plus en même temps**, 1 clip à la fois, 1 projectile toutes les 2 s.
- **GIF :** recherche faite par le gardien (filtre `rating=g`, mots interdits, adresses GIPHY seulement), 6 s d'affichage. Les règles ne peuvent pas juger une image. Le dernier recours reste donc « Tout couper » et « Bannir ».
- **Clips :** seulement la liste de Kashiro, 10 s et 3 Mo au plus, volume plafonné.
- **Coupures :** « Tout couper », bannir, outil éteint, « hors ligne » si le gardien n'est plus là.
- **Droits d'auteur :** les clips vont dans Firebase, jamais dans le dépôt. Un rappel s'affiche à l'ajout : la musique est le plus grand risque d'alerte DMCA sur Twitch.

## Dépendances

- **Session twitch-api** (pas encore validée) : `onRedemption(cb)` avec `Redemption { id, rewardId, rewardTitle, userId, login, user, input, cost, at }`, et `resolveRedemption(rewardId, redemptionId, "FULFILLED" | "CANCELED")`. Seulement pour les récompenses créées par K-OS.
- Une fois prête :
  - le gardien remplace la lecture du chat par `onRedemption` ;
  - il marque FULFILLED quand l'instance est utilisée ;
  - il marque CANCELED (remboursement) pour un code introuvable, un banni, ou une instance jamais utilisée ;
  - la récompense est créée depuis le dock.
- Le gardien isole sa source d'achats derrière une petite fonction (`watchPurchases`), pour que cet échange ne touche qu'un seul fichier.

## Évolutions possibles (hors périmètre)

- **Extension Twitch** : seulement une télécommande. L'affichage reste dans l'overlay. Il faudrait un backend pour vérifier le JWT (par exemple Firebase Functions, peut-être avec l'offre Blaze), puis la validation de Twitch. Le code d'instance et le composant `control.ts` sont prévus pour servir aussi depuis une extension.
- **Réaction de l'avatar** grâce à la connexion de veadotube mini.
- **Idées d'interactivité notées** : un vote payant, des projectiles qui s'additionnent (l'écran tremble), des instances de groupe financées à plusieurs.

## Fichiers touchés

- **Nouveaux :**
  - `kos/src/instances/` : `model.ts` (pur, avec tests), `data.ts`, `control.ts`, `instancesDisplay.ts`, `clips.ts` ;
  - `kos/src/pages/instance.ts` et `instances.ts` ;
  - `kos/instance.html` et `instances.html`.
- **Modifiés :**
  - `tools.ts` : nouvel outil `instances`, groupe chat, moteur dans le Cockpit ;
  - `layout.ts` : 2 blocs ;
  - `overlay.html` et `overlay.ts` : une couche ;
  - `vite.config` : nouvelles pages ;
  - `firebase/database.rules.json` et `rules.test.mjs` ;
  - `pages/agent.ts` : un lien « Instance ».
- **Pas touchés :** `kos/src/twitch/*` et `kos/src/protocols/*`.

## Laissé au constructeur

- Le dessin exact des projectiles, de la tache et de l'arc.
- La liste de mots interdits de départ.
- La présentation du dock et de la page du viewer, dans les 9 styles d'affichage.
- La forme du QR code et de la mini image.
