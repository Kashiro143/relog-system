import "../prefs";
import "../theme.css";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  auth,
  authErrorMessage,
  claimInviteCode,
  inviteCodeState,
  readInviteCode,
  resolveMember,
  signInWithGoogle,
  signOut,
} from "../auth";
import { appUrl } from "../appUrl";

// Page d'arrivée d'un lien d'invitation : rejoindre.html?code=…
// 1. connexion Google (n'importe quel compte) · 2. nom, couleur, chaîne · 3. bienvenue → OBS.
// L'adresse e-mail n'est jamais affichée (la page peut être ouverte en live).

const PALETTE = ["#00d4ff", "#3dffb0", "#ffd34d", "#ff9f1c", "#ff4757", "#ff5fd2", "#a46bff", "#ffffff"];
const code = (new URLSearchParams(window.location.search).get("code") ?? "").trim().toLowerCase();
const view = document.getElementById("view")!;
const sub = document.getElementById("sub")!;

function step(n: number) {
  for (let i = 1; i <= 3; i++) document.getElementById(`s${i}`)!.classList.toggle("on", i <= n);
}

function esc(t: string) {
  return t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function showMessage(title: string, text: string, opts: { switchAccount?: boolean; home?: boolean } = {}) {
  sub.textContent = title;
  view.innerHTML = `<p class="msg">${esc(text)}</p><div class="actions">${opts.home ? `<a class="btn" href="${appUrl("")}">Accueil</a>` : ""}${opts.switchAccount ? `<button id="switch">Changer de compte Google</button>` : ""}</div>`;
  view.querySelector("#switch")?.addEventListener("click", async () => {
    await signOut();
    showSignIn();
  });
}

function showSignIn() {
  step(1);
  sub.textContent = "Kashiro t'invite à rejoindre le Re:log : watch-party, salons, tableau blanc et overlays OBS partagés.";
  view.innerHTML = `
    <p class="msg">Connecte-toi avec ton compte Google (celui que tu veux). Ton adresse ne sera jamais affichée à l'écran.</p>
    <button id="google">Se connecter avec Google</button>`;
  const btn = view.querySelector<HTMLButtonElement>("#google")!;
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      await signInWithGoogle();
      await afterSignIn(auth.currentUser!);
    } catch (err) {
      view.querySelector(".msg.err")?.remove();
      view.insertAdjacentHTML("beforeend", `<p class="msg err">${esc(authErrorMessage(err))}</p>`);
      btn.disabled = false;
    }
  });
}

async function afterSignIn(user: User) {
  view.innerHTML = `<p class="msg">Vérification du lien…</p>`;
  const member = await resolveMember(user);
  if (member.actorId) {
    step(3);
    showMessage("Tu fais déjà partie du Re:log", "Ce compte Google est déjà lié à un membre. Tu n'as rien à faire de plus.", { home: true, switchAccount: true });
    view.querySelector(".actions")!.insertAdjacentHTML("afterbegin", `<a class="btn primary" href="${appUrl("obs.html")}">Installer OBS</a>`);
    return;
  }
  let invite;
  try {
    invite = await readInviteCode(code);
  } catch {
    invite = null;
  }
  if (!invite) return showMessage("Lien introuvable", "Ce lien d'invitation n'existe pas ou a été supprimé. Demande un nouveau lien à Kashiro.", { home: true });
  const state = inviteCodeState(invite);
  if (state === "used") return showMessage("Lien déjà utilisé", "Chaque lien ne sert qu'une fois, et celui-ci a déjà servi. Si c'était toi avec un autre compte Google, change de compte ; sinon demande un nouveau lien.", { switchAccount: true });
  if (state === "revoked") return showMessage("Lien annulé", "Kashiro a annulé ce lien. Demande-lui-en un nouveau.", { home: true });
  if (state === "expired") return showMessage("Lien expiré", "Ce lien n'est plus valable (7 jours maximum). Demande un nouveau lien à Kashiro.", { home: true });
  showProfileForm(user);
}

