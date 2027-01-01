import { actions } from "../lib/action";
/**
 * Profile: the fighter in the middle of their trophies, with what they won, what they hold and what they made around
 * them. Room wallet, session key, name and transactions each open in a sheet. /u/:address shows the public part for
 * any player. Every number is read from testnet.
 */
import { ART, pairOf, pic } from "../art";
import { usePicture } from "../lib/names";
import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { contractUrl, statusOf, stroopsToXlm, xlmBalance, xlmToStroops } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { OldWallet } from "../components/OldWallet";
import { usePoll, useNow, short, hhmm } from "../lib/hooks";
import { useStore } from "../lib/social";
import { TournamentCard, Ways } from "../bout/Card";
import { Goals } from "../bout/Goals";
import { agon, pastFights, useRoyales } from "../lib/arena";
import { ErrorBox, KindTag, SignNote, TxLink, useNames, useVaults, nameOf } from "../components/common";
import { Loading } from "../components/Loading";
import { FightList, RoyaleRow } from "../components/clash-bits";
import { CallPost } from "../components/CallCard";
import { FollowButton, PeopleList, PersonMenu, canWrite } from "../components/person";
import { EditProfile } from "../components/EditProfile";
import { Crest } from "../chat/crest";
import { Icon } from "../chat/Message";
import { useFeed } from "../lib/calls";
import { useProfile } from "../lib/people";
import { AreaChart, Empty, RANKS, RankBadge, tierOf } from "../components/ui";
import { Bar } from "../components/shell";
import { Sheet } from "../components/sheet";
import { useJoin } from "../components/join";
import { CountUp, m, reveal, useGlide } from "../components/motion";
import { Ladder } from "./Leaderboard";

export default function Me() {
  const w = useWallet();
  if (w.address) return <Profile address={w.address} own />;
  if (w.restoring) return <Loading label="Connecting your account" />;
  return <SignedOut />;
}

/** No account yet: the ring, and the one step that gets you in. */
function SignedOut() {
  const w = useWallet();
  const join = useJoin();
  return (
    <div className="screen signed-out">
      <picture>
        <source media="(max-width: 699px)" srcSet={ART.faceoffTall} />
        <img {...pic("faceoff")} />
      </picture>
      <Bar title="You" />
      <div>
        <h2>Step into the ring</h2>
        <button className="btn lg" disabled={w.restoring} onClick={() => void join()}>
          <span className="two">
            Pick your name
            <i className="pays">Free test XLM</i>
          </span>
        </button>
      </div>
    </div>
  );
}

export function PlayerPage() {
  const { address = "" } = useParams();
  const w = useWallet();
  if (/^[CG][A-Z2-7]{55}$/.test(address)) return <Profile key={address} address={address} own={address === w.address} back="/search" />;
  return (
    <div className="screen">
      <Bar back="/search" />
      <div className="wrap">
        <ErrorBox error={`"${short(address, 6)}" is not a Stellar address.`} />
      </div>
    </div>
  );
}

type Panel = "wallet" | "session" | "name" | "tx" | "rank" | "followers" | "following" | "more";

