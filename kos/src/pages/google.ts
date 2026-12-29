import "../theme.css";
import { initializeApp } from "firebase/app";
import { browserPopupRedirectResolver, GoogleAuthProvider, inMemoryPersistence, initializeAuth, signInWithPopup } from "firebase/auth";
import { app } from "../firebase";
import { authErrorMessage } from "../auth";

// Ouverte par le programme dans le navigateur habituel : on choisit son compte Google ici,
// et la connexion est remise au programme (programme/src-tauri/src/passage.rs).
// Rien n'est gardé dans ce navigateur, et une session déjà ouverte n'est pas touchée.

const texte = document.getElementById("texte")!;
const bouton = document.getElementById("google") as HTMLButtonElement;
const secret = new URLSearchParams(location.hash.slice(1)).get("secret");
history.replaceState(null, "", location.pathname);

const auth = initializeAuth(initializeApp(app.options, "passage"), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });

function fin(message: string) {
  texte.textContent = message;
  bouton.hidden = true;
}

if (!secret) fin("Ouvre cette page depuis le programme K-OS : bouton « Passer par mon navigateur ».");

bouton.addEventListener("click", async () => {
  bouton.disabled = true;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const jeton = GoogleAuthProvider.credentialFromResult(await signInWithPopup(auth, provider))?.idToken;
    if (!jeton) throw new Error("Google n'a rien renvoyé");
    const r = await fetch("/connexion-google", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ secret, jeton }) });
    fin(r.ok ? "C'est bon ! Tu peux fermer cet onglet et revenir dans K-OS." : "K-OS n'attend plus cette connexion : relance-la depuis le programme.");
  } catch (e) {
    texte.textContent = e instanceof TypeError ? "Le programme K-OS ne répond pas : vérifie qu'il est ouvert." : authErrorMessage(e);
  } finally {
    bouton.disabled = false;
  }
});
