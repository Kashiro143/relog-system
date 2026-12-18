# Barre K-OS : nouveaux bugs, Intrusion et K-OS Défense

Date : 2026-12-18. Suite de `2026-12-10-barre-k-os-design.md` (v1 en ligne).

## Intention

Kashiro (iel) veut des bugs payés en points de chaîne qui **relient l'OS simulé du stream à son vrai PC**. Le viewer qui paie abîme le K-OS en stream. Kashiro doit agir sur son ordinateur pour réparer, et le chat voit les deux mondes reliés. Kashiro cherche une expérience nouvelle pour les viewers, pas des gadgets de 5 secondes : les idées de type « le chat tape une commande pour remplir une jauge » ont été jugées trop futiles.

L'univers ne change pas : aucun mot de Twitch à l'écran, tout ressemble à un système d'exploitation. Kashiro est le virus et les viewers sont les programmes du système.

## Ce que Kashiro a décidé

1. **Récompenses classiques** : chaque bug reste une récompense à part, pour tous les viewers.
   - déjà là : fausse pub (`fakead`), pluie de pop-ups (`popups`), barre qui plante (`crash`) ;
   - nouveaux : projectile raté (`projectile`), écran bleu du K-OS (`ecranbleu`), scan antivirus (`scan`), captcha (`captcha`).
2. **Fausses pubs plus variées** : plusieurs modèles drôles, avec des memes.
3. **Projectile raté** : une image de roquette traverse l'écran d'un bord à l'autre. Il n'y a rien à esquiver. Kashiro fournit l'image (une roquette de jeu, son choix assumé). Le code anime n'importe quelle image placée à un chemin fixe.
4. **Intrusion** : une récompense plus chère. Pendant l'intrusion, **l'acheteur seul** lance tous les bugs avec des **commandes dans le chat**, sans payer de nouveau et sans autre limite que la sécurité : il ne faut jamais faire planter le live.
5. **Réparer depuis le vrai PC** : la pluie de pop-ups et le captcha apparaissent sur l'écran de Kashiro, qui les ferme ou y répond. Chaque réparation se voit en stream (« rétablir le flux »).
6. **Programme PC** : une page « K-OS Défense » d'abord, puis une coque **Tauri** qui en fait de vraies fenêtres Windows. Tauri a été choisi pour sa légèreté pendant le stream.
7. **Le cadeau est mis de côté** pour l'instant.
8. **Pendant une intrusion, les bugs classiques achetés par d'autres viewers attendent la fin**, puis se lancent l'un après l'autre.
9. **Si K-OS Défense est absente, l'achat d'une intrusion est remboursé**, avec un message système du genre « Cible injoignable ».
10. Kashiro filme son jeu avec une **Capture de jeu** dans OBS : les vraies fenêtres de son PC ne passent pas en stream, seule la copie de `barre.html` se voit.

## Objectifs

- Sept bugs en récompenses classiques, prix modifiables, créés depuis le dock comme aujourd'hui.
- Une intrusion de bout en bout : achat, commandes de l'acheteur, pannes en stream, réparations sur le PC, résultat affiché.
- Une jauge **FLUX** en stream pendant l'intrusion.
- Des pannes « PC » (pop-ups, captcha) qui restent en stream tant que Kashiro ne les a pas réparées, dans la limite de la sécurité.

## Non-objectifs

- Le cadeau (mis de côté).
- Toute action sur le vrai PC autre que l'ouverture de fenêtres K-OS : ni souris, ni clavier, ni fond d'écran, ni jeu, ni micro, ni fichiers.
- Toute modification d'OBS.
- La détection par caméra ou l'esquive réelle du projectile.
- Les idées écartées par Kashiro : faux curseur, écran retourné, message à lire à voix haute, quarantaine, mot interdit, contre-attaque.

## Anti-objectifs (ce serait raté même si ça marche)

