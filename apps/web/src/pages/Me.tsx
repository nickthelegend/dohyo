/**
 * Profile: the fighter in the middle of their trophies, with what they won, what they hold and what they made around
 * them. Room wallet, session key, name and transactions each open in a sheet. /u/:address shows the public part for
 * any player. Every number is read from testnet.
 */
import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { cleanName, contractUrl, statusOf, stroopsToXlm, xlmBalance, xlmToStroops } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { usePoll, useNow, short, utc } from "../lib/hooks";
import { store, useStore, useTalk, useUnlock } from "../lib/social";
import { agon, allClashes, useRoyales } from "../lib/arena";
import { ErrorBox, KindTag, SignNote, TxLink, useNames, nameOf } from "../components/common";
import { FightList, RoyaleRow } from "../components/clash-bits";
import { ART, AreaChart, Avatar, Empty, RANKS, RankBadge, tierOf } from "../components/ui";
import { Bar } from "../components/shell";
import { Sheet } from "../components/sheet";
import { useJoin } from "../components/join";
import { CountUp, m, reveal, useGlide } from "../components/motion";
import { Ladder } from "./Leaderboard";

export default function Me() {
  const w = useWallet();
  if (w.address) return <Profile address={w.address} own />;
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
        <img src={ART.faceoff} alt="" width={1536} height={1024} />
      </picture>
      <Bar title="Profile" />
      <div>
        <h2>Step into the ring</h2>
        <button className="btn lg" disabled={w.restoring} onClick={() => void join()}>
          Pick your name
        </button>
      </div>
    </div>
  );
}

export function PlayerPage() {
  const { address = "" } = useParams();
  const w = useWallet();
  if (/^[CG][A-Z2-7]{55}$/.test(address)) return <Profile address={address} own={address === w.address} back="/leaderboard" />;
  return (
    <div className="screen">
      <Bar back="/leaderboard" />
      <div className="wrap">
        <ErrorBox error={`"${short(address, 6)}" is not a Stellar address.`} />
      </div>
    </div>
  );
}

type Panel = "wallet" | "session" | "name" | "tx" | "rank";

