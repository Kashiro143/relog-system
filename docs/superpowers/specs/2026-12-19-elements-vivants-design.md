# Éléments vivants : repos au hasard et réactions

Conception, à valider par Kashiro (iel) avant tout code. Complète
`2026-12-05-protocoles-automatisation-design.md`.

## Pourquoi

Kashiro veut créer des choses qui restent à l'écran, vivent toutes seules et
réagissent au stream (points de chaîne, commandes, abonnements). Le compagnon
de stream n'est qu'un exemple : ce peut être une plante, une télé, un aquarium.
Kashiro et les autres streamers doivent pouvoir les créer sans demander à
Claude.

Réussite : Kashiro crée un élément avec ses images, lui donne deux repos et
une réaction, branche la réaction sur une récompense, et voit l'élément
réagir puis revenir au repos, pendant que le DJ set tourne.

## Approches

- **A. Un élément avec plusieurs états.** Plus long (un nouvel écran), mais
  tout est au même endroit et l'élément ne se dédouble jamais.
- **B. Plusieurs modes en même temps.** Plus rapide, mais l'élément serait
  affiché deux fois pendant une réaction.

**Choix de Kashiro : A.** Le reste de ce document est proposé par Claude.

## Ce que Kashiro voit

Une carte « Éléments » dans la page Protocoles :

    Plante            ● à l'écran   [Retirer] [Modifier]
      Repos       : se balance · perd une feuille        [+ Repos]
      Réactions   : pousse [▶] · danse [▶]               [+ Réaction]
      Place       : X, Y, taille

- Chaque repos et chaque réaction est une petite scène, modifiée dans le
  studio actuel. Un nouvel état part d'une copie du premier repos, pour garder
  la même image au même endroit.
- Un état peut avoir sa propre image ou son propre GIF, ou bouger la même
  image : les deux marchent.
- La place et la taille se règlent une fois pour tous les états.
- ▶ joue une réaction tout de suite, pour l'essayer.

## Comportement

- **Repos :** les repos s'enchaînent au hasard, jamais deux fois le même de
  suite s'il y en a plusieurs. L'overlay s'en occupe seul : l'élément continue
  de vivre même si la page Protocoles est fermée.
- **Réaction :** elle coupe le repos, se joue une fois en entier, puis le
  repos reprend.
- **Réactions qui se suivent :** elles attendent leur tour (5 au maximum, les
  suivantes sont ignorées et notées dans le journal).
- **Plusieurs éléments** peuvent vivre en même temps (6 au maximum), à côté du
  mode et de la file. Ils sont dessinés au-dessus du mode et sous les scènes.
- **« Tout couper »** arrête la réaction et vide l'attente ; l'élément reste
  au repos. « Retirer » l'enlève de l'écran.
- **Page rechargée :** l'élément reste à l'écran, sans rejouer d'ancienne
  réaction.

## Dans les protocoles

- Nouveau bloc **Faire réagir** : élément, réaction, et « attendre la fin »
  (oui / non).
- Nouveau bloc **Élément** : mettre à l'écran / retirer.
- Nouveau déclencheur **Abonnement, cadeau ou raid**. Le chat de K-OS lit déjà
  ces événements pour la Barre ; `{pseudo}` est rempli comme d'habitude.
- Une réaction peut jouer des sons. Pour la faire parler, on ajoute le bloc
  « Parler » au protocole.

## Pas dans cette version

- Sources OBS, caméra et foule dans un élément.
- Parole et sons pendant le repos.
- Réaction qui change l'élément pour de bon (une plante qui reste grande).
  Kashiro veut à terme choisir ce qui reste et ce qui revient : chaque
  réaction gardera donc de la place pour une option « ensuite ».
- Partage entre streamers (tranche 5).

## Échec même si « ça marche »

- L'élément clignote ou se dédouble entre deux états.
- Une réaction perdue sans message.
- Un élément qui bloque la file ou coupe le DJ set.

## Pour construire

- Privé : `relog/protocols/{membre}/elements/{id}` (règles déjà en place).
- Public, lu par l'overlay : `relog/elements/{membre}/{id}` avec le nom, la
  place, les états (`publicTimeline`), une graine pour le hasard et la
  dernière réaction `{ state, seq, ts }`. **Nouvelles règles et leurs tests**,
  à publier avec l'accord de Kashiro.
- Le choix du repos est une fonction pure (graine + heure du serveur), pour
  que tous les overlays montrent la même chose. Même chose pour l'attente.
- L'image de l'état suivant est chargée avant de changer, sinon ça clignote.
- L'affichage réutilise `TimelineView` ; le studio réutilise `openStudio`.
- Les anciens protocoles et scènes ne changent pas.

## Vérification

Tests des fonctions pures (repos, attente, retour au repos), des règles et de
la lecture des événements du chat ; essai dans l'overlay avec un mode allumé ;
puis essai en vrai par Kashiro.
