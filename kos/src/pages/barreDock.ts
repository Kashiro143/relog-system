import "../theme.css";
import { ref, get } from "firebase/database";
import { db } from "../firebase";
import { requireMember, blockPage } from "../auth";
import { noterManuel, watchCoupe } from "../app/coupeLive";
import { ENVOYE, type ResultatTest } from "../app/tests";
import { dansProgramme } from "../app/programme";
import { quandJePilote } from "../app/moteurLive";
import { appUrl } from "../appUrl";
import { siteUrl } from "../app/siteUrl";
import { connectChat } from "../twitch/chat";
import { current as twitchSession, helix, onTwitchChange, peutChangerChaine } from "../twitch/auth";
import { chercherJeux, ecrireChaine, jeuParId, lireChaine, type Jeu } from "../twitch/channel";
import { onEventSubStatus, onRedemption, type EventSubStatus } from "../twitch/eventsub";
import { listWaiting, resolveRedemption } from "../twitch/rewards";
import { atelierReward, createBugReward } from "../recompenses/kosRewards";
import { firebaseAtelier } from "../atelier/data";
import { TYPES, adOf, petitOf, pickCreation, typeInfo, type AtelierSettings, type Pool } from "../atelier/model";
import { mountAtelierPanel } from "../atelier/panel";
import { AtelierRedeemer } from "../atelier/redeem";
import { setBan } from "../instances/data";
import { mountBarre } from "../barre/barreDisplay";
import { barreUrl } from "../barre/visages";
import { loadMyVisages } from "../barre/visagesData";
import { lireJeux, retenir, type JeuConnu } from "../barre/jeux";
import { ecrireMemoire, lireMemoire } from "../barre/memoire";
import { JeuPilote, type Resultat } from "../barre/pilote";
import { lireTitres, type Titre } from "../barre/titres";
import { monterTitres } from "../barre/vueTitres";
import { monterJeux, vignette } from "../barre/vueJeux";
import { monterOnglets } from "../barre/onglets";
import { fireBarreEvent, saveBarre, saveProgram, watchBarre } from "../barre/data";
import { tenirVerrou } from "../verrou";
import { firebaseFaultStore } from "../barre/faultStore";
import { epreuveBusy, isEpreuveKind, type EpreuveKind } from "../barre/epreuve";
import { EpreuveDriver } from "../barre/epreuveDriver";
import { FaultDriver } from "../barre/faultDriver";
import { attackOf, defensePresent, planFaults } from "../barre/faults";
import { END_LABELS } from "../barre/bugContent";
import { createSon, type SonName } from "../barre/son";
import { drawVariant, isBugId, isDouble, isFull, lasting, shieldOf } from "../barre/variants";
import { startHeartbeat } from "../barre/heartbeat";
import { IntrusionDriver, STAMP } from "../barre/intrusion";
import { serverNow } from "../relog/serverTime";
import { BugRedeemer } from "../barre/redeem";
import { BUGS, DEFAULT_BARRE, TEST_KINDS, applyCommand, bugNotif, cleanName, parseCommand, sameName, testNotif, type BarreState, type BugId, type Command, type Program } from "../barre/model";

// Dock de la Barre K-OS : programme (en cours + ensuite), commandes des modos,
// suivi de la catégorie Twitch, récompenses « bugs » et tests.

const member = await requireMember();
const me: string = member.actorId ?? "";
if (!me) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const newId = () => Math.random().toString(36).slice(2, 10);
let state: BarreState = DEFAULT_BARRE;
let loaded = false;
// Numéro du dernier événement envoyé : deux envois rapprochés ne partagent pas le même numéro.
let lastSeq = 0;
const nextSeq = () => (lastSeq = Math.max(lastSeq, state.event?.seq ?? 0) + 1);
/** `faults` : le bug a créé des pannes, qui s'affichent par l'état au lieu de se refermer seules. `variant` absente : tirée au sort. */
const fire = (kind: "test" | "bug", text: string, user?: string, variant = isBugId(text) ? drawVariant(text) : 0, creation?: string) => {
  const seq = nextSeq();
  const now = serverNow();
  const double = isBugId(text) && isDouble(state.effets, now);
  const petit = petitOf(pool[creation ?? ""]);
  const faults = planFaults(text, user ?? "Agent_Test", seq, state, now, Math.random, false, variant, double, petit ? { cid: creation!, petit } : undefined);
  const extra = isBugId(text) ? lasting(text, variant, now, double) : {};
  return { faults: Object.values(faults).some((f) => f.kind !== "bouton"), variant, double, attack: attackOf(seq), sent: fireBarreEvent(me, seq - 1, kind, text, user, faults, variant, extra, creation, double) };
};
const faultStore = firebaseFaultStore(me);

