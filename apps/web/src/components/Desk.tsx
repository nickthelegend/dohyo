/**
 * Where a call is made: the coins, the price, its chart, then whatever the page asks for. On a phone everything down
 * to the button fits one screen; on a desk the chart takes two thirds and the rest stands beside it.
 */
import type { ReactNode } from "react";
import { FIGHT_MARKETS } from "@agon/sdk";
import { clock, useNow } from "../lib/hooks";
import { useMoves, useQuote } from "../lib/prices";
import { PriceChart, Quote, type Bet } from "./PriceChart";
import { nextBell } from "../lib/fight";
import { CoinToken, DirPick } from "./ui";

export function Desk({ symbol, onSymbol, bet, bell, label = "Your call", children }: { symbol: string; onSymbol?: (s: string) => void; bet?: Bet; /** What the clock beside the price counts down to. */ bell?: { word: string; at: number }; label?: string; children: ReactNode }) {
  const now = useNow();
  return (
    <section className={`desk ${onSymbol ? "" : "one"}`} aria-label={label}>
      {onSymbol && <CoinChips value={symbol} onChange={onSymbol} label="Coin" />}
      <Quote symbol={symbol}>
        {bell && (
          <span className="desk-bell">
            {bell.word} <strong className="num">{clock(bell.at - now)}</strong>
          </span>
        )}
      </Quote>
      <PriceChart symbol={symbol} bet={bet} />
      <div className="desk-act">{children}</div>
    </section>
  );
}

// Coins that move between any two bells. Gold and currencies often don't, so they stand behind "More".
const FIRST = ["XLM", "BTC", "ETH", "SOL", "XRP", "ADA", "AVAX"];
/** Coins as chips, each with its day. The rest are behind "More". */
export function CoinChips({ value, onChange, label, first = FIRST }: { value: string; onChange: (s: string) => void; label: string; first?: string[] }) {
  const shown = first.includes(value) ? first : [value, ...first.slice(0, -1)];
  const moves = useMoves(shown);
  const { move } = useQuote(value);
  return (
    <div className="cchips" role="group" aria-label={label}>
      {shown.map((s) => {
        const mv = s === value ? move : moves[s];
        return (
          <button key={s} aria-pressed={s === value} aria-label={s} onClick={() => onChange(s)}>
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
          {FIGHT_MARKETS.filter((m) => !shown.includes(m.symbol)).map((m) => (
            <option key={m.symbol} value={m.symbol}>
              {m.symbol} · {m.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** The same in a sheet: the coins, a smaller chart with the bet on it, and the call. */
export function CallPick({ symbol, onSymbol, up, onUp, bet, label = "Coin", children }: { symbol: string; onSymbol: (s: string) => void; up: boolean; onUp: (up: boolean) => void; /** Left out: five minutes from the next bell a fight can take. */ bet?: Omit<Bet, "up">; label?: string; children?: ReactNode }) {
  const now = useNow();
  return (
    <div className="call">
      <CoinChips value={symbol} onChange={onSymbol} label={label} />
      <PriceChart small symbol={symbol} bet={{ ...(bet ?? nextBell(now)), up }} />
      {children ?? <DirPick up={up} onChange={onUp} sm />}
    </div>
  );
}
