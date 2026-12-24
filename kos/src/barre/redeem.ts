import { BUGS, type BugId } from "./model.ts";
import { FULL_GAP_MS, isFull } from "./variants.ts";
import type { Redemption } from "../twitch/eventsubModel.ts";

// Achats des récompenses « bug » : lance le bug puis valide l'achat. Les achats
// arrivés avant que le dock ait lu ses récompenses attendent au lieu d'être perdus.
// Remboursement seulement si le bug n'a pas pu partir : si c'est la validation qui
// échoue (un autre dock l'a déjà faite), le viewer a bien eu son bug.
// Pendant une intrusion, les bugs des autres attendent le résultat, puis partent
// un par un. Deux bugs qui couvrent tout l'écran sont séparés de 2 minutes. Un achat n'est validé qu'à son lancement.

export const RELEASE_GAP_MS = 6_000;
const MAX_WAITING = 50;

export interface RedeemDeps {
  fire(bug: BugId, user: string): Promise<void>;
  /** Lance une intrusion, ou dit pourquoi elle ne peut pas partir. */
  start(user: string, login: string): Promise<"started" | "absent" | "busy">;
  /** Une intrusion est en cours (ou son résultat est affiché). */
  busy(): boolean;
  /** Heure du serveur. */
  now(): number;
  resolve(rewardId: string, redemptionId: string, status: "FULFILLED" | "CANCELED"): Promise<void>;
  wait(ms: number): Promise<void>;
  log(text: string): void;
}

type Bug = (typeof BUGS)[number];

export class BugRedeemer {
  private rewards: Partial<Record<BugId, string>> | null = null;
  private waiting: Redemption[] = [];
  private queue: { r: Redemption; bug: Bug }[] = [];
  /** Bugs plein écran qui attendent leur tour. */
  private fulls: { r: Redemption; bug: Bug }[] = [];
  private lastFull = 0;
  private releasing = false;
  private deps: RedeemDeps;
  constructor(deps: RedeemDeps) {
    this.deps = deps;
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
    if (bug.id === "intrusion") return this.intrusion(r);
    if (!this.deps.busy() && !this.releasing) {
      await this.launch(r, bug);
      return;
    }
    if (this.queue.length >= MAX_WAITING) return this.deps.log(`${r.user} : « ${bug.title} », file pleine. Valide ou rembourse à la main sur Twitch.`);
    this.queue.push({ r, bug });
    this.deps.log(`${r.user} : « ${bug.title} » attend la fin de l'intrusion`);
  }

  /** Un bug plein écran est parti, d'ici ou d'un autre dock : la pause compte depuis son heure. */
  sawFull(at: number) {
    this.lastFull = Math.max(this.lastFull, at);
  }

  private get fullReady() {
    return this.deps.now() >= this.lastFull + FULL_GAP_MS;
  }

  /** Appelé chaque seconde. L'intrusion est finie : lance les achats en attente. Sans effet s'il n'y en a pas. */
  async release() {
    if (this.releasing) return;
    this.releasing = true;
    try {
      while (this.queue.length && !this.deps.busy()) {
        const { r, bug } = this.queue.shift()!;
        if (await this.launch(r, bug)) await this.deps.wait(RELEASE_GAP_MS);
      }
      if (this.fulls.length && !this.deps.busy() && this.fullReady) {
        const { r, bug } = this.fulls.shift()!;
        await this.launch(r, bug);
      }
    } finally {
      this.releasing = false;
    }
  }

  /** false : mis en attente, rien n'est parti. */
  private async launch(r: Redemption, bug: Bug): Promise<boolean> {
    const before = this.lastFull;
    if (isFull(bug.id)) {
      if (!this.fullReady) {
        if (this.fulls.length >= MAX_WAITING) this.deps.log(`${r.user} : « ${bug.title} », file pleine. Valide ou rembourse à la main sur Twitch.`);
        else {
          this.fulls.push({ r, bug });
          this.deps.log(`${r.user} : « ${bug.title} » attend, un bug plein écran vient de passer`);
        }
        return false;
      }
      this.lastFull = this.deps.now();
    }
    try {
      await this.deps.fire(bug.id, r.user);
    } catch (e) {
      this.lastFull = before;
      await this.refund(r, `« ${bug.title} » n'a pas pu partir (${(e as Error).message})`);
      return true;
    }
    this.deps.log(`${r.user} a acheté « ${bug.title} »`);
    await this.deps.resolve(r.rewardId, r.id, "FULFILLED").catch(() => {});
    return true;
  }

  private async intrusion(r: Redemption) {
    let why: string;
    try {
      const res = await this.deps.start(r.user, r.login);
      if (res === "started") {
        this.deps.log(`${r.user} lance une intrusion`);
        await this.deps.resolve(r.rewardId, r.id, "FULFILLED").catch(() => {});
        return;
      }
      why = res === "busy" ? "une intrusion est déjà en cours" : "K-OS Défense est absente ou le chat est coupé";
    } catch (e) {
      why = `l'intrusion n'a pas pu partir (${(e as Error).message})`;
    }
    await this.refund(r, why);
  }

  private async refund(r: Redemption, why: string) {
    this.deps.log(`${r.user} : ${why}, remboursement…`);
    await this.deps.resolve(r.rewardId, r.id, "CANCELED").catch(() => this.deps.log(`Rembourse ${r.user} à la main sur Twitch.`));
  }
}