/** Ce dock a le verrou : il écoute le chat et les achats. */
let worker = false;
let chatOn = false;
const driver = new IntrusionDriver({
  world: () => state,
  now: serverNow,
  nextSeq,
  // Un dock sans le verrou n'a pas de chat : celui qui pilote s'en occupe.
  chatReady: () => !worker || chatOn,
  write: (p) => saveBarre(me, p),
});
const epreuveDriver = new EpreuveDriver({ world: () => state, now: serverNow, nextSeq, write: (p) => saveBarre(me, p) });
/** Une intrusion ou une épreuve occupe l'écran : les achats attendent. */
const busy = () => (state.intrusion ? "intrusion" : epreuveBusy(state.epreuve, serverNow()) ? "epreuve" : "");
/** Le bouclier sert une fois. Retrait et annonce partent ensemble. */
async function blocked(login: string, user: string) {
  const shield = shieldOf(state.effets, login, serverNow());
  if (!shield) return false;
  await saveBarre(me, { [`effets/boucliers/${shield.id}`]: null, event: { seq: nextSeq(), kind: "info", text: "bouclier", user: user.slice(0, 40), at: STAMP } });
  return true;
}
const channelName = async () => (await get(ref(db, `registry/users/${me}/twitch`))).val();

function feedback(el: HTMLElement, kind: "ok" | "err" | "", text: string) {
  el.className = `feedback ${kind}`.trim();
  el.textContent = text;
}
function pill(id: string, kind: "ok" | "bad" | "", text: string) {
  const el = $(id);
  el.className = `pill ${kind}`.trim();
  el.hidden = false;
  el.textContent = text;
}
declare global {
  interface Window {
    kosPasser?: () => Promise<{ ok: boolean; texte: string }>;
  }
}
const progFb = $("prog-fb");
monterOnglets(document.querySelector<HTMLElement>(".onglets")!);
// Le programme garde cette page ouverte tout seul, et Défense est dans son tableau de bord.
const programme = dansProgramme();
$("note-dock").hidden = programme;
if (programme) $("open-defense").removeAttribute("target");

// ---------- Aperçu ----------

const previewRoot = $("preview-root");
const preview = mountBarre(previewRoot, me, { live: false });
const fit = () => (previewRoot.style.transform = `scale(${$("preview").clientWidth / 1920})`);
new ResizeObserver(fit).observe($("preview"));
fit();

// ---------- Programme ----------

async function writeProgram(p: Program, what?: string) {
  try {
    await saveProgram(me, p);
    if (what) feedback(progFb, "ok", what);
  } catch (e) {
    feedback(progFb, "err", `Enregistrement impossible : ${(e as Error).message}`);
  }
}
const program = (): Program => ({ current: state.current, next: state.next });

function renderProgram() {
  const nom = state.current.name;
  $("now").textContent = nom || "Rien en cours";
  $("now-img").replaceChildren(...(nom ? [vignette({ name: nom, image: connus.find((j) => sameName(cleanName(j.name), nom))?.image ?? "" })] : []));
  $("now-from").textContent = nom ? (state.current.from === "twitch" ? "Suit ta catégorie Twitch" : "Choisi dans K-OS") : "";
  const list = $("next");
  if (!state.next.length) {
    list.innerHTML = `<li class="empty">Rien de prévu ensuite. Ajoute un jeu avec « + ».</li>`;
    return;
  }
  list.innerHTML = state.next
    .map(
      (it, i) => `<li><span>${esc(it.name)}</span>
      <button class="btn btn-sm" data-up="${i}" ${i === 0 ? "disabled" : ""} title="Monter" aria-label="Monter ${esc(it.name)}">↑</button>
      <button class="btn btn-sm" data-down="${i}" ${i === state.next.length - 1 ? "disabled" : ""} title="Descendre" aria-label="Descendre ${esc(it.name)}">↓</button>
      <button class="btn btn-sm" data-del="${i}" title="Retirer" aria-label="Retirer ${esc(it.name)}">✕</button></li>`,
    )
    .join("");
}

$("next").addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest("button");
  if (!b) return;
  const next = [...state.next];
  const i = Number(b.dataset.up ?? b.dataset.down ?? b.dataset.del);
  if (b.dataset.del !== undefined) next.splice(i, 1);
  else {
    const j = b.dataset.up !== undefined ? i - 1 : i + 1;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
  }
  writeProgram({ current: state.current, next });
});