- Le live plante, ou reste cassé si Kashiro ne répare pas ou si le programme PC est fermé.
- Un mot de Twitch apparaît à l'écran.
- Une musique ou une image sous droits est fournie par le code. Seule l'image du projectile peut l'être, et c'est Kashiro qui la fournit.
- Un viewer reste spectateur après avoir payé une intrusion.

## Contraintes

- Le code existant à prolonger : `kos/src/barre/model.ts` (logique pure, `BUGS`, `PHRASES`), `barreDisplay.ts` (effets dans la source OBS `barre.html`), `redeem.ts` (achats → bug → validation ou remboursement), `kos/src/pages/barreDock.ts` (création des récompenses, chat, verrou « un seul dock pilote »), `data.ts` (Firebase `relog/barre/{membre}`).
- Lecture publique de `relog/barre/{membre}` (la source OBS est anonyme). Écriture par le membre seul. Tout nouveau chemin a ses règles dans `firebase/database.rules.json` et ses tests dans `firebase/rules.test.mjs`. Les règles ne se republient qu'avec l'accord de Kashiro.
- Le dock ne lit aujourd'hui que les commandes du streamer et des modérateurs. Les commandes d'intrusion viennent de l'acheteur : on le filtre par `login` (présent dans `Redemption` et `ChatMessage`).
- `intensity: "reduced"` et `FlashGuard` s'appliquent aussi aux nouveaux effets : moins de flashs, moins de tremblements.
- Plusieurs sessions travaillent dans le même dossier : ajout fichier par fichier, ne pas commiter `reports/` ni `research_notes/`.

## Approches considérées (programme PC)

| | Pour | Contre |
|---|---|---|
| **Tauri** *(choisi)* | Vraies fenêtres toujours au premier plan. Environ 10 Mo, moins gourmand pendant le stream (WebView2 déjà dans Windows). Fenêtres créées depuis TypeScript. | Il faut installer, une seule fois, Microsoft C++ Build Tools et Rust. La première compilation est lente. |
| Electron | S'installe avec `npm`. Mêmes vraies fenêtres. | Plus lourd en mémoire et en disque (Chromium embarqué). |
| Page web seule | Rien à installer. | Pas de vraies fenêtres, rien ne passe par-dessus le jeu : le « parallèle » s'affaiblit. |

Le travail se fait en deux étapes. La page web « K-OS Défense » porte toute la logique et sert seule tout de suite. La coque Tauri transforme ensuite chaque panne en vraie fenêtre.

Limite connue : aucune fenêtre ne passe par-dessus un jeu en plein écran exclusif. En plein écran fenêtré (borderless), ça marche.

## Conception

### 1. Les bugs

