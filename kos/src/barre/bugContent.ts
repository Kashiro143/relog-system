// Contenu et logique pure des bugs payés de la Barre K-OS : textes des fausses
// pubs, du scan et de l'écran bleu, tirage sans répétition, trajectoire du
// projectile. Sans DOM (testé par bugContent.test.ts). Les textes se modifient ici.

export interface Ad {
  /** Habillage (couleurs) de la fausse pub. */
  look: "gold" | "love" | "clean" | "coin" | "vpn" | "meme";
  title: string;
  text: string;
  cta: string;
  small: string;
}

export const ADS: Ad[] = [
  { look: "gold", title: "Félicitations !", text: "Tu es le 1 000 000ᵉ programme à ouvrir cette fenêtre. Clique ici pour réclamer ton antivirus GRATUIT.", cta: "Télécharger K-OS+", small: "Offre sponsorisée par le virus · aucun remboursement" },
  { look: "love", title: "Célibataires… en RAM", text: "3 barrettes de 16 Go s'ennuient à moins de 2 cm de ton processeur. Elles cherchent du sérieux, ou au moins du DDR5.", cta: "Voir les barrettes", small: "Compatibilité non garantie · dissipateur non fourni" },
  { look: "clean", title: "Nettoie ton PC en 1 clic", text: "Nous avons trouvé 48 212 fichiers inutiles. Dont celui-ci. Et toi, un peu.", cta: "Tout supprimer", small: "Supprime aussi les fichiers utiles, par souci d'équité" },
  { look: "coin", title: "Investis dans le K-OIN", text: "Hier : 0,02 €. Aujourd'hui : 0,02 €. Demain : la Lune. Mon cousin a tout mis, il dort très bien (dans sa voiture).", cta: "To the moon", small: "Le K-OIN n'existe pas · sa valeur non plus" },
  { look: "vpn", title: "VPN pour virus", text: "Marre d'être repéré par l'antivirus ? Infecte en toute discrétion depuis 94 pays. Code promo : KASHIRO.", cta: "Devenir invisible", small: "Cette pub est sponsorisée par cette pub" },
  { look: "meme", title: "Les antivirus détestent Kashiro", text: "Kashiro a découvert UNE astuce toute bête pour infecter un système entier. Le secret n°4 va te surprendre.", cta: "Découvrir l'astuce", small: "Il n'y a pas de secret n°4" },
  { look: "clean", title: "Télécharge plus de RAM", text: "Ton PC rame ? Ajoute 128 Go par simple téléchargement. Fonctionne aussi pour l'espace disque et la motivation.", cta: "+128 Go tout de suite", small: "Nécessite 128 Go de RAM libre" },
  { look: "meme", title: "Très virus. Beaucoup wow.", text: "Si fenêtre. Tant pixels. Pas fermer. Impression de glitch.", cta: "Bouton. Très clic.", small: "wow" },
  { look: "gold", title: "Ta garantie expire", text: "Nous essayons de te joindre au sujet de l'extension de garantie de ton grille-pain connecté.", cta: "Sauver le grille-pain", small: "Dernier rappel avant le prochain dernier rappel" },
  { look: "coin", title: "Héritage en attente", text: "Je suis un prince du Cloud. Je dois transférer 40 millions de gigaoctets et j'ai besoin de ton aide, cher ami.", cta: "Aider le prince", small: "Frais de dossier : toute ta bande passante" },
];

export const SCAN_LINES = [
  "C:\\K-OS\\systeme\\humour.dll … version périmée",
  "C:\\K-OS\\systeme\\serieux.sys … fichier introuvable",
  "C:\\Kashiro\\sommeil.cfg … vide",
  "C:\\Kashiro\\excuses\\c_est_le_lag.txt … 3 412 copies",
  "C:\\K-OS\\memoire\\memes.zip … 98 % du disque",
  "C:\\Kashiro\\plans\\domination_mondiale.docx … ouvert",
  "C:\\K-OS\\parefeu\\porte.exe … grande ouverte",
  "C:\\Kashiro\\skill\\visee.ini … fichier corrompu",
  "C:\\K-OS\\processus\\agents … tous innocents",
  "C:\\Kashiro\\liste_de_choses_a_faire.txt … jamais ouvert",
  "C:\\K-OS\\noyau … traces de griffures",
  "C:\\Kashiro\\innocence.png … image truquée",
  "C:\\K-OS\\quarantaine … évadée",
  "C:\\Kashiro\\Kashiro.exe … comportement suspect",
];
export const SCAN_RESULT = "97 % virus détecté : Kashiro";

export const BLUE = {
  title: "Kashiro.exe a rencontré un problème",
  text: "Le K-OS doit redémarrer. Nous recueillons quelques preuves contre Kashiro, puis nous ferons comme si de rien n'était.",
  hints: ["KASHIRO_NOT_LESS_OR_EQUAL", "SKILL_NOT_FOUND", "VIRUS_IS_FINE", "TROP_DE_CHARISME_EN_MEMOIRE", "CRITICAL_SOMMEIL_MISSING"],
};