// ---------- Jeu en cours ----------

const CLE_JEUX = `kos.barre.jeux.${me}`;
let connus: JeuConnu[] = lireJeux(lireMemoire(CLE_JEUX));
function changerConnus(l: JeuConnu[]) {
  connus = l;
  if (!ecrireMemoire(CLE_JEUX, l)) feedback(progFb, "err", "Ce PC refuse de garder ta liste de jeux.");
  jeux.rafraichir();
  renderProgram();
}
function garder(j: Jeu) {
  changerConnus(retenir(connus, j, Date.now()));
  // Un relevé de Twitch arrive sans image.
  if (j.id && !connus.find((x) => x.id === j.id)?.image)
    void jeuParId(helix, j.id).then((complet) => {
      const ici = complet?.image && connus.find((x) => x.id === complet.id);
      if (ici) changerConnus(connus.map((x) => (x === ici ? { ...x, image: complet.image } : x)));
    });
}
const chercher = (q: string) => (twitchSession() ? chercherJeux(helix, q) : Promise.resolve(null));

const pilote = new JeuPilote({
  programme: program,
  ecrire: (p) => saveProgram(me, p),
  connus: () => connus,
  retenir: garder,
  chercher,
  envoyer: (c) => {
    const s = twitchSession();
    if (!s) return Promise.resolve("absent");
    return peutChangerChaine(s) ? ecrireChaine(helix, s.userId, c) : Promise.resolve("droit");
  },
  now: Date.now,
});

const progAct = $<HTMLButtonElement>("prog-act");
let geste = () => {};
progAct.addEventListener("click", () => geste());
/** Ce qu'un ordre a donné, avec le bouton qui aide s'il a raté. */
function dire(r: Resultat) {
  feedback(progFb, r.ok ? "ok" : "err", r.texte);
  const { jeu } = r;
  const compte = r.envoi === "droit" || r.envoi === "absent";
  progAct.hidden = !compte && !(r.reessayer && jeu);
  progAct.textContent = compte ? "Mon compte" : "Réessayer";
  geste = compte ? () => ouvrirPage("compte.html") : () => void pilote.choisir(jeu!).then(dire);
  if (r.envoi === "ok") setTimeout(() => void pollCategory(), 3000);
}
function ouvrirPage(href: string) {
  // Dans le programme et le Cockpit, un lien change d'onglet au lieu de quitter la page.
  const a = Object.assign(document.createElement("a"), { href: appUrl(href) });
  document.body.append(a);
  a.click();
  a.remove();
}

const jeux = monterJeux($("jeux"), {
  pilote,
  connus: () => connus,
  changer: changerConnus,
  ajouter(j) {
    const avant = program();
    const p = applyCommand(avant, { op: "add", name: j.name }, newId);
    progAct.hidden = true;
    if (p === avant) return feedback(progFb, "err", "Déjà dans la suite, ou suite pleine (20).");
    garder(j);
    void writeProgram(p, `${j.name} est prévu ensuite.`);
  },
  chercher,
  dire,
  choisi: (j) => titres.choisi(j),
});
const CLE_TITRES = `kos.barre.titres.${me}`;
let mesTitres: Titre[] = lireTitres(lireMemoire(CLE_TITRES));
const titres = monterTitres($("titres"), {
  pilote,
  titres: () => mesTitres,
  changer(l) {
    mesTitres = l;
    if (!ecrireMemoire(CLE_TITRES, l)) feedback(progFb, "err", "Ce PC refuse de garder tes titres.");
  },
  jeu: () => connus.find((j) => sameName(cleanName(j.name), state.current.name)) ?? null,
  dire,
});
const passer = async () => {
  const r = await pilote.passer();
  dire(r);
  return r;
};
$("skip").addEventListener("click", () => void passer());
// Le tableau de bord du programme a le même bouton : un seul chemin pour changer de jeu.
window.kosPasser = passer;

// ---------- Bugs payés ----------

/** Quelle fin tester. */
const ends = (id: BugId, title: string) =>
  END_LABELS[id] ? `<select data-end="${id}" aria-label="Fin à tester : ${esc(title)}"><option value="">Au hasard</option>${END_LABELS[id].map((l, i) => `<option value="${i}">${esc(l.replaceAll("{moi}", "Kashiro"))}</option>`).join("")}</select>` : "";

