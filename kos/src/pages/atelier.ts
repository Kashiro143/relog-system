import "../theme.css";
import { onAuthStateChanged, signInAnonymously, type User } from "firebase/auth";
import { get, ref } from "firebase/database";
import { auth, db } from "../firebase";
import { demoAtelier, firebaseAtelier, type Mine } from "../atelier/data";
import { mountAdForm } from "../atelier/form";
import { IDEAS, adOf, adProblem, bitsInPlace, cleanAd, isIdea, viewerStep, type AtelierSettings, type Status, type Step, type ViewerAd } from "../atelier/model";
import type { Ad } from "../barre/bugContent";
import { pubFixe } from "../barre/fx/pubFixe";
import { icon } from "../barre/fx/theme";
import { serverNow } from "../relog/serverTime";
import { CODE_TTL, makeCode } from "../viewers/code";

// L'Atelier : atelier.html?u={membre}. Un viewer écrit sa pub, reçoit un code, achète
// la récompense avec, puis suit la réponse ici. Connexion anonyme, comme instance.html.
// ?demo=1 en développement : la page et la zone du dock, sans Firebase ni Twitch.

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const q = new URLSearchParams(location.search);
const demo = import.meta.env.DEV && q.get("demo") === "1";
const actor = demo ? "demo" : (q.get("u") ?? "");

function stop(text: string): never {
  $("boot").textContent = text;
  throw new Error(text);
}

let chez = "Kashiro";
let uid = "demo";
if (!demo) {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(actor)) stop("Lien incomplet : reprends celui de la récompense.");
  const name = (await get(ref(db, `registry/users/${actor}/name`)).catch(() => null))?.val();
  if (typeof name !== "string" || !name) stop("Cette page n'existe pas (chaîne inconnue).");
  chez = name;
  let user = await new Promise<User | null>((res) => {
    const off = onAuthStateChanged(auth, (u) => (off(), res(u)));
  });
  if (!user) {
    try {
      user = (await signInAnonymously(auth)).user;
    } catch {
      stop("Connexion impossible. Recharge la page.");
    }
  }
  uid = user!.uid;
}
$("intro").textContent = `Écris une fausse pub pour le stream de ${chez}`;
$("how").textContent = `Tu reçois un code à coller dans la récompense « Créer une pub » (points de chaîne). ${chez} lit ta pub avant de la montrer, signée de ton pseudo. Si c'est non, tes points sont rendus.`;
document.title = `L'Atelier · ${chez}`;
const store = demo ? demoAtelier() : firebaseAtelier(actor);

// ---------- Brouillon, gardé sur cet appareil ----------

const KEY = `kos.atelier.brouillon.${actor}`;
const EMPTY = cleanAd(null);
const saved = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
    return { ad: cleanAd(v.ad), seenAt: typeof v.seenAt === "number" ? v.seenAt : 0 };
  } catch {
    return { ad: EMPTY, seenAt: 0 };
  }
})();
let seenAt = saved.seenAt;
const keep = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ad: form.value(), seenAt }));
  } catch {
    // Navigation privée : la page marche, sans garder le brouillon.
  }
};

function draw() {
  const ad = cleanAd(form.value());
  // Chaque champ écrit charge un segment du bouton ; les trois l'allument.
  const parts = [ad.title, ad.text, ad.cta].filter(Boolean).length;
  $("charge").dataset.n = String(parts);
  $("send").classList.toggle("ready", parts === 3);
  $("idea").hidden = $("edit").hidden;
  $("undo").hidden = $("edit").hidden || !own;
  const full = shownAd();
  const id = document.activeElement?.id.match(/-bit(\d)$/);
  pubFixe($("view"), { ...full, bits: bitsInPlace(form.value().bits, full.bits) }, !$("fields").querySelector("details")!.open, id ? Number(id[1]) : -1);
  film?.stop();
}
/** La pub comme sur le stream ; les champs vides ont un texte d'attente. */
function shownAd(): Ad {
  const ad = cleanAd(form.value());
  return adOf({ ad: { ...ad, title: ad.title || "Ton titre", text: ad.text || "Le texte de ta pub.", cta: ad.cta || "Ton bouton" }, by: "ton pseudo" })!;
}
/** Ce que le viewer avait écrit avant de demander une idée. */
let own: ViewerAd | null = null;
let film: { stop(): void } | null = null;
const form = mountAdForm($("fields"), saved.ad, () => {
  keep();
  draw();
  say("");
});
// Autocollants ouverts : l'aperçu montre toute la scène, eux compris.
$("fields").querySelector("details")!.addEventListener("toggle", draw);
// Et celui qu'on écrit ressort dans l'aperçu.
$("fields").addEventListener("focusin", (e) => (e.target as HTMLElement).closest(".ad-bits") && draw());
$("fields").addEventListener("focusout", (e) => (e.target as HTMLElement).closest(".ad-bits") && setTimeout(draw));
// Le clavier du téléphone s'ouvre après le toucher : le champ remonte au-dessus de lui.
addEventListener("resize", () => document.activeElement?.closest(".ad-line") && document.activeElement.scrollIntoView({ block: "nearest" }));