export const POPUP_LINES = [
  "Erreur 0x0042 : bonne humeur introuvable",
  "Le pilote « sérieux.sys » a cessé de fonctionner",
  "Mémoire pleine de memes",
  "Mise à jour obligatoire (98 Go)",
  "Impossible de fermer cette fenêtre",
  "Le virus vous salue",
  "Le bouton Démarrer a démarré sans vous",
  "Kashiro.exe consomme 140 % de l'attention",
  "Corbeille pleine. Elle demande une pause",
  "Cette erreur n'a pas d'erreur",
];

export interface Question {
  q: string;
  choices: [string, string, string];
  good: 0 | 1 | 2;
}

/** Captcha « Prouvez que vous n'êtes pas un virus ». */
export const QUESTIONS: Question[] = [
  { q: "Que fait un virus le dimanche ?", choices: ["Il se repose", "Il se réplique", "Il appelle sa mère"], good: 1 },
  { q: "Combien de mises à jour faut-il pour changer une ampoule ?", choices: ["Une seule", "Redémarrez d'abord", "L'ampoule n'est plus compatible"], good: 2 },
  { q: "Quel fichier contient l'innocence de Kashiro ?", choices: ["Fichier introuvable", "innocence.png", "preuve_finale_v7.docx"], good: 0 },
  { q: "Vous trouvez une clé USB par terre. Que faites-vous ?", choices: ["Je la branche tout de suite", "Je la lèche", "Je la laisse tranquille"], good: 2 },
  { q: "Que répondre à « Avez-vous essayé de redémarrer ? »", choices: ["Oui (c'est faux)", "Non, jamais", "Redémarrer quoi ?"], good: 0 },
  { q: "Quel est le meilleur mot de passe ?", choices: ["motdepasse", "Celui que je ne dirai pas ici", "kashiro123"], good: 1 },
  { q: "Combien d'onglets ouverts, c'est trop ?", choices: ["Douze", "Cent quatre", "Encore un et j'arrête"], good: 2 },
  { q: "Pourquoi le ventilateur fait-il autant de bruit ?", choices: ["Il applaudit", "Il essaie de s'envoler", "Il fait sa part"], good: 1 },
  { q: "Que contient le dossier « Nouveau dossier (7) » ?", choices: ["Toute ma vie", "Nouveau dossier (8)", "Rien d'important"], good: 1 },
  { q: "Un cookie vous demande votre accord. Que dites-vous ?", choices: ["Tout refuser", "Avec du lait", "Il est trop tard, je l'ai mangé"], good: 0 },
  { q: "Quelle est la capitale du K-OS ?", choices: ["La touche Verr. Maj", "C:\\", "Paris"], good: 0 },
  { q: "Êtes-vous un virus ?", choices: ["Non", "Non, promis", "Définissez « virus »"], good: 2 },
];

/** Paquet mélangé : tout sort une fois avant qu'un élément revienne, jamais deux fois de suite. */
export class Deck<T> {
  private left: T[] = [];
  private last: T | undefined;
  private readonly items: readonly T[];
  private readonly rng: () => number;
  constructor(items: readonly T[], rng: () => number = Math.random) {
    this.items = items;
    this.rng = rng;
  }
  next(): T {
    if (!this.left.length) {
      this.left = [...this.items];
      for (let i = this.left.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [this.left[i], this.left[j]] = [this.left[j], this.left[i]];
      }
      // On tire par la fin : si le premier du nouveau paquet est le dernier sorti, on le renvoie au fond.
      if (this.left.length > 1 && this.left[this.left.length - 1] === this.last) this.left.unshift(this.left.pop()!);
    }
    this.last = this.left.pop()!;
    return this.last;
  }
}

/** Distance hors écran du centre du projectile, au départ et à l'arrivée (plus que sa demi-diagonale). */
export const PROJECTILE_MARGIN = 420;

export interface Trajectory {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Cap en degrés. L'image d'origine pointe vers la droite. */
  angle: number;
  /** Miroir vertical : en allant vers la gauche, l'image resterait sinon à l'envers. */
  flip: boolean;
}

/** Entre par un bord au hasard, passe au centre de l'écran et ressort à l'opposé. */
export function trajectory(w: number, h: number, rng: () => number = Math.random): Trajectory {
  const side = Math.min(3, Math.floor(rng() * 4));
  const t = rng();
  const M = PROJECTILE_MARGIN;
  const [x0, y0] = [
    [-M, t * h],
    [w + M, t * h],
    [t * w, -M],
    [t * w, h + M],
  ][side];
  const x1 = w - x0;
  const y1 = h - y0;
  return { x0, y0, x1, y1, angle: (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI, flip: x1 < x0 };
}
