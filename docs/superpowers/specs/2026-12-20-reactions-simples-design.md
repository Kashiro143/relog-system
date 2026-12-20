# Réactions simples : « Quand… alors… »

Conception, à valider par Kashiro (iel) avant tout code. Complète
`2026-12-19-elements-vivants-design.md`.

## Pourquoi

Kashiro a essayé les éléments vivants : « ça marche mais c'est encore très
compliqué d'utilisation ». La page Protocoles montre 13 cartes à la fois, et
une idée simple demande quatre étapes à quatre endroits.

**Réussite :** sans aide, Kashiro crée « quand on tape !danse, mon cookie
saute » en moins d'une minute, sans ouvrir le studio, et retrouve cette phrase
pour la changer.

**Échec, même si tout marche :** deux endroits pour la même chose, un
protocole actuel perdu ou modifié sans le vouloir, ou des effets imposés que
Kashiro ne peut pas changer.

## Approches

- **A. Les phrases deviennent la page Protocoles.** Plus de travail, les
  repères changent, mais créer et modifier deviennent simples.
- **B. Un assistant par-dessus la page.** Rapide, mais la page reste chargée.
- **C. Une page simple à part.** Deux endroits pour la même chose.

**Choix de Kashiro : A.** Kashiro a aussi approuvé la piste : phrases,
mouvements tout prêts, réglages à part, recettes détaillées gardées. Le reste
est proposé par Claude.

## La page

Toujours visibles en haut : l'état du chat, de la voix et d'OBS (un clic mène
au réglage), « Pause » et « Tout couper ». Dessous, trois onglets :

| Onglet | Contenu |
|---|---|
| **Réactions** (ouvert au départ) | la liste des phrases, le texte de test, la file, le journal |
| **À l'écran** | l'écran miniature, les éléments, les scènes, le mode, la médiathèque |
| **Réglages** | chaîne et voix, OBS et Club, musique, filtre des messages, tir, variables |

Changer d'onglet cache les cartes sans les détruire : le chat, la file, OBS et
le mode continuent. Le dernier onglet ouvert est retenu sur ce PC.

## Les phrases

    ● Quand on tape !danse      → mon cookie saute       [▶] [Modifier] [✕]
    ● Quand un raid arrive      → pluie d'emotes         [▶] [Modifier] [✕]
    ● Récompense « Cookie TTS » → recette détaillée      [▶] [Modifier] [✕]

**Quand ?** Une seule réponse :

| Choix | Ce qu'on remplit |
|---|---|
| on tape une commande | la commande |
| on utilise une récompense | la récompense, choisie dans la liste de la chaîne si Twitch est connecté ; sinon, la détection actuelle |
| un abonnement, un cadeau ou un raid | les cases voulues |
| une emote est spammée | l'emote (vide = n'importe laquelle) |
| une personne parle | son pseudo |

**Alors ?** Une à trois actions, jouées dans l'ordre :

| Choix | Ce qu'on remplit |
|---|---|
| un élément bouge | l'élément et le mouvement |
| le message est lu | la voix, avec un cookie à l'écran ou sans |
| un son | le son, avec import sur place |
| une scène | la scène |
| une pluie d'emotes | l'emote (vide = celle du message) |

Un mouvement, un son et une pluie partent sans attendre : ils vont donc
ensemble. La lecture d'un message et une scène attendent leur fin.

**Plus d'options**, replié : le nom, qui peut lancer la commande, le délai
entre deux, la longueur du message lu, les seuils du spam d'emotes. Au départ,
une nouvelle commande est ouverte à tout le monde, avec 5 s de délai. Le nom
est proposé d'après la phrase.

- **Enregistrer** vérifie la phrase et montre le champ qui manque. Rien n'est
  créé avant ce clic.
- **Essayer** joue la version affichée, même pas encore enregistrée. Si
  l'élément n'est pas à l'écran, il y est mis et il y reste ; c'est écrit sous
  le bouton.
- Si une phrase utilise un élément qui n'est pas à l'écran, sa ligne le dit,
  avec un bouton « Mettre à l'écran ».

### Phrase ou recette détaillée

Une phrase est un protocole normal, et sa recette reste la seule vérité. Le
K-OS relit la recette : s'il reconnaît une à trois actions du tableau, il
affiche une phrase ; sinon, « recette détaillée ». Aucun protocole actuel
n'est converti ni réécrit tout seul.

- « Voir la recette » ouvre l'éditeur actuel sur une phrase.
- « + Ajouter » propose aussi les modèles Tir et « Recette détaillée ».
- Une valeur que la phrase n'affiche pas (le volume d'un son, par exemple) est
  gardée quand on enregistre. Si la phrase ne peut pas la garder, elle
  s'ouvre en recette détaillée.

## Les mouvements tout prêts

Huit au départ : **saute, tourne, tremble, grossit, salue, tombe et se relève,
disparaît et revient, danse.** Ils marchent avec l'image de n'importe quel
élément, partent de sa place et y reviennent.

- Choisir un mouvement l'ajoute à l'élément. Deux phrases qui utilisent le
  même partagent le même.
- Tant qu'il n'est pas personnalisé, il suit l'élément : si le premier repos
  change d'image, le mouvement change aussi.
- **« Personnaliser » l'ouvre dans le studio.** Dès l'enregistrement, il
  devient celui de Kashiro et ne change plus tout seul. Le même écran indique
  combien de phrases s'en servent, et « Revenir au mouvement de base » existe.
- Les réactions déjà faites à la main sont dans la même liste.
- La limite de 10 états par élément reste. Atteinte, la page dit lequel retirer.

## À l'écran

Un écran miniature 16:9 montre les éléments. On les déplace à la souris ou
avec les flèches, et un curseur change leur taille. Ce n'est qu'un plan de
placement : les vrais effets se voient dans OBS. Pendant le glissé, rien n'est
envoyé ; la place est enregistrée quand on lâche.

« + Élément » demande une image (médiathèque, import ou cookie) et un nom,
puis le met à l'écran en bas à droite. Le même bouton existe dans la phrase.

Les repos, la copie d'états et le choix « reste sur la dernière image » vont
sous « Détails » de chaque élément.

## Les mots

| Avant | Maintenant |
|---|---|
| protocole | réaction |
| réaction d'un élément | mouvement |
| repos | au repos |
| bloc « Faire réagir » | « Faire bouger un élément » |

Le nom « Protocoles » du menu et de la page ne change pas.

## Limites

- Le moteur, l'overlay et les règles Firebase ne changent pas de forme. Les
  mouvements non personnalisés sont calculés avant l'envoi à l'overlay.
- Les actions OBS, variables, conditions, hasard et timeouts restent dans la
  recette détaillée.
- Hors de ce travail : les memes et veadotube, K-Studio, la galerie.
- La page doit tenir à 738 px de large et se servir au clavier.

## Vérifications

- Tests : recette → phrase → recette sans perte, pour chaque action ; chaque
  protocole actuel s'affiche et garde la même recette ; les huit mouvements
  partent de la place de l'élément et y reviennent ; un mouvement personnalisé
  ne change plus.
- Navigateur : créer la phrase de « Réussite » sans ouvrir le studio ; changer
  d'onglet pendant qu'une réaction joue.
- Avec Kashiro : le même essai, dans OBS et avec le vrai chat.

## Ordre

1. Les trois onglets, sans rien changer d'autre.
2. Les phrases et les mouvements tout prêts.
3. L'écran miniature et la création d'un élément avec son image.

Chaque étape est utilisable seule. La publication demande l'accord de Kashiro.
