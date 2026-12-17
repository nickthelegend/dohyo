/**
 * Agon's signature components (UI redo, Dec 17). Each one comes from a reference
 * take in design-references/picks/agon.md and lapa-references/picks/agon.md:
 *
 *   Plate         chamfered HUD card with a notched name tab and bracket corners (str8fire)
 *   TagChip       split "MODE | CLASH" chip (Tesoro)
 *   BellClock     digit-tile countdown to the next Reflector boundary (w128 countdown, w111 reset tiles)
 *   StripeMeter   slanted stripe gauge for rounds, signatures and fighters (str8fire)
 *   StepTiles     staggered 4-step tile row, one object per tile (Tesoro)
 *   MarketCard    "XLM Up or Down · 5 min" card with Up/Down buttons and a pool split bar (Limitless)
 *   Podium        top-3 cards with rank badges over the table (w111 leaderboard)
 *   FighterCard   roster card with a portrait and a notched name tab (str8fire roster, m47 squad builder)
 *   PrizeCard     pot, countdown, actions and detail rows with icons (m91 tournament)
 *   Permissions   what a session key can and can't do (Ava protocol)
 *   TxMarquee     live contract events from Soroban RPC, "/"-separated (str8fire credits marquee)
 *
 * Every number they show comes from the chain or the clock; none are filler.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { recentEvents, txUrl, type ArenaEvent } from "@agon/sdk";
import { useNow, usePoll } from "../lib/hooks";

export type IconName = "swords" | "trophy" | "crown" | "shield" | "flame" | "skull" | "timer" | "up" | "down" | "team" | "chat" | "bolt";

export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return <img className={`kicon ${className ?? ""}`} src={`/art/kit/icon-${name}.png`} width={size} height={size} alt="" aria-hidden="true" />;
}

export function TagChip({ k, v, tone }: { k: string; v: ReactNode; tone?: "volt" | "crimson" }) {
  return (
    <span className={`tagchip ${tone ?? ""}`}>
      <span className="tagchip-k">{k}</span>
      <span className="tagchip-v">{v}</span>
    </span>
  );
}

/** Chamfered card. `tab` puts a notched label on the top edge; `brackets` draws corner marks. */
export function Plate({
  children,
  tab,
  tone,
  brackets,
  className,
  style,
  as: As = "section",
}: {
  children: ReactNode;
  tab?: ReactNode;
  tone?: "volt" | "crimson";
  brackets?: boolean;
  className?: string;
  style?: CSSProperties;
  as?: "section" | "div" | "article";
}) {
  return (
    <As className={`card plate ${tone ? `plate-${tone}` : ""} ${brackets ? "brk" : ""} ${className ?? ""}`} style={style}>
      {tab && <div className="plate-tab">{tab}</div>}
      {children}
    </As>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Digit tiles counting down to the next `period`-second boundary (the next oracle price). */
export function BellClock({ period = 300, label = "Next oracle bell", compact }: { period?: number; label?: string; compact?: boolean }) {
  const now = useNow();
  const next = Math.ceil((now + 1) / period) * period;
  const left = Math.max(0, next - now);
  const digits = `${pad(Math.floor(left / 60))}${pad(left % 60)}`;
  const at = new Date(next * 1000).toISOString().slice(11, 16);
  return (
    <div className={`bell ${compact ? "bell-compact" : ""}`} role="timer" aria-label={`${label} at ${at} UTC, in ${Math.floor(left / 60)} minutes ${left % 60} seconds`}>
      <div className="bell-label">
        <span className="dot live" /> {label} · {at} UTC
      </div>
      <div className="bell-tiles" aria-hidden="true">
        <span className="tile">{digits[0]}</span>
        <span className="tile">{digits[1]}</span>
        <span className="colon">:</span>
        <span className="tile">{digits[2]}</span>
        <span className="tile">{digits[3]}</span>
      </div>
    </div>
  );
}

/** Digit tiles for any number of seconds left (fight bells, joins closing). */
export function Countdown({ label, sec, compact = true }: { label: string; sec: number; compact?: boolean }) {
  const left = Math.max(0, Math.floor(sec));
  const m = Math.min(99, Math.floor(left / 60));
  const digits = `${pad(m)}${pad(left % 60)}`;
  return (
    <div className={`bell ${compact ? "bell-compact" : ""}`} role="timer" aria-label={`${label}: ${m} minutes ${left % 60} seconds`}>
      <div className="bell-label">{label}</div>
      <div className="bell-tiles" aria-hidden="true">
        <span className="tile">{digits[0]}</span>
        <span className="tile">{digits[1]}</span>
        <span className="colon">:</span>
        <span className="tile">{digits[2]}</span>
        <span className="tile">{digits[3]}</span>
      </div>
    </div>
  );
}

export function StripeMeter({ total, filled, tone = "volt", label }: { total: number; filled: number; tone?: "volt" | "crimson" | "steel"; label?: string }) {
  const n = Math.max(1, Math.min(total, 24));
  return (
    <div className="stripes" role="meter" aria-valuemin={0} aria-valuemax={total} aria-valuenow={filled} aria-label={label ?? `${filled} of ${total}`}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={`stripe ${i < filled ? `on ${tone}` : ""}`} />
      ))}
    </div>
  );
}

