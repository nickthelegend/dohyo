/**
 * Home: the arena first. The fight that matters right now fills the top (yours, else a live one, else the next
 * bell, else the last result), with one row under it to start your own. Then who else is in the ring, the four
 * ways to fight, and what the contracts have paid. Every row is read from testnet.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { recentEvents, statusOf, stroopsToXlm, txUrl, type Clash } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { usePoll, useNow } from "../lib/hooks";
import { agon, phaseOf, useClashes, useRoyales, type Phase } from "../lib/arena";
import { useRace } from "../lib/live";
import { ErrorBox, useNames, nameOf } from "../components/common";
import { VersusRow, ago } from "../components/clash-bits";
import { Wordmark } from "../components/shell";
import { Stage } from "../components/Stage";
import { QuickFight } from "../components/QuickFight";
import { MLink, reveal, usePress } from "../components/motion";
import { ART, Avatar, BalancePill, CoinToken, Money, Pending, SectionHead, SkeletonRows, UnderTabs } from "../components/ui";

/** The one fight worth the big screen: yours before others', and the closer to a bell the better. */
function featured(all: Clash[], now: number, me: string | null): Clash | undefined {
  const rank: Partial<Record<Phase, number>> = { live: 0, settling: 1, waiting: 2, open: 3, won: 5 };
  const score = (c: Clash) => {
    const r = rank[phaseOf(c, now)];
    if (r === undefined) return 99;
    const mine = !!me && (c.creator === me || c.joiner === me) && r < 5;
    // A fight the page has no live line for is a weaker show than one it has.
    return r - (mine ? 10 : 0) + (c.joiner ? 0 : 0.5);
  };
  return [...all].sort((x, y) => score(x) - score(y) || Number(y.id - x.id)).find((c) => score(c) < 99);
}