function renderBugs() {
  $("bugs").innerHTML = BUGS.map((b) => {
    const has = !!state.rewards[b.id];
    return `<div class="rg-ligne bug"><div class="rg-texte"><h3>${esc(b.title)} <span class="cout">${b.cost.toLocaleString("fr-FR")} points</span></h3><p class="hint">${esc(b.prompt)}</p></div>
      <div class="btn-row">${ends(b.id, b.title)}<button class="btn btn-sm" data-test-bug="${b.id}" aria-label="Tester : ${esc(b.title)}">Tester</button>
      ${has ? `<span class="pill ok">Récompense créée</span>` : `<button class="btn btn-sm" data-create="${b.id}" aria-label="Créer la récompense : ${esc(b.title)}">Créer la récompense</button>`}</div></div>`;
  }).join("");
}

$("bugs").addEventListener("click", async (ev) => {
  const b = (ev.target as HTMLElement).closest("button");
  if (!b) return;
  const fb = $("bug-fb");
  if (b.dataset.testBug === "intrusion") return direTest(testIntrusion());
  if (isEpreuveKind(b.dataset.testBug)) return testEpreuve(b.dataset.testBug);
  if (b.dataset.testBug) {
    const end = $("bugs").querySelector<HTMLSelectElement>(`select[data-end="${b.dataset.testBug}"]`)?.value;
    return direTest(test("bug", b.dataset.testBug, end ? Number(end) : undefined));
  }
  const bug = BUGS.find((x) => x.id === b.dataset.create);
  if (!bug) return;
  b.disabled = true;
  try {
    const r = await createBugReward(me, bug.id);
    feedback(fb, "ok", `Récompense « ${r.title} » créée (${r.cost} points).`);
  } catch (e) {
    feedback(fb, "err", (e as Error).message);
    b.disabled = false;
  }
});

// ---------- Atelier : les bugs des viewers ----------

const atelier = firebaseAtelier(me);
let pool: Pool = {};
let atSettings: AtelierSettings = { on: false, rewardId: "" };
/** Dernière création payée de chaque bug, et dernière pub maison : jamais deux fois de suite. */
const lastMade: Partial<Record<BugId, string | null>> = {};
let lastAd = -1;

/** Achat d'un bug : la création de l'acheteur, celle d'un autre, ou un texte de la maison. */
function buyBug(bug: BugId, user: string, wanted?: string) {
  const type = TYPES.find((t) => t.bug === bug)?.id;
  const creation = wanted ?? (type ? pickCreation(pool, type, user, lastMade[bug] ?? null) : null);
  // Une mise à jour peut avoir choisi son effet sur la barre.
  let variant = pool[creation ?? ""]?.petit?.patch ?? drawVariant(bug);
  if (bug === "fakead") {
    while (!creation && variant === lastAd) variant = drawVariant(bug);
    lastAd = creation ? -1 : variant;
  }
  lastMade[bug] = creation;
  return fire("bug", bug, user, variant, creation ?? undefined).sent;
}

const atelierRedeemer = new AtelierRedeemer({
  readDrafts: atelier.readDrafts,
  readBans: atelier.readBans,
  patch: atelier.patch,
  resolve: resolveRedemption,
  listWaiting,
  launch: (cid, by, bug) => buyBug(bug, by, cid),
  // Avant le premier état lu, on ne sait pas si quelque chose est en cours.
  busy: (bug) => !loaded || !!busy() || (isFull(bug) && !redeemer.canFull),
  now: serverNow,
  log,
});
atelier.watchSettings((settings) => ((atSettings = settings), atelierRedeemer.set({ settings })));
atelier.watchPending((pending) => atelierRedeemer.set({ pending }));
atelier.watchPlay((play) => atelierRedeemer.set({ play }));
atelier.watchPool((p) => ((pool = p), atelierRedeemer.set({ pool }), preview.creations(pool)));

const pubReward = atelierReward(me, atelier, () => atSettings);

