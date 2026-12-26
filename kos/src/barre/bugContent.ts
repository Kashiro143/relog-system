// Textes des bugs de la Barre K-OS. Tout se modifie ici, sans toucher au reste.
// {moi} : le nom de la maison (identite.ts). {u} : le pseudo du viewer. Testé par
// bugContent.test.ts.

export type Face = "coeur" | "salut" | "boit";

/** {u} : le pseudo de l'attaquant. */
export const POPUP_LINES = [
  "Mémoire pleine de memes",
  "Impossible de fermer cette fenêtre",
  "Corbeille pleine. Elle demande une pause",
  "Le virus te salue",
  "Mise à jour obligatoire (98 Go)",
  "Le bouton Démarrer a démarré sans toi",
  "Cette erreur t'aime bien",
  "{moi}.exe consomme 140 % de l'attention",
  "Une fenêtre t'a manqué ? La revoilà",
  "{u} a cliqué sur « Oui à tout »",
  "Ton stock de Poro-snax est corrompu",
  "Erreur : tout fonctionne",
];
/** Ces fenêtres montrent un portrait. */
export const POPUP_FACES: Record<string, Face> = { "Le virus te salue": "salut", "Cette erreur t'aime bien": "coeur", "Impossible de fermer cette fenêtre": "boit" };

export interface Question {
  q: string;
  choices: [string, string, string];
  good: 0 | 1 | 2;
}

/** Captcha « Prouvez que vous n'êtes pas un virus ». */
export const QUESTIONS: Question[] = [
  { q: "Que fait un virus le dimanche ?", choices: ["Il se repose", "Il se réplique", "Il appelle sa mère"], good: 1 },
  { q: "Combien de mises à jour faut-il pour changer une ampoule ?", choices: ["Une seule", "Redémarrez d'abord", "L'ampoule n'est plus compatible"], good: 2 },
  { q: "Quel fichier contient l'innocence de {moi} ?", choices: ["Fichier introuvable", "innocence.png", "preuve_finale_v7.docx"], good: 0 },
  { q: "Vous trouvez une clé USB par terre. Que faites-vous ?", choices: ["Je la branche tout de suite", "Je la lèche", "Je la laisse tranquille"], good: 2 },
  { q: "Que répondre à « Avez-vous essayé de redémarrer ? »", choices: ["Oui (c'est faux)", "Non, jamais", "Redémarrer quoi ?"], good: 0 },
  { q: "Quel est le meilleur mot de passe ?", choices: ["motdepasse", "Celui que je ne dirai pas ici", "{moi}123"], good: 1 },
  { q: "Combien d'onglets ouverts, c'est trop ?", choices: ["Douze", "Cent quatre", "Encore un et j'arrête"], good: 2 },
  { q: "Pourquoi le ventilateur fait-il autant de bruit ?", choices: ["Il applaudit", "Il essaie de s'envoler", "Il fait sa part"], good: 1 },
  { q: "Que contient le dossier « Nouveau dossier (7) » ?", choices: ["Toute ma vie", "Nouveau dossier (8)", "Rien d'important"], good: 1 },
  { q: "Un cookie vous demande votre accord. Que dites-vous ?", choices: ["Tout refuser", "Avec du lait", "Il est trop tard, je l'ai mangé"], good: 0 },
  { q: "Quelle est la capitale du K-OS ?", choices: ["La touche Verr. Maj", "C:\\", "Paris"], good: 0 },
  { q: "Êtes-vous un virus ?", choices: ["Non", "Non, promis", "Définissez « virus »"], good: 2 },
];

// ---------- Fausses pubs ----------

/** Une pub complète : l'effet n'a besoin de rien d'autre. */
export interface Ad {
  /** Habillage (couleurs). */
  look: "gold" | "love" | "clean" | "coin" | "vpn" | "meme";
  title: string;
  text: string;
  cta: string;
  /** Réaction de {moi} à côté de la pub. */
  face: Face;
  /** Autocollants posés autour. */
  bits: string[];
  /** Auteur, si un viewer l'a écrite : ses textes s'affichent tels quels. */
  by?: string;
  /** Texte de l'étoile, sinon « 100 % GRATUIT ». */
  star?: string;
}

