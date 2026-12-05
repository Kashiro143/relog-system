# K-OS — « Mes outils » : des outils clairement définis, qu'on allume d'un clic

Date : 2026-12-05. Validé avec Kashiro (maquettes V2 et V4 dans `.superpowers/brainstorm/`, non versionné).

## Pourquoi

K-OS a beaucoup de fonctions. Une personne qui découvre l'outil s'y perd : il y a 4 portes d'entrée qui se recoupent (Accueil, Tableau de bord, menu du haut, Cockpit), le même outil apparaît à 3 ou 4 endroits sous des noms différents, et il y a environ 15 liens OBS à copier, répartis sur l'Accueil, Installer OBS (10 docks), Bureau et Disposition. Ajouter du texte n'aide pas : trop de lecture gêne aussi.

Ceux qui découvrent K-OS dans les semaines qui viennent sont les amis membres Re:log de Kashiro. Ils veulent juste envoyer des GIF et dessiner dans les Salons.

## Objectifs

- Chaque outil est clairement défini : un nom, une phrase courte, un groupe.
- Chaque streamer (membre ou Kashiro) choisit lui-même ses outils, d'un clic sur une tuile. Ce choix vaut partout : menu du haut, onglets du Cockpit, overlay, Disposition, Tableau de bord, installation OBS.
- OBS n'installe que ce qui sert. Plus de listes de liens dispersées.
- Garder l'identité futuriste HUD de K-OS (thème `theme.css`), en plus léger à utiliser.

## Non-objectifs

- Ne pas réorganiser les pages elles-mêmes ni fusionner Accueil et Tableau de bord (proposé, refusé par Kashiro : « les pages restent »).
- Ne pas simplifier l'intérieur de chaque outil (panneaux de réglages des pages) dans cette passe.
- Ne pas toucher à la page Protocoles (`protocoles.html`, `src/pages/protocoles.ts`, `src/protocols/*`) : une autre session la refait.

## Anti-objectifs (échec même si ça marche)

- Un mur de texte ou d'explications ajouté pour « aider ».
- Un look générique qui perd l'identité K-OS.
- Le live de Kashiro cassé au déploiement (outils qui disparaissent d'un coup de son Cockpit ou de son overlay).
- Un outil fermé par Kashiro qu'un membre pourrait quand même allumer.

## Approches envisagées

- **A · Une fiche unique par outil (choisie).** Un seul catalogue d'outils (id, nom, phrase, icône, groupe, pages, onglet Cockpit, couche d'overlay, bloc de Disposition, source OBS). Menu, Cockpit, Accueil, Installer OBS, overlay, Disposition et Accès lisent ce catalogue. Plus de travail au départ, mais tout reste cohérent et ajouter un outil = une fiche.
- **B · Ajouter les interrupteurs aux listes existantes.** Plus rapide, mais il existe déjà 4 listes d'outils divergentes (`shell.ts`, `cockpit.ts`, `access.ts`, `obs.ts` + `index.ts`) ; le désordre reviendrait.
- **C · Choix stocké dans le navigateur (localStorage).** Écartée : le dock Cockpit dans OBS a son propre navigateur et ne verrait pas les choix faits dans Edge.

## Ce qui a été décidé avec Kashiro

### Le catalogue

| Groupe (titre affiché) | Outil | Phrase | Allumé au départ |
|---|---|---|---|
| `// AVEC LE GROUPE` | 💬 GIF | Envoyer un GIF chez les autres | oui |
| | 🎨 Salons | Dessiner ensemble | oui |
| | 📺 Watch-party | Regarder une vidéo ensemble | non |
| `// AVEC TON CHAT` | 😂 Réactions | Le chat lance des emojis | non |
| | 📡 K-NET | Le chat poste, tu valides | non |
| | 📜 Directives | Le chat propose des défis | non |
| | 🛰 Console agent | Le chat joue sur son téléphone | non |
| | ⚙ Protocoles | Commandes et mises en scène | non |
| `// SUR TON ÉCRAN` | 🖥 Bureau | Fenêtres autour du jeu | non |
| | 💻 Terminal | Messages du virus | non |
| | ⏳ Starting soon | Écran d'attente | non |

Toujours là, sans interrupteur : Accueil, Tableau de bord (avec le bouton panique), Installer OBS, Disposition, Mon compte. Pour le propriétaire en plus : Membres (`forge.html`) et Salle de contrôle.

### Qui choisit

- Chaque membre choisit ses outils lui-même.
- Le tableau Accès de Kashiro (Tableau de bord) reste un verrou au-dessus : un outil fermé à quelqu'un s'affiche en tuile effacée avec 🔒 et ne peut pas être allumé. Un outil ouvert mais éteint par le membre reste simplement éteint.
- Ajouter Réactions et Starting soon au tableau Accès (ils n'y sont pas aujourd'hui).

### Où et à quoi ça ressemble (maquette V4)

