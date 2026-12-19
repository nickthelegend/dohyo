/** Clash pieces shared by Home, Play and the lobby, in Clashy's versus-row language. */
import { Link } from "react-router-dom";
import { stroopsToXlm, type Clash, type Side } from "@agon/sdk";
import { clock } from "../lib/hooks";
import { clashEnd, phaseOf } from "../lib/arena";
import { useNames, nameOf } from "./common";
import { Avatar, CoinToken, LiveDot } from "./ui";
import { scriptedKind } from "../lib/demo";
import { MLink, reveal, useGlide, usePress } from "./motion";

export function ago(sec: number, now: number) {
  const s = Math.max(0, now - sec);
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
}

export function SideText({ s }: { s: Side }) {
  return (
    <span style={{ whiteSpace: "nowrap" }}>
      {s.market.symbol} <span className={s.up ? "up" : "down"}>{s.up ? "▲ up" : "▼ down"}</span>
    </span>
  );
}

function Name({ a, win }: { a?: string | null; win?: boolean }) {
  const names = useNames();
  const k = scriptedKind(a);
  return (
    <span className={win ? "up" : ""} style={{ fontWeight: 600 }}>
      {nameOf(names, a)}
      {k && <span className="chip-tag demo" style={{ marginLeft: 5, verticalAlign: 1 }}>{k === "demo" ? "demo" : "probe"}</span>}
    </span>
  );
}

/** One clash as Clashy's VersusRow: both faces, the coin, the stake and how it ended (or that it is live). */
export function VersusRow({ c, now, i = 0 }: { c: Clash; now: number; i?: number }) {
  const glide = useGlide();
  const press = usePress();
  const ph = phaseOf(c, now);
  const aWon = ph === "won" && c.winner === c.creator;
  const bWon = ph === "won" && !!c.joiner && c.winner === c.joiner;
  const status =
    ph === "live" ? (
      <span className="row" style={{ gap: 6, display: "inline-flex" }}>
        <LiveDot />
        <b className="down" style={{ fontSize: 12.5 }}>LIVE</b> · {clock(clashEnd(c) - now)} left
      </span>
    ) : ph === "open" ? (
      <span className="brand-soft">open · joins close in {clock(Number(c.start_ts) - now)}</span>
    ) : ph === "waiting" ? (
      <span>bell in {clock(Number(c.start_ts) - now)}</span>
    ) : ph === "settling" ? (
      <span>waiting for the closing price</span>
    ) : ph === "won" || ph === "draw" || ph === "void" ? (
      <span>{c.settled_at ? ago(Number(c.settled_at), now) : "settled"}</span>
    ) : (
      <span>{ph}</span>
    );
  return (
    <MLink {...reveal(i)} {...press} layout={glide} to={`/clash/${c.id}`} className="vs-row" aria-label={`Clash ${c.id}`}>
      <span className="vs-faces" aria-hidden="true">
        <Avatar address={c.creator} size={42} className={aWon ? "win" : ""} />
        {c.joiner ? <Avatar address={c.joiner} size={42} className={bWon ? "win" : ""} /> : <span className="av" style={{ position: "absolute", left: 30, width: 42, height: 42, border: "2px dashed var(--s4)", background: "var(--s3)" }} />}
      </span>
      <span className="grow">
        <span className="lines-1" style={{ display: "block", fontSize: 15 }}>
          <Name a={c.creator} win={aWon} /> <span className="dim t-small">vs</span> {c.joiner ? <Name a={c.joiner} win={bWon} /> : <span className="dim">open seat</span>}
        </span>
        <span className="t-small lines-1" style={{ display: "block", marginTop: 3 }}>
          {status} · {stroopsToXlm(c.stake)} XLM each
        </span>
      </span>
      <span className="stack" style={{ alignItems: "flex-end", gap: 4 }}>
        <span className="coin-stack">
          <CoinToken sym={c.a.market.symbol} size={28} />
          {!c.b_open && c.b.market.symbol !== c.a.market.symbol && <CoinToken sym={c.b.market.symbol} size={28} />}
        </span>
        {ph === "won" ? (
          <span className="t-small up" style={{ fontWeight: 700 }}>
            +{stroopsToXlm(c.stake)}
          </span>
        ) : ph === "draw" || ph === "void" ? (
          <span className="t-small">{ph === "void" ? "void" : "draw"}</span>
        ) : null}
      </span>
    </MLink>
  );
}