/** Dans l'ordre des variantes : en ajouter une demande de changer VARIANTS. */
export const ADS: Ad[] = [
  { look: "gold", title: "Félicitations !!", text: "Tu es le 1 000 000ᵉ visiteur. Tu as gagné… un deuxième virus. Il est déjà installé.", cta: "Récupérer mon lot", face: "boit", bits: ["GAGNANT !!!", "Clique. Clique. CLIQUE.", "Offre valable jusqu'à toujours", "Ceci n'est pas une arnaque"] },
  { look: "love", title: "Célibataires… en RAM", text: "3 barrettes célibataires à 2 cm de ton processeur veulent te parler. Elles sont en DDR3, mais elles ont de la personnalité.", cta: "Voir leurs profils", face: "coeur", bits: ["Elle t'a liké ♥", "Senpai t'a enfin remarqué", "Match à 98 %", "Compatible ? Peut-être"] },
  { look: "coin", title: "Le K-OIN", text: "Hier : 0,02 €. Aujourd'hui : 0,02 €. Mon cousin a tout misé : il vit maintenant dans un serveur.", cta: "Tout miser", face: "boit", bits: ["+4 000 %", "TO THE MOON", "Ton cousin l'a fait", "Investis ton goûter"] },
  { look: "meme", title: "Les antivirus détestent {moi}", text: "{moi} a infecté un PC entier avec une astuce toute bête. Les informaticiens sont furieux.", cta: "Voir l'astuce", face: "salut", bits: ["Le n°4 va te choquer", "Astuce de grand-mère", "Ton PC est déjà mort", "Vu par 0 personne"] },
  { look: "clean", title: "Télécharge plus de RAM", text: "C'est dangereux d'y aller seul : prends 128 Go de RAM. Marche aussi pour le sommeil et la confiance en soi.", cta: "Télécharger la RAM", face: "boit", bits: ["Gratuit*", "*pas gratuit", "Téléchargement : 3 %", "Il te reste 2 Go"] },
  { look: "clean", title: "Nettoie ton PC en 1 clic", text: "Nous avons trouvé 48 212 fichiers inutiles. Dont celui-ci. Et toi, un peu.", cta: "Tout supprimer", face: "salut", bits: ["Propre à 3 %", "Supprime aussi les utiles", "Ta corbeille a peur", "Avant / Après / Avant"] },
  { look: "vpn", title: "VPN pour virus", text: "Marre d'être repéré par l'antivirus ? Infecte en toute discrétion depuis 94 pays. Code promo : {moi}.", cta: "Devenir invisible", face: "salut", bits: ["Personne ne te voit", "Sauf nous", "94 pays, 0 ami", "Pub sponsorisée par cette pub"] },
  { look: "meme", title: "Très virus. Beaucoup wow.", text: "Si fenêtre. Tant pixels. Pas fermer. Impression de glitch.", cta: "Bouton. Très clic.", face: "coeur", bits: ["wow", "tellement erreur", "beaucoup RAM", "si pas fermer"] },
  { look: "gold", title: "Ta garantie expire", text: "Nous essayons de te joindre au sujet de l'extension de garantie de ton grille-pain connecté.", cta: "Sauver le grille-pain", face: "boit", bits: ["DERNIER RAPPEL", "Avant le prochain dernier rappel", "Le grille-pain pleure", "Rappelle-nous. Vite."] },
  { look: "coin", title: "Héritage en attente", text: "Je suis un prince du Cloud. Je dois transférer 40 millions de gigaoctets et j'ai besoin de ton aide, cher ami.", cta: "Aider le prince", face: "coeur", bits: ["100 % légal, dit le prince", "Cher ami. CHER AMI.", "Frais : ta bande passante", "Le prince attend"] },
];

// ---------- Scan ----------

