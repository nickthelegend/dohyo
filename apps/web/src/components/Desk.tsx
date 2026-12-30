/**
 * Where a call is made: the coins, the price, its chart, then whatever the page asks for. On a phone everything down
 * to the button fits one screen; on a desk the chart takes two thirds and the rest stands beside it.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { FIGHT_MARKETS } from "@dohyo/sdk";
import { clock, useNow } from "../lib/hooks";
import { useNowPrices, useQuote, useOffer, type Range } from "../lib/prices";
import { PriceChart, Quote, type Bet } from "./PriceChart";
import { nextBell } from "../lib/fight";
import { CoinToken, DirPick } from "./ui";

export function Desk({ symbol, onSymbol, offered, coins, chart, bet, bell, label = "Your call", children }: { symbol: string; onSymbol?: (s: string) => void; /** Which coins can be picked for this fight. */ offered?: (s: string) => boolean; /** The whole choice, where it isn't every market. */ coins?: readonly string[]; /** How the chart begins, where another line decides. */ chart?: { first: Range; decides: boolean; over?: ReactNode }; bet?: Bet; /** What the clock beside the price counts down to. */ bell?: { word: string; at: number }; label?: string; children: ReactNode }) {
  const now = useNow();
  return (
    <section className={`desk ${onSymbol ? "" : "one"}`} aria-label={label}>
      {onSymbol && <CoinChips value={symbol} onChange={onSymbol} offered={offered} coins={coins} label="Coin" />}
      <Quote symbol={symbol}>
        {bell && (
          <span className="desk-bell">
            {bell.word} <strong className="num">{clock(bell.at - now)}</strong>
          </span>
        )}
      </Quote>
      <PriceChart symbol={symbol} bet={bet} {...chart} />
      <div className="desk-act">{children}</div>
    </section>
  );
}

// Gold and currencies stand behind "More".
const FIRST = ["XLM", "BTC", "ETH", "SOL", "XRP", "ADA", "AVAX"];
/** Coins as chips, each with its day. The rest are behind "More". */
export function CoinChips({ value, onChange, offered, coins, label, first = FIRST }: { value: string; onChange: (s: string) => void; /** Left out: what moves within five minutes. */ offered?: (s: string) => boolean; coins?: readonly string[]; label: string; first?: string[] }) {
  const offer = useOffer();
  const can = offered ?? ((s: string) => !!coins || offer.ok(s, null, 1));
  const shown = first.includes(value) ? first : [value, ...first.slice(0, -1)];
  const prices = useNowPrices(shown);
  const { move } = useQuote(value);
  const row = useRef<HTMLDivElement>(null);
  // On a phone the row scrolls. A coin that a link or a rematch filled in may lie outside of it.
  useEffect(() => {
    const all = row.current, one = all?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!all || !one) return;
    const [a, b] = [all.getBoundingClientRect(), one.getBoundingClientRect()];
    if (b.left < a.left || b.right > a.right) all.scrollLeft += b.left + b.width / 2 - a.left - a.width / 2;
  }, [value]);
  return (
    <div className="cchips" role="group" aria-label={label} ref={row}>
      {shown.map((s) => {
        const mv = s === value ? move : (prices[s]?.move ?? null);
        return (
          <button key={s} aria-pressed={s === value} aria-label={s} disabled={s !== value && !can(s)} onClick={() => onChange(s)}>
            <CoinToken sym={s} size={26} />
            <span>
              <b>{s}</b>
              <i className={`num ${mv === null || Math.abs(mv) < 0.005 ? "" : mv > 0 ? "up" : "down"}`}>{mv === null ? "…" : `${Math.abs(mv) < 0.005 ? "" : mv > 0 ? "+" : "−"}${Math.abs(mv).toFixed(2)}%`}</i>
            </span>
          </button>
        );
      })}
      <label className="cchips-more">
        More
        <select aria-label={`${label}: more markets`} value="" onChange={(e) => e.target.value && onChange(e.target.value)}>
          <option value="">More markets…</option>
          <MoreCoins but={shown} offered={can} coins={coins} why={offer.why} />
        </select>
      </label>
    </div>
  );
}

/** The rest of the coins for a list. What isn't offered stays in it, greyed, under the reason. */
export function MoreCoins({ but, offered, coins, why }: { but: string[]; offered: (s: string) => boolean; coins?: readonly string[]; why: string }) {
  const rest = FIGHT_MARKETS.filter((m) => !but.includes(m.symbol) && (!coins || coins.includes(m.symbol)));
  const still = rest.filter((m) => !offered(m.symbol));
  const row = (m: (typeof rest)[number], disabled = false) => (
    <option key={m.symbol} value={m.symbol} disabled={disabled}>
      {m.symbol} · {m.name}
    </option>
  );
  return (
    <>
      {rest.filter((m) => !still.includes(m)).map((m) => row(m))}
      {still.length > 0 && <optgroup label={why}>{still.map((m) => row(m, true))}</optgroup>}
    </>
  );
}

/** The same in a sheet: the coins, a smaller chart with the bet on it, and the call. */
export function CallPick({ symbol, onSymbol, offered, up, onUp, bet, label = "Coin", children }: { symbol: string; onSymbol: (s: string) => void; offered?: (s: string) => boolean; up: boolean; onUp: (up: boolean) => void; /** Left out: five minutes from the next bell a fight can take. */ bet?: Omit<Bet, "up">; label?: string; children?: ReactNode }) {
  const now = useNow();
  return (
    <div className="call">
      <CoinChips value={symbol} onChange={onSymbol} offered={offered} label={label} />
      <PriceChart small symbol={symbol} bet={{ ...(bet ?? nextBell(now)), up }} />
      {children ?? <DirPick up={up} onChange={onUp} sm />}
    </div>
  );
}
