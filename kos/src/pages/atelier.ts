import "../theme.css";
import { onAuthStateChanged, signInAnonymously, type User } from "firebase/auth";
import { get, ref } from "firebase/database";
import { auth, db } from "../firebase";
import { demoAtelier, firebaseAtelier, type Mine } from "../atelier/data";
import { emptyOf, mountBugForm } from "../atelier/form";
import { creationFixe } from "../atelier/fixe";
import { IDEAS, TYPES, adOf, bitsInPlace, contenuProblem, isIdea, petitOf, readContenu, titleOf, viewerStep, type AtelierSettings, type BugType, type Contenu, type Status, type Step } from "../atelier/model";
import { PETIT_IDEAS, isPetitIdea } from "../atelier/petit";
import { pubFixe } from "../barre/fx/pubFixe";
import { icon } from "../barre/fx/theme";
import { serverNow } from "../relog/serverTime";
import { CODE_TTL, makeCode } from "../viewers/code";

// L'Atelier : atelier.html?u={membre}. Un viewer choisit son bug, l'écrit, reçoit un code, achète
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
$("intro").textContent = `Crée un bug pour le stream de ${chez}`;
$("how").textContent = `Tu reçois un code à coller dans la récompense « Créer un bug » (points de chaîne). ${chez} lit ton bug avant de le montrer, signé de ton pseudo. Si c'est non, tes points sont rendus.`;
document.title = `L'Atelier · ${chez}`;
const store = demo ? demoAtelier() : firebaseAtelier(actor);

// ---------- Brouillon, gardé sur cet appareil ----------

const KEY = `kos.atelier.brouillon.${actor}`;
/** Le type choisi, et ce qui est écrit pour chacun. */
const texts = Object.fromEntries(TYPES.map((t) => [t.id, emptyOf(t.id)])) as Record<BugType, Contenu>;
let type: BugType = "pub";
let seenAt = 0;
try {
  const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  // Avant les petits textes, le brouillon était une seule pub.
  if (v.ad) texts.pub = readContenu({ ad: v.ad });
  for (const t of TYPES) {
    const c = readContenu(v.texts?.[t.id]);
    if (v.texts?.[t.id] && (c.petit?.type ?? "pub") === t.id) texts[t.id] = c;
  }
  if (TYPES.some((t) => t.id === v.type)) type = v.type;
  if (typeof v.seenAt === "number") seenAt = v.seenAt;
} catch {
  // Brouillon illisible : on repart de zéro.
}
const keep = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ type, texts, seenAt }));
  } catch {
    // Navigation privée : la page marche, sans garder le brouillon.
  }
};
const info = () => TYPES.find((t) => t.id === type)!;
/** Les champs obligatoires, un par un. */
const needs = (c: Contenu) => (c.petit ? [c.petit.text, ...(c.petit.type === "captcha" ? [...c.petit.choices!, c.petit.good !== undefined] : [])] : [c.ad.title, c.ad.text, c.ad.cta]);
/** Quelque chose de facultatif est rempli. */
const extra = (c: Contenu) => (c.petit ? !!(c.petit.more || c.petit.loads || c.petit.patch !== undefined) : !!(c.ad.bits.length || c.ad.star || c.ad.face));
const isOurs = (c: Contenu) => (c.petit ? isPetitIdea(c.petit) : isIdea(c.ad));

