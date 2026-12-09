# K-OS : page Récompenses (tranche 2 de l'API Twitch)

## Pourquoi

Kashiro veut gérer ses récompenses de points de chaîne depuis K-OS, sans le tableau de bord Twitch, et pouvoir rembourser un refus (tranche 3). Twitch ne laisse modifier, supprimer et rembourser que les récompenses créées par l'application « K-OS ». Cette page crée donc les récompenses K-OS et aide à recréer les anciennes.

## Objectifs

- Un nouvel outil « Récompenses » (🎁, groupe « Avec ton chat ») dans Mes outils, avec la page `recompenses.html`.
- La liste de toutes les récompenses de la chaîne, en deux groupes :
  - **Gérées par K-OS** : modifier, activer ou désactiver, mettre en pause ou relancer, supprimer.
  - **Créées ailleurs** (tableau de bord Twitch, SAMMI…) : lecture seule, avec un bouton « Recréer dans K-OS ».
- Créer une récompense. Les champs sont ceux de l'API : titre (45 caractères au plus, unique), coût, texte demandé au viewer (oui ou non, avec la consigne, 200 caractères au plus), couleur, activée, en pause, délai entre deux utilisations, maximum par live, maximum par viewer et par live, valider tout de suite (sans passer par la file).
- Un module `kos/src/twitch/rewards.ts`, réutilisable par Directives, Protocoles, Instances et Tir : `listRewards`, `createReward`, `updateReward`, `deleteReward`.

## Non-objectifs (tranches suivantes)

- La réception des demandes (EventSub) et le remboursement (`resolveRedemption`).
- La mise à jour automatique des liens « Lier » de Directives et Protocoles. Après une recréation, Kashiro clique de nouveau sur « Lier » une fois. Le choix dans la liste viendra avec EventSub.
- L'image de la récompense : l'API ne permet pas de l'envoyer. Elle se change sur Twitch.

## Anti-objectifs

- Aucune suppression sans confirmation (double clic, comme ailleurs dans K-OS).
- Aucun jeton ni e-mail à l'écran ou dans Firebase.

## Faits vérifiés dans la doc Twitch (2026-12-09)

- `GET helix/channel_points/custom_rewards?broadcaster_id=…` liste tout. Avec `only_manageable_rewards=true`, on n'obtient que celles de K-OS : la différence des deux listes donne les « créées ailleurs ».
- `POST` crée, `PATCH …&id=` modifie, `DELETE …&id=` supprime, toujours avec `broadcaster_id = current().userId`. Twitch répond 403 si la récompense ne vient pas de K-OS.
- En `PATCH`, les réglages vont **par paires**. Si l'on n'envoie qu'un champ d'une paire, l'autre retombe à false ou 0. On envoie donc toujours la paire entière : `is_max_per_stream_enabled` + `max_per_stream`, `is_max_per_user_per_stream_enabled` + `max_per_user_per_stream`, `is_global_cooldown_enabled` + `global_cooldown_seconds`.
- 50 récompenses au plus par chaîne. Un délai de moins de 60 s n'est pas affiché par Twitch.
- Supprimer une récompense marque ses demandes en attente comme **validées, sans remboursement**. On l'écrit dans la confirmation.

## Approches pour les anciennes récompenses

- **A. « Recréer dans K-OS »** (choisi par Kashiro) : K-OS garde une copie des réglages. Kashiro supprime l'ancienne sur Twitch, puis K-OS crée la copie avec le même titre.
- B. Une copie immédiate sous un autre titre. Écartée : le titre change.
- C. Tout recréer à la main. Écartée : c'est long et on risque des erreurs.

## Conception

- **Recréer** : un clic enregistre les réglages de l'ancienne dans `localStorage["kos.rewards.recreate"]` (seulement des réglages de récompense, rien de secret). La carte passe en « étape 1/2 : supprime-la sur Twitch », avec un lien vers `https://dashboard.twitch.tv/u/{login}/viewer-rewards/channel-points/rewards`. Le bouton « Créer la copie » envoie le `POST`. Si le titre est encore pris (400), on affiche « Supprime d'abord l'ancienne sur Twitch ». Quand c'est réussi, on efface la copie enregistrée.
- **Formulaire** : un seul panneau sert à créer et à modifier. On vérifie avant l'envoi : titre de 1 à 45 caractères, coût entier d'au moins 1, consigne de 200 caractères au plus, délai et maximums entiers d'au moins 1 quand ils sont cochés. Les erreurs de Twitch s'affichent en français (titre déjà pris, chaîne non affiliée, limite de 50).
- **Interrupteurs** : « Activée » et « En pause » directement sur chaque carte. Chacun envoie un `PATCH` d'un seul champ ; ce ne sont pas des paires.
- **Sans connexion Twitch**, ou s'il manque un droit : un message avec un lien vers Mon compte, rien d'autre.
- **Rafraîchir** : la liste se recharge à l'ouverture, après chaque action, et avec un bouton « Actualiser ». Rien n'est mis en cache dans Firebase.
- **Pur et testé** (`kos/src/twitch/rewardsModel.ts`) : la conversion entre le formulaire et le corps de l'API (avec les paires complètes), la validation, la copie d'une ancienne récompense vers un corps de création, et la traduction des erreurs.
- **Accès** : l'outil est allumé par défaut seulement pour la ou le propriétaire, comme les autres outils perso. Chaque membre ne voit que sa propre chaîne, par son propre jeton.

## Tests

Node test : conversion avec les paires, validation (titre trop long, coût 0, délai vide quand il est coché), copie d'une ancienne récompense, traduction des erreurs. Le test du catalogue `tools.test.ts` est mis à jour pour le nouvel outil. Pas de changement des règles Firebase.

## Laissé au builder

La disposition exacte des cartes, qui suit le style des panneaux existants, et le texte des aides.
