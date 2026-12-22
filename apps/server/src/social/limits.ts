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
  /** Per address on the network. */
  signin: { burst: 20, perMinute: 20 },
  read: { burst: 120, perMinute: 600 },
  /** Reads that make the server ask testnet. */
  chain: { burst: 20, perMinute: 60 },
} as const;
export type LimitKind = keyof typeof KINDS;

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
      refuse("SLOW_DOWN", kind === "stranger" ? "You've written to a lot of new people today. Try again later." : `Slow down a little. Try again in ${wait} s.`, { retryAfter: wait });
    }
    b.left -= 1;
    if (this.buckets.size > 20_000) this.tidy(now);
  }
  private tidy(now: number) {
    for (const [id, b] of this.buckets) if (now - b.at > 86_400_000 || (!id.startsWith("stranger ") && now - b.at > 600_000)) this.buckets.delete(id);
  }
}