export default function Home() {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const list = useClashes(w.activity.length, 8_000);
  const royales = useRoyales(w.activity.length);
  const stats = usePoll(() => (w.address ? agon.clash.stats(w.address) : Promise.resolve(null)), [w.address, w.activity.length], 60_000);
  const room = usePoll(() => (w.address ? agon.rooms.balance(w.address) : Promise.resolve(null)), [w.address, w.activity.length], 60_000);
  const [tab, setTab] = useState<"results" | "chain">("results");
  const all = list.data ?? [];
  const main = featured(all, now, w.address);
  const race = useRace(main, now);
  const stories = all.filter((c) => c.id !== main?.id && ["live", "waiting", "open"].includes(phaseOf(c, now))).slice(0, 10);
  const results = all.filter((c) => ["won", "draw", "void"].includes(phaseOf(c, now))).slice(0, 8);
  const mine = w.address ? all.filter((c) => (c.creator === w.address || c.joiner === w.address) && ["live", "waiting", "open", "settling"].includes(phaseOf(c, now))) : [];
  const called = w.address ? all.find((c) => c.invited === w.address && phaseOf(c, now) === "open") : undefined;
  const count = (p: Phase) => all.filter((c) => phaseOf(c, now) === p).length;
  const tables = (royales.data ?? []).filter((r) => ["Open", "Live"].includes(statusOf(r.status))).length;
  const press = usePress(0.985);

  return (
    <div className="page">
      <div className="title-row">
        {w.address ? (
          <h1 className="t-title lines-1" style={{ minWidth: 0 }}>
            gm, <span className="brand-soft">@{w.name || nameOf(names, w.address)}</span>
          </h1>
        ) : (
          <span className="hide-desk">
            <Wordmark />
          </span>
        )}
        {!w.address && <h1 className="t-title hide-phone">Call the price. Beat your rival.</h1>}
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>

      {called && (
        <Link to={`/clash/${called.id}`} className="callout">
          <Avatar address={called.creator} size={40} ring="opp" />
          <span className="grow">
            <b>{nameOf(names, called.creator)} called you out</b>
            <span>
              {called.a.market.symbol}, {stroopsToXlm(called.stake)} XLM each. Take the other corner before the bell.
            </span>
          </span>
          <span className="btn sm">Answer</span>
        </Link>
      )}

      {main ? (
        <Stage c={main} now={now} race={race} you={w.address} size="hero" to={`/clash/${main.id}`} />
      ) : list.error && !list.data ? (
        <div style={{ marginTop: 14 }}>
          <ErrorBox error={list.error} onRetry={list.reload} />
        </div>
      ) : (
        <div className="stage hero skel" role="status" aria-label="Loading the arena from testnet" />
      )}
      <QuickFight now={now} />

      {stories.length > 0 && (
        <>
          <SectionHead title="Also in the ring" more="All clashes" to="/play/clash" />
          <div className="stories" role="list" aria-label="Open and live clashes">
            {stories.map((c) => {
              const ph = phaseOf(c, now);
              return (
                <Link key={String(c.id)} to={`/clash/${c.id}`} className="story" role="listitem" aria-label={`Clash ${c.id}, ${ph}`}>
                  <span className={`story-ring ${ph === "live" ? "live" : ""}`}>
                    <Avatar address={c.creator} size={66} />
                    <span className="story-coin">
                      <CoinToken sym={c.a.market.symbol} size={24} />
                    </span>
                  </span>
                  <span className="story-n lines-1">{nameOf(names, c.creator)}</span>
                  <span className={`story-s ${ph === "live" ? "brand-soft" : ""}`}>{ph === "live" ? "live" : ph === "open" ? "open" : "bell soon"}</span>
                </Link>
              );
            })}
          </div>
        </>
      )}

      {w.address && (
        <section className="wallet-strip">
          <div>
            <span className="t-small">Your balance</span>
            <div>{w.balance === null ? <span className="skel" style={{ display: "inline-block", width: 160, height: 40 }} /> : <Money stroops={w.balance} size={40} />}</div>
            <span className="t-small">
              Room wallet {room.data === undefined || room.data === null ? "…" : `${stroopsToXlm(room.data)} XLM`} · {mine.length ? `${mine.length} clash${mine.length > 1 ? "es" : ""} in play` : "no clash in play"}
              {stats.data && stats.data.fights > 0 ? ` · ${stats.data.wins} won, ${stats.data.losses} lost` : ""}
            </span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Link to="/me" className="btn white">
              Wallet
            </Link>
            <Link to="/play/rooms" className="btn ghost">
              Bet a round
            </Link>
          </div>
        </section>
      )}

      <SectionHead title="Four ways to fight" more="Leaderboard" to="/leaderboard" />
      <div className="modes">
        {[
          { to: "/play/clash", art: ART.clashScene, t: "Clash", s: "One rival, one pot. The better call takes both stakes.", n: count("live") ? `${count("live")} live` : "", at: "50% 42%" },
          { to: "/play/rooms", art: ART.arena, t: "Rooms", s: "Up or down, round after round. Winners split the pool.", n: "", at: "50% 60%" },
          { to: "/play/royale", art: ART.ring, t: "Royale", s: "Up to 16 fighters. The worst coin is out at every bell.", n: tables ? `${tables} running` : "", at: "50% 60%" },
          { to: "/play/squads", art: ART.vault, t: "Squads", s: "Three friends, one vault. Two passkeys open a fight.", n: "", at: "82% 50%" },
        ].map((x, i) => (
          <MLink key={x.to} to={x.to} className="mode" {...reveal(i)} {...press}>
            <img src={x.art} alt="" loading="lazy" style={{ objectPosition: x.at }} />
            {x.n && <em>{x.n}</em>}
            <b>{x.t}</b>
            <span>{x.s}</span>
          </MLink>
        ))}
      </div>

      <div style={{ marginTop: 28 }}>
        <UnderTabs
          label="Home feed"
          value={tab}
          onChange={setTab}
          items={[
            { key: "results", label: "Clash results" },
            { key: "chain", label: "On chain" },
          ]}
        />
      </div>
      {tab === "results" ? (
        list.data && !results.length ? (
          <div className="card flat" style={{ marginTop: 10 }}>
            <Pending art={ART.laurel} title="No results yet" body="Settled clashes show here with both scores." />
          </div>
        ) : (
          <div style={{ marginTop: 10 }}>{results.map((c, i) => <VersusRow key={String(c.id)} c={c} now={now} i={i} />)}</div>
        )
      ) : (
        <Events now={now} />
      )}
    </div>
  );
}

function Events({ now }: { now: number }) {
  const ev = usePoll(() => recentEvents(20), [], 60_000);
  if (ev.loading && !ev.data) return <SkeletonRows n={4} h={56} />;
  if (ev.error) return <ErrorBox error={ev.error} onRetry={ev.reload} />;
  if (!ev.data!.length)
    return (
      <div className="card flat" style={{ marginTop: 10 }}>
        <Pending art={ART.radar} title="Quiet on chain" body="No Agon contract events in the RPC's recent window." />
      </div>
    );
  return (
    <div className="list" style={{ marginTop: 6 }}>
      {ev.data!.map((e) => (
        <div key={e.txHash + e.text} className="lrow">
          <img src={e.kind === "room" ? ART.rooms : e.kind === "royale" ? ART.royale : ART.clash} alt="" width={36} height={36} />
          <span className="grow" style={{ minWidth: 0 }}>
            {e.path ? (
              <Link to={e.path} style={{ display: "block", fontSize: 14 }} className="lines-1">
                {e.text}
              </Link>
            ) : (
              <span style={{ display: "block", fontSize: 14 }} className="lines-1">{e.text}</span>
            )}
            <span className="t-small">
              {e.kind} · {e.action} · {ago(Math.floor(new Date(e.at).getTime() / 1000), now)}
            </span>
          </span>
          <a className="link t-small" href={txUrl(e.txHash)} target="_blank" rel="noreferrer" aria-label={`Open transaction ${e.txHash.slice(0, 8)} on stellar.expert`}>
            tx ↗
          </a>
        </div>
      ))}
    </div>
  );
}

