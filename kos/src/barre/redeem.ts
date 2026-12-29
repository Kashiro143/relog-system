import { isEpreuveKind, type EpreuveKind } from "./epreuve.ts";
import { BUGS, type BugId } from "./model.ts";
import { FULL_GAP_MS, isFull } from "./variants.ts";
import type { Redemption } from "../twitch/eventsubModel.ts";

// Achats des récompenses « bug » : lance le bug puis valide l'achat. Les achats
// arrivés avant que le dock ait lu ses récompenses attendent au lieu d'être perdus.
// Remboursement seulement si le bug n'a pas pu partir : si c'est la validation qui
// échoue (un autre dock l'a déjà faite), le viewer a bien eu son bug.
// Pendant une intrusion ou une épreuve (surcharge, corruption), les achats attendent
// le résultat, puis partent un par un. Un bouclier bloque et rembourse, au départ du bug. Deux bugs qui couvrent tout l'écran sont séparés de 2 minutes. Un achat n'est validé qu'à son lancement.

export const RELEASE_GAP_MS = 6_000;
const MAX_WAITING = 50;

export interface RedeemDeps {
  fire(bug: BugId, user: string): Promise<void>;
  /** Lance une intrusion, ou dit pourquoi elle ne peut pas partir. */
  start(user: string, login: string): Promise<"started" | "absent" | "busy">;
  /** Lance une surcharge ou une corruption. */
  epreuve(kind: EpreuveKind, user: string, login: string): Promise<"started" | "prolongee" | "absent" | "busy">;
  /** Un bouclier a servi contre ce viewer : il est retiré, le bug ne part pas. */
  blocked(login: string, user: string): Promise<boolean>;
  /** Ce qui est en cours (ou dont le résultat est affiché). */
  busy(): "" | "intrusion" | "epreuve";
  /** Heure du serveur. */
  now(): number;
  resolve(rewardId: string, redemptionId: string, status: "FULFILLED" | "CANCELED"): Promise<void>;
  wait(ms: number): Promise<void>;
  log(text: string): void;
  /** Twitch refuse de rembourser : à faire à la main. */
  manuel?(user: string, reward: string): void;
}

type Bug = (typeof BUGS)[number];
/** « attend » : pas encore son tour. « occupe » : une épreuve vient de partir. */
type Outcome = "parti" | "attend" | "occupe";

export class BugRedeemer {
  private rewards: Partial<Record<BugId, string>> | null = null;
  private waiting: Redemption[] = [];
  private queue: { r: Redemption; bug: Bug }[] = [];
  /** Bugs plein écran qui attendent leur tour. */
  private fulls: { r: Redemption; bug: Bug }[] = [];
  private lastFull = 0;
  private releasing = false;
  /** Tout couper : rien ne part, les achats sont remboursés. */
  private coupe = false;
  private deps: RedeemDeps;
  constructor(deps: RedeemDeps) {
    this.deps = deps;
  }

  async setCoupe(on: boolean) {
    this.coupe = on;
    if (!on) return;
    const w = [...this.queue, ...this.fulls];
    this.queue = [];
    this.fulls = [];
    for (const { r } of w) await this.refund(r, "tout est coupé");
  }

  async setRewards(rewards: Partial<Record<BugId, string>>) {
    this.rewards = rewards;
    const w = this.waiting;
    this.waiting = [];
    for (const r of w) await this.handle(r);
  }

  async handle(r: Redemption) {
    if (!this.rewards) {
      if (this.waiting.length < MAX_WAITING) this.waiting.push(r);
      return;
    }
    const bug = BUGS.find((b) => this.rewards![b.id] === r.rewardId);
    if (!bug) return;
    if (this.coupe) return this.refund(r, "tout est coupé");
    const busy = this.deps.busy();
    // Déjà une intrusion : la seconde est remboursée tout de suite, elle n'attend pas.
    if (bug.id === "intrusion" && busy !== "epreuve") {
      if ((await this.launch(r, bug)) === "occupe") this.enqueue(r, bug);
      return;
    }
    if (!busy && !this.releasing) {
      if ((await this.launch(r, bug)) === "occupe") this.enqueue(r, bug);
      return;
    }
    this.enqueue(r, bug);
  }

