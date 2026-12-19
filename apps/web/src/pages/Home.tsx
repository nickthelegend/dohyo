/**
 * Home: Clashy's Home tab (app/src/app/(tabs)/index.tsx): "gm" header with the balance pill, the clash
 * hero card, live-clash story bubbles, the balance hero, featured modes, then "Clash results" and
 * "On chain" (the contracts' own events). Every row is read from testnet.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { recentEvents, stroopsToXlm, txUrl } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { usePoll, useNow } from "../lib/hooks";
import { agon, phaseOf, useClashes } from "../lib/arena";
import { ErrorBox, useNames, nameOf } from "../components/common";
import { VersusRow, ago } from "../components/clash-bits";
import { Wordmark } from "../components/shell";
import { ART, Avatar, BalancePill, CoinToken, Money, Pending, SectionHead, SkeletonRows, UnderTabs } from "../components/ui";

export default function Home() {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const list = useClashes(w.activity.length);
  const stats = usePoll(() => (w.address ? agon.clash.stats(w.address) : Promise.resolve(null)), [w.address, w.activity.length], 60_000);
  const room = usePoll(() => (w.address ? agon.rooms.balance(w.address) : Promise.resolve(null)), [w.address, w.activity.length], 60_000);
  const [tab, setTab] = useState<"results" | "chain">("results");
  const all = list.data ?? [];
  const stories = all.filter((c) => ["live", "waiting", "open"].includes(phaseOf(c, now))).slice(0, 10);
  const results = all.filter((c) => ["won", "draw", "void"].includes(phaseOf(c, now))).slice(0, 8);
  const mine = w.address ? all.filter((c) => (c.creator === w.address || c.joiner === w.address) && ["live", "waiting", "open", "settling"].includes(phaseOf(c, now))) : [];

  return (
    <div className="page narrow">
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
        {!w.address && <h1 className="t-title hide-phone">Home</h1>}
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>

      <Link to="/play/clash" className="hero-card rise" style={{ marginTop: 16 }}>
        <img className="hc-art float" src={ART.mascot} alt="" width={130} height={130} />
        <div className="hc-body">
          <div className="t-small" style={{ fontWeight: 700, letterSpacing: 0.6 }}>
            {stats.data ? `${stats.data.wins}W · ${stats.data.losses}L · ${stats.data.fights} FOUGHT` : "1 V 1 · STELLAR TESTNET"}
          </div>
          <div className="hc-title">Clash a friend</div>
          <p className="hc-sub">Back a coin, call it, and send the link. Reflector's price at the bell decides; the winner takes both stakes in one transaction.</p>
        </div>
        <div className="hc-actions row" style={{ gap: 8 }}>
          <span className="btn opp grow">Find a rival</span>
        </div>
      </Link>

      <SectionHead title={stories.length ? "Live now" : "Arena"} more="Play" to="/play" />
      {list.loading && !list.data ? (
        <SkeletonRows n={1} h={90} />
      ) : list.error && !list.data ? (
        <ErrorBox error={list.error} onRetry={list.reload} />
      ) : stories.length ? (
        <div className="stories" role="list" aria-label="Open and live clashes">
          {stories.map((c) => {
            const ph = phaseOf(c, now);
            return (
              <Link key={String(c.id)} to={`/clash/${c.id}`} className="story" role="listitem" aria-label={`Clash ${c.id}, ${ph}`}>
                <span className={`story-ring ${ph === "live" ? "live" : ""}`}>
                  <Avatar address={c.creator} size={58} />
                  <span className="story-coin">
                    <CoinToken sym={c.a.market.symbol} size={22} />
                  </span>
                </span>
                <span className="story-n lines-1">{nameOf(names, c.creator)}</span>
                <span className={`story-s ${ph === "live" ? "down" : ""}`}>{ph === "live" ? "LIVE" : ph === "open" ? "open" : "bell soon"}</span>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="card flat row" style={{ gap: 12 }}>
          <img src={ART.radar} alt="" width={44} height={44} />
          <p className="t-small grow">Nothing open or live right now. Your clash would be the first on the board.</p>
          <Link to="/play/clash" className="btn sm">
            Open one
          </Link>
        </div>
      )}

      {w.address && (
        <section className="card pad" style={{ marginTop: 14, background: "var(--t-brand)", border: "1px solid var(--t-brand-line)" }}>
          <div className="t-small">Your balance</div>
          <div style={{ marginTop: 2 }}>{w.balance === null ? <span className="skel" style={{ display: "inline-block", width: 160, height: 40 }} /> : <Money stroops={w.balance} size={40} />}</div>
          <div className="row t-small" style={{ gap: 6, marginTop: 4, flexWrap: "wrap" }}>
            <span>Room wallet {room.data === undefined || room.data === null ? "…" : `${stroopsToXlm(room.data)} XLM`}</span>
            <span>·</span>
            <span>{mine.length ? `${mine.length} clash${mine.length > 1 ? "es" : ""} in play` : "no clash in play"}</span>
          </div>
          <div className="grid2" style={{ marginTop: 14 }}>
            <Link to="/me" className="btn white">
              Wallet
            </Link>
            <Link to="/play/rooms" className="btn ghost">
              Bet a round
            </Link>
          </div>
        </section>
      )}

      <SectionHead title="Featured modes" />
      <div className="feat-row" role="list">
        {[
          { to: "/play/clash", art: ART.clash, t: "Clash", s: "1v1 · 5–60 min", bg: "#03161B" },
          { to: "/play/rooms", art: ART.rooms, t: "Rooms", s: "Up/down rounds", bg: "#061317" },
          { to: "/play/royale", art: ART.royale, t: "Royale", s: "Up to 16 fighters", bg: "#120F06" },
          { to: "/play/squads", art: ART.squads, t: "Squads", s: "2-of-3 vault", bg: "#100F0B" },
        ].map((m) => (
          <Link key={m.to} to={m.to} className="feat" role="listitem" style={{ background: m.bg }}>
            <img src={m.art} alt="" width={84} height={84} />
            <span className="t-label">{m.t}</span>
            <span className="t-small">{m.s}</span>
          </Link>
        ))}
      </div>

      <div style={{ marginTop: 22 }}>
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