function Profile({ address, own, back }: { address: string; own: boolean; back?: string }) {
  const w = useWallet();
  const names = useNames();
  const now = useNow();
  const { hash } = useLocation();
  const [panel, setPanel] = useState<Panel | null>(null);
  useEffect(() => {
    if (own && hash === "#session") setPanel("session");
  }, [own, hash]);
  const dep = own ? w.activity.length : 0;
  const bal = usePoll(() => xlmBalance(address), [address, dep], 30_000);
  const room = usePoll(() => agon.rooms.balance(address), [address, dep], 30_000);
  const clash = usePoll(() => agon.clash.stats(address), [address, dep]);
  const royale = usePoll(() => agon.royale.stats(address), [address, dep]);
  const history = usePoll(async () => (await allClashes()).filter((c) => c.creator === address || c.joiner === address), [address, dep], 60_000);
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
  const pnlLabels = ["start", ...settled.map((c) => `#${c.id} · ${utc(Number(c.settled_at))}`)];
  const error = clash.error ?? history.error;
  const close = () => setPanel(null);
  const fresh = history.data?.length === 0 && !!royales && !crowns.length;

  return (
    <div className="screen profile">
      <section className="shelf">
        <Bar back={back} title={back ? undefined : "Profile"} />
        <div className="shelf-art" aria-hidden="true">
          <img src={ART.banner} alt="" width={1400} height={587} />
        </div>
        <div className="medallion">
          <Avatar address={address} size={168} ring={own ? "you" : "gold"} />
          <div className="md-n">
            <h2 className="lines-1">
              {name} <KindTag a={address} />
            </h2>
            <button className="rank-btn" onClick={() => setPanel("rank")} aria-label={`${tier} rank, see all ranks`}>
              <RankBadge wins={wins} size={32} /> {RANKS.find((r) => r.t === tier)!.label}
            </button>
          </div>
          <p>
            <b className="num">{clash.data && royale.data ? <CountUp value={wins} format={(n) => String(Math.round(n))} /> : "…"}</b>
            <span>{wins === 1 ? "win" : "wins"}</span>
          </p>
          <p>
            <b className={`num ${net === null ? "" : net > 0n ? "up" : net < 0n ? "down" : ""}`}>{net === null ? "…" : <CountUp value={Number(net)} format={(n) => `${net > 0n ? "+" : net < 0n ? "−" : ""}${stroopsToXlm(Math.abs(Math.round(n)), 1)}`} />}</b>
            <span>XLM made</span>
          </p>
          <p>
            <b className="num">{worth === undefined ? "…" : stroopsToXlm(worth, 0)}</b>
            <span>{bal.error && worth === undefined ? "Balance unavailable" : "XLM held"}</span>
          </p>
        </div>
      </section>

      {fresh && (
        <section className="corner">
          <img src={ART.wait} alt="" width={640} height={640} />
          <div>
            <h3>No fights yet</h3>
            <Link className="btn lg" to={own ? "/play/clash" : `/play/clash?against=${address}`}>
              {own ? "Take your first fight" : "Call them out"}
            </Link>
          </div>
        </section>
      )}

      <section className="dock" aria-label={own ? "Your account" : "What you can do"}>
        {own ? (
          <>
            <button className="btn ghost" onClick={() => setPanel("wallet")}>
              Room wallet
            </button>
            <button className="btn ghost" onClick={() => setPanel("session")}>
              Session key
            </button>
            <button className="btn ghost" onClick={() => setPanel("name")}>
              Name
            </button>
            <button className="btn ghost" onClick={() => setPanel("tx")}>
              Transactions
            </button>
            <span className="dock-end">
              <button className="btn text" onClick={() => w.disconnect()}>
                Sign out
              </button>
            </span>
          </>
        ) : (
          <>
            {!fresh && (
              <Link className="btn lg" to={`/play/clash?against=${address}`}>
                Call them out
              </Link>
            )}
            <span className="dock-end">
              <a className="btn ghost" href={contractUrl(address)} target="_blank" rel="noreferrer">
                On chain ↗
              </a>
            </span>
          </>
        )}
      </section>

      <div className="wrap">
        {error && <ErrorBox error={error} onRetry={() => (clash.reload(), history.reload())} />}
        {settled.length > 1 && (
          <section className="pnl" aria-label="Won and lost in clashes">
            <AreaChart values={pnl} labels={pnlLabels} h={240} color={run >= 0 ? "var(--up)" : "var(--down)"} fmt={(v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}`} ariaLabel={`Clash results added up, now ${run >= 0 ? "+" : ""}${run.toFixed(2)} XLM`} />
          </section>
        )}
        <FightList list={history.data ?? []} now={now} title="Fights" max={6} wide />
        {crowns.length > 0 && (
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
        <img className="sheet-spot" src={ART.rankUp} alt="" width={640} height={640} />
        <Ladder tier={tier} />
        <dl className="kv big">
          <dt>Clashes</dt>
          <dd>{clash.data ? `${clash.data.wins} won, ${clash.data.losses} lost${clash.data.draws ? `, ${clash.data.draws} drawn` : ""}` : clash.error ? "Unavailable" : "…"}</dd>
          <dt>Royales</dt>
          <dd>{royale.data ? `${royale.data.wins} won of ${royale.data.played}` : royale.error ? "Unavailable" : "…"}</dd>
          <dt>This week</dt>
          <dd>{season.data ? `${season.data.points} points` : season.error ? "Unavailable" : "0 points"}</dd>
          <dt>Account</dt>
          <dd>{bal.data === undefined ? "…" : `${stroopsToXlm(bal.data, 1)} XLM`}</dd>
          <dt>Room wallet</dt>
          <dd>{room.data === undefined ? "…" : `${stroopsToXlm(room.data, 1)} XLM`}</dd>
        </dl>
      </Sheet>
      {own && (
        <>
          <Sheet open={panel === "wallet"} onClose={close} title="Room wallet">
            <RoomWallet address={address} />
          </Sheet>
          <Sheet open={panel === "session"} onClose={close} title="Rooms session key">
            <SessionKey />
          </Sheet>
          <Sheet open={panel === "name"} onClose={close} title="Your name">
            <Naming address={address} />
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
        <button className="btn lg" disabled={!!w.busy} onClick={() => move("deposit").catch(w.report)}>
          {w.busy ? <span className="spinner" /> : null} Deposit
        </button>
        <button className="btn ghost lg" disabled={!!w.busy || !room.data} onClick={() => move("withdraw").catch(w.report)}>
          Withdraw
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
        {["Can't withdraw or send XLM", "Can't touch clashes, royales or vaults"].map((t) => (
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
            <dt>Ends at ledger</dt>
            <dd className="num">{w.session.validUntil}</dd>
          </dl>
          <button className="btn ghost lg block" onClick={w.endSession}>
            Forget this key
          </button>
        </>
      ) : (
        <button className="btn lg block" disabled={!!w.busy} onClick={() => w.startSession(2).catch(w.report)}>
          {w.busy ? <span className="spinner" /> : null} Start a 2-hour session
        </button>
      )}
    </>
  );
}

function Naming({ address }: { address: string }) {
  const w = useWallet();
  const { busy } = useUnlock();
  const talk = useTalk();
  const s = useStore();
  const [name, setName] = useState(w.name);
  const [saved, setSaved] = useState<string | null>(null);
  return (
    <>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          // A name is signed, so nobody else can set yours.
          setSaved(null);
          void talk(address, () => store.rename(cleanName(name))).then(() => setSaved("Saved"), (err: Error) => setSaved(err.message));
        }}
      >
        <input className="input" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} aria-label="Fighter name" />
        <button className="btn lg" disabled={busy || !cleanName(name)}>
          {busy && <span className="spinner" />} Save
        </button>
      </form>
      <p className="hint" role="status">
        {saved ?? s.nameless ?? "Everybody sees this name"}
      </p>
      <h3>Smart account</h3>
      <dl className="kv big">
        <dt>Address</dt>
        <dd>
          <a className="link" href={contractUrl(address)} target="_blank" rel="noreferrer">
            {short(address, 6)} ↗
          </a>
        </dd>
        <dt>Balance</dt>
        <dd className="num">{w.balance === null ? "…" : `${stroopsToXlm(w.balance)} XLM`}</dd>
        <dt>Code</dt>
        <dd>OpenZeppelin smart account</dd>
        <dt>Signer</dt>
        <dd>Passkey (secp256r1)</dd>
      </dl>
    </>
  );
}

function Transactions() {
  const w = useWallet();
  const glide = useGlide();
  if (!w.activity.length) return <Empty art={ART.laurel}>Nothing from this browser yet.</Empty>;
  return (
    <div className="standings">
      {w.activity.map((a, i) => (
        <m.div key={a.hash + a.at} {...reveal(i)} layout={glide}>
          <span className="grow">
            <b>{a.label}</b>
            <span className="num">
              {new Date(a.at).toLocaleTimeString()} · {a.via === "session" ? "session key" : "passkey"}
            </span>
          </span>
          <TxLink hash={a.hash} />
        </m.div>
      ))}
    </div>
  );
}
