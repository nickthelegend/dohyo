/**
 * Leaderboard: this week's season (points, pot and payout all kept by the Season contract), and the all-time
 * board worked out from settled results on the Clash and Royale contracts. Podium, your own row, the list,
 * and the ladder of ranks.
 */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { DEPLOYMENT, stroopsToXlm, xlmToStroops, type SeasonStanding, type SeasonSummary } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { useNow, usePoll } from "../lib/hooks";
import { agon, allClashes, rankPlayers, type Ranked } from "../lib/arena";
import { AccountGate, ContractLink, ErrorBox, KindTag, SignNote, Who, useNames, nameOf } from "../components/common";
import { ART, Avatar, BackBtn, BalancePill, Money, Pending, RANKS, RankBadge, Seg, SkeletonRows, UnderTabs, tierOf } from "../components/ui";
import { CountUp, MLink, m, reveal } from "../components/motion";

const PRIZES = [50, 30, 20];

export default function Leaderboard() {
  const w = useWallet();
  const [tab, setTab] = useState<"week" | "all">("week");
  const board = usePoll(async () => rankPlayers(await allClashes(), await agon.royale.list(0n, 20)), [], 60_000);
  const rows = (board.data ?? []).filter((p) => p.wins + p.losses + p.royales > 0);
  const mine = w.address ? rows.find((r) => r.player === w.address) : undefined;
  const myWins = mine ? mine.wins + mine.royales : 0;
  return (
    <div className="page">
      <div className="title-row">
        <BackBtn to="/play" />
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      <Season />
      <div style={{ marginTop: 26 }}>
        <UnderTabs
          label="Board"
          value={tab}
          onChange={setTab}
          items={[
            { key: "week", label: "This week" },
            { key: "all", label: "All time" },
          ]}
        />
      </div>
      {tab === "week" ? <Week /> : <AllTime board={board} rows={rows} me={w.address} />}

      <div className="row between" style={{ marginTop: 34, gap: 12 }}>
        <div>
          <h2 className="t-title">The ladder</h2>
          <p className="lead-text">Your rank follows your wins on chain, clashes and royales together. It never resets.</p>
        </div>
        <img className="float" src={ART.rankUp} alt="" width={96} height={96} loading="lazy" />
      </div>
      <div className="ladder" role="list" style={{ marginTop: 14 }}>
        {RANKS.map((r) => (
          <div key={r.t} role="listitem" className={`rung ${w.address && tierOf(myWins) === r.t ? "on" : ""}`}>
            <img src={`/art/rank-${r.t}.webp`} alt="" />
            <div className="n">{r.label}</div>
            <div className="t-small">{r.at ? `${r.at}+ wins` : "Everyone"}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

const span = (s: number) => {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const mi = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${mi}m` : `${mi}m ${s % 60}s`;
};
const day = (ts: bigint) => new Date(Number(ts) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** This week's pot: how much, how long, who put it in, and the button to add to it. */
function Season() {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const s = usePoll(async () => agon.season.summary(await agon.season.season()), [w.activity.length], 30_000);
  const [xlm, setXlm] = useState(5);
  const [open, setOpen] = useState(false);
  const d = s.data;
  const add = async () => {
    await w.send(await agon.season.sponsor(w.address!, d!.season, xlmToStroops(xlm)), `Added ${xlm} XLM to the season pot`);
    s.reload();
  };
  return (
    <section className="scene-head season">
      <img src={ART.pot} alt="" width={1536} height={1024} />
      <div className="sh-body">
        <h1>
          {d ? <Money stroops={d.pot} size={84} /> : <span className="skel" style={{ display: "inline-block", width: 260, height: 84 }} />}
        </h1>
        <p className="lead-text">
          in this week's pot. The contract keeps the score and pays the top three {PRIZES.join(", ").replace(/, (\d+)$/, " and $1")} percent when the week closes.
        </p>
        {s.error && <ErrorBox error={s.error} onRetry={s.reload} />}
        <div className="row wrap" style={{ gap: 10, marginTop: 18 }}>
          <Link className="btn lg" to="/play/clash">
            Fight for points
          </Link>
          <button className="btn lg ghost" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            Add to the pot
          </button>
        </div>
        {d && (
          <p className="sh-line">
            <b className="num">{span(Math.max(0, Number(d.end_ts) - now))}</b> left · {day(d.start_ts)} to {day(d.end_ts)}, UTC
            {d.sponsors.length > 0 && (
              <>
                {" "}
                · put in by{" "}
                {d.sponsors.slice(0, 3).map((x, i) => (
                  <span key={x.who}>
                    {i > 0 && ", "}
                    <Link className="link" to={`/u/${x.who}`}>
                      {x.who === w.address ? "you" : nameOf(names, x.who)}
                    </Link>{" "}
                    <KindTag a={x.who} />
                  </span>
                ))}
                {d.sponsors.length > 3 && ` and ${d.sponsors.length - 3} more`}
              </>
            )}
          </p>
        )}
      </div>
      {open && d && (
        <m.div className="sh-act" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
          <AccountGate why="Anyone can add to the pot.">
            <div className="panel">
              <h2>Add to the pot</h2>
              <p className="sub">It goes to this week's top three. It can't be taken back.</p>
              <div style={{ marginTop: 12 }}>
                <Seg label="Amount" value={xlm} onChange={setXlm} items={[1, 5, 25].map((n) => ({ key: n, label: `${n} XLM` }))} />
              </div>
              <button className="btn gold block lg" style={{ marginTop: 12 }} disabled={!!w.busy} onClick={() => add().catch(w.report)}>
                {w.busy ? <span className="spinner" /> : null} Add {xlm} XLM
              </button>
              <SignNote />
            </div>
          </AccountGate>
        </m.div>
      )}
    </section>
  );
}

interface Line {
  player: string;
  points: number;
  sub: ReactNode;
  prize?: bigint;
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const line = (s: SeasonStanding, prize?: bigint): Line => ({
  player: s.player,
  points: s.points,
  sub: [plural(s.wins, "win"), s.losses ? `${s.losses} lost` : "", s.draws ? plural(s.draws, "draw") : "", s.crowns ? plural(s.crowns, "royale") : ""].filter(Boolean).join(" · "),
  prize,
});

function Week() {
  const w = useWallet();
  const [pick, setPick] = useState(0);
  const cur = usePoll(() => agon.season.season(), [], 300_000);
  const season = cur.data === undefined ? undefined : cur.data - BigInt(pick);
  const d = usePoll<{ s: SeasonSummary; rows: SeasonStanding[] } | null>(
    async () => {
      if (season === undefined) return null;
      const [s, rows] = await Promise.all([agon.season.summary(season), agon.season.board(season)]);
      return { s, rows };
    },
    [season, w.activity.length],
    30_000,
  );
  const rows = (d.data?.rows ?? []).map((r, i) => {
    const paid = d.data!.s.paid.find((x) => x.who === r.player)?.amount;
    return line(r, paid ?? (i < 3 && !Number(d.data!.s.closed_at) ? (d.data!.s.pot * BigInt(PRIZES[i])) / 100n : undefined));
  });
  const closed = !!d.data && Number(d.data.s.closed_at) > 0;
  return (
    <div className="cols board-cols">
      <div>
        {d.error || cur.error ? (
          <ErrorBox error={(d.error ?? cur.error)!} onRetry={d.reload} />
        ) : !d.data ? (
          <SkeletonRows n={4} />
        ) : rows.length ? (
          <Board rows={rows} me={w.address} prizeWord={closed ? "won" : "in line for"} />
        ) : (
          <div className="card flat" style={{ marginTop: 14 }}>
            <Pending art={ART.podium} title={pick ? "Nobody scored that week" : "The week is wide open"} body={pick ? "The pot rolled into the next season." : "One win against anyone puts you at the top."} action={<Link className="btn" to="/play/clash">Take the lead</Link>} />
          </div>
        )}
      </div>
      <div className="side stack" style={{ gap: 14 }}>
        <section className="panel">
          <h2>How points work</h2>
          <dl className="points">
            {[
              ["Beat a player", 25],
              ["Beat a house bot", 10],
              ["Draw", 5],
              ["Fight and lose", 3],
              ["Outlast a player in a royale", 10],
              ["Outlast a bot in a royale", 4],
            ].map(([k, v]) => (
              <div key={k as string}>
                <dt>{k}</dt>
                <dd className="num">+{v}</dd>
              </div>
            ))}
          </dl>
          <p className="sub">Stakes of 1 XLM or more count. The same two players score three times a week at most, and house bots can't win the pot.</p>
        </section>
        <section className="panel">
          <h2>Weeks</h2>
          <div style={{ marginTop: 12 }}>
            <Seg sm label="Season" value={pick} onChange={setPick} items={[0, 1, 2].map((n) => ({ key: n, label: n === 0 ? "Now" : n === 1 ? "Last" : "Before" }))} />
          </div>
          {d.data && (
            <p className="sub" style={{ marginTop: 12 }}>
              {day(d.data.s.start_ts)} to {day(d.data.s.end_ts)}. Pot {stroopsToXlm(d.data.s.pot)} XLM
              {closed ? (d.data.s.paid.length ? ", paid out." : ", rolled into the next week.") : pick ? ", waiting to be closed." : "."}
            </p>
          )}
          <p className="sub">
            Season contract <ContractLink id={DEPLOYMENT.season!} />
          </p>
        </section>
      </div>
    </div>
  );
}

function AllTime({ board, rows, me }: { board: { loading: boolean; data?: Ranked[]; error: string | null; reload: () => void }; rows: Ranked[]; me: string | null }) {
  if (board.error && !board.data) return <ErrorBox error={board.error} onRetry={board.reload} />;
  if (!board.data) return <SkeletonRows n={4} />;
  if (!rows.length)
    return (
      <div className="card flat" style={{ marginTop: 14 }}>
        <Pending art={ART.trophy} title="Nobody on the board yet" body="Settle a clash to put the first name here." action={<Link className="btn sm" to="/play/clash">Open a clash</Link>} />
      </div>
    );
  return (
    <>
      <p className="sub-line">Every settled clash and royale: a clash win is +25, a loss −15, a royale win +40.</p>
      <Board
        me={me}
        rows={rows.map((p) => ({
          player: p.player,
          points: p.points,
          sub: `${p.wins}W · ${p.losses}L${p.royales ? ` · ${plural(p.royales, "royale")}` : ""} · ${p.net >= 0n ? "+" : ""}${stroopsToXlm(p.net, 1)} XLM`,
        }))}
      />
    </>
  );
}

function Board({ rows, me, prizeWord = "" }: { rows: Line[]; me: string | null; prizeWord?: string }) {
  const names = useNames();
  const at = me ? rows.findIndex((r) => r.player === me) : -1;
  return (
    <>
      <div className="podium big">
        {[1, 0, 2].map((i) => {
          const p = rows[i];
          const cls = `pod p${i + 1}`;
          if (!p)
            return (
              <div key={i} className={`${cls} empty`}>
                <span className="av" style={{ width: 64, height: 64, border: "2px dashed var(--s4)", background: "transparent" }} />
                <div className="who dim">Open</div>
                <div className="step">{i + 1}</div>
              </div>
            );
          return (
            <Link key={p.player} to={`/u/${p.player}`} className={cls}>
              {i === 0 && <img className="crown" src={ART.royale} alt="" />}
              <Avatar address={p.player} size={i === 0 ? 104 : 76} ring={i === 0 ? "gold" : p.player === me ? "you" : undefined} />
              <div className="who lines-1">{nameOf(names, p.player)}</div>
              <KindTag a={p.player} />
              <div className="pts">{p.points} pts</div>
              {p.prize !== undefined && p.prize > 0n && (
                <div className="prize">
                  {prizeWord} {stroopsToXlm(p.prize)} XLM
                </div>
              )}
              <div className="step">{i + 1}</div>
            </Link>
          );
        })}
      </div>
      {me && at < 0 && (
        <div className="you-row">
          <Avatar address={me} size={44} ring="you" />
          <span className="grow">
            <b>You</b> aren't on this board yet. One settled fight puts you here.
          </span>
          <Link className="btn sm" to="/play/clash">
            Fight
          </Link>
        </div>
      )}
      <div className="list" style={{ marginTop: 14 }}>
        {rows.map((p, i) => (
          <Row key={p.player} p={p} i={i} you={p.player === me} />
        ))}
      </div>
    </>
  );
}

function Row({ p, i, you }: { p: Line; i: number; you: boolean }) {
  return (
    <MLink {...reveal(i)} to={`/u/${p.player}`} className={`lrow ${you ? "you" : ""}`}>
      <span className="t-h2 num" style={{ width: 30, color: i < 3 ? "var(--gold-ink)" : "var(--muted)" }}>{i + 1}</span>
      <Avatar address={p.player} size={46} ring={you ? "you" : undefined} />
      <span className="grow" style={{ minWidth: 0 }}>
        <Who a={p.player} you={you ? p.player : null} />
        <span className="t-small" style={{ display: "block" }}>
          {p.sub}
        </span>
      </span>
      <span style={{ textAlign: "right" }}>
        <span className="t-num" style={{ display: "block", fontSize: 22 }}>
          <CountUp value={p.points} format={(n) => String(Math.round(n))} />
        </span>
        <span className="t-small">points</span>
      </span>
    </MLink>
  );
}
