# Protocoles 2 — Tranche 4 : modes en boucle, vrai rythme, emote spammée

Conception. Elle complète la conception générale
`docs/superpowers/specs/2026-12-05-protocoles-automatisation-design.md`
(section « Modes et réaction à la musique ») et la tranche 2
`docs/superpowers/specs/2026-12-05-protocoles2-tranche2-club-design.md`.

## Pourquoi

Kashiro (iel) remplace SAMMI par K-OS et veut tout construire seul·e depuis
le studio. Après la tranche 2, le Club (DJ set : foule de cookies, lumières,
vtuber qui bouge, caméra) joue une fois puis s'arrête, et danse sur un tempo
fixe. Kashiro veut :

1. que le Club **tourne en continu** pendant le DJ set, sans bloquer les
   autres protocoles (TTS, alertes) ;
2. que la foule et le vtuber **dansent sur la vraie musique** ;
3. que **quand tout le chat spamme la même emote, elle pleuve à l'écran**.

Réussite : Kashiro allume le Club au début du DJ set, la foule saute sur les
coups du morceau, un TTS passe par-dessus sans couper le Club, et un spam
d'emote fait pleuvoir cette emote. Tout se règle dans l'interface.

## Buts, non-buts, anti-buts

**Buts**
- Mode = scène marquée « boucle », jouée en continu, allumée/éteinte.
- Rythme tiré des niveaux audio d'OBS d'une source choisie.
- Déclencheur de protocole « Emote spammée » + bloc « Pluie d'emotes ».

**Non-buts (plus tard ou jamais)**
- Analyse des basses dans le navigateur (capture audio).
- Coups forts (« drops ») envoyés un par un (approche C) : plus tard si besoin.
- Plusieurs modes en même temps.
- Emojis dans le déclencheur (seulement les emotes Twitch, repérées par leur
  identifiant dans le message).
- API Twitch.

**Anti-buts (échec même si « ça marche »)**
- Foule visiblement à contretemps.
- Un mode qui bloque la file des protocoles.
- Une source OBS (le vtuber) qui ne revient pas à sa place à l'arrêt du mode.
- Une pluie d'emotes déclenchable par une seule personne.

## Approches considérées (rythme)

- **A. Chaque coup envoyé à l'overlay par Firebase.** Simple, réagit à tout,
  mais retard variable (≈ 0,1–0,3 s) donc foule à contretemps, et beaucoup
  d'écritures.
