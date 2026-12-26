import type { BugId } from "../barre/model.ts";
import type { Redemption } from "../twitch/eventsubModel.ts";
import { DRAFT_MS, PLAY_MS, cleanContenu, newCid, planPurchase, typeInfo, type AtelierSettings, type Draft, type Pending, type Pool, type Status, type Why } from "./model.ts";

// Achats de « Créer un bug », dans le dock qui a le verrou. Un achat valide devient
// une proposition : une copie que le viewer ne peut plus changer. Les points restent
// en attente chez Twitch jusqu'à la décision de Kashiro, écrite par le dock dans
// `pending` puis réglée ici. Une coupure à n'importe quel moment se reprend :
// `pending` dit ce qui est reçu, Twitch dit ce qui reste à payer.

export interface AtelierDeps {
  readDrafts(): Promise<Record<string, Draft>>;
  readBans(): Promise<{ banned: Record<string, boolean>; bannedLogins: Record<string, boolean> }>;
  patch(p: Record<string, unknown>): Promise<void>;
  resolve(rewardId: string, id: string, status: "FULFILLED" | "CANCELED"): Promise<void>;
  /** Achats encore en attente chez Twitch : il ne renvoie pas ceux faits dock fermé. */
  listWaiting(rewardId: string): Promise<Redemption[]>;
  launch(cid: string, by: string, bug: BugId): Promise<void>;
  /** Ce bug doit attendre : une intrusion est en cours, ou un bug plein écran vient de passer. */
  busy(bug: BugId): boolean;
  /** Heure du serveur. */
  now(): number;
  log(text: string): void;
}

/** Le temps d'un bug, bouton de K-OS Défense compris : deux « Accepter et lancer » ne se recouvrent pas. */
const PLAY_GAP_MS = 26_000;

const REASON: Record<Why | "nocode", string> = {
  closed: "l'Atelier est fermé",
  full: "la file de l'Atelier est pleine",
  banned: "viewer bloqué",
  nocode: "code absent, faux ou trop vieux",
  dup: "il y a déjà une proposition en attente",
};
const already = (e: unknown) => (e as Error).message.startsWith("Demande déjà traitée");

export class AtelierRedeemer {
  private settings: AtelierSettings | null = null;
  private pending: Record<string, Pending> | null = null;
  private pool: Pool | null = null;
  private play: Record<string, number> = {};
  private waiting: Redemption[] = [];
  private wantCatchUp = false;
  /** Achats reçus ou réglés par ce dock : Twitch peut les renvoyer. */
  private done = new Set<string>();
  /** Décisions envoyées, pas encore confirmées par la base. */
  private flying = new Set<string>();
  /** Problèmes déjà écrits au journal : une reprise ne les répète pas. */
  private told = new Set<string>();
  private catching = false;
  private line: Promise<void> = Promise.resolve();
  private ticking = false;
  private lastPlay = 0;
  private refused = new Map<string, string>();
  private deps: AtelierDeps;
  constructor(deps: AtelierDeps) {
    this.deps = deps;
  }

  /** Décisions que Twitch n'a pas acceptées, avec sa réponse. */
  get failed(): ReadonlyMap<string, string> {
    return this.refused;
  }

  private get ready() {
    return !!this.settings && !!this.pending;
  }

  set(s: { settings?: AtelierSettings; pending?: Record<string, Pending>; pool?: Pool; play?: Record<string, number> }): void {
    if (s.settings) this.settings = s.settings;
    if (s.pending) this.pending = s.pending;
    if (s.pool) this.pool = s.pool;
    if (s.play) this.play = s.play;
    if (!this.ready) return;
    for (const r of this.waiting.splice(0)) void this.handle(r);
    if (this.wantCatchUp) void this.catchUp();
  }