const atelierPanel = mountAtelierPanel($("atelier"), {
  // Une décision n'est réglée sur Twitch qu'une fois enregistrée.
  store: { ...atelier, patch: (p) => atelierRedeemer.decide(p) },
  link: pubReward.link,
  now: serverNow,
  openAtelier: pubReward.open,
  createReward: () => pubReward.create(),
  outdated: pubReward.outdated,
  updateReward: pubReward.rename,
  play(c, by) {
    preview.bug(typeInfo(c).bug, by, { now: true, quiet: true, variant: c.petit?.patch, ad: adOf({ ...c, by }) ?? undefined, petit: petitOf({ ...c, by }) ?? undefined });
    $("preview").scrollIntoView({ block: "nearest" });
  },
  test: (cid, bug) => fire("test", bug, undefined, pool[cid]?.petit?.patch ?? 0, cid).sent,
  async removed(cid) {
    const attack = state.event?.creation === cid ? attackOf(state.event.seq) : "";
    // Sa pop-up ou son captcha, ou le bouton du bug plein écran : les autres fenêtres de l'attaque restent.
    for (const f of state.faults) if (f.c === cid || (f.kind === "bouton" && f.attack === attack)) await faultStore.close(f);
  },
  ban: (uid, login) => setBan(me, uid, login, true),
  failed: () => atelierRedeemer.failed,
  retry: (id) => atelierRedeemer.retry(id),
  forget: (id) => atelierRedeemer.forget(id),
});

// ---------- Tests et intensité ----------

$("tests").innerHTML = TEST_KINDS.map((k) => `<button class="btn btn-sm" data-kind="${k.id}">${esc(k.label)}</button>`).join("");
$("tests").addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("button[data-kind]");
  if (b) void direTest(test("test", b.dataset.kind!));
});

async function direTest(p: Promise<ResultatTest>) {
  const r = await p;
  feedback($("bug-fb"), r.ok ? "ok" : "err", r.texte);
}

async function test(kind: "test" | "bug", what: string, end?: number): Promise<ResultatTest> {
  const { faults, variant, double, attack, sent } = fire("test", what, undefined, end);
  if (kind === "bug") {
    preview.notify(bugNotif(what as BugId, "Agent_Test"));
    if (!faults) preview.bug(what as BugId, "Agent_Test", { variant, attack, double });
  } else preview.notify(testNotif(what));
  try {
    await sent;
    return { ok: true, texte: ENVOYE };
  } catch (e) {
    return { ok: false, texte: `Test non envoyé : ${(e as Error).message}` };
  }
}

/** La vraie épreuve, comme un achat : elle se joue dans K-OS Défense. */
async function testEpreuve(kind: EpreuveKind) {
  const fb = $("bug-fb");
  try {
    const res = await epreuveDriver.start(kind, "Agent_Test", "agent_test");
    if (res === "started") feedback(fb, "ok", kind === "surcharge" ? "Surcharge lancée : clique « Délester » dans K-OS Défense." : "Corruption lancée : clique « Recharger » dans K-OS Défense.");
    else if (res === "prolongee") feedback(fb, "ok", "La corruption tenait déjà les bords : elle y reste plus longtemps.");
    else if (res === "busy") feedback(fb, "err", "Attends la fin de ce qui est en cours.");
    else feedback(fb, "err", "Ouvre d'abord K-OS Défense : sans elle, l'achat serait remboursé.");
  } catch (e) {
    feedback(fb, "err", `Test non lancé : ${(e as Error).message}`);
  }
}

/** Simule un acheteur. Le login est celui de la chaîne : les commandes de Kashiro comptent comme celles du pirate. */
async function testIntrusion(): Promise<ResultatTest> {
  const non = (texte: string): ResultatTest => ({ ok: false, texte });
  try {
    const channel = await channelName();
    if (typeof channel !== "string" || !channel) return non("Aucune chaîne Twitch sur ta fiche : tes commandes n'arriveraient pas.");
    if (busy() === "epreuve") return non("Attends la fin de l'épreuve en cours.");
    const res = await driver.start("Agent_Test", channel);
    if (res === "started") {
      preview.notify(bugNotif("intrusion", "Agent_Test"));
      return { ok: true, texte: "Intrusion lancée : écris !pub, !popups, !scan… dans ton chat pendant 90 s." };
    }
    if (res === "busy") return non("Une intrusion est déjà en cours.");
    return non(defensePresent(state.defenseSeen, serverNow()) ? "Le chat n'est pas connecté." : "Ouvre d'abord K-OS Défense : sans elle, l'achat serait remboursé.");
  } catch (e) {
    return non(`Intrusion non lancée : ${(e as Error).message}`);
  }
}

const DIT_INTRUSION = "Écris !pub, !popups ou !scan dans ton chat pendant 90 s. K-OS Défense doit être ouverte.";
window.kosTests = {
  liste: () => [
    ...TEST_KINDS.map((k) => ({ id: k.id, nom: k.label, dit: "", groupe: "chat" as const })),
    ...BUGS.map((b) => ({ id: b.id, nom: b.title, dit: b.id === "intrusion" ? DIT_INTRUSION : b.prompt, groupe: "bug" as const, fins: END_LABELS[b.id]?.map((l) => l.replaceAll("{moi}", "Kashiro")) })),
  ],
  lancer: (id, fin) => (id === "intrusion" ? testIntrusion() : test(isBugId(id) ? "bug" : "test", id, fin)),
};