let idea = Math.floor(Math.random() * IDEAS.length);
$("idea").addEventListener("click", () => {
  const now = form.value();
  const ad = cleanAd(now);
  if (!isIdea(ad) && (ad.title || ad.text || ad.cta || ad.bits.length)) own = now;
  idea = (idea + 1) % IDEAS.length;
  form.set(IDEAS[idea]);
  keep();
  say("");
  draw();
});

$("undo").addEventListener("click", () => {
  form.set(own!);
  own = null;
  keep();
  say("");
  draw();
});

// ---------- L'animation du stream, dans l'aperçu ----------

let screen: Promise<(ad: Ad) => { done: Promise<void>; stop(): void }> | null = null;
/** Le vrai écran du stream, chargé au premier essai seulement. */
const loadScreen = () =>
  (screen ??= (async () => {
    const [{ mountBarre }, { DEFAULT_BARRE }] = await Promise.all([import("../barre/barreDisplay"), import("../barre/model")]);
    const stage = document.createElement("div");
    $("film").append(stage);
    const barre = mountBarre(stage, "", { live: false, jeu: true, son: true });
    barre.apply({ ...DEFAULT_BARRE, intensity: matchMedia("(prefers-reduced-motion: reduce)").matches ? "reduced" : DEFAULT_BARRE.intensity });
    new ResizeObserver(() => (stage.style.transform = `scale(${$("film").clientWidth / 1920})`)).observe($("film"));
    return (ad: Ad) => ({ done: barre.bug("fakead", "", { now: true, quiet: true, ad }), stop: barre.stop });
  })());
let asked = 0;
$("play").addEventListener("click", async () => {
  if (film) return film.stop();
  const mine = ++asked;
  const end = () => {
    if (mine !== asked) return;
    asked++;
    film = null;
    $("film").hidden = true;
    $("play").textContent = "Voir l'animation";
  };
  film = { stop: end };
  $("play").textContent = "Arrêter";
  try {
    const start = await loadScreen();
    // Arrêtée pendant le chargement.
    if (mine !== asked) return;
    $("film").hidden = false;
    const run = start(shownAd());
    film = { stop: () => (run.stop(), end()) };
    await run.done;
  } catch {
    screen = null;
    $("film").replaceChildren();
  }
  end();
});

$("send-icon").innerHTML = icon("power");

// ---------- Étapes ----------

let settings: AtelierSettings | null = null;
let mine: Mine | null = null;
let editing = false;
let sending = false;
let shown = "";

const say = (text: string) => {
  $("fb").className = text ? "feedback err" : "feedback";
  $("fb").textContent = text;
};
const hour = (at: number) => new Date(at - serverNow() + Date.now()).toLocaleTimeString("fr-FR", { hour: "numeric", minute: "2-digit" }).replace(":", " h ");
const WHY: Record<string, string> = { closed: "L'Atelier vient de fermer.", full: "Trop de pubs attendent déjà. Réessaie plus tard.", banned: "L'Atelier n'est pas ouvert pour toi.", dup: "Tu as déjà une pub en attente." };

function result(s: Status): string {
  if (s.state === "ok" || s.state === "fixed")
    return `<p class="big">${s.state === "ok" ? "Acceptée !" : "Acceptée, avec une petite correction."}</p><p>${s.live ? "Elle passe sur le stream dès que possible. Ensuite, elle" : "Elle"} rejoint les fausses pubs du stream et peut sortir au hasard. Pour en faire passer une à toi, achète « Fausse pub ».</p>`;
  if (s.state === "no") return `<p class="big">Refusée.</p><p>${s.back === undefined ? "Tes points vont être rendus." : s.back ? "Tes points sont rendus." : `Si tes points ne sont pas revenus, demande à ${esc(chez)}.`}</p>`;
  return `<p class="big">${WHY[s.why ?? ""] ?? "Achat impossible."}</p><p>Tes points sont rendus.</p>`;
}

