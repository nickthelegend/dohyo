/**
 * No fights that would only tie (packages/sdk/src/still.ts has the rule). Once an hour this reads the last day of
 * Reflector's published prices from the chain, and until the next hour it knows which choices hardly move. The app shows
 * the same measurement; the relay asks `refusal` before it pays for a call that chooses a coin.
 */
import { Address, scValToNative, type xdr } from "@stellar/stellar-sdk";
import { Agon, AgonError, FIGHT_MARKETS, FIGHT_ROUNDS, RESOLUTION, STILL_FOR, gameAt, canFight, lengthFor, measure, market, moves, type Day, type Still } from "@dohyo/sdk";

const HOUR = 3_600_000;
const DAY = 86_400;
type Side = { market?: { symbol?: string } } | null;

export interface Chain {
  /** The last day of every coin the app offers, by symbol. */
  days(now: number): Promise<Map<string, Day>>;
  /** The opener's side of a clash, and whether whoever joins picks theirs. Null when there is no such clash. */
  clash(id: bigint): Promise<{ a: string; free: boolean; rounds: number } | null>;
  /** What a room is about, and how many rounds of five minutes one of its bets runs. Null when there is no such room. */
  room(id: number): Promise<{ symbol: string; rounds: number } | null>;
}

export function onChain(agon = new Agon()): Chain {
  const none = (e: unknown) => {
    // "NotFound" in Clash, "RoomNotFound" in Rooms.
    if (e instanceof AgonError && e.name_?.endsWith("NotFound")) return null;
    throw e;
  };
  return {
    async days(now) {
      const last = Math.floor(now / 1000 / RESOLUTION) * RESOLUTION;
      const times = Array.from({ length: DAY / RESOLUTION + 1 }, (_, i) => last - i * RESOLUTION);
      const boards = [await agon.oracle.board(0, times), await agon.oracle.board(1, times)];
      return new Map(FIGHT_MARKETS.map((m) => [m.symbol, new Map((boards[m.feed].get(m.symbol) ?? []).map((p) => [Number(p.timestamp), p.price]))]));
    },
    clash: (id) => agon.clash.get(id).then((c) => ({ a: c.a.market.symbol, free: c.b_open, rounds: Number(c.rounds) }), none),
    room: (id) => agon.rooms.room(id).then((r) => ({ symbol: r.market.symbol, rounds: Number(r.period) / RESOLUTION }), none),
  };
}

const NOTHING = "Nothing was sent.";
const named = (s: string) => market(s).name.replace(/ \(.*/, "");

export class Stillness {
  latest: Still | null = null;
  /** The prices it was measured from. */
  days: ReadonlyMap<string, Day> | null = null;
  error: string | null = null;
  private timer?: NodeJS.Timeout;
  private rooms = new Map<number, { symbol: string; rounds: number }>();

  constructor(
    private readonly chain: Chain = onChain(),
    private readonly now: () => number = Date.now,
  ) {}

  /** Measures now and then every hour. After a failure it tries again in five minutes; the last answer counts for two hours. */
  start() {
    void this.refresh().then((ok) => {
      this.timer = setTimeout(() => this.start(), ok ? HOUR : HOUR / 12);
      this.timer.unref();
    });
  }
  stop() {
    clearTimeout(this.timer);
  }
  async refresh(): Promise<boolean> {
    try {
      this.days = await this.chain.days(this.now());
      this.latest = measure(this.days, Math.floor(this.now() / 1000));
      this.error = null;
      return true;
    } catch (e) {
      this.error = (e as Error).message.slice(0, 200);
      console.error("[still] couldn't measure:", this.error);
      return false;
    }
  }

  /** Why this choice isn't offered, as a sentence for the player, or null when it is. */
  why(a: string, b: string | null, rounds: number): string | null {
    const now = this.now() / 1000;
    if (moves(this.latest, a, b, rounds, now)) return null;
    const odd = [a, b].find((s) => s && !canFight(s));
    if (odd) return `${odd.slice(0, 12)} isn't one of the coins here. ${NOTHING}`;
    if (!this.latest || now - this.latest.at > STILL_FOR) return `Only coins can be picked until today's prices are measured. ${NOTHING}`;
    const what = b && b !== a ? `${named(a)} against ${named(b)}` : named(a);
    const longer = lengthFor(this.latest, a, b, rounds, FIGHT_ROUNDS, now);
    return `${what} hardly moves today: a fight of ${rounds * 5} minutes on it would often tie. Pick ${longer ? `one of ${longer * 5} minutes, or ` : ""}another coin. ${NOTHING}`;
  }

  /**
   * For the relay and for a squad's vote: the reason to refuse this call, or null. Only calls that choose a coin are
   * looked at; one without a coin where it belongs is left to the contract, which refuses it. Whoever takes a corner somebody else already chose is never turned away, because that stake is in.
   */
  async refusal(func: xdr.HostFunction): Promise<string | null> {
    if (func.type !== "hostFunctionTypeInvokeContract") return null;
    const { contractAddress, functionName, args } = func.invokeContract;
    const arg = <T>(i: number) => (args[i] ? (scValToNative(args[i]) as T) : undefined);
    switch (`${gameAt(Address.fromScAddress(contractAddress).toString())?.game} ${String(functionName)}`) {
      case "clash open": {
        const a = arg<Side>(1)?.market?.symbol;
        // An open choice for the rival is judged when they make it. Until then the opener's own coin has to move.
        return a ? this.why(a, arg<Side>(2)?.market?.symbol ?? null, Number(arg<number>(5))) : null;
      }
      case "clash join": {
        const b = arg<Side>(2)?.market?.symbol;
        const c = b ? await this.chain.clash(arg<bigint>(0)!) : null;
        return b && c?.free ? this.why(c.a, b, c.rounds) : null;
      }
      case "rooms create_room": {
        const s = arg<{ symbol?: string }>(2)?.symbol;
        return s ? this.why(s, null, Number(arg<bigint>(3)) / RESOLUTION) : null;
      }
      case "rooms bet": {
        const id = Number(arg<number>(1));
        const r = this.rooms.get(id) ?? (await this.chain.room(id));
        if (r) this.rooms.set(id, r);
        return r && this.why(r.symbol, null, r.rounds);
      }
      default:
        return null;
    }
  }
}
