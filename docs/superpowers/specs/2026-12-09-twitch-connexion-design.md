# K-OS : connexion à l'API Twitch (tranche 1)

## Pourquoi

Kashiro veut gérer ses récompenses de points de chaîne depuis K-OS (créer, modifier, activer, désactiver, rembourser un refus) sans le tableau de bord Twitch. Tout cela passe par l'API Twitch (Helix), qui demande un jeton donné par Kashiro. Cette tranche ne fait que la connexion : obtenir, garder et renouveler ce jeton. Les récompenses, EventSub et le remboursement dans Directives viendront dans les tranches suivantes.

## Objectifs

- Un bloc « Twitch » dans Mon compte : état (connecté·e à quelle chaîne, ou non), bouton « Se connecter à Twitch », bouton « Déconnecter ».
- Un module `kos/src/twitch/auth.ts` que les autres outils appellent pour obtenir un jeton valide (`getToken()`) et appeler Helix (`helix(path, init)`).
- Le renouvellement est automatique : Kashiro se reconnecte seulement si K-OS n'a pas servi pendant 30 jours.

## Non-objectifs

- Pas encore de page Récompenses, pas d'EventSub, pas de remboursement.
- Aucun changement au chat anonyme (IRC), qui reste tel quel.

## Anti-objectifs

- Jamais de secret ni de jeton dans le dépôt, dans Firebase ou à l'écran.
- Jamais l'e-mail Twitch : on ne demande pas le scope `user:read:email`.
- Claude ne se connecte jamais à la place de Kashiro.

## Contraintes vérifiées dans la doc Twitch (2026-12-09)

- L'application « K-OS » est de type **Publique**. Son Client ID public est `6q929pnf9qimi9tq8f95eg83aem9p5`.
- Pour un client public, seuls le flux PKCE et le flux par code d'appareil sont permis. L'ancien flux implicite est refusé.
- Le jeton d'accès dure environ 4 h. Le jeton de renouvellement d'un client public ne sert qu'**une fois** et expire **après 30 jours**.
- `id.twitch.tv/oauth2/token` accepte les appels du navigateur : test CORS fait, `Access-Control-Allow-Origin: *`.
- Twitch ne laisse modifier et rembourser que les récompenses créées par ce même Client ID. Les récompenses actuelles devront être recréées depuis K-OS (tranche 2).

## Approches

1. **Flux PKCE avec redirection** (choisi) : un clic, accord sur Twitch, retour sur Mon compte. Renouvellement automatique.
2. Flux par code d'appareil : même durée, mais il faut taper un code sur twitch.tv/activate à chaque connexion. Il est fait pour les consoles.
3. Flux implicite : pas de renouvellement, et il est interdit aux clients publics. Écarté.

## Conception

- **Scope** : `channel:manage:redemptions` seulement. Il suffit pour les récompenses, le remboursement et l'abonnement EventSub aux demandes.
- **Adresse de retour** : `location.origin + import.meta.env.BASE_URL + "compte.html"`. Deux adresses sont enregistrées chez Twitch : celle du site et `http://localhost:5173/compte.html`.
- **Départ** : on génère un `code_verifier` aléatoire (32 octets en base64url), un `state` aléatoire et `code_challenge = base64url(SHA-256(verifier))`. Les deux premiers vont dans `sessionStorage`, puis on redirige vers `id.twitch.tv/oauth2/authorize`.
- **Retour** : Mon compte lit `?code&state` (ou `?error`) et les efface tout de suite de l'adresse (`history.replaceState`). Il vérifie le `state`, échange le code en POST vers `/oauth2/token`, sans secret, puis efface le verifier.
- **Stockage** : `localStorage["kos.twitch"]` = `{ access, refresh, expiresAt, userId, login, name, scopes }`, sur l'appareil de Kashiro seulement. Pourquoi pas Firebase : un jeton dans la base serait exposé si une règle était mal écrite, et la page qui l'utilise tourne de toute façon dans le navigateur de Kashiro. Contrepartie : il faut se connecter une fois par navigateur (PC de stream, docks OBS si besoin).
- **Renouvellement** : `getToken()` renouvelle si le jeton expire dans moins de 5 min, ou après une réponse 401. Le renouvellement se fait sous `navigator.locks.request("kos.twitch.refresh")`. Après avoir pris le verrou, on relit le stockage : un autre onglet a peut-être déjà renouvelé, et un jeton à usage unique ne doit pas servir deux fois. Si le renouvellement échoue, on efface le stockage et l'état devient « reconnexion nécessaire ».
- **Validation** : `GET id.twitch.tv/oauth2/validate` à l'ouverture, puis toutes les heures tant qu'une page est ouverte, comme Twitch le demande.
- **Profil** : `GET helix/users` donne l'id, le login, le nom affiché et le `broadcaster_type`. Si ce type est vide (ni affilié·e ni partenaire), on prévient que les récompenses ne marcheront pas.
- **Déconnexion** : POST `/oauth2/revoke` avec le client_id et le jeton, puis on efface le stockage.
- **Affichage** : « Connecté·e à **kashiro143** (affilié·e) ». On n'affiche jamais de jeton.
- **Visibilité** : le bloc s'affiche pour tout membre, mais chacun ne connecte que sa propre chaîne, sur son appareil. (Choix de Claude.)

## Tests

Tests Vitest des fonctions pures : base64url et challenge PKCE (vecteur de la RFC 7636), construction de l'URL d'autorisation, lecture de l'adresse de retour (code, state faux, erreur), décision « faut-il renouveler », lecture tolérante du stockage. Pas de changement des règles Firebase.

## Laissé au builder

Le texte exact des messages, et le style du bloc, qui reprend celui des panneaux existants.