| id | Nom | Où | Ce qui se passe | Prix par défaut* |
|---|---|---|---|---|
| `fakead` | Fausse pub | stream | Comme aujourd'hui (la croix de fermeture fuit), mais avec **plusieurs modèles** tirés sans répétition : « 1 000 000ᵉ visiteur », « célibataires de ta région… en RAM », « nettoie ton PC en 1 clic », « crypto K-OIN », « VPN pour virus »… Texte original, pas d'image sous droits. | 500 |
| `popups` | Pluie de pop-ups | stream + PC | Des fenêtres d'erreur en stream (8 par défaut). Avec K-OS Défense, chacune est une **panne** que Kashiro ferme sur son PC, et elle se ferme alors en stream. Sans Défense, elles se referment seules comme aujourd'hui. | 1000 |
| `crash` | Barre qui plante | stream | Inchangé. | 750 |
| `projectile` | Projectile raté | stream | L'image `kos/public/barre/projectile.png` entre par un bord au hasard, passe au centre et ressort à l'opposé en environ 1,5 s, avec un léger tremblement et une fissure brève. Sans image, une roquette dessinée en CSS sert de remplacement. | 300 |
| `ecranbleu` | Écran bleu du K-OS | stream | Parodie de plantage plein écran pendant 3 s : « Kashiro.exe a rencontré un problème… », un pourcentage qui monte, puis retour. Respecte `reduced` (fondu au lieu d'une coupure). | 750 |
| `scan` | Scan antivirus | stream | Une fenêtre « Analyse en cours » avec barre de progression environ 6 s, des lignes qui défilent, et pour finir « 97 % virus détecté : Kashiro ». | 500 |
| `captcha` | Captcha | stream + PC | « Prouvez que vous n'êtes pas un virus » : une question idiote, trois réponses. En stream, le chat voit la question. Kashiro répond sur son PC, et le stream montre « ACCÈS AUTORISÉ » ou « ÉCHEC ». Une mauvaise réponse tire une nouvelle question, et la panne reste. Sans Défense, la bonne réponse s'affiche seule au bout de 15 s. | 1000 |
| `intrusion` | Intrusion | stream + PC | Voir §2. | 5000 |

\* Choix de conception, modifiables (constantes de `BUGS`). Les questions du captcha (une douzaine pour commencer) et les textes des pubs sont écrits par le développeur dans `PHRASES` et Kashiro pourra les modifier.

Chaque bug commence, comme aujourd'hui, par une notification dans le coin de la barre (titres dans `PHRASES`, jamais de mot de Twitch).

### 2. L'intrusion

1. Un viewer achète « Intrusion ». Le dock qui pilote (verrou existant) écrit l'intrusion : acheteur (nom + login), fin prévue (**90 s**). Si une intrusion est déjà en cours, ou si Défense est absente, l'achat est **remboursé**.
2. En stream : bannière « ⚠ INTRUSION : *Pseudo*.exe », compte à rebours, **liste des commandes**, jauge **FLUX**.
3. Pendant 90 s, le dock lit les messages du chat dont le `login` est celui de l'acheteur : `!pub`, `!popups`, `!plantage`, `!projectile`, `!ecranbleu`, `!scan`, `!captcha`. Chaque commande lance le bug correspondant, sans notification de coin (la bannière suffit).
4. **Sécurité** (choix de conception, constantes ajustables) :
   - une commande toutes les **3 s** au maximum, les autres sont ignorées ;
   - **4 attaques actives** au plus en même temps. Une attaque stream est active pendant son effet, une attaque PC jusqu'à la réparation de toutes ses fenêtres. Au-delà, le stream affiche brièvement « SYSTÈME SATURÉ » et la commande est ignorée ;
   - **réparation automatique** : voir §3, elle vaut pour toutes les pannes ;
   - **« Tout arrêter »** dans le dock et dans Défense efface l'intrusion et toutes les pannes ;
   - tout reste dans `barre.html` : OBS, le jeu et le micro ne sont jamais touchés.
5. **FLUX** : 100 % moins 20 points par attaque active (minimum 0). Elle remonte quand une attaque se termine ou est réparée.
6. **Fin** : à 90 s, plus aucune commande n'est acceptée. Kashiro a **20 s** pour réparer ce qui reste. Si tout est réparé, le stream affiche « FLUX RÉTABLI » et Kashiro gagne. Sinon, il affiche « *Pseudo*.exe a pris le contrôle » et le pirate gagne. Ensuite, tout s'efface. Le dock écrit le résultat.
7. **Achats des autres viewers** : le dock les garde en attente pendant l'intrusion et les lance après le résultat, un par un. Un achat n'est validé sur Twitch qu'au lancement du bug. Si le dock se ferme avant, l'achat reste « en attente » sur Twitch. *(choix de conception)*
8. **Si Défense se coupe en pleine intrusion**, l'intrusion s'arrête sans gagnant et tout s'efface. *(choix de conception : sinon les pannes se refermeraient seules et Kashiro gagnerait à tous les coups)*

Note d'univers : pendant l'intrusion, l'acheteur joue le rôle d'un programme pirate qui attaque le K-OS. Les textes restent des messages système.

### 3. K-OS Défense (programme PC)

**Étape A : page web** `kos/defense.html` (membre connecté, comme le dock).
- Elle affiche les pannes actives sous forme de fenêtres K-OS dans la page : fenêtres d'erreur avec ✕, captcha avec trois boutons.
- Fermer ou bien répondre supprime la panne dans Firebase. `barre.html` la retire alors en stream (petite animation « réparé »).
- Pendant une intrusion, la page montre aussi l'en-tête : pirate, temps restant, FLUX.
- Elle signale sa présence toutes les 20 s. Le dock et `barre.html` considèrent Défense absente au-delà de 45 s sans signal : les pannes PC se comportent alors comme des bugs stream qui se referment seuls.
- Bouton « Tout arrêter ».
- **Réparation automatique, pour toutes les pannes** (achat normal ou intrusion) : une panne disparaît d'elle-même au bout de **60 s**. Le dock nettoie, et `barre.html` cache de son côté les pannes trop vieilles, même si le dock ou Défense sont fermés. *(choix de conception)*
- **Une panne = une fenêtre.** Une pluie de pop-ups ouvre 8 fenêtres sur un achat normal et 4 pendant une intrusion, pour rester sous 20 pannes et ne pas noyer le PC de fenêtres. *(choix de conception)*
- Si le dock se ferme pendant une intrusion, `barre.html` arrête l'affichage à `until` + 20 s, sans résultat. Le prochain dock qui démarre efface l'intrusion périmée. *(choix de conception)*

**Étape B : coque Tauri** (dossier `kos/src-tauri/`, choix du développeur s'il y a mieux).
- Une petite fenêtre principale discrète (barre d'état). Chaque panne devient une vraie fenêtre Windows **sans bordure, toujours au premier plan**, placée au hasard sur l'écran principal, qui affiche la même vue que la page pour cette panne.
- Elle se lance pendant le stream. La fermer rend la main au mode « Défense absente », sans casser le live.
- **Risque à lever d'abord** : la connexion K-OS passe par `signInWithPopup` (Google), qui marche souvent mal dans une webview embarquée. Le plan de cette étape commence par un essai court. Si Google refuse, il faut une autre voie, par exemple un jumelage par code depuis le dock, avec la connexion anonyme déjà utilisée par la Console. Le choix revient au développeur, avec des règles Firebase testées.

### 4. Données Firebase (sous `relog/barre/{membre}`)

- `rewards/{projectile|ecranbleu|scan|captcha|intrusion}` : comme les ids existants.
- `event.text` accepte les nouveaux ids, sans autre changement de forme.
- `intrusion` : `{ user, login, until, result? }` (`result` vaut `"kashiro"` ou `"pirate"`).
- `faults/{id}` : `{ kind: "popup" | "captcha", attack, user, at, n }` (`n` : index du texte ou de la question). Au plus 20 pannes.
- `defense/seen` : horodatage serveur.

Forme exacte et limites : au choix du développeur, avec une règle et des tests pour chaque chemin. La publication des règles attend l'accord de Kashiro.

### 5. Dock

- La liste des bugs (créer la récompense, tester) s'allonge automatiquement avec `BUGS`.
- Un bouton « Tester l'intrusion » simule un acheteur (`Agent_Test`). Pendant ce test, les commandes du streamer comptent comme celles du pirate.
- Un bouton « Tout arrêter » et un témoin « Défense : connectée / absente ».

## Découpage proposé (ordre de livraison)

1. Nouveaux bugs stream : `projectile`, `ecranbleu`, `scan`, puis des fausses pubs variées.
2. Pannes PC et K-OS Défense en page web : `faults`, `popups` réparables, `captcha`.
3. Intrusion : commandes, sécurité, FLUX, résultat.
4. Coque Tauri (après l'installation de C++ Build Tools et de Rust par Kashiro).

Chaque tranche est testée (`npm test`, `tsc`, tests des règles), vérifiée avec `barre.html?demo=1` puis commitée. Rien n'est publié sans l'accord de Kashiro.

## Laissé au développeur

Les dessins exacts (écran bleu, scan, roquette de remplacement), les textes, les animations, la forme des données dans le cadre ci-dessus, les noms de fichiers, et la façon de jouer les pannes dans `?demo=1`.