function showProfileForm(user: User) {
  step(2);
  sub.textContent = "Dernière étape : comment veux-tu apparaître dans le Re:log ?";
  let color = PALETTE[Math.floor(Math.random() * 7)];
  view.innerHTML = `
    <div class="preview" id="preview"><span class="dot" id="dot"></span><div><b id="p-name"></b><small id="p-twitch"></small></div></div>
    <form class="stack" id="form">
      <div class="field"><label for="name">Nom affiché</label><input id="name" maxlength="24" required autocomplete="off" placeholder="ex : Reindal" /></div>
      <div class="field"><span class="field-label">Ta couleur (dessins, laser, pastilles)</span><div class="swatches" id="swatches"></div></div>
      <div class="field"><label for="twitch">Ta chaîne Twitch (facultatif)</label><input id="twitch" maxlength="40" autocomplete="off" placeholder="ex : reindal_tv" /></div>
      <button class="primary" type="submit" id="go">Rejoindre le Re:log</button>
      <p class="who">Connecté avec Google · <a href="#" id="switch">changer de compte</a></p>
    </form>`;
  const name = view.querySelector<HTMLInputElement>("#name")!;
  const twitch = view.querySelector<HTMLInputElement>("#twitch")!;
  name.value = (user.displayName ?? "").slice(0, 24);

  const cleanTwitch = () =>
    twitch.value
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\/(www\.)?twitch\.tv\//, "")
      .replace(/^@/, "")
      .replace(/\/.*$/, "");

  const render = () => {
    const n = name.value.trim() || "Ton nom";
    view.querySelector("#p-name")!.textContent = n;
    view.querySelector("#p-twitch")!.textContent = cleanTwitch() ? `twitch.tv/${cleanTwitch()}` : "pas de chaîne indiquée";
    const dot = view.querySelector<HTMLElement>("#dot")!;
    dot.textContent = n.slice(0, 1).toUpperCase();
    view.querySelector<HTMLElement>("#preview")!.style.setProperty("--c", color);
    dot.style.setProperty("--c", color);
  };

  const renderSwatches = () => {
    const box = view.querySelector("#swatches")!;
    box.replaceChildren();
    for (const c of PALETTE) {
      const b = document.createElement("button");
      b.type = "button";
      b.style.setProperty("--c", c);
      b.setAttribute("aria-label", `Couleur ${c}`);
      b.className = c === color ? "on" : "";
      b.addEventListener("click", () => {
        color = c;
        renderSwatches();
        render();
      });
      box.appendChild(b);
    }
    const custom = document.createElement("input");
    custom.type = "color";
    custom.value = color;
    custom.setAttribute("aria-label", "Choisir une autre couleur");
    custom.addEventListener("input", () => {
      color = custom.value;
      box.querySelectorAll("button").forEach((b) => b.classList.remove("on"));
      render();
    });
    box.appendChild(custom);
  };

  renderSwatches();
  render();
  name.addEventListener("input", render);
  twitch.addEventListener("input", render);
  view.querySelector("#switch")!.addEventListener("click", async (e) => {
    e.preventDefault();
    await signOut();
    showSignIn();
  });

  const form = view.querySelector<HTMLFormElement>("#form")!;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    form.querySelector(".msg.err")?.remove();
    const fail = (t: string) => form.querySelector(".who")!.insertAdjacentHTML("beforebegin", `<p class="msg err">${esc(t)}</p>`);
    const n = name.value.trim();
    const t = cleanTwitch();
    if (!n) return fail("Choisis un nom.");
    if (t && !/^[a-z0-9_]{3,25}$/.test(t)) return fail("Ce nom de chaîne Twitch n'a pas l'air valide (lettres, chiffres et _ seulement).");
    const go = form.querySelector<HTMLButtonElement>("#go")!;
    go.disabled = true;
    go.textContent = "Création de ton profil…";
    try {
      await claimInviteCode(user.email ?? "", code, { name: n, color, twitch: t || undefined });
      showWelcome(n);
    } catch {
      go.disabled = false;
      go.textContent = "Rejoindre le Re:log";
      fail("Impossible d'utiliser ce lien : il vient peut-être d'être utilisé, annulé ou a expiré. Recharge la page pour vérifier.");
    }
  });
}

function showWelcome(name: string) {
  step(3);
  sub.textContent = `Bienvenue dans le Re:log, ${name} !`;
  view.innerHTML = `
    <p class="msg ok">Ton profil est créé. Il ne reste qu'à installer les scènes et sources dans ton OBS : le K-OS le fait pour toi en quelques clics.</p>
    <div class="actions"><a class="btn primary" href="${appUrl("obs.html")}">Installer mes scènes OBS →</a></div>
    <div class="actions"><a class="btn" href="${appUrl("compte.html")}">Mon compte</a><a class="btn" href="${appUrl("")}">Accueil</a></div>`;
}

if (!code) {
  showMessage("Lien incomplet", "Ce lien d'invitation est incomplet. Recopie le lien entier que Kashiro t'a envoyé.", { home: true });
} else {
  const stop = onAuthStateChanged(auth, (user) => {
    stop();
    if (user) afterSignIn(user).catch(() => showMessage("Erreur", "Impossible de vérifier le lien. Vérifie ta connexion et recharge la page.", { home: true }));
    else showSignIn();
  });
}