  /**
   * Écrit une décision de Kashiro. Firebase la montre ici avant de l'avoir enregistrée :
   * sans attendre sa réponse, Twitch garderait les points d'une décision perdue.
   */
  async decide(p: Record<string, unknown>, write: () => Promise<void> = () => this.deps.patch(p)): Promise<void> {
    const ids = Object.keys(p).flatMap((k) => /^pending\/([^/]+)\/decision$/.exec(k)?.[1] ?? []);
    ids.forEach((id) => this.flying.add(id));
    try {
      await write();
    } finally {
      ids.forEach((id) => this.flying.delete(id));
    }
  }

  private tell(key: string, text: string) {
    if (this.told.has(key)) return;
    this.told.add(key);
    this.deps.log(text);
  }

  /** Tout ce qui est dans la file est fini. */
  idle(): Promise<void> {
    return this.line;
  }

  /** Un achat à la fois : le suivant voit toujours la proposition du précédent. */
  private queue(job: () => Promise<unknown>): Promise<void> {
    return (this.line = this.line.then(job).then(
      () => {},
      (e) => this.deps.log(`Atelier : ${(e as Error).message}`),
    ));
  }

  async handle(r: Redemption): Promise<void> {
    if (!this.ready) return void this.waiting.push(r);
    await this.queue(() => this.one(r));
  }

  /** Reprend les achats pas encore traités (dock fermé, coupure), puis efface les vieux brouillons. */
  async catchUp(): Promise<void> {
    this.wantCatchUp = !this.ready;
    if (this.wantCatchUp || this.catching) return;
    this.catching = true;
    await this.queue(async () => {
      const { rewardId } = this.settings!;
      if (!rewardId) return;
      let list: Redemption[];
      try {
        list = await this.deps.listWaiting(rewardId);
      } catch (e) {
        return this.tell("liste", `Atelier : achats en attente illisibles (${(e as Error).message}). Nouvel essai toutes les 2 minutes.`);
      }
      this.told.delete("liste");
      let ok = true;
      for (const r of list) ok = (await this.one(r)) && ok;
      // Un achat pas encore repris peut avoir besoin de son brouillon.
      if (!ok) return;
      const old = Object.entries(await this.deps.readDrafts()).filter(([, d]) => d.at < this.deps.now() - DRAFT_MS);
      if (old.length) await this.deps.patch(Object.fromEntries(old.map(([uid]) => [`drafts/${uid}`, null])));
    });
    this.catching = false;
  }

  /** false : rien n'a pu être fait, l'achat reste à reprendre. */
  private async one(r: Redemption): Promise<boolean> {
    if (r.rewardId !== this.settings!.rewardId || this.done.has(r.id) || this.pending![r.id]) return true;
    const { deps } = this;
    try {
      const [drafts, bans] = await Promise.all([deps.readDrafts(), deps.readBans()]);
      // Un autre dock a pu recevoir cet achat pendant la lecture.
      if (this.pending![r.id] || this.done.has(r.id)) return true;
      const now = deps.now();
      const plan = planPurchase(r, { on: this.settings!.on, drafts, pending: this.pending!, ...bans }, now);
      if (plan.kind === "refund") return await this.refund(r, plan.why, plan.uid);
      const { uid } = plan;
      const p: Pending = { uid, cid: newCid(), user: r.user.slice(0, 40), login: r.login.slice(0, 40), rewardId: r.rewardId, at: r.at, ...cleanContenu(drafts[uid])! };
      await deps.patch({ [`pending/${r.id}`]: p, [`status/${uid}`]: { state: "pending", at: now } satisfies Status, [`drafts/${uid}`]: null });
      this.pending = { ...this.pending, [r.id]: p };
      this.done.add(r.id);
      deps.log(`${r.user} propose un bug (${typeInfo(p).label}), à lire dans l'Atelier`);
      return true;
    } catch (e) {
      this.tell(`prise ${r.id}`, `${r.user} : achat pas encore traité (${(e as Error).message}). Nouvel essai toutes les 2 minutes.`);
      return false;
    }
  }

