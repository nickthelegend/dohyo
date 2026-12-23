/**
 * Keeps enough test XLM in the relay, the keeper and Iwao for a day of newcomers, in case Friendbot goes down. How much
 * that is follows today's storage price, so it is worked out again at every check.
 */
import { VISITORS, fightsLeft, reserveOf, server, spendable, storagePrice, topUp, type Payer } from "@dohyo/sdk";

export class Reserve {
  /** First fights the server can still pay for without Friendbot. Null until the first check. */
  fights: number | null = null;
  /** XLM for 1 KB of new storage for 30 days, at the last check. */
  price: number | null = null;
  /** Why the last refill failed. */
  error?: string;
  private busy = false;
  constructor(
    readonly who: Record<Payer, string>,
    private readonly chain = { price: () => storagePrice(), have: (a: string) => spendable(server, a), topUp: (a: string, short: bigint) => topUp(server, a, short, { used: 0 }) as Promise<unknown> },
  ) {}

  /** What to tell a player when nobody can pay for a new fight. */
  get out(): string | undefined {
    return this.fights === 0 ? "Stellar's faucet is down and we're out of test XLM. No new fights until it's back." : undefined;
  }

  private async count() {
    const names = Object.keys(this.who) as Payer[];
    const have = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await this.chain.have(this.who[n])]))) as Record<Payer, bigint>;
    this.price = await this.chain.price();
    this.fights = fightsLeft(have, this.price);
    return have;
  }

  async check(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const have = await this.count();
      let filled = false;
      for (const n of Object.keys(have) as Payer[]) {
        const short = reserveOf(n, this.price!) - have[n];
        if (short <= 0n) continue;
        await this.chain.topUp(this.who[n], short);
        filled = true;
      }
      if (filled) await this.count();
      this.error = undefined;
    } catch (e) {
      this.error = (e as Error).message.slice(0, 200);
      console.error(`reserve not filled (${this.fights ?? "?"} of ${VISITORS} first fights in hand):`, this.error);
    } finally {
      this.busy = false;
    }
  }
}
