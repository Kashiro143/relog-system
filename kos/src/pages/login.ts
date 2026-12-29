import "../prefs";
import "../theme.css";
import { isTauri } from "@tauri-apps/api/core";
import { onAuthStateChanged } from "firebase/auth";
import { auth, authErrorMessage, resolveMember, safeNext, signInParNavigateur, signInWithGoogle, signOut } from "../auth";

const view = document.getElementById("view")!;
const sub = document.getElementById("sub")!;
const next = safeNext(new URLSearchParams(window.location.search).get("next"));

function message(kind: "ok" | "err", text: string) {
  view.querySelector(".msg")?.remove();
  const el = document.createElement("p");
  el.className = `msg ${kind}`;
  el.textContent = text;
  view.appendChild(el);
}

function showSignInButton() {
  sub.textContent = "Connexion au collectif Re:log";
  view.innerHTML = `<button id="google">Se connecter avec Google</button>`;
  const btn = view.querySelector<HTMLButtonElement>("#google")!;
  /** Dernier essai lancé : lui seul affiche une erreur ou ouvre la suite. */
  let essai = 0;
  const connecter = async (moyen: () => Promise<void>) => {
    const moi = ++essai;
    try {
      await moyen();
      if (moi !== essai) return;
      const member = await resolveMember(auth.currentUser!);
      if (!member.actorId && !member.isOwner && !member.ownerUnclaimed) {
        await signOut();
        message("err", `${member.email} n'est pas invitée. Demande à Kashiro de l'ajouter dans la page Membres.`);
        return;
      }
      window.location.replace(next);
    } catch (err) {
      if (moi === essai) message("err", typeof err === "string" ? err : authErrorMessage(err));
    }
  };
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    await connecter(signInWithGoogle);
    btn.disabled = false;
  });
  if (!isTauri()) return;
  // Reste cliquable pendant l'attente : si l'onglet a été fermé, un clic en ouvre un autre.
  const nav = Object.assign(document.createElement("button"), { id: "navigateur", type: "button", textContent: "Passer par mon navigateur" });
  nav.addEventListener("click", () => {
    message("ok", "Ton navigateur s'ouvre : choisis ton compte là-bas, puis reviens ici.");
    void connecter(signInParNavigateur);
  });
  view.append(nav);
}

function showSignedIn(email: string) {
  sub.textContent = "Déjà connecté";
  view.innerHTML = `
    <p style="font-size:0.9rem;">Connecté avec <strong></strong>.</p>
    <div class="actions">
      <a class="btn" id="continue">Continuer</a>
      <button id="out">Se déconnecter</button>
    </div>`;
  view.querySelector("strong")!.textContent = email;
  view.querySelector<HTMLAnchorElement>("#continue")!.href = next;
  view.querySelector("#out")!.addEventListener("click", async () => {
    await signOut();
    showSignInButton();
  });
}

const stop = onAuthStateChanged(auth, (user) => {
  stop();
  if (user?.email) showSignedIn(user.email);
  else showSignInButton();
});
