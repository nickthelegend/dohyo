/**
 * Leaderboard: the podium first, with each prize inside its step, then the rows behind it. The week's points, pot and
 * payout are kept by the Season contract; "All time" is worked out from settled results on the Clash and Royale
 * contracts. Points, ranks and the contract are in one sheet.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { DEPLOYMENT, stroopsToXlm, xlmToStroops, type SeasonStanding, type SeasonSummary } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { short, useNow, usePoll } from "../lib/hooks";
import { agon, allClashes, rankPlayers } from "../lib/arena";
import { ContractLink, ErrorBox, KindTag, SignNote, useNames, nameOf } from "../components/common";
import { ART, Avatar, Money, RANKS, Seg, SkeletonRows, tierOf } from "../components/ui";
import { Bar } from "../components/shell";
import { Sheet } from "../components/sheet";
import { useAct } from "../components/join";
import { CountUp, MLink, reveal } from "../components/motion";

const PRIZES = [50, 30, 20];

interface Line {
  player: string;
  points: number;
  sub: string;
  prize?: bigint;
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const line = (s: SeasonStanding, prize?: bigint): Line => ({
  player: s.player,
  points: s.points,
  sub: [plural(s.wins, "win"), s.losses ? `${s.losses} lost` : "", s.draws ? plural(s.draws, "draw") : "", s.crowns ? plural(s.crowns, "royale") : ""].filter(Boolean).join(" · "),
  prize,
});
const span = (s: number) => {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const mi = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${mi}m` : `${mi}m ${s % 60}s`;
};
const day = (ts: bigint) => new Date(Number(ts) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

type View = "0" | "1" | "2" | "all";

export default function Leaderboard() {
  const w = useWallet();
  const now = useNow();
  const [view, setView] = useState<View>("0");
  const [sheet, setSheet] = useState<"pot" | "points" | null>(null);
  const cur = usePoll(() => agon.season.season(), [], 300_000);
  const back = view === "all" ? 0 : Number(view);
  const season = cur.data === undefined ? undefined : cur.data - BigInt(back);
  const week = usePoll<{ s: SeasonSummary; rows: SeasonStanding[] } | null>(
    async () => {
      if (season === undefined) return null;
      const [s, rows] = await Promise.all([agon.season.summary(season), agon.season.board(season)]);
      return { s, rows };
    },
    [season, w.activity.length],
    30_000,
  );
  const ever = usePoll(async () => (view === "all" || sheet === "points" ? rankPlayers(await allClashes(), await agon.royale.list(0n, 20)) : null), [view === "all" || sheet === "points"], 60_000);
  const d = week.data;
  const closed = !!d && Number(d.s.closed_at) > 0;
  const best = (ever.data ?? []).filter((p) => p.wins + p.losses + p.royales > 0);
  const rows: Line[] | null =
    view === "all"
      ? ever.data
        ? best.map((p) => ({ player: p.player, points: p.points, sub: `${p.wins} won · ${p.losses} lost · ${p.net >= 0n ? "+" : ""}${stroopsToXlm(p.net, 1)} XLM` }))
        : null
      : d
        ? d.rows.map((r, i) => line(r, d.s.paid.find((x) => x.who === r.player)?.amount ?? (i < 3 && !closed ? (d.s.pot * BigInt(PRIZES[i])) / 100n : undefined)))
        : null;
  const error = view === "all" ? ever.error : (week.error ?? cur.error);
  const mine = best.find((r) => r.player === w.address);

  return (
    <div className="screen board">
      <Bar back="/play" title="Leaderboard" />
      <div className="wrap">
        <div className="board-top">
          <Seg
            sm
            label="Board"
            value={view}
            onChange={setView}
            items={[
              { key: "0" as const, label: "This week" },
              { key: "1" as const, label: "Last week" },
              { key: "2" as const, label: "2 weeks ago" },
              { key: "all" as const, label: "All time" },
            ]}
          />
          {view !== "all" && d && (
            <p className="board-pot">
              <img src={ART.trophy} alt="" width={52} height={52} />
              <span>
                <Money stroops={d.s.pot} size={40} className="gold" />
                <i>{back ? `${day(d.s.start_ts)} to ${day(d.s.end_ts)}, ${closed ? (d.s.paid.length ? "paid" : "rolled over") : "closing"}` : `${span(Math.max(0, Number(d.s.end_ts) - now))} left`}</i>
              </span>
            </p>
          )}
          {view === "0" && (
            <button className="btn" onClick={() => setSheet("pot")}>
              Add to the pot
            </button>
          )}
        </div>
        {error && !rows ? <ErrorBox error={error} onRetry={view === "all" ? ever.reload : week.reload} /> : !rows ? <SkeletonRows n={3} h={140} /> : <Board key={view} rows={rows} me={w.address} old={back > 0} />}
        <div className="rows-foot">
          <button className="more" onClick={() => setSheet("points")}>
            Points and ranks
          </button>
        </div>
      </div>

      <Sheet open={sheet === "pot" && !!d} onClose={() => setSheet(null)} title="Add to the pot">
        {d && <AddToPot s={d.s} onDone={() => (week.reload(), setSheet(null))} />}
      </Sheet>
      <Sheet open={sheet === "points"} onClose={() => setSheet(null)} title="Points and ranks">
        <h3>This week</h3>
        <dl className="kv big">
          {(
            [
              ["Beat a player", 25],
              ["Beat a house bot", 10],
              ["Draw", 5],
              ["Fight and lose", 3],
              ["Outlast a player in a royale", 10],
              ["Outlast a bot in a royale", 4],
            ] as const
          ).map(([k, v]) => (
            <div key={k} style={{ display: "contents" }}>
              <dt>{k}</dt>
              <dd className="num">+{v}</dd>
            </div>
          ))}
        </dl>
        <p className="hint">Stakes of 1 XLM or more count. The same pair scores three times a week. House bots can't win the pot.</p>
        <h3>All time</h3>
        <dl className="kv big">
          <dt>Clash won, lost</dt>
          <dd className="num">+25, −15</dd>
          <dt>Royale won</dt>
          <dd className="num">+40</dd>
        </dl>
        <h3>Ranks, by wins</h3>
        <Ladder tier={w.address && ever.data ? tierOf(mine ? mine.wins + mine.royales : 0) : undefined} />
        <p className="links">
          <span>
            Contract <ContractLink id={DEPLOYMENT.season!} />
          </span>
        </p>
      </Sheet>
    </div>
  );
}

export function Ladder({ tier }: { tier?: string }) {
  return (
    <div className="ladder" role="list" aria-label="Ranks by on-chain wins">
      {RANKS.map((r) => (
        <div key={r.t} role="listitem" className={`rung ${r.t === tier ? "on" : ""}`} aria-current={r.t === tier ? "true" : undefined}>
          <img src={`/art/rank-${r.t}.webp`} alt="" />
          <b>{r.label}</b>
          <span className="num">{r.at}+</span>
        </div>
      ))}
    </div>
  );
}

function AddToPot({ s, onDone }: { s: SeasonSummary; onDone: () => void }) {
  const w = useWallet();
  const act = useAct();
  const names = useNames();
  const [xlm, setXlm] = useState(5);
  const add = act(async (who) => {
    await w.send(await agon.season.sponsor(who, s.season, xlmToStroops(xlm)), `Added ${xlm} XLM to the season pot`);
    onDone();
  });
  return (
    <>
      <img className="sheet-art" src={ART.pot} alt="" width={1536} height={1024} />
      <Seg label="Amount" value={xlm} onChange={setXlm} unit="XLM" items={[1, 5, 25].map((n) => ({ key: n, label: n }))} />
      <button className="btn lg block" disabled={!!w.busy} onClick={add}>
        {w.busy ? <span className="spinner" /> : null} Add {xlm} XLM
      </button>
      <p className="hint">It goes to the top three. You can't take it back.</p>
      <SignNote />
      {s.sponsors.length > 0 && (
        <>
          <h3>In the pot</h3>
          <div className="standings">
            {s.sponsors.map((x) => (
              <Link key={x.who} to={`/u/${x.who}`}>
                <Avatar address={x.who} size={36} />
                <span className="grow">
                  <b className="lines-1">
                    {x.who === w.address ? "You" : nameOf(names, x.who)} <KindTag a={x.who} />
                  </b>
                </span>
                <span className="num gold">{stroopsToXlm(x.amount, 0)} XLM</span>
              </Link>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function Board({ rows, me, old }: { rows: Line[]; me: string | null; old: boolean }) {
  const names = useNames();
  const [every, setEvery] = useState(false);
  const at = me ? rows.findIndex((r) => r.player === me) : -1;
  if (!rows.length)
    return (
      <div className="podium-0">
        <img src={ART.podium} alt="" width={640} height={640} />
        <h2>{old ? "Nobody fought that week" : "The top step is free"}</h2>
        <Link className="btn lg" to="/play/clash">
          Take the lead
        </Link>
      </div>
    );
  const rest = rows.slice(3);
  const shown = every ? rest : rest.slice(0, 6);
  // Anyone can pick any name, so two players who share one also show their address.
  const all = rows.map((r) => nameOf(names, r.player));
  const twin = (a: string) => a !== me && all.filter((n) => n === nameOf(names, a)).length > 1;
  return (
    <>
      <div className="podium">
        {[1, 0, 2].map((i) => {
          const p = rows[i];
          return (
            <div key={i} className={`pod p${i + 1}`}>
              {p ? (
                <Link to={`/u/${p.player}`} className="pod-who">
                  <Avatar address={p.player} size={i === 0 ? 148 : 116} ring={i === 0 ? "gold" : p.player === me ? "you" : undefined} />
                  <b className="lines-1">{p.player === me ? "You" : nameOf(names, p.player)}</b>
                  {twin(p.player) && <span className="twin num">{short(p.player)}</span>}
                  <KindTag a={p.player} />
                </Link>
              ) : (
                <span className="pod-who">
                  <span className="seat" />
                  <b className="dim">Open</b>
                </span>
              )}
              <div className="step">
                <b className="num">{i + 1}</b>
                {p && (
                  <span className="num">
                    <CountUp value={p.points} format={(n) => String(Math.round(n))} /> pts
                  </span>
                )}
                {p?.prize !== undefined && p.prize > 0n && <span className="num gold">{stroopsToXlm(p.prize)} XLM</span>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="ranks">
        {shown.map((p, i) => (
          <Row key={p.player} p={p} i={i + 3} you={p.player === me} twin={twin(p.player)} />
        ))}
        {at >= 3 && !shown.includes(rows[at]) && <Row p={rows[at]} i={at} you />}
      </div>
      {rest.length > 6 && (
        <div className="rows-foot">
          <button className="more" aria-expanded={every} onClick={() => setEvery((x) => !x)}>
            {every ? "Fewer" : `All ${rows.length}`}
          </button>
        </div>
      )}
    </>
  );
}

function Row({ p, i, you, twin }: { p: Line; i: number; you: boolean; twin?: boolean }) {
  const names = useNames();
  return (
    <MLink {...reveal(i - 3)} to={`/u/${p.player}`} className={`rank-row ${you ? "you" : ""}`}>
      <i className="num">{i + 1}</i>
      <Avatar address={p.player} size={44} />
      <b className="lines-1">{you ? "You" : nameOf(names, p.player)}</b>
      {twin && <span className="twin num">{short(p.player)}</span>}
      <KindTag a={p.player} />
      <span className="rank-sub">{p.sub}</span>
      <span className="num rank-pts">{p.points}</span>
    </MLink>
  );
}