$("intensity").addEventListener("click", (ev) => {
  const v = (ev.target as HTMLElement).closest("button")?.dataset.v;
  if (v) saveBarre(me, { intensity: v }).catch((e) => feedback($("bug-fb"), "err", `Enregistrement impossible : ${(e as Error).message}`));
});

// ---------- Son des bugs ----------
// Le son sort de la source OBS. Ici, seul « Écouter » en fait, sur cet appareil.

const listen = createSon("dock");
/** Un son qui résume bien chaque bug. */
const SAMPLE_OF: Record<BugId, SonName> = { fakead: "jingle", popups: "popup", crash: "fall", projectile: "glass", ecranbleu: "powerOn", scan: "scanEnd", captcha: "win", intrusion: "crunch", maj: "done", surcharge: "powerOff", corruption: "crunch" };
const sonFb = $("son-fb");
const slider = (id: string, label: string) => `<label for="${id}">${esc(label)}</label><input type="range" id="${id}" min="0" max="100" step="5" /><output for="${id}"></output>`;
$("son-bugs").innerHTML = BUGS.map((b) => `<div class="vol">${slider(`vol-${b.id}`, b.title)}<button class="btn btn-sm" data-listen="${b.id}" aria-label="Écouter ${esc(b.title)}">Écouter</button></div>`).join("");
const saveSon = (path: string, v: unknown) =>
  saveBarre(me, { [`son/${path}`]: v }).then(() => feedback(sonFb, "", ""), (e) => feedback(sonFb, "err", `Enregistrement impossible : ${(e as Error).message}`));
const sliders: [HTMLInputElement, string, () => number][] = [[$<HTMLInputElement>("vol"), "volume", () => state.son.volume], ...BUGS.map((b): [HTMLInputElement, string, () => number] => [$<HTMLInputElement>(`vol-${b.id}`), `bugs/${b.id}`, () => state.son.bugs[b.id] ?? 100])];
for (const [input, path] of sliders) {
  const show = () => (input.nextElementSibling!.textContent = `${input.value} %`);
  // On voit le chiffre bouger, mais l'écriture part quand on lâche.
  input.addEventListener("input", show);
  input.addEventListener("change", () => void saveSon(path, Number(input.value)));
}
$("son-on").addEventListener("change", (e) => void saveSon("on", (e.target as HTMLInputElement).checked));
$("son-bugs").addEventListener("click", async (ev) => {
  const id = (ev.target as HTMLElement).closest("button")?.dataset.listen as BugId | undefined;
  if (!id) return;
  if (!state.son.on) return feedback(sonFb, "err", "Le son des bugs est coupé.");
  if (!(await listen.unlock())) return feedback(sonFb, "err", "Le navigateur bloque encore le son. Clique une fois dans la page, puis réessaie.");
  feedback(sonFb, "", "");
  listen.of(id)(SAMPLE_OF[id]);
});
const renderSon = () => {
  listen.set(state.son);
  $<HTMLInputElement>("son-on").checked = state.son.on;
  for (const [input, , value] of sliders) {
    input.value = String(value());
    input.nextElementSibling!.textContent = `${input.value} %`;
  }
};
renderSon();

// ---------- Source OBS ----------

// La clé des images privées est dans l'adresse : le champ est masqué, seul « Copier » la donne.
const visages = loadMyVisages(me).catch(() => null);
for (const [input, button, jeu] of [["url", "copy", false], ["url-jeu", "copy-jeu", true]] as const) {
  const el = $<HTMLInputElement>(input);
  const b = $<HTMLButtonElement>(button);
  b.disabled = true;
  void visages.then((key) => {
    el.type = key ? "password" : "text";
    el.value = barreUrl(siteUrl("barre.html"), me, key, jeu);
    b.disabled = false;
    $("url-prive").hidden = !key;
  });
  b.addEventListener("click", () => navigator.clipboard.writeText(el.value).then(() => (b.textContent = "Copié ✓")));
}
$("open-notifs").addEventListener("click", (e) => {
  e.preventDefault();
  window.open(`${appUrl("notifs.html")}?u=${encodeURIComponent(me)}`, "kos-notifs", "width=380,height=560");
});

// ---------- K-OS Défense ----------