  private async refund(r: Redemption, why: Why | "nocode", uid?: string): Promise<boolean> {
    const { deps } = this;
    this.tell(`rembourse ${r.id}`, `${r.user} : ${REASON[why]}, remboursement…`);
    try {
      await deps.resolve(r.rewardId, r.id, "CANCELED");
    } catch (e) {
      if (!already(e)) {
        this.tell(`refus ${r.id}`, `Twitch n'a pas remboursé ${r.user} (${(e as Error).message}). Nouvel essai toutes les 2 minutes, ou fais-le à la main sur Twitch.`);
        return false;
      }
      this.done.add(r.id);
      return true;
    }
    this.done.add(r.id);
    if (uid && why !== "nocode" && !Object.values(this.pending!).some((p) => p.uid === uid && !p.decision)) await deps.patch({ [`status/${uid}`]: { state: "refund", at: deps.now(), why } satisfies Status }).catch(() => {});
    return true;
  }

  /** Appelé chaque seconde. */
  async tick(): Promise<void> {
    if (this.ticking || !this.ready) return;
    this.ticking = true;
    try {
      for (const [id, p] of Object.entries(this.pending!)) if (p.decision && !this.refused.has(id) && !this.flying.has(id)) await this.settle(id, p, p.decision);
      await this.launch();
    } catch (e) {
      // Écriture impossible : tout est encore là, on reprend au prochain battement.
      console.warn("atelier", e);
    } finally {
      this.ticking = false;
    }
  }

  private async settle(id: string, p: Pending, decision: "ok" | "no") {
    const { deps } = this;
    let back = true;
    if (!this.done.has(`réglé ${id}`)) {
      try {
        await deps.resolve(p.rewardId, id, decision === "ok" ? "FULFILLED" : "CANCELED");
      } catch (e) {
        if (!already(e)) {
          this.refused.set(id, (e as Error).message);
          return deps.log(`${p.user} : Twitch refuse de ${decision === "ok" ? "valider" : "rembourser"} l'achat (${(e as Error).message})`);
        }
        back = false;
        deps.log(`${p.user} : achat déjà réglé sur Twitch.${decision === "no" ? " Vérifie que ses points sont bien rendus." : ""}`);
      }
      this.done.add(id).add(`réglé ${id}`);
    }
    await this.clear(id, back);
  }

  /** L'achat est réglé : la proposition s'en va, et le viewer refusé sait pour ses points. */
  private async clear(id: string, back: boolean) {
    const p = this.pending![id];
    await this.deps.patch({ [`pending/${id}`]: null, ...(p?.decision === "no" ? { [`status/${p.uid}/back`]: back } : {}) });
    const { [id]: _, ...rest } = this.pending!;
    this.pending = rest;
  }

  private async launch() {
    const { deps } = this;
    if (!this.pool) return;
    for (const [cid, at] of Object.entries(this.play)) {
      const now = deps.now();
      const c = this.pool[cid]?.on ? this.pool[cid] : null;
      const bug = c ? typeInfo(c).bug : "fakead";
      const late = now - at > PLAY_MS;
      if (c && !late && (deps.busy(bug) || now < this.lastPlay + PLAY_GAP_MS)) continue;
      // Effacé d'abord : une coupure ici perd un passage, mais ne le joue jamais deux fois.
      await deps.patch({ [`play/${cid}`]: null });
      const { [cid]: _, ...rest } = this.play;
      this.play = rest;
      if (!c) continue;
      if (late) {
        deps.log(`Le bug de ${c.by} a trop attendu : il passera avec les autres.`);
        continue;
      }
      this.lastPlay = now;
      await deps.launch(cid, c.by, bug).catch((e) => deps.log(`Le bug de ${c.by} n'a pas pu partir (${(e as Error).message})`));
    }
  }

  retry(id: string): void {
    this.refused.delete(id);
  }

  /** « C'est fait » : Kashiro a réglé l'achat à la main. */
  async forget(id: string): Promise<void> {
    this.done.add(id).add(`réglé ${id}`);
    await this.clear(id, true);
    this.refused.delete(id);
  }
}
