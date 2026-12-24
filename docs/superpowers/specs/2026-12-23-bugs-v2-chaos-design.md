# Bugs du K-OS, version 2 : style, sons, enjeux et CHAOS

Date : 23/12/2026. Suite de `2026-12-18-barre-bugs-intrusion-design.md` (en ligne).
Les choix de Kashiro (iel) viennent des maquettes animées du 20 au 23/12/2026.
Ce que Claude a ajouté est listé à la fin, à vérifier.

## Pourquoi

Les bugs marchent, mais ils ne ressemblent pas assez au K-OS ni aux overlays de
Kashiro, et certains n'ont pas de vrai enjeu. Kashiro veut des bugs dans sa
direction artistique, avec de vrais sons, des fins différentes, et un état
**CHAOS** : l'autre face du K-OS, plus sombre, où il se passe d'autres choses.

**Réussite :** le chat a envie de voir la fin d'un bug, reconnaît le style de
Kashiro sans lire son nom, et parle de CHAOS comme d'un événement.

**Échec, même si tout marche :** le jeu devient illisible, les sons fatiguent, le
chat doit spammer pour s'en sortir, ou le live reste bloqué dans un état cassé.

## Le style

- **Deux camps.** Le K-OS, c'est Kashiro le virus : noir, bleu, cyan, formes
  coupées en diagonale. Les attaques des viewers sont criardes et sales.
- **Symboles.** Le power représente Kashiro et son énergie. Les flèches forment un
  carré ; dans CHAOS, elles pointent vers l'intérieur.
- **Corruption.** C'est la matière du bras : pointes noires et bleues, carrés
  blancs décalés. Elle reste toujours accrochée aux bords.
- Rouge seulement pour le danger. Le grand bandeau seulement pour le résultat
  d'une intrusion.
- Rien ne se pose sur le power. Un effet plein écran couvre tout l'écran, sauf la
  surcharge, qui s'arrête au-dessus de la barre.
- Seul le personnage actuel (mèches blanches et bleues) apparaît.
- Aucun mot de Twitch à l'écran. Les textes nomment Kashiro, jamais « iel » seul.
- Les références restent rares et liées à leur bug : thé, Poro-snax, Lost Ark,
  Undertale, Persona.

## Les bugs

| Bug | Ce qui se passe | Fins possibles |
|---|---|---|
| Fausse pub | Pub criarde, autocollants partout, puis « Passer l'annonce » après un compte à rebours. Tout se décolle et tombe. | une |
| Pluie de pop-ups | Kashiro a 15 s pour fermer les fenêtres depuis K-OS Défense. Une fenêtre oubliée 5 s en ouvre une autre, 10 au plus. | bureau propre ; ou les restes s'accrochent au-dessus de la barre 30 s |
| Barre qui plante | La barre décroche et tombe, ou bégaie par tranches. Le power en remonte une neuve. | deux |
| Projectile raté | Un viseur se verrouille, le missile part à côté. Son : « casse seule ». | il fend la vitre ; ou il percute la barre, de travers 30 s |
| Écran bleu | Le K-OS s'éteint, le power le relance. Modules et cause tirés au sort. | courte ; ou, une fois sur cinq, le power se brise puis se recolle : « But it refused. » Jamais de barre de vie. |
| Scan antivirus | Analyse de 3 s, au rythme du son. Résultat dans la fenêtre. | échec ; réussite ; le viewer accusé ; antivirus infecté |
| Captcha | Kashiro clique les 3 vrais power, en 15 s. | validé ; ou la corruption se répand un moment |
| Intrusion | Mêmes règles qu'aujourd'hui, nouvel habillage. | flux rétabli ; flux perdu |
| **Mise à jour forcée** (nouveau) | Le compteur monte sans saccade, bloque à 99 %, puis s'installe. | un patch parmi cinq change la barre 60 s : Bonbon, en haut, Comic Sans, miroir, XXL |
| **Surcharge** (nouveau) | L'énergie déborde. Kashiro a 8 s pour délester depuis K-OS Défense. | réussi : bouclier contre le prochain bug de ce viewer ; raté : le fusible saute, les bugs comptent double 30 s |
| **Corruption** (nouveau) | Elle entre par les bords. Kashiro recharge le power depuis K-OS Défense, cran par cran, et elle résiste. | elle est chassée ; elle garde les bords 30 s ; ou CHAOS |