const renderDefense = () => {
  const on = defensePresent(state.defenseSeen, serverNow());
  pill("p-defense", on ? "ok" : "", on ? "Ouverte" : "Fermée");
};
setInterval(() => (renderDefense(), renderShields()), 5000);
/** Une ligne, seulement quand il y a un bouclier. */
function renderShields() {
  const now = serverNow();
  const names = (state.effets.boucliers ?? []).filter((s) => now < s.until).map((s) => s.user);
  $("shields").hidden = !names.length;
  $("shields").textContent = `Bouclier prêt contre le prochain bug de : ${names.join(", ")}`;
}
$("stop-all").addEventListener("click", () => {
  // Une pub « Accepter et lancer » qui attendait la fin de l'intrusion ne part pas non plus.
  atelier.patch({ play: null }).catch(() => {});
  faultStore.stopAll().then(() => feedback($("bug-fb"), "ok", "Tout est arrêté, boucliers compris."), (e) => feedback($("bug-fb"), "err", `Arrêt impossible : ${(e as Error).message}`));
});

const faultDriver = new FaultDriver({ world: () => state, now: serverNow, write: (p) => saveBarre(me, p) });

// ---------- État ----------

/** L'état arrive aussi à chaque signal de Défense : on ne redessine que ce qui a changé. */
const drawn = new Map<string, string>();
function ifChanged(key: string, value: unknown, draw: () => void) {
  const v = JSON.stringify(value);
  if (drawn.get(key) === v) return;
  drawn.set(key, v);
  draw();
}

watchBarre(me, (s) => {
  state = s;
  loaded = true;
  void redeemer.setRewards(s.rewards);
  preview.apply(s);
  ifChanged("program", program(), renderProgram);
  ifChanged("bugs", s.rewards, renderBugs);
  ifChanged("son", s.son, renderSon);
  const e = s.event;
  if (e?.kind === "bug" && isBugId(e.text) && isFull(e.text)) redeemer.sawFull(e.at);
  renderDefense();
  ifChanged("shields", s.effets.boucliers, renderShields);
  document.querySelectorAll<HTMLButtonElement>("#intensity button").forEach((b) => b.classList.toggle("on", b.dataset.v === s.intensity));
});

// ---------- Travail de fond (un seul dock à la fois) ----------
// Le dock peut être ouvert deux fois (Cockpit + onglet) : un verrou évite qu'un
// !passer soit appliqué deux fois ou qu'un bug acheté se lance deux fois.

function log(text: string) {
  const li = document.createElement("li");
  li.textContent = `${new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · ${text}`;
  $("log").prepend(li);
  while ($("log").children.length > 30) $("log").lastElementChild!.remove();
}

function describe(c: Command): string {
  return c.op === "skip" ? "!passer" : `${{ add: "!ensuite", remove: "!retirer", set: "!jeu" }[c.op]} ${c.name}`;
}

async function startChat() {
  const channel = await channelName();
  if (typeof channel !== "string" || !channel) return pill("p-chat", "bad", "Chat : aucune chaîne Twitch sur ta fiche");
  connectChat(channel, {
    onMessage: (m) => {
      // D'abord le pirate : pendant une intrusion, l'acheteur n'a besoin d'aucun badge.
      driver.command(m.login, m.text).then(
        (res) => res !== "ignored" && log(`${m.user} : ${m.text.slice(0, 40)}${res === "full" ? " (système saturé)" : ""}`),
        (e) => log(`${m.user} : commande non lancée (${(e as Error).message})`),
      );
      if (!m.broadcaster && !m.moderator) return;
      const c = parseCommand(m.text);
      if (!c || !loaded) return;
      if (c.op === "set" || c.op === "skip") {
        const ordre = c.op === "set" ? pilote.commander(c.name) : pilote.passer();
        return void ordre.then((r) => log(`${m.user} : ${describe(c)} → ${r.texte}`));
      }
      const before = program();
      const p = applyCommand(before, c, newId);
      if (p === before) return log(`${m.user} : ${describe(c)} (rien à changer)`);
      writeProgram(p).then(() => log(`${m.user} : ${describe(c)}`));
    },
    onStatus: (s) => {
      chatOn = s === "connected";
      pill("p-chat", chatOn ? "ok" : s === "closed" ? "bad" : "", `Chat : ${chatOn ? "connecté" : s === "closed" ? "coupé" : "connexion…"}`);
    },
  });
}

