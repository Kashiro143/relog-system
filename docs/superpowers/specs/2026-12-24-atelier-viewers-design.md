# L'Atelier : les viewers créent leurs propres bugs

Date : 24/12/2026 · Statut : **validé par Kashiro (iel) le 24/12/2026**.

**[K]** = demandé ou accepté par Kashiro. **[C]** = choix de Claude, à corriger si besoin.

## Pourquoi

- **[K]** Un viewer qui a une idée de blague peut créer sa propre pub. Elle rejoint le
  stream **après validation** par Kashiro.
- **[K]** Même principe ensuite pour les autres outils qui se personnalisent.
- Le K-OS est le système de Kashiro, déréglé par ses viewers. Avec l'Atelier, ils
  écrivent eux-mêmes les bêtises qu'il affiche.

**Réussite :** un viewer crée sa pub en moins de 3 minutes sur son téléphone. Kashiro
la juge en 10 secondes. Rien n'arrive à l'écran sans son accord.

**Échec, même si tout marche :** une insulte passe en live, Kashiro doit relire
pendant un combat, ou un viewer perd ses points sans savoir pourquoi.

**Hors de ce document :** images, sons, vidéos et couleurs libres envoyés par les
viewers ; comptes viewers ; votes du chat ; créations partagées entre streamers.

## Approches

| | Pour | Contre |
|---|---|---|
| A. Texte dans la récompense | Très simple | Le viewer ne voit pas le résultat |
| **B. Page « Atelier » et code** — choisie **[K]** | Amusant, aperçu réel, sans compte K-OS | Une page à construire |
| C. Atelier avec compte | Il retrouve ses créations | Lourd, et plus compliqué pour lui |

## Ce que fait le viewer

