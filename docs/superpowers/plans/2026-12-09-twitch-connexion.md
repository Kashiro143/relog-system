# Connexion à l'API Twitch : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** Mon compte obtient, garde et renouvelle un jeton Twitch (PKCE, client public), et expose `getToken()` et `helix()` aux autres outils.

**Architecture :** `kos/src/twitch/oauth.ts` contient les fonctions pures, testées sous Node. `kos/src/twitch/auth.ts` gère le navigateur : localStorage, verrous, fetch. `compte.html` et `compte.ts` affichent le bloc Twitch.

**Tech Stack :** TypeScript, Vite, `node --test`, Web Crypto, Web Locks.

**Spec :** `docs/superpowers/specs/2026-12-09-twitch-connexion-design.md`

## Global Constraints

- Client ID : `6q929pnf9qimi9tq8f95eg83aem9p5`. Scope : `channel:manage:redemptions` seulement.
- Adresse de retour : `location.origin + import.meta.env.BASE_URL + "compte.html"`.
- Stockage : `localStorage["kos.twitch"]` uniquement. Rien dans Firebase ni dans le dépôt, jamais de jeton affiché.
- Le renouvellement se fait sous `navigator.locks.request("kos.twitch.refresh")`. Il relit le stockage avant d'utiliser le jeton de renouvellement.
- Textes en français. On ne demande jamais l'e-mail.

## Review Focus

- Un `state` faux, ou un retour sans verifier (autre onglet, session expirée) : on refuse sans planter et on affiche « Connexion annulée, réessaie ».
- `?error=access_denied` (Kashiro refuse sur Twitch) : on affiche un message calme et l'adresse est nettoyée.
- Stockage corrompu ou partiel : on le traite comme « non connecté ».
- Deux onglets qui renouvellent en même temps : un seul appel à `/token` part.
- Une chaîne ni affiliée ni partenaire : un avertissement s'affiche, mais la connexion reste.

---

### Task 1 : fonctions pures OAuth

**Files :** Create `kos/src/twitch/oauth.ts`, `kos/src/twitch/oauth.test.ts`. Modify `kos/package.json` (ajouter le test au script).

**Produces :**
- `base64url(bytes: Uint8Array): string`
- `randomString(bytes?: number): string` (32 octets par défaut, en base64url)
- `pkceChallenge(verifier: string): Promise<string>`
- `authorizeUrl(o: { clientId: string; redirectUri: string; scopes: string[]; state: string; challenge: string }): string`
- `parseReturn(search: string, expectedState: string | null): { kind: "none" } | { kind: "code"; code: string } | { kind: "error"; reason: "denied" | "state" | "other" }`
- `needsRefresh(expiresAt: number, now: number): boolean` (vrai si l'expiration est dans moins de 5 min)
- `parseStored(raw: string | null): Stored | null`, avec `Stored = { access: string; refresh: string; expiresAt: number; userId: string; login: string; name: string; type: string; scopes: string[] }`

- [ ] Tests : le vecteur RFC 7636 (`dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk` → `E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM`). L'URL contient `response_type=code`, `code_challenge_method=S256`, et le scope encodé. `parseReturn` : sans code → none ; bon state → code ; mauvais state ou state null → state ; `error=access_denied` → denied. `needsRefresh` à 4 min (vrai) et à 10 min (faux). `parseStored` : null, JSON cassé, champ manquant → null ; objet complet → l'objet.
- [ ] Vérifier que les tests échouent, implémenter, puis lancer `npm test` : tout doit passer.
- [ ] Commit.

### Task 2 : module navigateur `auth.ts`

**Files :** Create `kos/src/twitch/auth.ts`.

**Consumes :** Task 1.
**Produces :**
- `TWITCH_CLIENT_ID`
- `startLogin(): Promise<void>` (verifier et state dans sessionStorage, puis redirection)
- `finishLogin(): Promise<"none" | "ok" | "denied" | "state" | "failed">` (lit `location.search`, nettoie l'adresse, échange le code, charge le profil `helix/users`, enregistre)
- `current(): Stored | null`
- `getToken(): Promise<string | null>` (renouvelle sous verrou si besoin ; si ça échoue, efface tout et renvoie null)
- `helix(path: string, init?: RequestInit): Promise<Response>` (ajoute `Authorization` et `Client-Id`, renouvelle une fois après un 401)
- `validate(): Promise<boolean>` (`/oauth2/validate` ; un 401 tente un renouvellement)
- `logout(): Promise<void>` (révocation, puis effacement)
- `onTwitchChange(cb: (s: Stored | null) => void): () => void` (écoute l'événement `storage` et les changements locaux)

- [ ] `npx tsc --noEmit` passe.
- [ ] Commit.

### Task 3 : bloc Twitch dans Mon compte

**Files :** Modify `kos/compte.html` (un panneau « Twitch » dans la colonne gauche, sous « Compte ») et `kos/src/pages/compte.ts`.

- [ ] Au chargement, `finishLogin()` puis un message selon le résultat, puis `validate()` toutes les heures.
- [ ] Affichage : « Non connecté·e » avec le bouton « Se connecter à Twitch », ou « Connecté·e à **login** (affilié·e / partenaire) » avec le bouton « Déconnecter ». Si le type est vide, l'avertissement « ni affilié·e ni partenaire : les récompenses ne marcheront pas ».
- [ ] Le build passe (`npm run build`). Vérifier dans le navigateur local que le bouton mène à `id.twitch.tv/oauth2/authorize` avec les bons paramètres, sans se connecter.
- [ ] Commit, puis mise en ligne selon les règles de coordination.
