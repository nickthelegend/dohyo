/**
 * How fast one account or address may do things. Each kind has a bucket that holds `burst` and refills at `perMinute`.
 * In memory, so a restart forgives.
 */
import { refuse } from "./errors.ts";

const KINDS = {
  message: { burst: 8, perMinute: 30 },
  react: { burst: 20, perMinute: 60 },
  post: { burst: 5, perMinute: 10 },
  people: { burst: 15, perMinute: 30 },
  report: { burst: 3, perMinute: 2 },
  squad: { burst: 10, perMinute: 20 },
  taunt: { burst: 5, perMinute: 30 },
  other: { burst: 20, perMinute: 60 },
  /** New people written to, a day's worth: 10, then one each 72 minutes. */
  stranger: { burst: 10, perMinute: 20 / 1440 },
  /** Per address on the network, from here on. */
  signin: { burst: 20, perMinute: 20 },
  /** Calls the relay sends and pays for: 40, then four a minute. They go out one after the other. */
  send: { burst: 40, perMinute: 4 },
  /** New accounts, a squad's vault among them: 12, then one each five minutes. */
  account: { burst: 12, perMinute: 0.2 },
  read: { burst: 120, perMinute: 600 },
  /** Reads that make the server ask testnet. */
  chain: { burst: 20, perMinute: 60 },
} as const;
export type LimitKind = keyof typeof KINDS;
const SAID: { [K in LimitKind]?: string } = {
  stranger: "You've written to a lot of new people today. Try again later.",
  account: "Your network has made a lot of accounts here. Nothing was sent. Try again in a few minutes.",
};

export class Limits {
  private readonly buckets = new Map<string, { left: number; at: number }>();

  take(kind: LimitKind, who: string, now = Date.now()) {
    const { burst, perMinute } = KINDS[kind];
    const id = `${kind} ${who}`;
    const b = this.buckets.get(id) ?? { left: burst, at: now };
    b.left = Math.min(burst, b.left + ((now - b.at) * perMinute) / 60_000);
    b.at = now;
    this.buckets.set(id, b);
    if (b.left < 1) {
      const wait = Math.ceil(((1 - b.left) * 60) / perMinute);
      refuse("SLOW_DOWN", SAID[kind] ?? `Slow down a little. Try again in ${wait} s.`, { retryAfter: wait });
    }
    b.left -= 1;
    if (this.buckets.size > 20_000) this.tidy(now);
  }
  /** A bucket that is full again says nothing, so it can go. */
  private tidy(now: number) {
    for (const [id, b] of this.buckets) {
      const { burst, perMinute } = KINDS[id.slice(0, id.indexOf(" ")) as LimitKind];
      if (b.left + ((now - b.at) * perMinute) / 60_000 >= burst) this.buckets.delete(id);
    }
  }
}