- Sur l'Accueil (`index.html`), la grille d'outils et le panneau « Mes liens OBS » sont remplacés par le panneau « Mes outils ».
- Un panneau `.panel` K-OS (titre en onglet noir avec ///). Groupes en petites capitales mono `// AVEC LE GROUPE`. Tuiles en grille, coins coupés (clip-path), titre en police display espacée, une phrase.
- Éteint : tuile grisée, icône en niveaux de gris, voyant « ● OFF ». Allumé : fond cyan léger, bord néon, voyant « ● ON » lumineux, trait néon en bas à gauche. Fermé par le proprio : tuile très effacée, « 🔒 », non cliquable.
- Un clic = allumer/éteindre, effet immédiat, sans bouton « enregistrer ».
- En bas du panneau : une ligne courte et un bouton « 🧩 Mettre à jour OBS » qui mène à Installer OBS.

### Effet d'un outil allumé ou éteint

- **Menu du haut** et **onglets du Cockpit** : seulement les outils allumés (et ouverts). Un groupe de menu vide disparaît.
- **Moteurs du Cockpit** (K-NET, Bureau, Console, Directives tournent en fond) : un outil éteint ne démarre pas son moteur.
- **Overlay Re:log** (`overlay.html`) : il contient déjà toutes les couches ; une couche d'outil éteint n'est pas affichée.
- **Disposition** : seulement les blocs des outils allumés.
- **Tableau de bord** : le panneau Réactions n'apparaît que si Réactions est allumé ; les raccourcis d'outils suivent les outils allumés.
- **Page d'un outil éteint** ouverte par un lien direct : elle s'affiche quand même (un outil éteint n'est pas interdit, seulement rangé). Seul le verrou du proprio affiche l'écran « Accès fermé » existant.

### Mon player

`player.html` fait doublon avec le Tableau de bord : il disparaît du menu, de l'Accueil et d'Installer OBS. L'ancienne adresse renvoie vers `master.html` (pour les docks déjà installés).

### Installer dans OBS (une seule page, maquette V2-B)

- Liste « Ce qui sera ajouté dans tes scènes », calculée d'après les outils :
  - 📺 Overlay K-OS — si au moins un outil qui a une couche dans l'overlay est allumé (tous sauf Bureau et Starting soon, qui ont leur propre source ; Protocoles utilise la couche « stage »).
  - 🖥 Bureau (`desk.html`) — si Bureau est allumé.
  - 🎮 Module (`module.html`) — si un module est choisi.
  - ⏳ Starting soon (`starting-soon/display.html`) — si Starting soon est allumé.
- « Ce qui sera ajouté comme panneau » : un seul dock, le Cockpit (ses onglets suivent les outils ; Starting soon devient un onglet qui charge `starting-soon/controller.html`).
- Les éléments non retenus sont affichés barrés avec la raison (« outil éteint », « aucun module choisi »).
- Un bouton « Installer / mettre à jour ». Les liens à copier soi-même sont repliés en bas (« Je préfère copier les liens moi-même ») et ne montrent que les éléments retenus.
- Les liens à copier disparaissent de l'Accueil, de Bureau (« Source OBS ») et de Disposition (« Adresse de la source »), ainsi que la liste des 10 docks. Restent seulement les liens à partager au public : Salle de contrôle, lien agent de la Console, K-NET public.

### Données

- Le choix est enregistré dans les préférences du compte : `relog/prefs/{membre}/tools/{outilId}: boolean` (à côté du thème). Absent = valeur de départ du catalogue.
- Règles Firebase : ajouter la validation de `tools` (clés limitées aux id du catalogue, valeurs booléennes) et les tests correspondants dans `firebase/rules.test.mjs`. Ne pas publier les règles.

## Décisions prises après relecture (choix de Claude, à vérifier par Kashiro)

1. **Pas de coupure au déploiement.** Pour le propriétaire, un outil sans choix enregistré est allumé (tout reste comme aujourd'hui pour Kashiro). Pour les membres, les valeurs de départ du catalogue s'appliquent (GIF + Salons).
2. **L'overlay doit pouvoir lire les choix sans connexion.** Les sources OBS (`overlay.html`, `desk.html`) n'ont que `?u=`. Donc `relog/prefs/{membre}/tools` est lisible par tous (ce n'est pas une donnée sensible), écriture toujours réservée au membre. Le reste des préférences reste privé. Le défaut « propriétaire = tout allumé » est connu de l'overlay via `registry` (lisible par tous).
3. **« Mettre à jour OBS » ne retire jamais rien des scènes.** Il ajoute ou répare. Une source d'un outil éteint qui reste dans OBS n'affiche simplement rien (overlay : couche cachée ; `desk.html` et l'écran Starting soon : vides si l'outil est éteint). Le Cockpit reste un lien à coller une fois dans OBS (obs-websocket ne sait pas créer de dock), présenté en une seule ligne.
4. **Disposition** n'a plus de verrou dans Accès (toujours là). Ses anciennes entrées `registry/access/*/tools/disposition` sont ignorées.
5. **Starting soon** devient un outil pour tout le monde, avec un verrou « doux » dans Accès (il cache la tuile et l'onglet ; la page autonome reste joignable par son lien, elle n'a pas de données à protéger).
6. **Le verrou du proprio coupe tout** : un outil fermé à un membre est caché dans le menu, le Cockpit (moteur arrêté), l'overlay et Disposition, même s'il l'avait allumé.

## Contraintes

- Vite + TypeScript, Firebase RTDB, pages actuelles conservées.
- Pas de mot de passe ni d'e-mail à l'écran.
- `shell.ts` et `cockpit.ts` sont partagés avec la session « protocoles-refonte » : vérifier `git status` / `git log` juste avant d'y toucher, et la prévenir.
- Déployer par `git push origin master:main` depuis `E:\Dev\Twitch`, vérifier Actions et l'URL.

## Laissé au constructeur

- Structure du catalogue (fichier, nom des champs) et la façon dont `access.ts`, `shell.ts`, `cockpit.ts`, `obs.ts`, `installer.ts`, `overlay.ts`, `layout.ts`, `master.ts` et `index.ts` le lisent.
- Tests unitaires de la logique pure (outil visible = allumé ET ouvert ; liste des éléments OBS à installer).
- Ce qu'il advient de la source `modules/terminal/overlay.html` (doublon de la couche Terminal de l'overlay).