export interface Step {
  art: string;
  title: string;
  body: ReactNode;
}
export function StepTiles({ steps }: { steps: Step[] }) {
  return (
    <ol className="steps">
      {steps.map((s, i) => (
        <li key={s.title} className="step reveal" style={{ ["--i" as string]: i }}>
          <div className="step-tile">
            <span className="step-n">0{i + 1}</span>
            <img src={s.art} alt="" loading="lazy" />
          </div>
          <h3>{s.title}</h3>
          <p>{s.body}</p>
        </li>
      ))}
    </ol>
  );
}

/** A room as a market card: question, Up/Down buttons and the live pool split for the next round. */
export function MarketCard({
  to,
  symbol,
  title,
  period,
  upPool,
  downPool,
  price,
  change,
  lockIn,
}: {
  to: string;
  symbol: string;
  title: string;
  period: string;
  upPool: number;
  downPool: number;
  price?: string;
  change?: number;
  lockIn: string;
}) {
  const total = upPool + downPool;
  const upPct = total > 0 ? Math.round((upPool / total) * 100) : 50;
  return (
    <Plate className="mcard" as="article">
      <div className="mcard-head">
        <span className="mcard-glyph">{symbol.slice(0, 4)}</span>
        <div className="mcard-title">
          <Link to={to} className="mcard-link">
            {title}
          </Link>
          <span className="dim mono">
            {period} · locks in {lockIn}
          </span>
        </div>
        {price && (
          <div className="mcard-price mono">
            {price}
            {change !== undefined && <span className={change >= 0 ? "up" : "down"}> {change >= 0 ? "+" : ""}{change.toFixed(2)}%</span>}
          </div>
        )}
      </div>
      <div className="mcard-btns">
        <Link className="btn up-btn" to={`${to}?side=up`}>
          ▲ Up
        </Link>
        <Link className="btn down-btn" to={`${to}?side=down`}>
          ▼ Down
        </Link>
      </div>
      <div className="splitbar" aria-label={total > 0 ? `${upPct}% of the pool on Up` : "No bets in this round yet"}>
        <span style={{ width: `${upPct}%` }} />
      </div>
      <div className="row between mono" style={{ fontSize: 12 }}>
        <span className="up">{total > 0 ? `${upPct}% Up` : "no bets yet"}</span>
        <span className="dim">pool {total.toFixed(2)} XLM</span>
        <span className="down">{total > 0 ? `${100 - upPct}% Down` : ""}</span>
      </div>
    </Plate>
  );
}

export type Tier = "bronze" | "silver" | "gold" | "platinum" | "obsidian" | "diamond";
/** Rank from on-chain wins (Clash + Royale + Room rounds won). Thresholds are Agon's own. */
export function tierOf(wins: number): Tier {
  return wins >= 50 ? "diamond" : wins >= 25 ? "obsidian" : wins >= 12 ? "platinum" : wins >= 6 ? "gold" : wins >= 2 ? "silver" : "bronze";
}
export function RankBadge({ wins, size = 40 }: { wins: number; size?: number }) {
  const t = tierOf(wins);
  return <img className="rank" src={`/art/kit/rank-${t}.png`} width={size} height={size} alt={`${t} rank`} title={`${t[0].toUpperCase()}${t.slice(1)} · ${wins} on-chain wins`} />;
}

export interface PodiumRow {
  key: string;
  who: ReactNode;
  wins: number;
  value: ReactNode;
  sub?: ReactNode;
}
export function Podium({ rows }: { rows: PodiumRow[] }) {
  const top = rows.slice(0, 3);
  return (
    <div className="podium">
      {top.map((r, i) => (
        <Plate key={r.key} className={`pod pod-${i + 1}`} tone={i === 0 ? "volt" : undefined} as="div">
          <div className="row between">
            <span className="pod-place">{i + 1}</span>
            <RankBadge wins={r.wins} size={36} />
          </div>
          <div className="pod-who">{r.who}</div>
          <div className="pod-val mono">{r.value}</div>
          {r.sub && <div className="dim mono" style={{ fontSize: 12 }}>{r.sub}</div>}
        </Plate>
      ))}
    </div>
  );
}

export const FIGHTER_ART = ["thumbs", "angry", "flex", "salute", "laugh", "cry"] as const;
export function fighterArt(i: number, mood?: (typeof FIGHTER_ART)[number]) {
  return `/art/kit/fighter-${mood ?? FIGHTER_ART[i % 4]}.png`;
}

