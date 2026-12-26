import { mountBarre } from "../barre/barreDisplay";
import { bugNotif, type BugId } from "../barre/model";
import { serverNow } from "../relog/serverTime";
import type { AtelierStore } from "./data";
import { adOf, petitOf, titleOf, typeInfo, type Contenu, type Creation, type Pending, type Pool } from "./model";
import { mountAtelierPanel } from "./panel";
import { AtelierRedeemer } from "./redeem";

/** Bugs d'essai pour le dock : à accepter, à corriger (fautes), à refuser, et un très long. */
const WAITING: [string, Contenu][] = [
  ["Ana_Belle", { ad: { look: "clean", title: "Ton clavier t'aime", text: "104 touches veulent te parler ce soir. La touche Échap, elle, veut partir.", cta: "Répondre", bits: ["Sauf la touche K", "Elle te trouve lourd", "AZERTY mon amour", "Touche-moi. Clac.", "Verr Maj en colère", "Espace libre !"] } }],
  ["Bob", { ad: { look: "gold", title: "Pert 3 kilos de RAM", text: "Une methode simple que les ordinateur deteste.", cta: "Je maigri", bits: ["Avant : 16 Go", "Après : 2 Go"] } }],
  ["TrollDu42", { ad: { look: "meme", title: "Ce stream est nul", text: "Va plutôt dormir, il n'y a rien à voir ici.", cta: "Partir", bits: [] } }],
  ["Mina", { petit: { type: "captcha", text: "Que mange un virus au petit déjeuner ?", choices: ["Des cookies", "Tes fichiers", "Rien, il est au régime"], good: 1 } }],
  ["Ana_Belle", { petit: { type: "scan", text: "chats.zip … 14 000 photos", more: ["sieste.exe … toujours active", "brocoli.txt … jamais ouvert"] } }],
  ["Bob", { petit: { type: "maj", text: "Le bouton Démarrer démarre enfin", more: ["Les fantômes ont droit au Wi-Fi"], loads: ["Réveil des fantômes…"], patch: 3 } }],
  ["Leo", { petit: { type: "popup", text: "Cette fenetre a fain" } }],
  ["Zed", { petit: { type: "bleu", text: "le hamster est parti en pause", more: ["Hamster", "Roue du hamster", "Graines"] } }],
  ["TrollDu42", { petit: { type: "maj", text: "Ce stream est nul, installez autre chose" } }],
  ["Un_Pseudo_Vraiment_Long_25", { ad: { look: "vpn", title: "Le VPN qui se cache même de lui-même", text: "Personne ne sait où il est. Nous non plus. Si tu le trouves, dis-lui que sa mère le cherche, que le repas est prêt et qu'il fait froid.", cta: "Chercher le VPN", bits: ["Vu pour la dernière fois", "Récompense : 2 Go"] } }],
];
const ACCEPTED: [string, boolean, Contenu][] = [
  ["Leo", true, { ad: { look: "coin", title: "Investis dans ma chaise", text: "Elle grince, mais elle monte. Comme le marché.", cta: "M'asseoir", bits: ["+12 cm en 1 an"] } }],
  ["Ana_Belle", true, { petit: { type: "popup", text: "Ta corbeille demande des vacances" } }],
  ["Mina", false, { ad: { look: "love", title: "Ta souris te trompe", text: "On l'a vue avec un autre tapis.", cta: "Voir les preuves", bits: [] } }],
];

// Démo (en développement seulement) : la zone du dock, un faux achat et l'aperçu du
// stream, à côté de la page du viewer. Rien ne part vers Firebase ni Twitch.