Il ouvre l'Atelier avec un lien mis dans le texte de la récompense, ou dans le chat.

    ┌ L'ATELIER · chez Kashiro ───────────┐
    │ [ aperçu de la pub, comme en live ] │
    │ Style   (or) (amour) (propre) …     │
    │ Titre   Célibataires… en RAM  21/40 │
    │ Texte   3 barrettes à 2 cm… 58/140  │
    │ Bouton  Voir leurs profils    18/24 │
    │ ▸ Autocollants (facultatif)         │
    │            [ C'est prêt ]           │
    └─────────────────────────────────────┘

1. L'aperçu change pendant qu'il écrit. C'est le même dessin que sur le stream.
2. « C'est prêt » affiche un **code de 4 lettres**, valable 15 minutes. **[K]**
3. Il achète « Créer une pub » sur Twitch et écrit son code. **[K]**
4. La page suit la suite : « Reçue, Kashiro va la lire », puis « Acceptée ! »,
   « Acceptée, avec une petite correction » ou « Refusée, tes points sont rendus ».

- « Modifier » rouvre la création et donne un nouveau code. Le brouillon reste sur son
  appareil. **[C]**
- Autocollants : 6 phrases courtes au plus. Les vides sont complétés par ceux du
  K-OS. **[C]**
- Atelier fermé : la page le dit et demande de ne rien acheter.

## Ce que fait Kashiro

Une zone **Atelier** dans le dock de la Barre :

    ATELIER                     [ Ouvert ]   2 à lire
    ┌ [aperçu] Pub de Bob ──────────────────────────┐
    │ [Accepter] [Accepter et lancer] [Corriger]    │
    │ [Refuser]  ▸ Bloquer Bob                      │
    └───────────────────────────────────────────────┘
    ▸ Mes créations (14)     activer · retirer · tester

- **Accepter** : l'achat est validé et la pub rejoint les autres. **[K]**
- **Accepter et lancer** : elle passe tout de suite. Elle attend si une intrusion est
  en cours. **[C]**
- **Corriger** : Kashiro change une faute, voit le résultat, puis accepte. **[K]**
- **Refuser** : les points sont rendus. **[K]**
- Une proposition peut attendre plusieurs jours. Rien ne presse et aucun son ne sonne
  pendant le live. **[C]**
- **Retirer** une création qui passe à l'écran l'arrête aussitôt. **[C]**
- Kashiro valide seul. Les modos ne valident pas au début. **[C]**

## Sur le stream

- Quand un viewer achète « Fausse pub », le K-OS tire une pub maison ou une création,
  une fois sur deux. Il ne montre pas deux fois de suite la même. **[C]**
- Si l'acheteur a une création acceptée, **c'est la sienne qui passe**. **[C]**
- La pub est signée « Pub de Bob », en bas à gauche, avec le pseudo de l'achat ; l'onglet dit « Contenu sponsorisé ». **[K]**
- Tout le reste ne change pas : autocollants, portrait, bouton « Passer l'annonce »
  dans K-OS Défense, effets réduits, « Tout arrêter ».

## Sécurité

1. **Rien n'est public avant l'accord de Kashiro.** Les propositions ne sont lisibles
   que par leur auteur et par Kashiro.
2. **Ce que Kashiro voit est ce qui passe.** À l'achat, le dock fait une copie. Le
   viewer ne peut plus la changer.
3. **Texte seul**, avec des longueurs limitées par les règles Firebase, et affiché
   comme du texte. Écrire `{moi}` ou du code n'a aucun effet.
4. **Filtre avant l'envoi :** mots interdits (la liste des Instances), liens, adresses,
   numéros de téléphone et `@pseudo`. Il aide seulement : la décision reste à Kashiro.
5. **Limites [C] :** une proposition en attente par viewer, 20 en tout, 60 créations
   gardées. Au-delà, l'achat est remboursé avec la raison dans le journal du dock.
6. **Bloquer** utilise la même liste que les Instances. Ses achats sont remboursés.
   **[C]**
7. Un viewer peut demander le retrait de sa création : Kashiro clique sur Retirer.

Le dock affiche des textes pas encore jugés. Il ne doit pas être visible en stream :
une phrase le rappelle dans la zone Atelier.

## Les achats

| Cas | Résultat |
|---|---|
| Bon code | Proposition reçue. Les points restent en attente chez Twitch. |
| Accepté / refusé | Achat validé / remboursé. |
| Code absent, faux ou de plus de 15 min | Remboursé. La page garde le brouillon. |
| Déjà une proposition, file pleine, viewer bloqué, Atelier fermé | Remboursé. |
| Dock fermé au moment de l'achat | Traité à la réouverture, avec l'heure réelle de l'achat. |
| Kashiro a réglé l'achat directement sur Twitch | La proposition reste jugeable. Le dock le signale. |
| Twitch refuse le remboursement | Le dock demande de le faire à la main. |

- Le code est visible dans le chat. Comme pour les Instances, il ne compte que s'il a
  été demandé **avant** l'achat, et la demande la plus ancienne gagne.
- Récompense créée par K-OS : « Créer une pub », **2 000 points**, texte obligatoire,
  en pause quand l'Atelier est fermé. **[C]**

## Comment c'est construit

- **Page** `atelier.html?u=…`, connexion anonyme comme `instance.html`.
- **Code commun :** `makeCode`, `findCode` et `matchClaim` sortent des Instances vers un
  petit module partagé. Les Instances ne changent pas de comportement.
- **Logique pure et testée** `src/atelier/model.ts` : types, nettoyage, filtre, que
  faire d'un achat, tirage de la pub.
- **Achats** `src/atelier/redeem.ts` : seul le dock qui a le verrou les traite.
- **Affichage :** l'effet `pub` reçoit déjà une pub complète. Il gagne un auteur
  facultatif et un mode « texte brut », sans remplacement de `{moi}` ni de `{u}`.
- L'événement de la Barre gagne `creation`, l'identifiant à jouer. Une source qui ne la
  trouve pas joue une pub maison.

| Chemin `relog/atelier/{membre}/…` | Contenu | Lecture | Écriture |
|---|---|---|---|
| `settings` | ouvert ou fermé, récompense | tous | Kashiro |
| `drafts/{uid}` | code, heure, création | l'auteur et Kashiro | l'auteur, si l'Atelier est ouvert ; Kashiro efface |
| `pending/{id}` | copie, pseudo, achat | Kashiro | Kashiro |
| `status/{uid}` | où en est sa proposition | l'auteur et Kashiro | Kashiro |
| `pool/{id}` | création acceptée, pseudo, active | tous (la source OBS) | Kashiro |

Les brouillons de plus de 7 jours sont effacés par le dock, pas avant : un dock rouvert
tard doit pouvoir retrouver celui d'un achat en attente. Aucun identifiant Twitch ni
adresse dans la partie publique, seulement le pseudo.

**Avec le K-OS unique :** la zone Atelier ira dans la file « Demandes », où l'on accepte,
modifie ou refuse déjà. Rien n'est à refaire si elle reste un module séparé du dock.

## Étapes

1. **Les pubs**, du téléphone jusqu'au stream. Kashiro l'essaie en live.
2. **Les petits textes**, dans la même page et la même file : message de pop-up, note
   de mise à jour, cause d'écran bleu, question de captcha avec ses 3 réponses.
   Une seule récompense, renommée « Créer un bug ». **[C]**
3. Plus tard, si l'étape 2 plaît : d'autres outils (messages de Starting soon, règles
   de Directives), chacun avec son accord.

L'étape 1 a besoin que les Bugs v2 soient en ligne.

## À vérifier

- **Tests :** nettoyage et filtre, tous les cas du tableau des achats, code volé dans le
  chat, tirage, et chaque règle Firebase refusée au moins une fois.
- **À l'écran :** textes à la longueur maximale, un mot de 40 lettres, téléphone de
  375 px, clavier et lecteur d'écran, effets réduits.
- **En vrai :** un achat accepté, un refusé avec points rendus, un achat dock fermé.

Règles Firebase, récompense Twitch et mise en ligne : seulement avec l'accord de
Kashiro à chaque fois.

## Ce que Claude a ajouté, à relire en premier

1. Le prix : 2 000 points, rendus si Kashiro refuse.
2. Une création passe une fois sur deux, et un auteur qui achète « Fausse pub » voit la
   sienne.
3. Une seule proposition en attente par viewer.
4. Les modos ne valident pas.
5. Bloquer quelqu'un le bloque aussi dans les Instances.