export function FighterCard({
  img,
  name,
  sub,
  status,
  tone,
  dim,
}: {
  img: string;
  name: ReactNode;
  sub?: ReactNode;
  status?: ReactNode;
  tone?: "volt" | "crimson";
  dim?: boolean;
}) {
  return (
    <div className={`fcard ${tone ? `fcard-${tone}` : ""} ${dim ? "fcard-dim" : ""}`}>
      <div className="fcard-art">
        <img src={img} alt="" loading="lazy" />
        {status && <span className="fcard-status">{status}</span>}
      </div>
      <div className="fcard-tab">
        <span className="fcard-name">{name}</span>
        {sub && <span className="fcard-sub mono">{sub}</span>}
      </div>
    </div>
  );
}

export function PrizeCard({
  label,
  amount,
  sub,
  art,
  actions,
  rows,
}: {
  label: string;
  amount: ReactNode;
  sub?: ReactNode;
  art: string;
  actions?: ReactNode;
  rows: { icon: IconName; k: string; v: ReactNode }[];
}) {
  return (
    <Plate className="prize" tone="volt" brackets>
      <div className="prize-top">
        <div>
          <div className="label">{label}</div>
          <div className="prize-amt">{amount}</div>
          {sub && <div className="mono dim" style={{ fontSize: 13 }}>{sub}</div>}
          {actions && <div className="row" style={{ marginTop: 14, gap: 8, flexWrap: "wrap" }}>{actions}</div>}
        </div>
        <img className="prize-art float" src={art} alt="" />
      </div>
      <dl className="prize-rows">
        {rows.map((r) => (
          <div key={r.k} className="prize-row">
            <span className="prize-ic">
              <Icon name={r.icon} size={18} />
            </span>
            <dt>{r.k}</dt>
            <dd>{r.v}</dd>
          </div>
        ))}
      </dl>
    </Plate>
  );
}

export function Permissions({ can, cant, title }: { can: ReactNode[]; cant: ReactNode[]; title?: ReactNode }) {
  return (
    <div className="perms">
      {title && <div className="label" style={{ marginBottom: 10 }}>{title}</div>}
      <div className="perms-grid">
        <div>
          <div className="perms-h up">Can</div>
          <ul>
            {can.map((c, i) => (
              <li key={i}>
                <span className="up" aria-hidden="true">✓</span> {c}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <div className="perms-h down">Can't</div>
          <ul>
            {cant.map((c, i) => (
              <li key={i}>
                <span className="down" aria-hidden="true">✕</span> {c}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

const ago = (iso: string, now: number) => {
  const s = Math.max(0, now - Math.floor(Date.parse(iso) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`;
};

/** A marquee of the newest Clash, Rooms and Royale events, straight from Soroban RPC. */
export function TxMarquee() {
  const ev = usePoll(() => recentEvents(18), [], 30_000);
  const now = useNow();
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPaused(m.matches);
  }, []);
  const items: ArenaEvent[] = ev.data ?? [];
  return (
    <div className="marquee" aria-label="Latest on-chain events">
      <span className="marquee-tag">
        <span className="dot live" /> On chain
      </span>
      {ev.error && !ev.data ? (
        <span className="marquee-msg">Couldn&apos;t read Soroban RPC events: {ev.error.slice(0, 80)}</span>
      ) : !ev.data ? (
        <span className="marquee-msg">Reading the latest contract events…</span>
      ) : items.length === 0 ? (
        <span className="marquee-msg">No Agon contract events in the RPC window yet.</span>
      ) : (
        <div className={`marquee-track ${paused ? "paused" : ""}`} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)}>
          {[0, 1].map((copy) => (
            <div key={copy} className="marquee-run" aria-hidden={copy === 1}>
              {items.map((e) => (
                <span key={`${copy}-${e.txHash}-${e.action}`} className="marquee-item">
                  <span className={`mk ${e.kind}`}>{e.kind}</span>
                  {e.path ? (
                    <Link to={e.path} tabIndex={copy ? -1 : 0}>
                      {e.text}
                    </Link>
                  ) : (
                    <span>{e.text}</span>
                  )}
                  <a className="mono dim" href={txUrl(e.txHash)} target="_blank" rel="noreferrer" tabIndex={copy ? -1 : 0}>
                    {e.txHash.slice(0, 6)}… · {ago(e.at, now)}
                  </a>
                  <span className="sep" aria-hidden="true">/</span>
                </span>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Adds .in to .reveal elements as they scroll into view (static under reduced motion). */
export function useReveal(dep?: unknown) {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(".reveal:not(.in)"));
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
      els.forEach((e) => e.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }),
      { rootMargin: "0px 0px -8% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [dep]);
}

/** Counts up to `value` once (number ticker); shows the value at once under reduced motion. */
export function Ticker({ value, decimals = 0, suffix = "" }: { value: number; decimals?: number; suffix?: string }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setV(value);
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 700);
      setV(value * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return (
    <>
      {v.toFixed(decimals)}
      {suffix}
    </>
  );
}