« Compter double » veut dire : deux fois plus de pop-ups, ou un effet qui dure
deux fois plus longtemps. Jamais deux effets plein écran à la suite.

## CHAOS

### Entrer et sortir

1. La corruption gagne et garde les bords 30 s.
2. Si un viewer achète une autre corruption pendant ces 30 s, elle prend tout.
   « K-OS » se réécrit en « CHAOS » : « Kashiro n'a plus la main. »
3. Le jeu redevient visible. La barre, les fenêtres, les notifications et leurs
   sons sont corrompus. La corruption reste discrète sur les bords.
4. **Kashiro ne peut pas en sortir par le jeu.** K-OS Défense est coupée.
5. **Seul le chat peut en sortir**, en remplissant une jauge avec `!power`.
   Sinon, CHAOS s'arrête tout seul au bout de **15 minutes**.
6. À la fin, le power se rallume, une onde chasse la corruption, tout redevient
   normal.

« Tout arrêter » reste actif dans le dock et dans K-OS Défense. Ce n'est pas une
façon de gagner, c'est la sécurité du live.

### Ce qui n'arrive que là

Une apparition toutes les 2 à 4 minutes, jamais deux à la fois. L'ambiance est
sombre sans être horrifique : du calme, du vide, des détails qui clochent. Pas de
sang, pas de cri, pas de sursaut.

- **L'Heure Sombre** (environ 60 s). Minuit se fige, l'image verdit, une lune
  énorme se lève. Les viewers qui ont parlé puis se sont tus dorment dans un
  cercueil à leur nom. Un message les réveille et leur `!power` compte double.
  Ceux qui dorment encore à 00:01 font baisser la jauge.
- **Un viewer de trop.** Une liste de viewers contient un pseudo inventé, proche
  d'un vrai. Le chat vote avec `!trop` et un numéro. Trouvé : la jauge monte.
  Raté : il reste seul et écrit « Merci. », et la jauge baisse.
- **L'autre Kashiro.** Ses yeux s'ouvrent dans le noir. Tant qu'ils sont ouverts,
  le chat doit se taire. Silence : la jauge monte. Quelqu'un parle : il se
  rapproche, « Il t'a entendu. », et la jauge baisse.

### Les bugs, version CHAOS

Les viewers les achètent comme d'habitude, au même prix. Seule la scène change.

| Bug | Dans CHAOS |
|---|---|
| Mise à jour | Elle recule de 100 à 0 et désinstalle Kashiro. « Kashiro (1) » prend sa place dans la barre 60 s. |
| Fausse pub | Une offre d'emploi : « Recherche nouveau Kashiro ». Le chat écrit `!postuler`, une personne est tirée au sort et son pseudo remplace Kashiro 60 s. |
| Captcha | Neuf visages de Kashiro, yeux fermés. Il faut cliquer 3 fois sur celui qui regarde. C'est la seule fenêtre de K-OS Défense qui marche encore. |
| Scan | La menace, c'est le chat. Pendant 30 s, il faut deux `!power` pour un. |
| Écran bleu | Le power reste cassé : « But nobody came. » Il se répare quand des viewers écrivent : « Mina est là. » |
| Pop-ups, plantage, projectile | Les mêmes, avec les couleurs de CHAOS. |

L'offre d'emploi remplace l'idée de « vendre » Kashiro, abandonnée : mettre un
personnage noir aux enchères serait très mal reçu.

## Les sons

- De vrais bruitages, plus des notes propres pour la voix du K-OS. Dans CHAOS, la
  même voix est plus grave et étouffée.
- À éviter : tic-tac, note à chaque pas d'un compteur, grésillement, note tenue
  qui glisse vers le faux, fin sèche et aiguë.