function draw() {
  const c = readContenu(texts[type]);
  // La barre se charge avec les champs écrits ; pleine, elle allume le bouton.
  const parts = needs(c);
  const done = parts.filter(Boolean).length;
  $("charge").dataset.n = String(Math.floor((done / parts.length) * 3));
  $("send").classList.toggle("ready", done === parts.length);
  $("idea").hidden = $("edit").hidden;
  $("undo").hidden = $("edit").hidden || !own[type];
  const full = shownBug();
  if (full.ad) {
    const id = document.activeElement?.id.match(/-bit(\d)$/);
    const ad = adOf({ ...full, by: ME })!;
    pubFixe($("view"), { ...ad, bits: bitsInPlace(texts.pub.ad!.bits, ad.bits) }, !$("fields").querySelector("details")!.open, id ? Number(id[1]) : -1);
  } else creationFixe($("view"), full, ME);
  film?.stop();
}
const ME = "ton pseudo";
const WAITING = { popup: "Ton message", maj: "Ta note", bleu: "ta cause", captcha: "Ta question ?", scan: "ton_fichier.exe … ce qu'on y trouve" };
/** Le bug comme sur le stream ; les champs vides ont un texte d'attente. */
function shownBug(): Contenu {
  const { ad, petit } = readContenu(texts[type]);
  if (petit) return { petit: { ...petit, text: petit.text || WAITING[petit.type], ...(petit.choices && { choices: petit.choices.map((c, i) => c || `Réponse ${i + 1}`) as typeof petit.choices, good: petit.good ?? 0 }) } };
  return { ad: { ...ad!, title: ad!.title || "Ton titre", text: ad!.text || "Le texte de ta pub.", cta: ad!.cta || "Ton bouton" } };
}
/** Ce que le viewer avait écrit avant de demander une idée. */
const own: Partial<Record<BugType, Contenu>> = {};
let film: { stop(): void } | null = null;
/** Les champs du type choisi, avec ce qui y était écrit. */
const mount = () => {
  const f = mountBugForm($("fields"), texts[type], () => {
    texts[type] = f.value();
    keep();
    draw();
    say("");
  });
  // Pub, volet ouvert : l'aperçu montre toute la scène, eux compris.
  $("fields").querySelector("details")?.addEventListener("toggle", draw);
  return f;
};
let form = mount();
/** Remplace le texte du type choisi. */
const write = (c: Contenu) => {
  texts[type] = c;
  form.set(c);
  keep();
  say("");
};

$("types").insertAdjacentHTML("beforeend", TYPES.map((t) => `<label><input type="radio" name="type" value="${t.id}" /><span>${t.label}</span></label>`).join(""));
$("types").querySelector<HTMLInputElement>(`[value=${type}]`)!.checked = true;
$("types").addEventListener("change", (e) => {
  type = (e.target as HTMLInputElement).value as BugType;
  form = mount();
  keep();
  say("");
  draw();
});

// L'autocollant qu'on écrit ressort dans l'aperçu.
$("fields").addEventListener("focusin", (e) => (e.target as HTMLElement).closest(".bf-bits") && draw());
$("fields").addEventListener("focusout", (e) => (e.target as HTMLElement).closest(".bf-bits") && setTimeout(draw));
// Le clavier du téléphone s'ouvre après le toucher : le champ remonte au-dessus de lui.
addEventListener("resize", () => document.activeElement?.closest(".bf-line") && document.activeElement.scrollIntoView({ block: "nearest" }));

const ideas = Object.fromEntries(TYPES.map((t) => [t.id, t.id === "pub" ? IDEAS.map((ad) => ({ ad })) : PETIT_IDEAS[t.id].map((petit) => ({ petit }))])) as Record<BugType, Contenu[]>;
let idea = Math.floor(Math.random() * 100);
$("idea").addEventListener("click", () => {
  const c = readContenu(texts[type]);
  if (!isOurs(c) && (needs(c).some(Boolean) || extra(c))) own[type] = texts[type];
  write(ideas[type][++idea % ideas[type].length]);
  draw();
});

$("undo").addEventListener("click", () => {
  write(own[type]!);
  delete own[type];
  draw();
});

// ---------- L'animation du stream, dans l'aperçu ----------

