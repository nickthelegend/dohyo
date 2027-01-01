/**
 * Ranks: the three best on clay stands in the hall with what each of them wins, everybody else in rows under it. The week's points, pot and payout are kept by the Season contract; "All time" is worked out from settled
 * results on the Clash and Royale contracts. Squads stand in the hall: whose vaults won most fights this week.
 */
import { ART, pic } from "../art";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { DEPLOYMENT, seasonFor, stroopsToXlm, xlmToStroops, type SeasonStanding, type SeasonSummary } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { short, useNow, usePoll } from "../lib/hooks";
import { agon, pastFights, rankPlayers } from "../lib/arena";
import { botsAmong } from "../lib/register";
import { social } from "../lib/social-client";
import { useSquadPeople } from "../lib/squad-people";
import { Crest } from "../chat/crest";
import { ContractLink, ErrorBox, KindTag, SignNote, useNames, nameOf } from "../components/common";
import { Avatar, RANKS, Seg, SkeletonRows, tierOf } from "../components/ui";
import { Bar } from "../components/shell";
import { Hall } from "../components/hall";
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
const day = (ts: bigint) => new Date(Number(ts) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

type View = "0" | "1" | "2" | "all";
const WEEKS: [View, string][] = [
  ["0", "This week"],
  ["1", "Last week"],
  ["2", "2 weeks ago"],
  ["all", "All time"],
];

export default function Leaderboard() {
  const w = useWallet();
  const now = useNow();
  const [who, setWho] = useState<"players" | "squads">("players");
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
  const ever = usePoll(
    async () => {
      if (view !== "all" && sheet !== "points") return null;
      const all = rankPlayers(await pastFights(), await agon.royale.list(0n, 20));
      // House bots earn no points, here as little as in the week.
      const bots = await botsAmong(all.map((p) => p.player));
      return all.filter((p) => !bots.has(p.player));
    },
    [view === "all" || sheet === "points"],
    60_000,
  );
  // Until the chosen week is here, the last answer is still another week's. Those numbers never stand under this one's name.
  const d = week.data?.s.season === season ? week.data : undefined;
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

  const names = useNames();
  // Anyone can pick any name, so two players who share one also show their address.
  const all = (rows ?? []).map((r) => nameOf(names, r.player));
  const twin = (a: string) => a !== w.address && all.filter((n) => n === nameOf(names, a)).length > 1;
  const stands = (rows ?? []).slice(0, 3).map((p, i) => ({
    to: `/u/${p.player}`,
    who: p.player,
    place: i + 1,
    score: `${p.points} points`,
    prize: p.prize ? `${stroopsToXlm(p.prize)} XLM` : undefined,
    name: (
      <>
        <b className="lines-1">{p.player === w.address ? "You" : nameOf(names, p.player)}</b>
        {twin(p.player) && <span className="twin num">{short(p.player).slice(-5)}</span>}
        <KindTag a={p.player} />
      </>
    ),
  }));
  const pot = who === "players" && view !== "all" && d && BigInt(d.s.pot) > 0n ? d.s : null;
  const pick = (
    <div className="board-top">
      <Seg
        sm
        label="Whose ranks"
        value={who}
        onChange={setWho}
        items={[
          { key: "players" as const, label: "Players" },
          { key: "squads" as const, label: "Squads" },
        ]}
      />
      {who === "players" && (
        <div className="board-weeks" role="group" aria-label="Which week">
          {WEEKS.map(([k, label]) => (
            <button key={k} aria-pressed={k === view} onClick={() => setView(k)}>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="screen ranks">
      <Bar back="/play" title="Ranks" />
      {who === "squads" ? (
        <SquadPodium pick={pick} />
      ) : (
        <>
          {rows && !rows.length ? (
            <Nobody old={back > 0} />
          ) : (
            <Hall key={view} wide label="The three best" best={stands} open={rows ? "Open" : undefined}>
              {(pot || view === "all" || (!d && !error)) && (
                <p className="hall-pot" aria-busy={!rows}>
                  {view !== "all" && !pot ? (
                    <>
                      <span>{back ? "Best three won" : "Best three win"}</span>
                      <b>
                        <span className="skel" />
                      </b>
                      <i>
                        <span className="skel" />
                      </i>
                    </>
                  ) : pot ? (
                    <>
                      <span>{back ? "Best three won" : "Best three win"}</span>
                      <b className="num">{stroopsToXlm(pot.pot, 0)} XLM</b>
                      <i className="num">{back ? `${day(pot.start_ts)} to ${day(pot.end_ts)}` : `${span(Math.max(0, Number(pot.end_ts) - now))} left`}</i>
                    </>
                  ) : (
                    <b>All time</b>
                  )}
                </p>
              )}
              <Link className="btn lg hall-go" to="/play/clash">
                Fight now
              </Link>
            </Hall>
          )}
          <div className="wrap">
            {pick}
            {error && !rows ? <ErrorBox error={error} onRetry={view === "all" ? ever.reload : week.reload} /> : !rows ? <SkeletonRows n={7} h={72} /> : <Board key={view} rows={rows} me={w.address} twin={twin} />}
            <div className="rows-foot">
              <button className="btn ghost" onClick={() => setSheet("points")}>
                Points and ranks
              </button>
              {view === "0" && (
                <button className="btn ghost" onClick={() => setSheet("pot")}>
                  Add to the pot
                </button>
              )}
            </div>
          </div>
        </>
      )}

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
        <p className="hint">Equal points: first to get there ranks higher. Stakes of 1 XLM or more count. The same pair scores three times a week. House bots can't win the pot.</p>
        <h3>All time</h3>
        <dl className="kv big">
          <dt>Fight won, lost</dt>
          <dd className="num">+25, −15</dd>
          <dt>Royale won</dt>
          <dd className="num">+40</dd>
        </dl>
        <h3>Ranks, by wins</h3>
        <Ladder tier={w.address && ever.data ? tierOf(mine ? mine.wins + mine.royales : 0) : undefined} />
        <p className="links">
          <span>
            Contract <ContractLink id={season === undefined ? DEPLOYMENT.season : seasonFor(season)} />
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
          <img src={ART[r.t]} alt="" />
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
    await w.send(await agon.season.sponsor(who, s.season, xlmToStroops(xlm)), `Added ${xlm} XLM to the tournament pot`);
    onDone();
  });
  return (
    <>
      <img className="sheet-art" {...pic("pot")} />
      <p className="hint">We fund the weekly test XLM prize.</p>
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
                  <b>
                    <span className="lines-1">{x.who === w.address ? "You" : nameOf(names, x.who)}</span> <KindTag a={x.who} />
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

/** Nobody has a place yet: the first one is there for the taking. */
function Nobody({ old }: { old: boolean }) {
  return (
    <div className="podium-0">
      <img {...pic("podium")} />
      <h2>{old ? "Nobody fought that week" : "The top step is free"}</h2>
      <Link className="btn lg" to="/play/clash">
        Take the lead
      </Link>
    </div>
  );
}

/** From the fourth place on: one row each. */
function Board({ rows, me, twin }: { rows: Line[]; me: string | null; twin: (a: string) => boolean }) {
  const [every, setEvery] = useState(false);
  const at = me ? rows.findIndex((r) => r.player === me) : -1;
  const rest = rows.slice(3);
  if (!rest.length) return null;
  const shown = every ? rest : rest.slice(0, 7);
  return (
    <>
      <ol className="banzuke" start={4}>
        {shown.map((p, i) => (
          <Row key={p.player} p={p} i={i + 3} you={p.player === me} twin={twin(p.player)} />
        ))}
        {at >= 3 && !shown.includes(rows[at]) && <Row p={rows[at]} i={at} you />}
      </ol>
      {rest.length > 7 && (
        <button className="more" aria-expanded={every} onClick={() => setEvery((x) => !x)}>
          {every ? "Fewer" : "All"}
        </button>
      )}
    </>
  );
}

function Row({ p, i, you, twin }: { p: Line; i: number; you: boolean; twin?: boolean }) {
  const names = useNames();
  return (
    <li className={`bz ${you ? "you" : ""}`}>
      <MLink {...reveal(i - 3)} to={`/u/${p.player}`}>
        <i className="num">{i + 1}</i>
        <Avatar address={p.player} size={48} ring={you ? "you" : undefined} />
        <span className="bz-n">
          <b className="lines-1">{you ? "You" : nameOf(names, p.player)}</b>
          <span>
            {twin && <span className="twin num">{short(p.player)}</span>}
            <KindTag a={p.player} />
            <span className="bz-sub">{p.sub}</span>
          </span>
        </span>
        <span className="num bz-pts">
          <CountUp value={p.points} format={(n) => String(Math.round(n))} /> <small>points</small>
        </span>
      </MLink>
    </li>
  );
}

/** The three squads whose vaults won most this week. Counted by the server from the contracts' own results. */
function SquadPodium({ pick }: { pick: ReactNode }) {
  const now = useNow();
  const w = useWallet();
  const top = usePoll(() => social.podium(), [], 60_000);
  const d = top.data;
  const chain = useSquadPeople(true);
  useNames();
  if (!d || !d.squads.length)
    return (
      <>
        {d && (
          <div className="podium-0">
            <img {...pic("podium")} />
            <h2>The top step is free</h2>
            <Link className="btn lg" to="/play/squads">
              Find a squad
            </Link>
          </div>
        )}
        <div className="wrap">
          {pick}
          {d ? null : top.error ? <ErrorBox error={top.error} onRetry={top.reload} /> : <SkeletonRows n={3} h={72} />}
        </div>
      </>
    );
  return (
    <>
      <Hall
        wide
        label="This week's three best squads"
        open="Open"
        best={d.squads.map((s, i) => ({
          to: `/squads/${s.id}`,
          who: chain.squad(s.id)?.founder,
          place: i + 1,
          score: plural(s.weekWins, "win"),
          name: (
            <>
              <Crest s={s} size={32} />
              <b className="lines-1">{s.name}</b>
              {(s.secondKey || chain.squad(s.id)?.secondKey) && <i className="chip-tag">Second key</i>}
              {chain.kind(s.id) && <i className="chip-tag">{chain.kind(s.id)}</i>}
            </>
          ),
        }))}
      >
        <p className="hall-pot">
          <span>Best squads</span>
          <i className="num">{span(Math.max(0, d.to - now))} left</i>
        </p>
        {chain.all?.some((s) => s.vault && s.members.some((m) => m.address === w.address)) ? (
          <Link className="btn lg hall-go" to="/play/squads">
            Find a rival
          </Link>
        ) : (
          <Link className="btn lg hall-go" to="/play/squads#start">
            Start squad
          </Link>
        )}
      </Hall>
      <div className="wrap">{pick}</div>
    </>
  );
}
