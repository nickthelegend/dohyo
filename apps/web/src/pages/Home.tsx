/**
 * Home: a chart and a call. Under it the fight that matters right now (yours, else a live one, else the next bell,
 * else the last result) and three results that lead to the rest.
 */
import { ART } from "../art";
import { useState } from "react";
import { Link } from "react-router-dom";
import { recentEvents, stroopsToXlm, txUrl, type Clash } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { useFeed } from "../lib/calls";
import { CallPost } from "../components/CallCard";
import { usePoll, useNow } from "../lib/hooks";
import { clashEnd, phaseOf, useClashes, type Phase } from "../lib/arena";
import { isLate } from "../lib/late";
import { useRace } from "../lib/live";
import { ErrorBox, useNames, nameOf } from "../components/common";
import { FightList, ago } from "../components/clash-bits";
import { Bar } from "../components/shell";
import { Sheet } from "../components/sheet";
import { Strip } from "../components/Strip";
import { QuickFight } from "../components/QuickFight";
import { TournamentCard, useCard } from "../bout/Card";
import { Goals } from "../bout/Goals";
import { Avatar, Empty, SkeletonRows } from "../components/ui";

/** The one fight worth the big screen: yours before others', and the closer to a bell the better. */
function featured(all: Clash[], now: number, me: string | null): Clash | undefined {
  const rank: Partial<Record<Phase, number>> = { live: 0, settling: 1, waiting: 2, open: 3, won: 5 };
  const score = (c: Clash) => {
    const ph = phaseOf(c, now);
    // Somebody else's result that is late says less than the last one that came.
    const r = ph === "settling" && isLate(clashEnd(c), now) ? 6 : rank[ph];
    if (r === undefined) return 99;
    const mine = !!me && (c.creator === me || c.joiner === me) && ph !== "won";
    // A fight nobody has answered yet is a weaker show than one with two corners.
    return r - (mine ? 10 : 0) + (c.joiner ? 0 : 0.5);
  };
  return [...all].sort((x, y) => score(x) - score(y) || Number(y.id - x.id)).find((c) => score(c) < 99);
}

export default function Home() {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const list = useClashes(w.activity.length, 8_000);
  const [chain, setChain] = useState(false);
  const card = useCard(w.address, `card ${w.activity.length}`);
  const all = list.data ?? [];
  const main = featured(all, now, w.address);
  const race = useRace(main, now);
  const rest = all.filter((c) => c.id !== main?.id);
  const on = rest.filter((c) => ["live", "settling", "waiting", "open"].includes(phaseOf(c, now)));
  const over = rest.filter((c) => phaseOf(c, now) === "won");
  const called = w.address ? all.find((c) => c.invited === w.address && phaseOf(c, now) === "open") : undefined;

  return (
    <div className="screen home">
      <Bar title={w.address ? `gm, ${w.name || nameOf(names, w.address)}` : undefined} />
      <QuickFight />
      {called && (
        <Link to={`/clash/${called.id}`} className="callout">
          <Avatar address={called.creator} size={44} ring="opp" />
          <b className="grow lines-1">{nameOf(names, called.creator)} called you out</b>
          <span className="num gold">{stroopsToXlm(called.stake, 0)} XLM each</span>
          <span className="btn sm">Answer</span>
        </Link>
      )}
      {main ? <Strip c={main} now={now} race={race} /> : list.error && !list.data ? <ErrorBox error={list.error} onRetry={list.reload} /> : <div className="strip skel" />}
      <div className="wrap">
        {card && (
          <Link className="home-card" to="/me">
            <TournamentCard t={card} />
          </Link>
        )}
        <Goals fights={all} now={now} />
        {list.data ? <FightList list={[...on, ...over]} now={now} title={on.length ? "In the ring" : "Results"} max={3} more="/play/clash#all" wide /> : !list.error && <SkeletonRows n={1} h={76} />}
        <LatestCall />
        <button className="more quiet" onClick={() => setChain(true)}>
          On chain
        </button>
      </div>
      <Sheet open={chain} onClose={() => setChain(false)} title="On chain">
        <Events now={now} />
      </Sheet>
    </div>
  );
}

/** The newest call, and the way to the rest. Nothing at all while there are none. */
function LatestCall() {
  const { posts } = useFeed();
  if (!posts?.length) return null;
  return (
    <section className="fights latest">
      <div className="fights-h">
        <h2>Calls</h2>
        <Link className="more" to="/calls">
          All
        </Link>
      </div>
      <CallPost p={posts[0]} />
    </section>
  );
}

/** What Dohyo's five contracts did lately, from the RPC, each line with its transaction. */
function Events({ now }: { now: number }) {
  const ev = usePoll(() => recentEvents(20), [], 60_000);
  if (ev.loading && !ev.data) return <SkeletonRows n={5} h={56} />;
  if (ev.error) return <ErrorBox error={ev.error} onRetry={ev.reload} />;
  if (!ev.data!.length) return <Empty art={ART.asleep}>No contract events in the last day.</Empty>;
  return (
    <ul className="feed">
      {ev.data!.map((e) => (
        <li key={e.txHash + e.text}>
          <a href={txUrl(e.txHash)} target="_blank" rel="noreferrer">
            <span className="grow">{e.text}</span>
            <time>{ago(Math.floor(new Date(e.at).getTime() / 1000), now)}</time>
          </a>
        </li>
      ))}
    </ul>
  );
}
