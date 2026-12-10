import { BUGS, type BugId } from "./model.ts";
import type { Redemption } from "../twitch/eventsubModel.ts";

// Achats des récompenses « bug » : lance le bug puis valide l'achat. Les achats
// arrivés avant que le dock ait lu ses récompenses attendent au lieu d'être perdus.
// Remboursement seulement si le bug n'a pas pu partir : si c'est la validation qui
// échoue (un autre dock l'a déjà faite), le viewer a bien eu son bug.

export interface RedeemDeps {
  fire(bug: BugId, user: string): Promise<void>;
  resolve(rewardId: string, redemptionId: string, status: "FULFILLED" | "CANCELED"): Promise<void>;
  log(text: string): void;
}

export class BugRedeemer {
  private rewards: Partial<Record<BugId, string>> | null = null;
  private waiting: Redemption[] = [];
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
      if (this.waiting.length < 50) this.waiting.push(r);
      return;
    }
    const bug = BUGS.find((b) => this.rewards![b.id] === r.rewardId);
    if (!bug) return;
    try {
      await this.deps.fire(bug.id, r.user);
    } catch (e) {
      this.deps.log(`${r.user} : « ${bug.title} » n'a pas pu partir (${(e as Error).message}), remboursement…`);
      await this.deps.resolve(r.rewardId, r.id, "CANCELED").catch(() => this.deps.log(`Rembourse ${r.user} à la main sur Twitch.`));
      return;
    }
    this.deps.log(`${r.user} a acheté « ${bug.title} »`);
    await this.deps.resolve(r.rewardId, r.id, "FULFILLED").catch(() => {});
  }
}