- Dans le dock : son activé ou coupé, volume général, volume par bug, bouton pour
  écouter. En mode réduit, les sons sont plus doux.
- Le son ne sort que de la source visible : la barre et sa version de jeu
  (`&jeu=1`) ne doivent jamais jouer en même temps.
- Une page de crédits cite les sons et les polices.

## Hors de ce document

- **Le casier des viewers.** Le système d'unités
  (`2026-12-23-kos-unites-design.md`) a déjà des étoiles, des promotions, une
  petite carte et un dossier. Deux systèmes se gêneraient. Proposition : le
  casier devient plus tard une page « Attaques » dans le dossier de l'unité.
- **Le bandeau réutilisable** (texte, fond et personnage au choix). Kashiro
  l'aime ; il aura sa place dans les Protocoles, pas dans les bugs.
- **Le lien avec « return to cookie ».** En attente des explications de Kashiro.
- Toujours écartés : cadeau, duel, réplication, faux curseur, écran retourné,
  message à lire à voix haute, quarantaine, mot interdit, contre-attaque.
- Aucune modification d'OBS, aucun contrôle du vrai PC.

## Approches

- **A. Par étapes.** Chaque étape est mise en ligne avec l'accord de Kashiro puis
  essayée en live. On trouve vite l'origine d'un problème, mais CHAOS arrive en
  dernier.
- **B. Tout d'un coup.** Plus spectaculaire, mais long à attendre et difficile à
  réparer en plein live.
- **C. CHAOS dans sa propre source OBS.** Séparé du reste, mais il faudrait
  modifier OBS, et la barre ne saurait pas quand se corrompre. Écartée.

Claude recommande **A**. Kashiro n'a pas encore choisi : à confirmer à la
relecture.

### Les étapes

1. **Style et sons** sur les huit bugs actuels, plus la mise à jour forcée. Réglages
   du son dans le dock, page de crédits.
2. **Surcharge et corruption**, avec leurs commandes dans K-OS Défense. La
   troisième fin n'existe pas encore : une deuxième corruption relance les 30 s.
3. **CHAOS** : entrée, jauge `!power`, sortie, bugs version CHAOS.
4. **Les apparitions** : Heure Sombre, viewer de trop, autre Kashiro.

Chaque étape a son plan. Une étape est finie quand les tests passent, que la démo
montre toutes les fins, en mode normal et réduit, avec et sans barre, et que
Kashiro l'a essayée.

## Comment ça tourne

- Le code prolonge l'existant : `model.ts` (liste des bugs), `bugContent.ts`
  (textes), `bugEffects.ts`, `faultView.ts`, `intrusionDisplay.ts` (affichage),
  `faults.ts` et `defense.ts` (Défense), `barreDock.ts` (chat, achats). Les
  maquettes servent de modèle visuel, leur code n'est pas repris tel quel.
- `bugEffects.ts` est découpé : un fichier par bug, plus des briques communes
  (fenêtre, corruption, bandeau, son).
- Les règles de CHAOS (jauge, tirage des apparitions, votes, fin) sont du code pur,
  testé à part, dans `kos/src/barre/chaos.ts`, comme `intrusion.ts`.
- Seul le dock qui a le verrou lit le chat et écrit. La source affiche ce qu'elle
  lit. Si le dock se ferme, la source termine CHAOS seule à l'heure prévue, et le
  prochain dock efface l'état périmé.
- Les `!power` sont regroupés : une écriture par seconde au plus.

**Données**, sous `relog/barre/{membre}` (lecture publique, écriture par le membre) :

| Chemin | Contenu |
|---|---|
| `rewards/{maj, surcharge, corruption}` | récompenses, comme les autres |
| `event.variant` | la fin tirée au sort par le dock, pour que tout le monde voie la même |
| `epreuve` | la surcharge ou la corruption en cours : type, viewer, crans, fin prévue, résultat |
| `effets` | ce qui dure : patch, bouclier, fusible, nom remplacé, avec l'heure de fin |
| `chaos` | début, fin prévue, taille et niveau de la jauge, apparition en cours et ses pseudos |
| `son` | activé, volume général, volumes par bug |

