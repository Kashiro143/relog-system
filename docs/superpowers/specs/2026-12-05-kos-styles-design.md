# K-OS — Styles d'affichage (interface + overlay)

Date : 2026-12-05 · Statut : validé par Kashiro (2026-12-05)

## Intention

Aujourd'hui, le look de K-OS (néon cyan, bleu nuit) suit la DA de stream de Kashiro. Les panneaux affichés sur le stream ont leurs couleurs écrites en dur, chacun dans son fichier. Les amis qui utilisent K-OS ont d'autres DA, donc ces panneaux jurent dans leurs scènes.

But : chaque streamer choisit **un style**. Ce style s'applique **à la fois** à l'interface K-OS et à **tout son overlay**. Le style par défaut reste celui de Kashiro.

## Décisions de Kashiro

- Un seul choix de style par compte. Il change l'interface et l'overlay ensemble.
- Le style s'applique à tout l'overlay d'un coup, jamais panneau par panneau.
- Les 9 styles, validés sur maquettes (`.superpowers/brainstorm/792-1796499256/content/styles-overlay.html` et `styles-extra.html`) :

| id | Nom affiché | Look (d'après les maquettes) |
|---|---|---|
| `cockpit` | Cockpit (défaut) | Néon cyan, bleu nuit. C'est l'existant. |
| `terminal` | Terminal | Vieux PC : phosphore vert, police VT323, lignes d'écran, `>` devant les textes. |
| `holo` | Holo verre | Verre translucide, coins ronds, bleu doux. |
| `fantasy` | Fantasy | Violet profond, filets d'or, néon rose. Coins taillés en gemme, titres en Cinzel, ✦. |
| `sobre` | Sobre | Inspiration japonaise/chinoise, solennelle : laque sombre, filets dorés en haut et en bas, sceau rouge, police Shippori Mincho, grand espacement des lettres. |
| `cloudy` | Cloudy | Fantasy épuré : blanc nacré translucide, ciel pastel, formes très rondes, police Quicksand, ☁. |
| `minimal` | Minimal | Blanc et noir, net, sans effet. Police Inter très grasse. |
| `arcade` | Arcade rétro | Pixels (Press Start 2P), jaune, cyan et rose, bords épais avec une ombre décalée. |
| `cozy` | Cozy | Pêche et crème, arrondi, bord avec une ombre « bouton », police Fredoka. |

- La BD encrée a été écartée.
- Approche choisie : **A, une palette par style** (voir plus bas).

## Objectifs

1. Ajouter les 6 nouveaux styles à la liste existante (`prefs.ts`, `THEMES`), avec le nom et une phrase d'aide pour chacun. Le choix se fait dans **Mon compte**, comme aujourd'hui.
2. Chaque panneau de l'overlay suit le style du streamer de l'overlay (pas celui de la personne qui regarde) :
   K-NET, Directives, Réactions, Console agent, Terminal (signal), notifications GIF.
3. L'interface K-OS (`theme.css`) a une version de chacun des 6 nouveaux styles, comme il en existe déjà pour `terminal` et `holo`.
4. L'aperçu de la page Disposition (overlay `?preview=1`) montre le style choisi, sans travail supplémentaire.
5. Le style change en direct sur l'overlay OBS quand le streamer le modifie, sans recharger la source.

## Non-objectifs

- Pas de couleurs ou de polices réglables à la main (pas d'éditeur de style).
- Pas de choix de style par panneau.
- Pas de restyle du **Bureau** (`desk.html`, `deskDisplay.ts`), des scènes Protocoles / Club (`stage`, `protocols/*`, travaillées par une autre session), du **Starting soon**, ni des dessins des salons et de la vidéo. Le Bureau pourra suivre plus tard.
- Pas de restyle des pages publiques sans compte (agent, voir, controle, net, rejoindre) dans cette tranche.

## Anti-objectifs (échec même si « ça marche »)

- Le style Cockpit change d'apparence : il doit rester identique à aujourd'hui, au pixel près autant que possible. C'est la DA de Kashiro.
- Un texte devient illisible sur un style clair (Cloudy, Minimal, Cozy), dans l'interface ou sur l'overlay.
- Le style d'un autre membre « fuit » : un overlay prend le style de la personne connectée au navigateur au lieu de celui de son propriétaire.
- Un univers recopié d'une œuvre existante (pas d'Omniscient Reader ni d'autre licence). Les styles restent génériques.
- Des polices ou images sous droits ajoutées au dépôt public.

## Contraintes

- Vite + TypeScript, aucun framework. Les panneaux injectent leur CSS dans une chaîne `STYLE`.
- Firebase RTDB. `relog/prefs/{membre}` n'est lisible que par le membre lui-même, mais l'overlay OBS n'est pas connecté. → `relog/prefs/{membre}/theme` doit devenir **lisible par tous** (`.read: true`), comme `tools` aujourd'hui. Le validateur doit accepter les 9 ids. Les règles sont mises à jour **avec leurs tests** (`firebase/rules.test.mjs`) mais **pas publiées**. Note : tant qu'elles ne sont pas publiées, l'overlay en ligne ne pourra pas lire le style et restera en Cockpit. Il faut le dire dans le rapport final.
- Polices : l'overlay ne charge aucune police web aujourd'hui (Michroma et « MADE Outer Sans Alt » sont installées sur le PC de Kashiro). Les nouveaux styles utilisent des Google Fonts (licence OFL) : VT323, Cinzel, Shippori Mincho, Quicksand, Press Start 2P, Fredoka. Elles sont chargées par lien Google Fonts, sans fichier ajouté au dépôt, et uniquement pour le style actif. Cockpit ne charge rien de nouveau.
- D'autres sessions travaillent dans le même dossier (Protocoles, Réorganiser K-OS). Faire `git status` avant de toucher un fichier partagé (`prefs.ts`, `theme.css`, `overlay.ts`, les `*Display.ts`).
- `npm test` dans `kos` (node --test, sans Firebase) doit passer. Toute logique pure nouvelle (liste des styles, nettoyage d'une valeur inconnue) a ses tests.

## Approches considérées

- **A. Une palette par style (choisie).** Chaque panneau ne garde que sa forme. Couleurs, polices, fonds, bords et arrondis viennent de variables CSS communes (`--ov-…`), définies une fois par style. On ajoute quelques règles propres à un style quand une palette ne suffit pas (coins taillés Fantasy, sceau Sobre, ombre décalée Arcade, lignes d'écran Terminal). Un nouveau style = un seul bloc à écrire. Il faut retoucher une fois chaque panneau.
- B. Chaque panneau a ses 9 looks (comme les skins du Terminal) : 6 × 9 = 54 looks à maintenir. Écartée, trop lourd.
- C. Une feuille qui écrase les règles existantes sans toucher aux panneaux : fragile dès qu'un panneau change. Écartée.

## Conception

### Données
- `relog/prefs/{membre}/theme` : un des 9 ids. Lecture publique, écriture par le membre seul (inchangé).
- `prefs.ts` : `KosTheme` passe à 9 ids. `THEMES` donne nom et phrase d'aide. Une valeur inconnue retombe sur `cockpit` (déjà le cas).
- La liste des styles et la fonction de nettoyage vont dans un module **sans import Firebase** (comme `tools.ts`), pour être testées avec `node --test`.

### Overlay
- Un module `overlayStyle` (nom au choix du builder) :
  - écoute `relog/prefs/{acteur de l'overlay}/theme` ;
  - pose `data-ov-style="<id>"` sur la racine de l'overlay ;
  - charge la feuille Google Fonts du style si besoin ;
  - fournit la feuille de variables `--ov-*` par style, plus les règles propres à chaque style.
- Chaque `*Display.ts` concerné remplace ses couleurs, polices, fonds, bords et ombres en dur par des `var(--ov-…, <valeur Cockpit actuelle>)`. Le repli sur la valeur Cockpit garantit que Cockpit ne change pas, même si la feuille n'est pas encore chargée.
- Les couleurs qui ont un **sens** gardent leur rôle dans tous les styles : réussi (vert), raté ou refusé (rouge), règle (jaune), couleur de souche ou de pseudo dans K-NET. Chaque style peut les ajuster (`--ov-ok`, `--ov-bad`, `--ov-warn`), mais elles doivent rester distinctes.
- Les animations d'entrée restent les mêmes pour tous les styles. Un style peut seulement ajouter un effet propre (curseur qui clignote pour Terminal).

### Terminal (signal)
- Il a déjà deux skins, choisis à chaque envoi (Classique, Techwear). On ajoute un choix « Style du compte » dans le sélecteur d'envoi, et c'est la valeur par défaut. Avec ce choix, le panneau suit le style du compte. Classique et Techwear restent disponibles tels quels. *(Choix du concepteur.)*

### Interface K-OS
- `theme.css` : un bloc `:root[data-kos-theme="…"]` par nouveau style, sur le modèle de `terminal` et `holo`. Il redéfinit les variables existantes, plus quelques règles (panneaux, titres, boutons, champs, menu du haut).
- Les styles clairs (Cloudy, Minimal, Cozy) redéfinissent aussi les couleurs de texte. Il faut vérifier les contrastes sur les pages principales : Accueil, Cockpit, Mon compte, Disposition, K-NET, Directives.
- Mon compte : la grille de choix affiche les 9 styles, chacun avec une petite pastille ou un aperçu de ses couleurs.

## Précisions après relecture (choix du concepteur)

- **Terminal + « Style du compte » sur un compte Cockpit** = exactement le skin Classique actuel. Le signal par défaut de Kashiro ne change pas. Dans les autres styles, le panneau suit la palette du style. « Du compte » veut dire **le propriétaire de l'overlay**, jamais l'envoyeur. Le sélecteur est présent dans `masterSignal.ts` et `terminalPanel.ts`.
- **Terminal et Holo dans l'interface** : on garde les blocs `theme.css` actuels. Kashiro a validé « Terminal noyau » pour son ami vieux PC. L'overlay prend le look des maquettes, qui reste dans le même esprit (phosphore vert, verre). On pourra rapprocher les deux plus tard.
- **Noms dans Mon compte** : Cockpit, Terminal, Holo verre, Fantasy, Sobre, Cloudy, Minimal, Arcade rétro, Cozy. Phrases d'aide à réécrire en une ligne simple.
- **Polices dans l'interface** : `applyPrefs` pose ou remplace un `<link id="kos-style-font">` Google Fonts pour le style actif. Pas de modification des fichiers HTML.
- **Styles clairs, pages à vérifier** : toutes les pages qu'un membre utilise (Accueil, Tableau de bord, Cockpit, Mon compte, Disposition, Installer OBS, K-NET, Directives, Console, Terminal, GIF, Salons, Watch, Bureau). Les couleurs codées en dur pour fond sombre y sont remplacées par les variables du thème. **Protocoles et Forge sont exclus** : une autre session y travaille. Ils peuvent rester imparfaits en style clair et seront notés comme suite à faire.

## Laissé au builder

- Le nom exact des variables `--ov-*` et leur nombre (viser une petite palette commune : fond panneau, bord, accent, texte, texte secondaire, police titre, police texte, police chiffres, arrondi, ombre, plus ok/bad/warn).
- La structure des fichiers (un fichier CSS ou un module TS pour les styles overlay).
- Les valeurs fines de chaque style, à partir des maquettes.
- L'aperçu dans Mon compte (pastilles ou mini-panneau).