  private enqueue(r: Redemption, bug: Bug) {
    if (this.queue.length >= MAX_WAITING) return this.deps.log(`${r.user} : « ${bug.title} », file pleine. Valide ou rembourse à la main sur Twitch.`);
    this.queue.push({ r, bug });
    this.deps.log(`${r.user} : « ${bug.title} » attend ${this.deps.busy() === "epreuve" ? "la fin de l'épreuve" : "la fin de l'intrusion"}`);
  }

  /** Un bug plein écran est parti, d'ici ou d'un autre dock : la pause compte depuis son heure. */
  sawFull(at: number) {
    this.lastFull = Math.max(this.lastFull, at);
  }

  /** Plus de bug plein écran depuis 2 minutes. */
  get canFull(): boolean {
    return this.deps.now() >= this.lastFull + FULL_GAP_MS;
  }

  /** Appelé chaque seconde. Plus rien en cours : lance les achats en attente. Sans effet s'il n'y en a pas. */
  async release() {
    if (this.releasing) return;
    this.releasing = true;
    try {
      while (this.queue.length && !this.deps.busy()) {
        const next = this.queue.shift()!;
        const out = await this.launch(next.r, next.bug);
        if (out === "occupe") {
          this.queue.unshift(next);
          return;
        }
        if (out === "parti") await this.deps.wait(RELEASE_GAP_MS);
      }
      if (this.fulls.length && !this.deps.busy() && this.canFull) {
        const next = this.fulls.shift()!;
        if ((await this.launch(next.r, next.bug)) === "occupe") this.fulls.unshift(next);
      }
    } finally {
      this.releasing = false;
    }
  }

  private async launch(r: Redemption, bug: Bug): Promise<Outcome> {
    const before = this.lastFull;
    if (isFull(bug.id)) {
      if (!this.canFull) {
        if (this.fulls.length >= MAX_WAITING) this.deps.log(`${r.user} : « ${bug.title} », file pleine. Valide ou rembourse à la main sur Twitch.`);
        else {
          this.fulls.push({ r, bug });
          this.deps.log(`${r.user} : « ${bug.title} » attend, un bug plein écran vient de passer`);
        }
        return "attend";
      }
      this.lastFull = this.deps.now();
    }
    let why = "";
    try {
      const refused = bug.id === "intrusion" && this.deps.busy() === "intrusion";
      if (!refused && (await this.deps.blocked(r.login, r.user))) why = `« ${bug.title} » bloqué par le bouclier`;
      else if (bug.id === "intrusion") {
        if (this.deps.busy() === "epreuve") return "occupe";
        const res = await this.deps.start(r.user, r.login);
        if (res !== "started") why = res === "busy" ? "une intrusion est déjà en cours" : "K-OS Défense est absente ou le chat est coupé";
      } else if (isEpreuveKind(bug.id)) {
        const res = await this.deps.epreuve(bug.id, r.user, r.login);
        if (res === "busy") {
          this.lastFull = before;
          return "occupe";
        }
        if (res === "absent") why = `« ${bug.title} » a besoin de K-OS Défense, qui est fermée`;
      } else await this.deps.fire(bug.id, r.user);
    } catch (e) {
      why = `« ${bug.title} » n'a pas pu partir (${(e as Error).message})`;
    }
    if (why) {
      this.lastFull = before;
      await this.refund(r, why);
      return "parti";
    }
    this.deps.log(`${r.user} a acheté « ${bug.title} »`);
    await this.deps.resolve(r.rewardId, r.id, "FULFILLED").catch(() => {});
    return "parti";
  }

  private async refund(r: Redemption, why: string) {
    this.deps.log(`${r.user} : ${why}, remboursement…`);
    await this.deps.resolve(r.rewardId, r.id, "CANCELED").catch(() => {
      this.deps.log(`Rembourse ${r.user} à la main sur Twitch.`);
      this.deps.manuel?.(r.user, r.rewardTitle);
    });
  }
}
