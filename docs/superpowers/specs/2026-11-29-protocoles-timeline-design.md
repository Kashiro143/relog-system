# Protocoles : mode timeline (éditeur visuel à images clés)

Date : 2026-11-29 · Module : K-OS « Protocoles » (`kos/protocoles.html`)

## Intention

Kashiro remplace SAMMI par les Protocoles du K-OS. Le mode actuel (une liste
d'étapes : apparaître, parler, attendre, partir) lui plaît et reste. Il veut
pouvoir **aller plus loin** sans quitter cette logique : poser lui-même, à la
souris et très facilement, des images, GIF et avatars sur l'écran du live,
les animer (images clés, effets) et combiner tout ça avec d'autres actions
(son, voix, OBS, message Terminal) qui tombent au bon moment.

Réussite : il monte une mise en scène du genre « Fumi TTS » ou « multikill »
en quelques minutes, sans taper de coordonnées, et elle se joue telle quelle
sur l'overlay OBS.

## Objectifs

- Deux modes par protocole : **simple** (la liste d'étapes actuelle) et
  **timeline**. Un protocole simple peut passer en timeline d'un clic
  (conversion automatique de ses étapes).
- Mode timeline :
  - un écran 1920 × 1080 à l'échelle où l'on glisse les éléments, avec
    poignées pour la taille et la rotation ;
  - une timeline en bas : une piste par élément (losanges = images clés,
    barres = effets) et une piste « actions » (marqueurs) ;
  - **auto-clé** : on place la tête de lecture, on déplace l'élément, une
    image clé est créée/mise à jour à cet instant ;
  - par image clé : position, taille, rotation, opacité, courbe vers la
    suivante (linéaire, douce, entrée, sortie, rebond, élastique, coupée) ;
  - effets posés sur la piste (début + durée + intensité) : secousse,
    rebond, glitch, pulsation (zoom), fondu entrant, fondu sortant, rotation ;
  - préréglages en un clic : « entrée par le bas », « sortie par le bas »,
    « apparition en fondu », « pop »…
  - lecture d'essai dans l'éditeur (sans passer par OBS) et bouton
    « Tester sur l'overlay ».
- Éléments : avatar (cookies existants, bouche qui bouge pendant la voix),
  image/GIF importé, texte, fumigène (nuage de particules actuel).
- Actions : parler (TTS), jouer un son, message Terminal, OBS (changer de
  scène, afficher/masquer une source, activer/désactiver un filtre),
  fumigène ponctuel.
- Mode simple : gagne aussi les étapes non visuelles « jouer un son »,
  « message Terminal » et les trois actions OBS.

## Non-objectifs (pour cette fois)

- Cookie animé membre par membre (étape 2 du plan général, plus tard ; le
  modèle doit juste ne pas l'empêcher).
- Déclencheurs EventSub (étape 4, ensuite).
- Courbes de Bézier dessinées à la main, trajectoires courbes : les
  déplacements vont en ligne droite entre deux images clés.
- Annuler/rétablir illimité : un « annuler » simple sur la dernière action
  suffit.

## Anti-objectifs

- Un outil qui ressemble à After Effects mais où l'on se perd : l'éditeur
  doit rester lisible, le mode simple ne doit pas devenir plus compliqué.
- Casser le Cookie TTS actuel ou ce qui est déjà enregistré.
- Un rendu sur l'overlay qui saccade ou se désynchronise de la voix.

## Contraintes

- La page Protocoles tourne dans **Edge** (voix Henri) ; l'overlay tourne
  dans le navigateur d'**OBS**. Ils ne partagent rien en local : tout ce que
  l'overlay affiche doit passer par Firebase.
- **Sons** : stockés dans Edge (IndexedDB), joués par la page Protocoles
  (choix de Kashiro). Rien en ligne.
- **Images/GIF** : doivent être lisibles par OBS, donc en ligne. Elles
  passent en live, donc publiques de toute façon.
- La voix a une durée inconnue d'avance.
- Mot de passe OBS : toujours tapé par Kashiro dans la page ; jamais par
  Claude.
- Firebase gratuit (pas de Blaze) ; règles + tests émulateur pour tout
  nouveau chemin.
- Pas de variable utilisée avant sa déclaration dans les scripts de page ;
  styles de thème en `:where()`.

## Approches envisagées

- **A. Le protocole entier devient une timeline** (une piste par élément +
  une piste d'actions). Le plus libre : les éléments vivent tout le long.
- **B. Une étape « Scène animée » dans la liste**. Moins de changements,
  mais un élément qui doit rester d'une scène à l'autre devient compliqué.
- **Choix de Kashiro : garder le mode simple et ajouter A à côté**, en
  continuité (conversion simple → timeline).
- **Un seul moteur** (validé après relecture) : le mode simple garde son
  écran, mais sa liste d'étapes est traduite en timeline au déclenchement.
  Un seul moteur, un seul rendu ; chaque action n'est codée qu'une fois.
- Écarté : piloter les sources OBS (façon Move Source de SAMMI) — moins
  fluide, effets limités, dépend de la config OBS.

## Conception

### Données

`relog/protocols/{membre}/list/{id}` (privé) gagne :

```
mode?: "steps" | "timeline"      // absent = "steps"
timeline?: {
  length: number                  // durée de base en ms (hors pauses voix)
  layers: Layer[]                 // ordre = plan (dernier = devant)
  actions: Action[]
}
Layer   = { id, name, kind: "avatar" | "image" | "text" | "smoke",
            src?: string,          // id d'avatar ou id de média
            text?: string, color?: string, size?: number,   // pour "text"
            width: number,         // largeur de base en px
            flip?: boolean,
            talk?: boolean,        // bouche qui bouge pendant "parler"
            keys: Key[], effects: Effect[] }
Key     = { t, x, y, scale, rot, opacity, ease }
Effect  = { t, dur, type: "shake" | "bounce" | "glitch" | "pulse" |
            "fade-in" | "fade-out" | "spin", amount }
Action  = { id, t, type: "speak" | "sound" | "terminal" | "obs-scene" |
            "obs-source" | "obs-filter" | "smoke", ...paramètres }
```

Un élément n'existe à l'écran qu'entre sa première et sa dernière image clé.
`{message}` et `{pseudo}` marchent dans le texte des éléments, des actions
« parler » et « terminal ».

### Pauses voix

Une action « parler » **suspend** la timeline à son instant `t` jusqu'à la
fin de la voix ; pendant la pause, les éléments `talk` bougent la bouche et
les effets en boucle continuent. Le temps « timeline » ne compte pas les
pauses : tout ce qui est placé après `t` arrive après la voix.

### Lecture

- Le moteur (page Protocoles) lit la timeline : il déclenche les actions à
  leur instant (son, OBS, Terminal, voix) et publie la scène.
- Il écrit `relog/stage/{membre}` = `{ seq, phase: "timeline", ts, tl,
  vars, seg }` : `tl` = copie de la timeline (avec `{message}` déjà
  remplacé), `seg` = `{ from, at }` (reprise à l'instant timeline `from`,
  heure serveur `at`) mis à jour à chaque pause/reprise, `hold: true`
  pendant une voix.
- L'overlay calcule lui-même chaque image (requestAnimationFrame) à partir
  de `seg` : rendu fluide, pas de flux image par image dans Firebase.
- Le mode simple est traduit en timeline au déclenchement (même rendu).
  L'overlay garde la lecture des anciennes phases (`in`, `speak`, `idle`,
  `out`) le temps de la transition.
- « Tout couper » vide la scène comme aujourd'hui.

### Médias (images/GIF)

- `relog/media/{membre}/{id}` = `{ name, type, w, h, data }` (`data` =
  image encodée, **≤ 2 Mo**), lecture publique, écriture par le membre.
- `relog/mediaIndex/{membre}/{id}` = `{ name, type, w, h, size }` pour lister
  sans tout télécharger.
- L'overlay ne télécharge que les médias utilisés par la scène, et les
  garde en mémoire.
- Sons : IndexedDB d'Edge (`kos-sounds`), référencés par id + nom dans les
  actions ; s'il manque, le journal le signale et la suite continue.

### Éditeur timeline (page Protocoles)

```
┌ Éléments ──┐┌──────────── écran 1920×1080 ────────────┐┌ Propriétés ─┐
│ + Avatar   ││                                          ││ x  y        │
│ + Image    ││      [cookie]  ← glisser, poignées       ││ taille rot  │
│ + Texte    ││                                          ││ opacité     │
│ + Fumigène ││                                          ││ courbe      │
│ liste/plan ││                                          ││ préréglages │
└────────────┘└──────────────────────────────────────────┘└─────────────┘
 ▶ ⏸ ⏮  00:01.20 ──────┬────────────────────────────── zoom ─
 Cookie    ◆────────◆ [secousse]                 ◆───◆
 Image     ·····◆──◆
 Actions   🗣 parler   🔊 son   🎬 scène OBS
```

- Clic sur un élément = sélection ; glisser = déplacer (auto-clé) ;
  Maj = garder l'axe ; flèches = 1 px (Maj : 10 px).
- Losanges et barres déplaçables dans le temps ; double-clic = supprimer
  (ou touche Suppr).
- Le fond de l'écran est un damier sombre ; une capture de la scène OBS en
  fond sera un bonus si OBS est connecté.
- La pause « parler » est simulée dans l'aperçu par 2 s (ou lit vraiment le
  texte de test si on coche « avec la voix »).

### OBS

Connexion depuis la page Protocoles avec `ObsClient` (port retenu dans le
navigateur comme sur la page OBS, mot de passe tapé par Kashiro). Les listes
de scènes, sources et filtres sont lues depuis OBS pour être choisies dans
des menus.

### Conversion simple → timeline

`avatar-in` → élément avatar (clés : hors écran en bas → position, 750 ms,
rebond) + action fumigène ; `wait` → avance le temps ; `speak` → action
parler ; `avatar-out` → clés de sortie + fumigène ; son/Terminal/OBS →
actions. Une fois converti, le protocole reste en timeline (on peut le
dupliquer avant).

### Règles Firebase

- `relog/stage/{membre}` : `phase` accepte `"timeline"` ; `tl`, `vars`,
  `seg`, `hold` autorisés (taille du texte limitée là où c'est possible).
- `relog/media`, `relog/mediaIndex` : lecture publique, écriture du membre,
  `data` ≤ 2,8 M caractères, type image uniquement.
- Tests émulateur pour chaque chemin.

## Laissé au constructeur

Découpage des fichiers, rendu (DOM + Web Animations ou canvas), forme
exacte des courbes et des effets, raccourcis supplémentaires.

## Livraison par étapes (le plus risqué d'abord)

1. Tranche complète : modèle timeline, traduction simple → timeline,
   moteur, rendu sur l'overlay, éditeur minimal (écran, glisser, images
   clés, lecture d'aperçu) avec le cookie. Kashiro l'essaie et réagit.
2. Actions : son (IndexedDB), Terminal, OBS ; médias images/GIF.
3. Effets, préréglages, poignées, finitions.

Médias dans Firebase : pragmatique à cette échelle (quelques images, un
overlay), pas prévu pour des centaines de GIF.

Chaque étape : testée dans l'aperçu, règles + tests, commit, déploiement.