Chaque chemin a sa règle et ses tests. Les pseudos affichés sont effacés à la fin de
CHAOS. Aucun message du chat n'est gardé. Les règles se publient avant le site, et
seulement avec l'accord de Kashiro.

**Priorités**

- Une intrusion et CHAOS ne se croisent pas. Une intrusion achetée pendant CHAOS est
  remboursée ; CHAOS ne peut pas commencer pendant une intrusion.
- Pendant une apparition, un bug acheté attend son tour.
- Un moment « J'y fus » ouvert passe avant une nouvelle apparition. Les arrivées
  d'unités attendent la fin de CHAOS.
- Sans K-OS Défense, la surcharge et la corruption sont remboursées, comme
  l'intrusion.

**Mode réduit :** fondus au lieu des mouvements, aucune secousse. Dans tous les
modes, jamais de clignotement rapide ni de flash plein écran (`FlashGuard`).

**Poids :** seuls les sons utilisés sont publiés, compressés, 2 Mo au plus au total,
chargés sans retarder la barre. Un son absent ne bloque jamais un bug.

## À régler avant de publier

- **Missile :** vérifier que la page Freesound 438516 indique « Creative Commons 0 ».
  Sinon, prendre un autre son.
- **Polices :** 8bitoperator est en CC BY-SA 3.0, à créditer.
- **Images de Kashiro :** privées (choix de Kashiro, 24 décembre 2026). Jamais dans le site
  ni dans le code public : `relog/visages/{membre}/{clé}`, lues avec la clé de l'adresse
  OBS (`#k=…`). Sans clé, le logo power s'affiche.
- **Projectile :** Kashiro fournit `kos/public/barre/projectile.png`. Sans elle, le
  missile dessiné reste.
- Demander à Kashiro avant chaque récompense créée et chaque publication. Ne jamais
  publier les documents du studio.

## Choix ajoutés par Claude, à vérifier

- **Prix de départ :** mise à jour 750, surcharge 1000, corruption 1500.
- **Pause de 2 minutes** entre deux bugs plein écran. Les achats attendent, sans être
  perdus. L'intrusion garde ses propres limites.
- **Un CHAOS toutes les 45 minutes au plus.** Avant, une deuxième corruption relance
  seulement les 30 s. Le dock a un bouton pour autoriser ou non CHAOS, et un pour le
  tester.
- **Un `!power` par personne toutes les 30 s**, pour éviter le spam. La taille de la
  jauge suit le nombre de personnes qui ont parlé depuis 10 minutes : cinq `!power`
  par personne, entre 10 et 250. Si la moitié participe, il faut environ 5 minutes.
- **Heure Sombre :** sept cercueils au plus, pour des viewers muets depuis 5 minutes.
  Elle n'arrive pas s'ils sont moins de trois. Ceux qui regardent sans jamais parler
  ne sont pas affichés.
- **Viewer de trop :** il faut au moins quatre viewers connus. Le pseudo inventé ne
  doit pas être celui de quelqu'un vu pendant le live. Un vote par personne, 25 s.
- **L'autre Kashiro :** yeux ouverts 25 s. Les 8 premières secondes ne comptent pas, à
  cause du décalage du direct. Un bavard est toléré par tranche de dix personnes
  actives. Kashiro et les bots ne comptent pas.
- **Bouclier de la surcharge :** le bug bloqué est remboursé.
- **Pop-ups pendant CHAOS :** ils se ferment seuls, puisque Défense est coupée.
- **Personne ne postule :** « Personne n'en veut. Kashiro garde le poste. »
- **Pendant une intrusion :** `!maj` s'ajoute aux commandes, mais pas la surcharge ni
  la corruption.

## Laissé au développeur

Les dessins exacts dans le style décrit, les textes tirés au sort, les durées fines,
la forme précise des données et les noms de fichiers.
