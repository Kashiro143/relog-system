// Essais sans la vraie base : `VITE_EMULATEUR=1 npm run dev`. Jamais dans le site construit.
import { GoogleAuthProvider, connectAuthEmulator, signInWithCredential, type Auth } from "firebase/auth";
import { connectDatabaseEmulator, type Database } from "firebase/database";

export function relierEmulateur(auth: Auth, db: Database): void {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectDatabaseEmulator(db, "127.0.0.1", 9000);
  // Depuis la console : essaiConnexion("quelquun@exemple.fr"). Compte inventé, gardé par l'émulateur.
  Object.assign(globalThis, {
    essaiConnexion: (email: string) => signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true }))).then(() => true),
  });
}