let screen: Promise<(c: Contenu) => { done: Promise<void>; stop(): void }> | null = null;
/** Le vrai écran du stream, chargé au premier essai seulement. */
const loadScreen = () =>
  (screen ??= (async () => {
    const [{ mountBarre }, { DEFAULT_BARRE }] = await Promise.all([import("../barre/barreDisplay"), import("../barre/model")]);
    const stage = document.createElement("div");
    const box = $("film");
    box.append(stage);
    const barre = mountBarre(stage, "", { live: false, jeu: true, son: true });
    barre.apply({ ...DEFAULT_BARRE, intensity: matchMedia("(prefers-reduced-motion: reduce)").matches ? "reduced" : DEFAULT_BARRE.intensity });
    // L'aperçu d'un captcha est plus haut que l'écran du stream : il se place au milieu.
    new ResizeObserver(() => {
      const s = box.clientWidth / 1920;
      stage.style.transform = `translateY(${Math.max(0, (box.clientHeight - 1080 * s) / 2)}px) scale(${s})`;
    }).observe(box);
    return (c: Contenu) => ({ done: barre.bug(info().bug, ME, { now: true, quiet: true, variant: c.petit?.patch, ad: adOf({ ...c, by: ME }) ?? undefined, petit: petitOf({ ...c, by: ME }) ?? undefined }), stop: barre.stop });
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
    const run = start(shownBug());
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
const WHY: Record<string, string> = { closed: "L'Atelier vient de fermer.", full: "Trop de bugs attendent déjà. Réessaie plus tard.", banned: "L'Atelier n'est pas ouvert pour toi.", dup: "Tu as déjà un bug en attente." };

function result(s: Status): string {
  if (s.state === "ok" || s.state === "fixed")
    return `<p class="big">${s.state === "ok" ? "Accepté !" : "Accepté, avec une petite correction."}</p><p>${s.live ? "Il passe sur le stream dès que possible. Ensuite, il peut" : "Il peut maintenant"} sortir au hasard. Pour le faire passer à coup sûr, achète « ${esc(info().reward)} ».</p>`;
  if (s.state === "no") return `<p class="big">Refusé.</p><p>${s.back === undefined ? "Tes points vont être rendus." : s.back ? "Tes points sont rendus." : `Si tes points ne sont pas revenus, demande à ${esc(chez)}.`}</p>`;
  return `<p class="big">${WHY[s.why ?? ""] ?? "Achat impossible."}</p><p>Tes points sont rendus.</p>`;
}

function stepHtml(step: Step): string {
  const edit = `<button type="button" class="link" data-do="edit">Modifier mon bug</button>`;
  switch (step) {
    case "banned":
      return `<p class="big">L'Atelier n'est pas ouvert pour toi.</p>`;
    case "closed":
      return `<p class="big">L'Atelier est fermé.</p><p>N'achète rien maintenant. Tu peux déjà préparer ton bug, il reste sur cet appareil.</p>`;
    case "code":
      return `<p class="big">Voici ton code</p><div class="at-code"><b>${[...mine!.draft!.code].map((c, i) => `<i style="--i:${i}">${esc(c)}</i>`).join("")}</b><button type="button" data-do="copy">Copier</button></div>
        <p>Achète « Créer un bug » sur la chaîne de ${esc(chez)} et colle ce code. La réponse s'affichera ici.</p>
        <p class="note">Valable jusqu'à ${hour(mine!.draft!.at + CODE_TTL)}. Ne change plus ton bug après l'achat.</p>${edit}`;
    case "expired":
      return `<p class="big">Ce code est trop vieux.</p><p>Si tu as acheté à temps, attends la réponse ici. Un achat fait trop tard est remboursé : prends un nouveau code.</p>
        <button type="button" class="primary" data-do="send">Nouveau code</button>${edit}`;
    case "pending":
      return `<p class="big">Reçu ! ${esc(chez)} va le lire.</p><p>Tu peux fermer la page et revenir plus tard avec cet appareil.</p>`;
    case "result":
      return `${result(mine!.status!)}<button type="button" class="primary" data-do="again">Créer un autre bug</button>`;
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
  // Après l'envoi, le bug reste à l'écran (sauf si cet appareil ne l'a plus).
  const kept = !!titleOf(readContenu(texts[type]));
  $("top").hidden = !writing;
  $("pub").hidden = step === "banned" || (!writing && !kept);
  if (writing || kept) draw();
  if (writing !== before) scrollTo(0, 0);
  // Parti à l'instant : l'image se coupe et la fenêtre du code s'ouvre.
  $("flow").classList.toggle("sent", before && !writing);
}

const late = (ms: number) => new Promise<never>((_, no) => setTimeout(() => no(new Error("délai")), ms));

async function send() {
  if (sending) return;
  const c = readContenu(texts[type]);
  const p = contenuProblem(c) ?? (isOurs(c) ? { field: c.petit ? "text" : "title", text: "C'est notre exemple : change-le un peu pour qu'il soit à toi." } : null);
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
    await Promise.race([store.saveDraft(uid, makeCode(), c), late(12_000)]);
    editing = false;
    delete own[type];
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
    // Refusé ou remboursé : le texte reste, pour corriger et recommencer.
    if (state === "ok" || state === "fixed") write(emptyOf(type));
    keep();
  }
  if (what) {
    editing = true;
    update();
    $("types").querySelector<HTMLInputElement>("input:checked")?.focus({ preventScroll: true });
  }
});

store.watchSettings((s) => ((settings = s), update()));
store.watchMine(uid, (m) => ((mine = m), update()));
setInterval(update, 1000);
if (import.meta.env.DEV && demo) (await import("../atelier/demo")).mountAtelierDemo(store, location.href);