async function pollCategory() {
  const session = twitchSession();
  if (!session) {
    titres.lu(null);
    return pill("p-cat", "", "Twitch non connecté (Mon compte)");
  }
  const partieA = Date.now();
  const lu = await lireChaine(helix, session.userId);
  if (!lu) return pill("p-cat", "bad", "Catégorie Twitch : illisible");
  pill("p-cat", "ok", `Catégorie Twitch : ${lu.jeu.name || "aucune"}`);
  titres.lu(lu.titre);
  if (!loaded) return;
  if (await pilote.lue(lu.jeu, partieA).catch(() => false)) log(`Twitch : catégorie « ${lu.jeu.name} »`);
}

const ES: Record<EventSubStatus, ["ok" | "bad" | "", string]> = {
  off: ["", "Achats : Twitch non connecté"],
  connecting: ["", "Achats : connexion…"],
  on: ["ok", "Achats : à l'écoute"],
  error: ["bad", "Achats : Twitch refuse"],
};

// Le travail de fond bat chaque seconde depuis un Web Worker : un dock caché
// derrière le jeu garde son rythme (résultat de l'intrusion, achats en attente).
let waiters: { at: number; resolve: () => void }[] = [];
let nextCatchUp = 0;
function beat() {
  const now = serverNow();
  const due = waiters.filter((w) => w.at <= now);
  waiters = waiters.filter((w) => w.at > now);
  due.forEach((w) => w.resolve());
  if (!loaded) return;
  // Un remboursement refusé ou une lecture ratée ne reste pas bloqué.
  if (now >= nextCatchUp) {
    nextCatchUp = now + 120_000;
    if (twitchSession()) void atelierRedeemer.catchUp();
  }
  void atelierRedeemer.tick().then(atelierPanel.refresh);
  faultDriver.tick().catch((e) => console.warn("pannes", e));
  const trial = state.epreuve;
  epreuveDriver.tick().then(
    (res) => {
      if (res !== "ended" || !trial) return;
      if (trial.result) log(`Surcharge : délestée, bouclier contre ${trial.user}`);
      else log(trial.kind === "surcharge" ? "Surcharge : fusible grillé, bugs doublés 30 s" : `Corruption : ${trial.user} garde les bords`);
    },
    (e) => console.warn("épreuve", e),
  );
  const before = state.intrusion;
  driver.tick().then(
    (res) => {
      if (res === "ended") log(state.intrusion?.result === "pirate" ? `Intrusion : ${state.intrusion.user} a gagné` : "Intrusion : Kashiro a gagné");
      else if (res === "cleared" && !before?.result) log("Intrusion arrêtée sans gagnant");
      void redeemer.release();
    },
    (e) => console.warn("intrusion", e),
  );
}

const redeemer = new BugRedeemer({
  fire: (bug, user) => buyBug(bug, user),
  start: (user, login) => driver.start(user, login),
  epreuve: (kind, user, login) => epreuveDriver.start(kind, user, login),
  blocked,
  busy,
  now: serverNow,
  wait: (ms) => new Promise((resolve) => waiters.push({ at: serverNow() + ms, resolve })),
  resolve: resolveRedemption,
  log,
  manuel: (user, reward) => noterManuel(me, user, reward),
});

function startRedemptions() {
  watchCoupe(me, (on) => void redeemer.setCoupe(on));
  onRedemption((r) => {
    void redeemer.handle(r);
    void atelierRedeemer.handle(r);
  });
  // Twitch ne renvoie pas les achats faits pendant une coupure : on les redemande à chaque retour.
  onEventSubStatus((s) => {
    pill("p-es", ...ES[s]);
    if (s === "on") void atelierRedeemer.catchUp();
  });
}

function startWorker() {
  worker = true;
  $<HTMLFieldSetElement>("prog").disabled = false;
  pill("p-worker", "ok", "Cette page pilote la barre");
  // Dans le programme, c'est toujours le cas.
  $("p-worker").hidden = programme;
  startChat().catch(() => pill("p-chat", "bad", "Chat : fiche illisible"));
  pollCategory();
  setInterval(pollCategory, 30_000);
  onTwitchChange(() => pollCategory());
  startRedemptions();
  startHeartbeat(beat, 1000);
}

const locks = (navigator as Navigator & { locks?: LockManager }).locks;
quandJePilote(me, "live", () => {
  if (!locks) return startWorker();
  pill("p-worker", "", "Une autre page ouverte pilote la barre");
  for (const id of ["p-cat", "p-chat", "p-es"]) $(id).hidden = true;
  tenirVerrou(`kos.barre.worker.${me}`, () => {
    for (const id of ["p-cat", "p-chat", "p-es"]) $(id).hidden = false;
    startWorker();
  });
});
