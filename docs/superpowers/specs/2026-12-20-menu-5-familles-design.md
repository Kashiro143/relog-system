# K-OS : un menu en 5 familles

Date : 2026-12-20. Validé avec Kashiro.

## Pourquoi

Le menu avait 22 liens, dont 12 dans « En live », et le Cockpit jusqu'à 15 onglets sur une ligne. Kashiro s'y perdait. Le menu mélangeait ce qu'on pilote pendant le live et ce qu'on prépare avant.

## Ce qui est décidé

| Famille | Pages |
|---|---|
| Live | Tableau de bord, Directives, K-NET, Instances, Console agent |
| Créer | Protocoles, Récompenses |
| Écran | Barre, Bureau, Terminal, Starting soon, Disposition |
| Groupe | GIF, Salons, Watch-party, Salle de contrôle |
| Réglages | Installer OBS, Mon compte, Membres |

- Mêmes familles dans le menu, l'Accueil et le Cockpit (sans Réglages dans le Cockpit, qui n'a pas ces pages).
- Un clic sur une famille ouvre sa dernière page utilisée ; ses pages sont en onglets dessous. Plus de menus déroulants.
- Accueil (logo), Réactions (Tableau de bord) et Cockpit (Installer OBS, « Ouvrir ») quittent le menu.
- Aucune page, aucun réglage, aucune source OBS ne change. Un outil éteint reste caché, une famille vide aussi.

## Approches

- **5 familles et onglets (choisie)** : les pages restent, un seul niveau visible à la fois.
- Renommer et trier les menus déroulants : trop de liens restent à lire.
- Fusionner les pages : plus de travail, et déjà refusé (« les pages restent »).

## Où

`src/tools.ts` (famille de chaque outil), `src/nav.ts` (contenu du menu, testé), `src/ui/shell.ts` (affichage), `src/pages/cockpit.ts`.

## Plus tard

L'intérieur des pages chargées, en commençant par Protocoles (13 panneaux).
