# K-OS : demandes en direct (EventSub) et remboursement (tranche 3 de l'API Twitch)

## Pourquoi

Aujourd'hui, K-OS lit les récompenses avec texte dans le chat anonyme. Le chat ne donne pas le numéro de la demande, donc pas de remboursement possible, et les récompenses sans texte restent invisibles. Kashiro veut refuser une proposition dans Directives et que les points reviennent tout seuls au viewer. Les sessions Instances et Tir attendent aussi ces demandes et le remboursement.

## Objectifs

- Un écouteur unique des demandes de récompense (EventSub WebSocket), partagé par toutes les pages K-OS ouvertes sur l'appareil.
- `onRedemption(cb)` pour tous les outils, avec ou sans texte.
- `resolveRedemption(rewardId, redemptionId, "FULFILLED" | "CANCELED")` : CANCELED rembourse.
- Directives : « Refuser » et « Refuser à l'écran » remboursent, et « Accepter » valide la demande dans la file Twitch.

## Non-objectifs

- Brancher Instances, Tir et Protocoles : leurs sessions le feront avec `onRedemption`.
- Choisir la récompense dans une liste pour « Lier » : on garde la capture actuelle, qui marche aussi avec EventSub.

## Anti-objectifs

- Une demande ne doit jamais être traitée deux fois, ni remboursée deux fois.
- Aucun jeton ni identifiant de viewer dans les chemins publics de Firebase.
- Sans connexion Twitch, rien ne casse : Directives retombe sur le chat anonyme, comme aujourd'hui.

## Faits vérifiés dans la doc Twitch (2026-12-10)

- La connexion se fait à `wss://eventsub.wss.twitch.tv/ws`. Le message `session_welcome` donne `session.id`, et l'abonnement doit être créé dans les `keepalive_timeout_seconds` qui suivent.
- L'abonnement se crée par `POST helix/eventsub/subscriptions`, avec le type `channel.channel_points_custom_reward_redemption.add`, la version `1`, `condition: { broadcaster_user_id }`, `transport: { method: "websocket", session_id }`. Le jeton utilisateur doit avoir `channel:manage:redemptions`, ce qui est déjà le cas.
- `session_reconnect` donne une `reconnect_url` à utiliser telle quelle. On ne ferme l'ancienne connexion qu'après le welcome de la nouvelle. Les abonnements suivent.
- Twitch envoie « au moins une fois » : un même `message_id` peut revenir.
- Au plus 3 WebSockets par (Client ID, utilisateur). D'où un seul écouteur partagé.
- `PATCH helix/channel_points/custom_rewards/redemptions?broadcaster_id&reward_id&id`, avec le corps `{status}`. Il n'agit que sur une demande UNFULFILLED, et seulement pour une récompense créée par K-OS : sinon 403 ou 404.

## Approches (choix de Kashiro : A)

- **A. Un seul écouteur partagé** (choisi).
- B. Chaque page écoute de son côté. Écartée : risque de doublons et limite de 3 connexions.

**Précision (choix de Claude) :** l'écouteur n'est pas codé « dans le Cockpit ». La première page K-OS qui en a besoin le prend, grâce au verrou `navigator.locks` `kos.eventsub.leader`, et les autres reçoivent les demandes par `BroadcastChannel("kos.twitch.redemptions")`. Le Cockpit reste ouvert pendant le live, donc c'est lui qui le porte en pratique. Si on ouvre Directives seul, ça marche aussi. Si la page qui porte l'écouteur se ferme, une autre prend le relais.

## Conception

### `kos/src/twitch/eventsub.ts` (navigateur)

- `interface Redemption { id; rewardId; rewardTitle; cost; userId; login; user; input; at }` (`at` en ms).
- `onRedemption(cb: (r: Redemption) => void): () => void`. Le premier abonnement de la page lance la candidature à l'écoute.
- `onEventSubStatus(cb: (s: "off" | "connecting" | "on" | "error") => void)`. L'état est diffusé sur le même canal.
- **Côté écouteur :** on ouvre la connexion, puis au welcome on s'abonne. On gère `session_keepalive`, `notification`, `session_reconnect` et `revocation`. Après un silence de plus de keepalive + 5 s, on reconnecte, avec un délai qui grandit : 1 s, 2 s… jusqu'à 30 s. Sans jeton ou avec un droit manquant, l'état passe à « off » et on réessaie à chaque `onTwitchChange`.
- **Pas de doublon :** l'écouteur garde les 500 derniers `id` de demande déjà diffusés. Seules les demandes `status === "unfulfilled"` sont diffusées. Les autres sont déjà validées : Twitch a sauté la file.
- **Pur et testé (`eventsubModel.ts`) :** la lecture d'un message (welcome, keepalive, notification vers `Redemption`, reconnect, revocation, inconnu), le mémo des doublons et le corps de l'abonnement.

### `kos/src/twitch/rewards.ts`

- `resolveRedemption(rewardId, redemptionId, status): Promise<void>`. Les erreurs arrivent en français. Un 403 donne « Récompense pas créée par K-OS : rembourse à la main sur Twitch ». Un 404 donne « Demande déjà traitée ».

### Directives

- **Si Twitch est connecté** (session complète) : les propositions des récompenses liées arrivent par `onRedemption`. Elles sont rangées sous l'id de la demande, avec le champ `reward` (l'id de la récompense). Les messages du chat qui portent un `custom-reward-id` sont alors ignorés pour les propositions. Les commandes `!defi` et `!regle` des modos passent toujours par le chat.
- **Sinon :** rien ne change, c'est le chat anonyme comme aujourd'hui.
- **Lier :** la capture accepte une demande EventSub du streamer lui-même (`userId === current().userId`) ou, comme avant, le message du chat.
- **Accepter** (défi ou règle) : en plus de l'action actuelle, on envoie `resolveRedemption(…, "FULFILLED")`. C'est sans bruit si ça échoue.
- **Refuser / Refuser à l'écran** : `resolveRedemption(…, "CANCELED")`. On affiche « Refusé, points remboursés ✓ », ou le message d'erreur (par exemple « rembourse à la main »). Une proposition de modo ou venue du chat n'a pas de `reward` : on affiche le message actuel.
- Un badge « EventSub ● » ou « chat anonyme » montre la source.

### Firebase

- Règle : `relog/directives/{membre}/inbox/$id/reward`, une chaîne de 1 à 64 caractères. L'inbox reste privée au membre. Tests ajoutés dans `firebase/rules.test.mjs`. **Publication des règles seulement après accord de Kashiro.**

## Tests

Node test pour `eventsubModel` : lecture de chaque type de message, doublons, statut non « unfulfilled » ignoré. Node test pour le modèle Directives : une proposition venue d'une demande EventSub (récompense liée, texte vide refusé pour défi et règle, récompense inconnue ignorée). Test de la règle Firebase `reward`. L'essai réel est fait par Kashiro avec une récompense de test.

## Laissé au builder

Le texte exact des messages et la place du badge de source.