- **B. Le moteur trouve le tempo (BPM + instant d'un temps), l'overlay le suit
  sur son horloge.** Toujours fluide et en rythme, presque aucune écriture ;
  2–4 s pour se recaler quand le morceau change.
- **C. B + les gros coups envoyés à part.**

**Choix de Kashiro : B.** Raison : le Club repose déjà sur un tempo
(`beatPhase`), et seul B reste en rythme malgré le délai de Firebase.
L'instant du temps est donné en heure du serveur Firebase, donc le délai de
transport ne décale pas le rythme : l'essai de latence prévu dans la
conception générale n'est plus nécessaire.

## Conception

### 1. Modes

- Une scène de la bibliothèque a déjà le champ `loop?: boolean`. Le studio
  gagne une case « Boucle (mode) » près du nom de la scène.
- **Un seul mode à la fois.** Allumer un mode éteint celui qui tourne.
- **Allumer / éteindre :**
  - dans la page Protocoles, une carte « Mode » : liste des scènes en boucle,
    bouton Allumer / Éteindre, nom du mode en cours ;
  - un bloc de recette « Mode » : allumer une scène en boucle / éteindre le
    mode. Une commande du chat passe par un protocole « commande » avec ce
    bloc (pas de mécanisme à part) ;
  - « Tout couper » éteint aussi le mode.
- Le mode **ne passe pas par la file** : la recette qui l'allume continue
  tout de suite ; les protocoles de la file jouent en même temps.
- **Boucle :** à la fin de la timeline, elle repart à 0 sans trou. Les
  « grooves » suivent toujours le temps réel / le tempo, donc ne sautent pas
  au rebouclage. Une scène en boucle de durée < 1 s est jouée sur 1 s
  minimum *(choix de Claude)*.
- **Chemin public** `relog/mode/{membre}` (prévu par la conception générale) :
  `{ seq, on, ts, name, tl, tempo? }` où `tl` = `publicTimeline(scene.timeline)`
  (sans calques OBS ni caméra), `ts` = heure serveur du départ (sert d'origine
  aux grooves et à la boucle). Éteint = `on: false` (le chemin est gardé pour
  que l'overlay voie la fin). L'overlay dessine le mode **sous** la scène de
  la file, sur chaque overlay de plan (`?plan=fond|devant`) et l'écran.
- **Le moteur redémarre (page rechargée) :** le mode est éteint et
  `relog/mode` passe à `on: false` au démarrage *(choix de Claude : évite un
  Club fantôme ; Kashiro le rallume d'un clic)*.
- **OBS dans un mode :** le mode a **son propre** `ObsAnimator`
  (clé de sauvegarde séparée, ex. `kos-obs-restore-{membre}-mode`), qui
  anime ses sources et sa caméra à chaque tour de boucle. Quand une scène de
  la file anime **la même source OBS** (même scène + même élément), la file
  gagne pendant qu'elle joue : l'animateur du mode saute cette source, puis
  la reprend quand la scène de la file s'est remise en place
  *(choix de Claude)*. À l'arrêt du mode, toutes ses sources reviennent à
  leur place (même « garder »), comme « Tout couper ».
- Une scène de la file qui a une caméra pendant qu'un mode a une caméra :
  la file gagne de la même façon.
- **Comment la file « gagne »** *(choix de Claude)* : le moteur tient la
  liste des sources (clé `scène|élément`) que l'animateur de la file a prises
  au départ de sa scène. L'animateur du mode n'écrit pas ces sources tant
  qu'elles sont dans la liste. Elles sortent de la liste quand la file les a
  remises en place (fin de scène, après la remise). Au tour suivant, le mode
  réécrit sa propre pose (il possède la source) : une scène de la file en
  « garder » est donc reprise par le mode tant qu'il tourne. L'original
  sauvegardé reste celui d'avant le premier des deux animateurs ; le second
  réutilise l'original encore en attente (comportement actuel de
  `ObsAnimator`, à partager entre les deux clés).
- **Ce qui rejoue à chaque tour** *(choix de Claude)* : tout ce qui est dans
  la timeline (calques, sons, messages Terminal, actions OBS rapides,
  fumigènes) rejoue à chaque tour. **La parole (TTS) n'est pas jouée dans un
  mode** : elle passerait par-dessus celle de la file ; le studio affiche
  « La parole est ignorée dans un mode » quand la case Boucle est cochée.

### 2. Vrai rythme (approche B)

**Réglages** (dans `relog/protocols/{membre}/settings`, privé) :
`music: { source: string, sensitivity: number, minGapMs: number }`
- source : nom d'une entrée audio OBS (liste remplie depuis OBS) ;
- sensibilité 0–1, défaut 0,5 ; délai minimal entre deux coups
  150–600 ms, défaut 250.

**Rythme d'une scène / d'un mode** : la timeline gagne
`rhythm?: "bpm" | "music"` (absent = "bpm", comportement actuel). En
"music", les grooves suivent le tempo détecté ; tant qu'aucun tempo n'est
trouvé, ils suivent le BPM de la scène.

**Abonnement :** seulement la connexion OBS du moteur Protocoles demande
l'événement `InputVolumeMeters` (bit `1 << 16` dans `eventSubscriptions`
d'Identify) ; nouvelle option de `ObsClient` (ex. `events: number`) et un
`onEvent(type, data)`. Les autres pages ne changent pas. OBS envoie les
niveaux de toutes les entrées actives **toutes les 50 ms** ; pour chaque
canal `inputLevelsMul[c] = [magnitude×volume, crête×volume, crête]`.

**Détection des coups** (fichier pur `beats.ts`, testé) :
- par trame : niveau = max sur les canaux de `magnitude×volume` de la source
  choisie (donc après le curseur de volume d'OBS ; une source coupée = rien) ;
- coup quand le niveau dépasse la moyenne glissante récente × un facteur tiré
  de la sensibilité, et que le délai minimal est passé ;
- **tempo** : à partir des écarts entre les coups des ~8 dernières secondes,
  ramenés dans 70–180 BPM, on garde le tempo le plus soutenu ; **instant d'un
  temps** = dernier coup recalé sur ce tempo ;
- les trames arrivent toutes les 50 ms : l'estimation moyenne sur beaucoup de
  coups pour lisser cette imprécision.
Les seuils exacts et la méthode d'estimation sont laissés au constructeur,
pourvu que les tests ci-dessous passent.

**Un seul détecteur** pour tout le moteur ; son tempo va au mode et à la
scène de la file qui sont en "music".

**Heure serveur :** moteur et overlay utilisent l'heure serveur existante
(`serverTime.ts`, décalage `.info/serverTimeOffset`). `anchor` est toujours
un instant passé (règle `anchor <= now`).

**Publication :** le moteur écrit `tempo: { bpm, anchor }` (anchor = heure
serveur d'un temps, ms) dans le chemin public concerné (`relog/mode` pour le
mode, `relog/stage` pour une scène de la file en "music") quand le BPM change
de plus de 1 ou que le décalage dépasse 60 ms, **au plus une fois par
seconde**. Plus de coups pendant 4 s (morceau fini, silence) : le dernier
tempo est gardé *(choix de Claude)*.

**Overlay :** `beatPhase` prend l'origine `anchor` et le `bpm` publiés au
lieu de l'origine de la scène et du BPM fixe. Changement de tempo : pas de
saut visible (la phase est recalculée ; un léger rattrapage sur ~0,5 s est
souhaitable, au choix du constructeur).

**Sources OBS dans le moteur :** l'animateur utilise le même tempo
localement, sans attendre Firebase.

**« Taper le rythme » :** un bouton dans la carte Musique ; 4 appuis ou plus
→ BPM + anchor, publiés comme un tempo détecté (prioritaire 30 s sur la
détection, puis la détection reprend) *(choix de Claude)*.

**Indicateur** (carte « Musique » de la page Protocoles) : choix de la
source, barre de volume en direct, voyant qui clignote à chaque coup, BPM
trouvé, sensibilité et délai minimal. Texte d'aide : « Si ta voix fait
clignoter le voyant, capture seulement l'appli musique dans une source à
part. »

### 3. Emote spammée et pluie d'emotes

**Déclencheur** `{ kind: "emote-spam"; emote: string; people: number; seconds: number }`
- `emote` : nom d'une emote précise (texte, ex. `kashirLove`), vide =
  n'importe laquelle ;
- par défaut 5 personnes différentes en 10 s ; people 2–50, seconds 3–60 ;
- compte les **personnes différentes** (login) qui ont envoyé la **même
  emote** (même identifiant Twitch) dans la fenêtre ; plusieurs fois la même
  emote dans un message ou plusieurs messages d'une même personne = 1 ;
- quand le seuil est atteint : le protocole est lancé (par le pseudo de la
  dernière personne), le compte de cette emote repart de zéro ;
- le délai existant du protocole (cooldown) s'applique ; défaut 60 s pour ce
  déclencheur ;
- variables : `{emote}` (nom) ; l'identifiant passe au moteur pour la pluie.
- Le compteur est un fichier pur `emoteSpam.ts` (testé), en mémoire
  seulement (rien n'est gardé au rechargement), appelé par
  `engine.handleChat` à côté de la mémoire du chat de la session « exclure un
  viewer » ; si celle-ci n'existe pas encore, il est appelé directement. Le
  nom d'une emote vient du texte du message découpé avec les positions
  `start`/`end` (en caractères Unicode, comme `reactions.ts`).

**Bloc « Pluie d'emotes »** : `{ emote: string ("" = celle du déclencheur),
count: 30 (1–150), durationMs: 4000 (1000–15000), size: 1 (0,5–3) }`.
- Rendu sur l'overlay **écran** : les images tombent du haut au bas, x au
  hasard, légère rotation, départs étalés sur la durée.
- Transport *(choix de Claude)* : nouveau chemin public
  `relog/rain/{membre}` = `{ seq, ts, emote (id), count, durationMs, size }`,
  hors de la file (elle ne bloque rien et peut tomber pendant un TTS). Une
  nouvelle pluie remplace la précédente si elle n'est pas finie. Overlay
  **écran** seulement (pas les overlays de plan du Club).
- Image : `emoteUrl(id)` (CDN public de Twitch). Une emote précise choisie
  par son **nom** sans identifiant connu : on prend l'identifiant de la
  dernière fois où elle est passée dans le chat ; inconnue → bloc ignoré
  avec un message dans le journal.
- La pluie existe aussi comme action du studio (pour la mettre dans une
  scène) *(choix de Claude)*.

## Données et règles Firebase

Les règles sont **publiées** depuis le 2026-12-07. Tout nouveau chemin ou
champ public (`relog/mode/{membre}`, `tempo` dans `relog/stage`, chemin de la
pluie) doit être ajouté à `firebase/database.rules.json` et à
`firebase/rules.test.mjs`, **puis redéployé seulement avec l'accord de
Kashiro**, sinon la fonction est refusée en ligne. Écriture réservée au
membre (même règle que `stage`), lecture publique.

## Contraintes

- Vite + TS, `node --test` avec imports `.ts`, `erasableSyntaxOnly`.
- Textes en français simple ; K-OS garde son identité.
- OBS modifié seulement par les actions de Kashiro.
- Pas de média sous droits dans le dépôt.
- Fichiers Club (`obsMotion.ts`, `camera.ts`, `crowd.ts`, `motions.ts`,
  `studioClub.ts`, `obs/club.ts`) : changés seulement si nécessaire (un
  animateur par piste, tempo externe pour `beatPhase`).

## Coordination (mise à jour)

La session « exclure un viewer » (bloc timeout, action « kill ») modifie
`recipe.ts`, `runner.ts`, `engine.ts`, `timeline.ts`, `timelineView.ts`,
`relog/stage.ts`, `recipeView.ts`, `studio.ts`, `model.ts`. La construction
de cette tranche **attend son message « fini, commité »** avant de toucher
ces fichiers. Le plan couvre toute la tranche, mais commence par les fichiers
neufs purs (`beats.ts`, `emoteSpam.ts`, dessin de la pluie, chemins et règles
Firebase) ; les fichiers partagés viennent ensuite, une fois le message reçu.
D'autres sessions travaillent aussi dans `kos/src/instances` : ne pas y
toucher.

## À vérifier par des tests

- beats : un signal à 120 BPM (trames 50 ms) donne 120 ± 2 ; 90 et 150
  aussi ; un signal à 240 coups/min est ramené dans 70–180 ; le silence ne
  donne aucun coup ; une voix irrégulière ne donne pas de tempo stable.
- emoteSpam : 5 personnes → déclenché ; 1 personne × 20 messages → non ;
  fenêtre dépassée → non ; remise à zéro après déclenchement ; emote précise
  vs n'importe laquelle.
- modes : allumer A puis B → A éteint ; Tout couper → mode éteint et sources
  remises ; la file joue pendant le mode ; même source OBS → la file gagne
  puis le mode reprend.
- overlay : mode dessiné sous la file ; tempo publié → phase recalée.

## Laissé au constructeur

Seuils de détection, méthode d'estimation du tempo, aspect exact de la pluie,
chemin de transport de la pluie, mise en page des cartes Mode et Musique.
