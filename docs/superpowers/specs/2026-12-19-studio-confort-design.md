# Studio de scènes — lot 1 : confort

Validé par Kashiro le 2026-12-19 (dans la conversation). « Mes effets » suivra, avec sa propre conception.

## Pourquoi
Kashiro veut créer et personnaliser ses scènes sans être bloqué·e ni demander à Claude. Essayer doit être sans risque et rapide.

## Ce qui change
- **Annuler / rétablir** : Ctrl+Z, Ctrl+Y (ou Ctrl+Maj+Z), deux boutons. Un glissement entier = une étape. 100 étapes. Concerne tout le contenu de la scène, y compris la case Boucle.
- **Dupliquer** : Ctrl+D ou bouton. Copie l'élément et toute son animation (décalée de 40 px), ou l'action choisie (250 ms plus tard).
- **Timeline** : zoom ×1 à ×20 (curseur, Ctrl + molette), défilement, noms et règle toujours visibles, plus haute (34 % de la fenêtre). Suit la lecture.
- **Poignées** : quatre coins pour la taille, un rond pour la rotation (Maj = pas de 15°). La molette marche toujours.
- **Menu de gauche** : la liste des éléments en haut, les ajouts en icônes nommées.
- **Bugs** : clic sur la ligne bleue d'une piste ; colonne de gauche qui déborde ; écran coupé en bas quand la timeline grandit.

## Non-objectifs
Nouveaux effets, partage, sélection multiple, changement du format des scènes, du moteur ou de l'overlay.

## Approches
1. **Étapes par instantanés de la scène (choisi)** : simple, couvre tous les champs, même ceux des modules Club.
2. Une commande inverse par modification : plus léger en mémoire, mais chaque nouveau champ peut être oublié.

## Choix de Claude
- Caméra : une seule par scène, donc pas de duplication.
- Copie d'une source OBS : la source est vidée (deux éléments sur la même source se battraient).
- Dans un champ de texte, Ctrl+Z annule la frappe (comportement normal du navigateur).
- Pas de poignées pendant la lecture, en vue caméra, ni sur les lumières plein écran.