export function mountAtelierDemo(store: AtelierStore, link: string) {
  const zone = document.createElement("section");
  zone.id = "demo";
  zone.innerHTML = `<style>
      #d-bar { position: sticky; top: 0; z-index: 9; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 16px; background: #000; font-size: 14px; }
      #d-bar button { min-height: 36px; } #d-bar [aria-pressed=true] { background: #fff; color: #000; } #d-buy { margin-left: auto; }
      #d-bar details { position: relative; } #d-bar summary { cursor: pointer; color: var(--text-dim); }
      #d-bar details > div { position: absolute; right: 0; top: 30px; display: grid; gap: 12px; width: 240px; padding: 16px; background: #000; border: 1px solid var(--border-strong); }
      body:not(.d-dock) #demo, body.d-dock #app { display: none; }
      #demo { display: grid; gap: 24px; align-items: start; max-width: 1160px; margin: 0 auto; padding: 24px 16px 40px; } #demo > * { min-width: 0; }
      @media (min-width: 1000px) { #demo { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } #demo > :last-child { position: sticky; top: 76px; } }
      .d-dock .at-view { position: static !important; }
      #d-view { position: relative; aspect-ratio: 16 / 9; overflow: hidden; background: #24406b; } #d-view > div { width: 1920px; height: 1080px; transform-origin: 0 0; }
      #d-log { margin: 14px 0 0; padding: 0; list-style: none; font-size: 13px; color: var(--text-dim); } #d-log li:nth-child(n + 4) { display: none; }
    </style>
    <div class="panel" id="d-panel"></div>
    <div class="panel"><h4>Ton stream</h4><div id="d-view"><div></div></div><ul id="d-log"></ul></div>`;
  const bar = document.createElement("div");
  bar.id = "d-bar";
  bar.innerHTML = `<button data-tab="v">Page du viewer</button><button data-tab="k">Ton dock</button>
    <button id="d-fill">Mettre des exemples</button>
    <button class="primary" id="d-buy">Faire le faux achat</button>
    <details><summary>Options</summary><div><input id="d-user" value="Bob" aria-label="Acheteur" /><input id="d-code" placeholder="Code" aria-label="Code" />
    <label class="check"><input type="checkbox" id="d-no" /> Twitch refuse</label><label class="check"><input type="checkbox" id="d-busy" /> Intrusion en cours</label></div></details>`;
  const show = (tab: string) => {
    document.body.classList.toggle("d-dock", tab === "k");
    bar.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === tab)));
    scrollTo(0, 0);
  };
  bar.addEventListener("click", (e) => {
    const tab = (e.target as HTMLElement).dataset.tab;
    if (tab) show(tab);
  });
  show("v");
  document.body.prepend(bar);
  document.body.append(zone);
  const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const stage = $("d-view").firstElementChild as HTMLElement;
  const barre = mountBarre(stage, "", { live: false });
  new ResizeObserver(() => (stage.style.transform = `scale(${$("d-view").clientWidth / 1920})`)).observe($("d-view"));
  const log = (t: string) => {
    const li = document.createElement("li");
    li.textContent = t;
    $("d-log").prepend(li);
  };
  let pool: Pool = {};
  const launch = async (cid: string, by: string, bug: BugId) => {
    barre.notify(bugNotif(bug, by));
    void barre.bug(bug, by, { creation: cid, variant: pool[cid]?.petit?.patch });
  };
  const red = new AtelierRedeemer({
    readDrafts: store.readDrafts,
    readBans: store.readBans,
    patch: store.patch,
    resolve: async (_r, _id, st) => {
      if ($("d-no").checked) throw new Error("Trop de demandes à Twitch : réessaie dans un instant.");
      log(st === "FULFILLED" ? "Twitch : achat validé, points gardés" : "Twitch : points rendus au viewer");
    },
    listWaiting: async () => [],
    launch,
    busy: () => $("d-busy").checked,
    now: serverNow,
    log,
  });
  // Le code du viewer arrive tout seul dans le faux achat.
  store.watchMine("demo", (m) => {
    if (m.draft) $("d-code").value = m.draft.code;
    $("d-buy").hidden = !m.draft;
  });
  store.watchSettings((settings) => red.set({ settings }));
  store.watchPending((pending) => red.set({ pending }));
  store.watchPlay((play) => red.set({ play }));
  store.watchPool((p) => ((pool = p), red.set({ pool }), barre.creations(pool)));
  const panel = mountAtelierPanel($("d-panel"), {
    store: { ...store, patch: (p) => red.decide(p) },
    link,
    now: serverNow,
    openAtelier: (on) => store.patch({ "settings/on": on }),
    createReward: () => store.patch({ "settings/rewardId": "R" }),
    outdated: async () => true,
    updateReward: async () => log("Twitch : la récompense s'appelle « Créer un bug »"),
    play: (c, by) => void barre.bug(typeInfo(c).bug, by, { now: true, quiet: true, variant: c.petit?.patch, ad: adOf({ ...c, by }) ?? undefined, petit: petitOf({ ...c, by }) ?? undefined }),
    test: (cid, bug) => launch(cid, "Agent_Test", bug),
    removed: async () => {},
    ban: (uid, login) => store.patch({ [`banned/${uid}`]: true, [`bannedLogins/${login}`]: true }),
    failed: () => red.failed,
    retry: (id) => red.retry(id),
    forget: (id) => red.forget(id),
  });
  let n = Date.now();
  $("d-fill").addEventListener("click", async () => {
    const t = n++;
    const id = (i: number) => `c${(t + i).toString(36).padStart(10, "0").slice(-10)}`;
    // Les exemples d'avant laissent la place ; les vrais bugs de la démo restent.
    const old: Record<string, null> = {};
    const stop = store.watchPending((p) => Object.entries(p).forEach(([k, v]) => v.uid.startsWith("exemple") && (old[`pending/${k}`] = null)));
    stop();
    store.watchPool((p) => Object.entries(p).forEach(([k, v]) => ACCEPTED.some(([by, , c]) => by === v.by && titleOf(c) === titleOf(v)) && (old[`pool/${k}`] = null)))();
    await store.patch({
      ...old,
      "settings/on": true,
      "settings/rewardId": "R",
      ...Object.fromEntries(WAITING.map(([user, c], i) => [`pending/exemple-${t}-${i}`, { uid: `exemple${i}`, cid: id(i), user, login: user.toLowerCase(), rewardId: "R", at: serverNow() - 60_000 + i, ...c } satisfies Pending])),
      ...Object.fromEntries(ACCEPTED.map(([by, on, c], i) => [`pool/${id(100 + i)}`, { by, on, ...c, at: serverNow() - 90_000 + i } satisfies Creation])),
    });
    show("k");
  });
  $("d-buy").addEventListener("click", () => {
    const user = $("d-user").value;
    void red.handle({ id: `achat-${n++}`, rewardId: "R", rewardTitle: "", cost: 2000, userId: "1", login: user.toLowerCase(), user, input: $("d-code").value, at: serverNow() });
    show("k");
  });
  setInterval(() => void red.tick().then(panel.refresh), 1000);
}