function stepHtml(step: Step): string {
  const edit = `<button type="button" class="link" data-do="edit">Modifier ma pub</button>`;
  switch (step) {
    case "banned":
      return `<p class="big">L'Atelier n'est pas ouvert pour toi.</p>`;
    case "closed":
      return `<p class="big">L'Atelier est fermé.</p><p>N'achète rien maintenant. Tu peux déjà préparer ta pub, elle reste sur cet appareil.</p>`;
    case "code":
      return `<p class="big">Voici ton code</p><div class="at-code"><b>${[...mine!.draft!.code].map((c, i) => `<i style="--i:${i}">${esc(c)}</i>`).join("")}</b><button type="button" data-do="copy">Copier</button></div>
        <p>Achète « Créer une pub » sur la chaîne de ${esc(chez)} et colle ce code. La réponse s'affichera ici.</p>
        <p class="note">Valable jusqu'à ${hour(mine!.draft!.at + CODE_TTL)}. Ne change plus ta pub après l'achat.</p>${edit}`;
    case "expired":
      return `<p class="big">Ce code est trop vieux.</p><p>Si tu as acheté à temps, attends la réponse ici. Un achat fait trop tard est remboursé : prends un nouveau code.</p>
        <button type="button" class="primary" data-do="send">Nouveau code</button>${edit}`;
    case "pending":
      return `<p class="big">Reçue ! ${esc(chez)} va la lire.</p><p>Tu peux fermer la page et revenir plus tard avec cet appareil.</p>`;
    case "result":
      return `${result(mine!.status!)}<button type="button" class="primary" data-do="again">Créer une autre pub</button>`;
    case "edit":
      return "";
  }
}

/** La fenêtre K-OS autour du message : onglet noir, rayures, filet. */
const win = (html: string) => `<div class="at-tab">${icon("fleches")}<span>L'Atelier</span><i class="at-hz" aria-hidden="true"></i></div><div class="at-pan">${html}</div>`;
const tone = (step: Step) => (step === "result" ? (mine!.status!.state === "ok" || mine!.status!.state === "fixed" ? "good" : "bad") : step === "pending" ? "wait" : step === "banned" || step === "closed" ? "bad" : "");

function update() {
  if (!settings || !mine) return;
  const step = viewerStep({ on: settings.on, banned: mine.banned, editing, draftAt: mine.draft?.at ?? null, status: mine.status, seenAt }, serverNow());
  const code = stepHtml(step);
  if (`${step}${code}` === shown) return;
  shown = `${step}${code}`;
  $("boot").hidden = true;
  $("step").hidden = !code;
  $("step").innerHTML = code && win(code);
  $("step").className = `at-step ${tone(step)}`.trim();
  $("flow").hidden = false;
  const writing = step === "edit" || step === "closed";
  const before = !$("edit").hidden;
  $("edit").hidden = !writing;
  $<HTMLButtonElement>("send").disabled = step === "closed" || sending;
  $("flow").classList.toggle("writing", writing);
  // Après l'envoi, la pub reste à l'écran (sauf si cet appareil ne l'a plus).
  const kept = !!cleanAd(form.value()).title;
  $("top").hidden = !writing;
  $("pub").hidden = step === "banned" || (!writing && !kept);
  if (writing || kept) draw();
  if (writing !== before) scrollTo(0, 0);
  // Partie à l'instant : la pub se coupe et la fenêtre du code s'ouvre.
  $("flow").classList.toggle("sent", before && !writing);
}

const late = (ms: number) => new Promise<never>((_, no) => setTimeout(() => no(new Error("délai")), ms));

async function send() {
  if (sending) return;
  const ad: ViewerAd = cleanAd(form.value());
  const p = adProblem(ad) ?? (isIdea(ad) ? { field: "title" as const, text: "C'est notre exemple : change-le un peu pour qu'il soit à toi." } : null);
  if (p) {
    editing = true;
    update();
    return form.problem(p);
  }
  sending = true;
  editing = true;
  update();
  $<HTMLButtonElement>("send").disabled = true;
  $("send").classList.add("busy");
  $("send-text").textContent = "Envoi…";
  say("");
  try {
    await Promise.race([store.saveDraft(uid, makeCode(), ad), late(12_000)]);
    editing = false;
    own = null;
  } catch {
    say("Envoi impossible, réessaie.");
  }
  sending = false;
  $("send").classList.remove("busy");
  $("send-text").textContent = "Recevoir mon code";
  $<HTMLButtonElement>("send").disabled = !settings?.on;
  update();
}

$("edit").addEventListener("submit", (e) => {
  e.preventDefault();
  void send();
});
$("step").addEventListener("click", (e) => {
  const what = (e.target as HTMLElement).closest<HTMLElement>("[data-do]")?.dataset.do;
  if (what === "send") return void send();
  if (what === "copy") {
    const b = (e.target as HTMLElement).closest("button")!;
    return void navigator.clipboard.writeText(mine!.draft!.code).then(() => (b.textContent = "Copié ✓"), () => (b.textContent = "Copie-le à la main"));
  }
  if (what === "again") {
    const { state, at } = mine!.status!;
    seenAt = at;
    // Refusée ou remboursée : le texte reste, pour corriger et recommencer.
    if (state === "ok" || state === "fixed") form.set(EMPTY);
    keep();
  }
  if (what) {
    editing = true;
    update();
    $("fields").querySelector<HTMLInputElement>("input:checked, input")?.focus({ preventScroll: true });
  }
});

store.watchSettings((s) => ((settings = s), update()));
store.watchMine(uid, (m) => ((mine = m), update()));
setInterval(update, 1000);
if (import.meta.env.DEV && demo) (await import("../atelier/demo")).mountAtelierDemo(store, location.href);