function Profile({ address, own, back }: { address: string; own: boolean; back?: string }) {
  const w = useWallet();
  const names = useNames();
  const now = useNow();
  const { hash, key } = useLocation();
  const [panel, setPanel] = useState<Panel | null>(null);
  useEffect(() => {
    if (own && /^#(session|wallet|tx)$/.test(hash)) setPanel(hash.slice(1) as "session" | "wallet" | "tx");
  }, [own, hash, key]);
  const dep = own ? w.activity.length : 0;
  const bal = usePoll(() => xlmBalance(address), [address, dep], 30_000);
  const room = usePoll(() => agon.rooms.balance(address), [address, dep], 30_000);
  const clash = usePoll(() => agon.clash.stats(address), [address, dep]);
  const royale = usePoll(() => agon.royale.stats(address), [address, dep]);
  const history = usePoll(() => pastFights(address), [address, dep], 60_000);
  const royales = useRoyales(dep, 60_000).data;
  const crowns = (royales ?? []).filter((r) => r.entries.some((e) => e.player === address)).slice(0, 3);
  const season = usePoll(async () => agon.season.score(await agon.season.season(), address), [address, dep], 60_000);
  const wins = (clash.data?.wins ?? 0) + (royale.data?.wins ?? 0);
  const tier = tierOf(wins);
  const next = RANKS.find((r) => r.at > wins);
  const name = own ? w.name || nameOf(names, address) : nameOf(names, address);
  const net = clash.data && royale.data ? clash.data.returned + royale.data.returned - clash.data.staked - royale.data.staked : null;
  const worth = bal.data !== undefined && room.data !== undefined ? bal.data + room.data : undefined;

  // Cumulative clash P&L, one point per settled fight, oldest first.
  const settled = (history.data ?? []).filter((c) => statusOf(c.status) === "Settled" || statusOf(c.status) === "Refunded").sort((a, b) => Number(a.settled_at) - Number(b.settled_at));
  let run = 0;
  const pnl = [0, ...settled.map((c) => (run += c.winner ? ((c.winner === address ? 1 : -1) * Number(c.stake)) / 1e7 : 0))];
  const pnlLabels = ["start", ...settled.map((c) => `#${c.id} · ${hhmm(Number(c.settled_at))}`)];
  const error = clash.error ?? history.error;
  const close = () => setPanel(null);
  const vault = useVaults().get(address);
  const { p, change } = useProfile(vault ? undefined : address);
  const st = useStore();
  const about = own ? (st.me?.profile ?? p) : p;
  // Hidden here because they asked for it. The chain itself stays open to everybody.
  const hidden = !own && !!p?.private && p.you !== "following";
  const calls = useFeed({ of: address }).posts?.slice(0, 2) ?? [];
  const fresh = !hidden && history.data?.length === 0 && !!royales && !crowns.length;
  const man = pairOf(address, null, { a: usePicture(address) }).a;

  return (
    <div className="screen profile">
      <Bar back={back} title={back ? undefined : "You"} />
      <section className="self">
        <img className="hall-bg" src={ART.arena} alt="" />
        <img className="self-man" src={man.win ?? man.ready} alt="" />
        <div className="self-in">
          <h2>
            <span className="lines-1">{name}</span> <KindTag a={address} />
          </h2>
          <div className="self-row">
            <button className="rank-btn" onClick={() => setPanel("rank")} aria-label={`${tier} rank, see all ranks`}>
              <RankBadge wins={wins} size={32} /> {RANKS.find((r) => r.t === tier)!.label}
            </button>
            {about && !vault && (
              <span className="md-f num">
                <button disabled={hidden} onClick={() => setPanel("followers")}>
                  <b>{about.followers}</b> {about.followers === 1 ? "follower" : "followers"}
                </button>
                <button disabled={hidden} onClick={() => setPanel("following")}>
                  <b>{about.following}</b> following
                </button>
              </span>
            )}
          </div>
          <div className="self-nums">
            <p>
              <b className="num">{clash.data && royale.data ? <CountUp value={wins} format={(n) => String(Math.round(n))} /> : "…"}</b>
              <span>{wins === 1 ? "win" : "wins"}</span>
            </p>
            <p>
              <b className={`num ${net === null ? "" : net > 0n ? "up" : net < 0n ? "down" : ""}`}>{net === null ? "…" : <CountUp value={Number(net)} format={(n) => `${net > 0n ? "+" : net < 0n ? "−" : ""}${stroopsToXlm(Math.abs(Math.round(n)), net ? 1 : 0)}`} />}</b>
              <span>XLM made</span>
            </p>
            <p>
              <b className="num">{worth === undefined ? "…" : stroopsToXlm(worth, 0)}</b>
              <span>{bal.error && worth === undefined ? "Balance unavailable" : "XLM held"}</span>
            </p>
          </div>
          <Link className="btn lg" to={own ? "/play/clash" : `/play/clash?against=${address}`}>
            {own ? "Fight now" : "Fight them"}
          </Link>
        </div>
      </section>
      {about && (about.bio || about.squads.length > 0) && (
        <div className="md-about">
          {about.bio && <p>{about.bio}</p>}
          {about.squads.map((q) => (
            <Link key={q.id} to={`/squads/${q.id}`} className="md-squad">
              <Crest s={q} size={32} /> <b className="lines-1">{q.name}</b>
            </Link>
          ))}
        </div>
      )}

      <section className="dock" aria-label={own ? "Your account" : "What you can do"}>
        {own ? (
          <>
            <button className="btn ghost" onClick={() => setPanel("name")}>
              Edit profile
            </button>
            <button className="btn ghost" onClick={() => setPanel("wallet")}>
              Room wallet
            </button>
            <button className="btn ghost" onClick={() => setPanel("session")}>
              Session key
            </button>
            <button className="btn ghost" onClick={() => setPanel("tx")}>
              Transactions
            </button>
            <span className="dock-end">
              <Link className="btn ghost" to="/settings">
                Settings
              </Link>
            </span>
          </>
        ) : (
          <>
            {vault ? (
              <Link className="btn ghost" to={`/squads/${vault.id}`}>
                Open the squad
              </Link>
            ) : (
              <>
                {p && !p.blocked && canWrite(address) && (
                  <Link className="btn ghost" to={`/chats/${address}`}>
                    Message
                  </Link>
                )}
                {p && !p.blocked && <FollowButton p={p} onChange={change} className="btn ghost" />}
              </>
            )}
            <span className="dock-end">
              {p ? (
                <button className="btn ghost dots-btn" aria-label="More" onClick={() => setPanel("more")}>
                  <Icon d="M5 12h.01M12 12h.01M19 12h.01" w={3.6} size={24} />
                </button>
              ) : (
                <a className="btn ghost" href={contractUrl(address)} target="_blank" rel="noreferrer">
                  On chain ↗
                </a>
              )}
            </span>
          </>
        )}
      </section>

      <div className="wrap">
        {error && <ErrorBox error={error} onRetry={() => (clash.reload(), history.reload())} />}
        {p?.blocked && <Empty art={ART.shield}>You blocked them</Empty>}
        {hidden && !p?.blocked && <Empty art={p?.you === "requested" ? ART.wait : ART.search}>{p?.you === "requested" ? "Waiting for their yes" : "Follow to see their fights"}</Empty>}
        {fresh && !p?.blocked && <Empty art={ART.wait}>No fights yet</Empty>}
        {own && <Goals />}
        {!hidden && about?.tournament && <TournamentCard t={about.tournament} className="me-card" />}
        {!hidden && settled.length > 1 && (
          <section className="pnl" aria-label="Won and lost in fights">
            <AreaChart values={pnl} labels={pnlLabels} from={`${settled.length} fights ago`} h={240} color={run >= 0 ? "var(--up)" : "var(--down)"} fmt={(v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}`} ariaLabel={`Fight results added up, now ${run >= 0 ? "+" : ""}${run.toFixed(2)} XLM`} />
          </section>
        )}
        {!hidden && <FightList list={history.data ?? []} now={now} title="Fights" max={6} wide />}
        {!hidden && about?.tournament && !fresh && (
          <section className="fights ways">
            <div className="fights-h">
              <h2>Ways to win</h2>
            </div>
            <Ways won={about.techniques} />
          </section>
        )}
        {!hidden && calls.length > 0 && (
          <section className="fights latest">
            <div className="fights-h">
              <h2>Calls</h2>
            </div>
            {calls.map((x) => (
              <CallPost key={x.id} p={x} />
            ))}
          </section>
        )}
        {!hidden && crowns.length > 0 && (
          <section className="fights">
            <div className="fights-h">
              <h2>Royales</h2>
            </div>
            <div className="fights-in wide">
              {crowns.map((r, i) => (
                <RoyaleRow key={String(r.id)} r={r} now={now} i={i} />
              ))}
            </div>
          </section>
        )}
      </div>

      <Sheet open={panel === "rank"} onClose={close} title={next ? `${next.at - wins} more ${next.at - wins === 1 ? "win" : "wins"} to ${next.label}` : "Top rank"}>
        <img className="sheet-spot" {...pic("rankUp")} />
        <Ladder tier={tier} />
        <dl className="kv big">
          <dt>Fights</dt>
          <dd>{clash.data ? `${clash.data.wins} won, ${clash.data.losses} lost${clash.data.draws ? `, ${clash.data.draws} drawn` : ""}` : clash.error ? "Unavailable" : "…"}</dd>
          <dt>Royales</dt>
          <dd>{royale.data ? `${royale.data.wins} won of ${royale.data.played}` : royale.error ? "Unavailable" : "…"}</dd>
          <dt>This week</dt>
          <dd>{season.data ? `${season.data.points} points${about?.rank ? `, place ${about.rank}` : ""}` : season.error ? "Unavailable" : "0 points"}</dd>
          <dt>Account</dt>
          <dd>{bal.data === undefined ? "…" : `${stroopsToXlm(bal.data, 1)} XLM`}</dd>
          <dt>Room wallet</dt>
          <dd>{room.data === undefined ? "…" : `${stroopsToXlm(room.data, 1)} XLM`}</dd>
        </dl>
      </Sheet>
      <Sheet small open={panel === "followers" || panel === "following"} onClose={close} title={panel === "following" ? "Following" : "Followers"}>
        {(panel === "followers" || panel === "following") && <PeopleList of={address} kind={panel} />}
      </Sheet>
      {p && !own && <PersonMenu p={p} open={panel === "more"} onClose={close} onChange={change} />}
      {own && (
        <>
          <Sheet open={panel === "wallet"} onClose={close} title="Room wallet">
            <RoomWallet address={address} />
            <OldWallet />
          </Sheet>
          <Sheet open={panel === "session"} onClose={close} title="Rooms session key">
            <SessionKey />
          </Sheet>
          <Sheet open={panel === "name"} onClose={close} title="Edit profile">
            {panel === "name" && <EditProfile address={address} onDone={close} />}
          </Sheet>
          <Sheet open={panel === "tx"} onClose={close} title="Your transactions">
            <Transactions />
          </Sheet>
        </>
      )}
    </div>
  );
}

function RoomWallet({ address }: { address: string }) {
  const w = useWallet();
  const room = usePoll(() => agon.rooms.balance(address), [address, w.activity.length], 20_000);
  const [amount, setAmount] = useState("5");
  const move = async (dir: "deposit" | "withdraw") => {
    const v = xlmToStroops(amount);
    const tx = dir === "deposit" ? await agon.rooms.deposit(address, v) : await agon.rooms.withdraw(address, v);
    await w.send(tx, dir === "deposit" ? `Deposited ${amount} XLM to your room wallet` : `Withdrew ${amount} XLM from your room wallet`);
    room.reload();
  };
  return (
    <>
      <p className="big-pot num">
        {room.data === undefined ? "…" : stroopsToXlm(room.data)} <span>XLM</span>
      </p>
      <p className="hint">Room bets come out of this. It only pays back to you.</p>
      <label className="amount">
        <span className="sr-only">Amount in XLM</span>
        <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <i>XLM</i>
      </label>
      <div className="pair">
        <button className="btn lg" disabled={!!w.busy} onClick={() => actions.run(() => move("deposit")).catch(w.report)}>
          {w.busy ? <span className="spinner" /> : null} Deposit
        </button>
        <button className="btn ghost lg" disabled={!!w.busy || !room.data} onClick={() => actions.run(() => move("withdraw")).catch(w.report)}>
          {w.busy && <span className="spinner" />} Withdraw
        </button>
      </div>
      <SignNote />
      {room.error && <ErrorBox error={room.error} onRetry={room.reload} />}
    </>
  );
}

function SessionKey() {
  const w = useWallet();
  return (
    <>
      <p className="hint">Bet in rooms without a passkey tap each round.</p>
      <ul className="perm">
        {["Bets Up or Down in any room", "Ends by itself after two hours"].map((t) => (
          <li key={t}>
            <span className="up" aria-hidden="true">✓</span> {t}
          </li>
        ))}
        {["Can't withdraw or send XLM", "Can't touch fights, royales or vaults"].map((t) => (
          <li key={t}>
            <span className="down" aria-hidden="true">✕</span> {t}
          </li>
        ))}
      </ul>
      {w.session ? (
        <>
          <dl className="kv big">
            <dt>Key</dt>
            <dd>{w.session.publicKey.slice(0, 8)}… in this browser</dd>
            <dt>Context rule</dt>
            <dd>#{w.session.ruleId}, Rooms only</dd>
            <dt>Ends</dt>
            <dd className="num">{w.sessionEnds ? `about ${new Date(w.sessionEnds).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : `at ledger ${w.session.validUntil}`}</dd>
          </dl>
          <button className="btn ghost lg block" disabled={!!w.busy} onClick={w.endSession}>
            Forget this key
          </button>
        </>
      ) : (
        <>
          {w.sessionMoved && <p className="hint">Rooms moved to a new contract, so your old key ended.</p>}
          {w.sessionOver && <p className="hint">Your last key has ended.</p>}
          <button className="btn lg block" disabled={!!w.busy} onClick={() => actions.run(() => w.startSession(2)).catch(w.report)}>
            {w.busy ? <span className="spinner" /> : null} Start a 2-hour session
          </button>
        </>
      )}
    </>
  );
}

function Transactions() {
  const w = useWallet();
  const glide = useGlide();
  if (!w.activity.length) return <Empty art={ART.emptyWins}>Nothing from this browser yet.</Empty>;
  return (
    <div className="standings">
      {w.activity.map((a, i) => (
        <m.div key={a.hash + a.at} {...reveal(i)} layout={glide}>
          <span className="grow">
            <b>{a.liveOpener ? <Link className="link" to={`/live/${a.liveOpener}/1`}>{a.label}</Link> : a.quickOpener ? <Link className="link" to={`/quick/${a.quickOpener}/1`}>{a.label}</Link> : a.label}</b>
            <span className="num">
              {new Date(a.at).toLocaleTimeString()} · {a.via === "session" ? "session key" : a.via === "guest" ? "test key" : "passkey"}
            </span>
          </span>
          <TxLink hash={a.hash} />
        </m.div>
      ))}
    </div>
  );
}
