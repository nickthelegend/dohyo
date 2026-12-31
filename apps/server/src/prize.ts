import { xlmToStroops, type SeasonSummary } from "@dohyo/sdk";

export function prizeAmount(value = "100"): bigint {
  if (!/^\d+(?:\.\d{1,7})?$/.test(value)) throw Error("Set DOHYO_WEEKLY_XLM to a test XLM amount or zero.");
  const amount = xlmToStroops(value);
  if (amount && amount < 1_000_000n) throw Error("The minimum weekly prize is 0.1 test XLM.");
  return amount;
}

type Pot = Pick<SeasonSummary, "closed_at" | "pot" | "sponsors">;
export function needsPrize(s: Pot, payer: string, amount: bigint) {
  return !s.closed_at && s.pot < amount && !s.sponsors.some((x) => x.who === payer);
}

// Throttle reads and failures. Neither this clock nor the process decides whether we paid.
export class WeeklyPrize {
  private next = 0;
  private week?: bigint;
  async check(week: bigint, now: number, payer: string, setting: string | undefined, read: () => Promise<Pot>,
    pay: (amount: bigint, check: () => Promise<void>) => Promise<{ hash: string }>) {
    if (this.week === week && now < this.next) return;
    this.week = week;
    this.next = now + 300;
    const amount = prizeAmount(setting);
    if (!amount || !needsPrize(await read(), payer, amount)) return;
    return pay(amount, async () => {
      // Check AFTER selecting the payer sequence, including on a fee rebuild. Concurrent
      // attempts either share that sequence (one can land) or see the earlier payment.
      if (!needsPrize(await read(), payer, amount)) throw Error("The weekly prize is already funded.");
    });
  }
}
