# EventSub et remboursement : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal :** un écouteur EventSub partagé (`onRedemption`), `resolveRedemption`, et le remboursement au refus dans Directives.
**Spec :** `docs/superpowers/specs/2026-12-10-twitch-eventsub-remboursement-design.md`

## Global Constraints

- Verrou `kos.eventsub.leader`, canal `BroadcastChannel("kos.twitch.redemptions")`, mémo des 500 derniers ids.
- Seules les demandes `unfulfilled` sont diffusées.
- Règle Firebase `inbox/$id/reward` : une chaîne de 1 à 64 caractères. On ne la publie qu'après accord de Kashiro.

## Review Focus

- Le même message reçu deux fois (message_id identique), ou la même demande vue par deux pages : une seule proposition, un seul remboursement.
- La page qui porte l'écouteur se ferme : une autre page reprend l'écoute.
- Le jeton expire pendant le live : le renouvellement se fait sans bruit, et l'abonnement est recréé à la reconnexion.
- Une ancienne récompense (403) : le message « rembourse à la main » s'affiche, et la proposition est bien refusée.
- Twitch déconnecté : Directives fonctionne comme avant, avec le chat anonyme.

### Task 1 : `eventsubModel.ts` (pur) + tests

`parseMessage(raw)`, `toRedemption(event)`, `makeSeen(max)`, `subscriptionBody(broadcasterId, sessionId)`.

### Task 2 : `eventsub.ts` (navigateur) + `resolveRedemption` dans `rewards.ts`

`onRedemption`, `onEventSubStatus`. Élection par verrou, diffusion par BroadcastChannel, reconnexion.

### Task 3 : Directives

`proposalFromRedemption` dans `directives/model.ts` (tests). `Proposal.reward`. Page : EventSub si connecté, sinon chat anonyme. Accepter → FULFILLED, Refuser → CANCELED. Badge de source.

### Task 4 : règle Firebase + tests

Ajouter `reward` à `inbox/$id`, puis `npm test` dans `firebase`. Publication seulement après accord.