/** Une ligne tous les cinquièmes de l'analyse. */
export const SCAN_LINES = ["sommeil.cfg … vide", "visee.ini … fichier corrompu", "innocence.png … image truquée", "excuses.txt … 3 412 copies", "bras_gauche.dll … non signé"];
/** Les quatre fins, dans l'ordre des variantes. */
export const SCAN_ENDS: { title: string; result: string; detail: string; stamp: string; face: Face; bad: boolean }[] = [
  { title: "Échec", result: "Virus trouvé : {moi}", detail: "Aucun traitement connu", stamp: "Virus intraitable", face: "salut", bad: true },
  { title: "Réussite", result: "Menace supprimée", detail: "{moi} est sain à 3 %", stamp: "C'est super efficace", face: "coeur", bad: false },
  { title: "Erreur ?", result: "Virus trouvé : {u}", detail: "L'antivirus accuse {u}", stamp: "C'était {u}", face: "boit", bad: true },
  { title: "Infecté", result: "Antivirus.exe infecté", detail: "Il travaille pour {moi}", stamp: "À mon service", face: "salut", bad: false },
];

// ---------- Écran bleu ----------

export const BLUE_MODULES = ["Alertes", "Barre K-OS", "Sauvegarde auto", "Bonne humeur", "Réserve de thé", "Aim assist", "Réserve de Poro-snax", "Sens de l'orientation", "Lumières RGB", "Patience", "Excuses toutes prêtes", "Mode Super Saiyan", "Chance au loot"];
export const BLUE_CAUSES = [
  "{u} a débranché la prise du K-OS pour recharger son téléphone.",
  "{u} a renversé son thé sur le serveur.",
  "{u} a tapé Alt + F4 « juste pour voir ».",
  "{u} a lancé Crysis en arrière-plan.",
  "{u} a nourri le serveur avec des Poro-snax.",
  "{u} a voulu mettre à jour son grille-pain.",
];

// ---------- Mise à jour forcée ----------

/** Dans l'ordre des variantes et des classes de fx/effets.ts. */
export const PATCHES: { name: string; line: string }[] = [
  { name: "Thème Bonbon", line: "La barre passe en rose bonbon" },
  { name: "Barre en haut", line: "La barre K-OS déménage en haut de l'écran" },
  { name: "Police Comic Sans", line: "Toute la barre passe en Comic Sans" },
  { name: "Barre miroir", line: "La barre se lit à l'envers" },
  { name: "Barre XXL", line: "La barre prend 60 % de vitamines" },
];
export const MAJ_NOTES = [
  "{moi} a été rendu 3 % plus fatigué",
  "Correction d'un bug qui rendait le live normal",
  "{u} ajouté à la liste des développeurs",
  "Le bouton « Annuler » a été retiré",
  "Les excuses de {moi} chargent 2 s plus vite",
  "Ajout d'un bug. Puis d'un autre",
  "Suppression des patchs précédents, par erreur",
  "La RAM a été rangée par couleur",
];
export const MAJ_LOAD = ["Installation de la bonne humeur…", "Suppression du sommeil…", "Ajout de 14 bugs neufs…", "Téléchargement de la patience…", "Compression des excuses…", "Réglage des lumières RGB…", "Négociation avec le pilote graphique…"];

// ---------- Dock et Défense ----------

/** Noms des fins, pour les tester depuis le dock. Dans l'ordre des variantes. */
export const END_LABELS: Partial<Record<string, string[]>> = {
  fakead: ADS.map((a) => a.title),
  crash: ["Elle tombe", "Elle bégaie"],
  projectile: ["Vitre fêlée", "Barre touchée"],
  ecranbleu: ["Scène complète", "Version courte"],
  scan: SCAN_ENDS.map((e) => e.title),
  maj: PATCHES.map((p) => p.name),
};
/** Le bouton « Annuler » de la mise à jour : un texte de plus à chaque clic. */
export const CANCEL_LINES = ["Annulation refusée", "Annulation prévue en 2043", "Ce bouton est décoratif", "Merci d'avoir accepté"];
