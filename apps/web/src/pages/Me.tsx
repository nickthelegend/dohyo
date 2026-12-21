/**
 * Profile: Clashy's Profile tab (app/src/app/(tabs)/profile.tsx): banner, avatar ring, name and rank badge,
 * net worth, stat tiles, the P&L line, the record, then the account cards (room wallet, session key, name,
 * activity). /u/:address shows the same public part for any player. Every number is read from testnet.
 */
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { contractUrl, statusOf, stroopsToXlm, xlmBalance, xlmToStroops, type Clash } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { usePoll, useNow, short, utc, type Loadable } from "../lib/hooks";
import { agon, allClashes, phaseOf } from "../lib/arena";
import { AccountGate, ErrorBox, KindTag, SignNote, TxLink, useNames, nameOf } from "../components/common";
import { VersusRow } from "../components/clash-bits";
import { ART, AreaChart, Avatar, BackBtn, BalancePill, Money, Pending, RANKS, RankBadge, SectionHead, SkeletonRows, UnderTabs, tierOf } from "../components/ui";
import { CountUp, m, reveal, useGlide } from "../components/motion";

export default function Me() {
  const w = useWallet();
  return (
    <div className="page">
      <div className="title-row">
        <h1 className="t-title">Profile</h1>
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      {w.address ? <Profile address={w.address} own /> : <SignedOut />}
    </div>
  );
}

/** No account yet: what a profile holds, and the one step that makes one. */
function SignedOut() {
  return (
    <>
      <div className="cols join">
        <section className="scene-head">
          <img src={ART.faceoff} alt="" />
          <div className="sh-body">
            <h1>Step into the ring</h1>
            <p className="lead-text">Pick a name and make a passkey. You get a Stellar testnet account with test XLM in it, so your first fight costs nothing real.</p>
          </div>
        </section>
        <AccountGate why="">{null}</AccountGate>
      </div>
      <SectionHead title="Six ranks, by wins on chain" more="Leaderboard" to="/leaderboard" />
      <Ladder />
    </>
  );
}

function Ladder({ tier }: { tier?: string }) {
  return (
    <div className="ladder" role="list" aria-label="Ranks by on-chain wins">
      {RANKS.map((r) => (
        <div key={r.t} role="listitem" className={`rung ${r.t === tier ? "on" : ""}`} aria-current={r.t === tier ? "true" : undefined}>
          <img src={`/art/rank-${r.t}.webp`} alt="" />
          <div className="n">{r.label}</div>
          <div className="t-small">{r.at}+ wins</div>
        </div>
      ))}
    </div>
  );
}

export function PlayerPage() {
  const { address = "" } = useParams();
  const w = useWallet();
  const valid = /^[CG][A-Z2-7]{55}$/.test(address);
  return (
    <div className="page">
      <div className="title-row">
        <BackBtn to="/leaderboard" />
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      <div style={{ marginTop: 10 }}>{valid ? <Profile address={address} own={address === w.address} /> : <ErrorBox error={`"${short(address, 6)}" is not a Stellar address.`} />}</div>
    </div>
  );
}

function Profile({ address, own }: { address: string; own: boolean }) {
  const w = useWallet();
  const names = useNames();
  const now = useNow();
  const dep = own ? w.activity.length : 0;
  const bal = usePoll(() => xlmBalance(address), [address, dep], 30_000);
  const room = usePoll(() => agon.rooms.balance(address), [address, dep], 30_000);
  const clash = usePoll(() => agon.clash.stats(address), [address, dep]);
  const royale = usePoll(() => agon.royale.stats(address), [address, dep]);
  const history = usePoll(async () => (await allClashes()).filter((c) => c.creator === address || c.joiner === address), [address, dep], 60_000);
  const season = usePoll(async () => agon.season.score(await agon.season.season(), address), [address, dep], 60_000);
  const [tab, setTab] = useState<"clashes" | "wallet">("clashes");
  const wins = (clash.data?.wins ?? 0) + (royale.data?.wins ?? 0);
  const tier = tierOf(wins);
  const next = RANKS.find((r) => r.at > wins);
  const name = own ? w.name || nameOf(names, address) : nameOf(names, address);
  const net = clash.data ? clash.data.returned - clash.data.staked : null;
  const worth = bal.data !== undefined && room.data !== undefined ? bal.data + room.data : undefined;

  // Cumulative clash P&L, one point per settled fight, oldest first.
  const settled = (history.data ?? []).filter((c) => statusOf(c.status) === "Settled" || statusOf(c.status) === "Refunded").sort((a, b) => Number(a.settled_at) - Number(b.settled_at));
  let run = 0;
  const pnl = [0, ...settled.map((c) => (run += c.winner ? (c.winner === address ? 1 : -1) * Number(c.stake) / 1e7 : 0))];
  const pnlLabels = ["start", ...settled.map((c) => `#${c.id} · ${utc(Number(c.settled_at))}`)];

  const record = clash.data && royale.data;
  return (
    <div>
      <section className="scene-head prof">
        <img src={ART.banner} alt="" />
        <div className="sh-body">
          <Avatar address={address} size={128} ring={own ? "you" : "gold"} />
          <h1>{name}</h1>
          <div className="row wrap" style={{ gap: 8 }}>
            {own && <span className="chip-tag you">you</span>}
            <KindTag a={address} />
            <a className="link t-small num" href={contractUrl(address)} target="_blank" rel="noreferrer">
              {short(address, 6)}
            </a>
            {own && (
              <button className="btn sm ghost" onClick={() => w.disconnect()}>
                Sign out
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="cols fight-cols">
        <div className="stack" style={{ gap: 14 }}>
          <section className="panel">
            <div className="row between wrap" style={{ gap: 8, alignItems: "flex-end" }}>
              <div>
                <h2>Won and lost in clashes</h2>
                <div className={`big-net num ${net === null ? "" : net > 0n ? "up" : net < 0n ? "down" : ""}`}>
                  {net === null ? "…" : <CountUp value={Number(net)} format={(n) => `${net > 0n ? "+" : ""}${stroopsToXlm(Math.round(n), 1)}`} />} <i>XLM</i>
                </div>
              </div>
              <span className="t-small">
                {settled.length} settled {settled.length === 1 ? "fight" : "fights"}
              </span>
            </div>
            {history.error ? (
              <ErrorBox error={history.error} onRetry={history.reload} />
            ) : history.loading && !history.data ? (
              <div className="skel" style={{ height: 240, marginTop: 10 }} />
            ) : settled.length === 0 ? (
              <Pending
                art={ART.laurel}
                title="No settled fights yet"
                body={own ? "Take one five-minute fight and this line starts to move." : "This fighter hasn't finished a clash."}
                action={
                  own ? (
                    <Link className="btn" to="/play/clash">
                      Find a rival
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <AreaChart values={pnl} labels={pnlLabels} h={240} color={run >= 0 ? "var(--up)" : "var(--down)"} fmt={(v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}`} ariaLabel={`Cumulative clash result, now ${run >= 0 ? "+" : ""}${run.toFixed(2)} XLM`} />
            )}
          </section>

          {own ? (
            <section>
              <UnderTabs
                label="Profile sections"
                value={tab}
                onChange={setTab}
                items={[
                  { key: "clashes", label: "Clashes" },
                  { key: "wallet", label: "Wallet & keys" },
                ]}
              />
              {tab === "clashes" ? <History list={history} now={now} own /> : <Account />}
            </section>
          ) : (
            (history.data?.length ?? 1) > 0 && (
              <section>
                <SectionHead title="Clashes" />
                <History list={history} now={now} />
              </section>
            )
          )}
        </div>

        <div className="side">
          <section className="panel">
            <h2>{own ? "Your XLM" : "Their XLM"}</h2>
            <div style={{ marginTop: 6 }}>
              {worth === undefined ? bal.error ? <span className="t-small">Balance unavailable</span> : <span className="skel" style={{ display: "inline-block", width: 180, height: 48 }} /> : <Money stroops={worth} size={48} />}
            </div>
            <dl className="kv big" style={{ marginTop: 12 }}>
              <dt>Account</dt>
              <dd>{bal.data === undefined ? "…" : `${stroopsToXlm(bal.data, 1)} XLM`}</dd>
              <dt>Room wallet</dt>
              <dd>{room.data === undefined ? "…" : `${stroopsToXlm(room.data, 1)} XLM`}</dd>
            </dl>
            {!own && address !== w.address && (
              <Link className="btn block lg" style={{ marginTop: 14 }} to={`/play/clash?against=${address}`}>
                Call them out
              </Link>
            )}
          </section>
          <section className="panel">
            <div className="prof-rank">
              <RankBadge wins={wins} size={84} />
              <div>
                <h2 style={{ textTransform: "capitalize" }}>{tier}</h2>
                <p className="t-small">{next ? `${next.at - wins} more ${next.at - wins === 1 ? "win" : "wins"} to ${next.label}` : "Top rank"}</p>
              </div>
            </div>
            {clash.error ? (
              <ErrorBox error={clash.error} onRetry={clash.reload} />
            ) : (
              <dl className="kv big" style={{ marginTop: 10 }}>
                <dt>Clashes</dt>
                <dd>{clash.data ? `${clash.data.wins} won, ${clash.data.losses} lost${clash.data.draws ? `, ${clash.data.draws} drawn` : ""}` : "…"}</dd>
                <dt>Royales</dt>
                <dd>{royale.data ? `${royale.data.wins} won of ${royale.data.played}` : royale.error ? "unavailable" : "…"}</dd>
                <dt>This week</dt>
                <dd>{season.data ? `${season.data.points} season ${season.data.points === 1 ? "point" : "points"}` : season.error ? "unavailable" : record ? "0 season points" : "…"}</dd>
              </dl>
            )}
          </section>
        </div>
      </div>

      <SectionHead title="Rank" more="Leaderboard" to="/leaderboard" />
      <Ladder tier={tier} />
    </div>
  );
}

function History({ list, now, own = false }: { list: Loadable<Clash[]>; now: number; own?: boolean }) {
  if (list.loading && !list.data) return <SkeletonRows n={3} />;
  if (list.error) return <ErrorBox error={list.error} onRetry={list.reload} />;
  const all = list.data ?? [];
  if (!all.length)
    return (
      <div className="card flat" style={{ marginTop: 10 }}>
        <Pending art={ART.search} title="No clashes yet" body={own ? "Your fights line up here once you open one." : "This fighter hasn't entered the ring yet."} action={own ? <Link className="btn" to="/play/clash">Open a clash</Link> : undefined} />
      </div>
    );
  return (
    <div style={{ marginTop: 10 }}>
      {all.slice(0, 20).map((c, i) => (
        <VersusRow key={String(c.id)} c={c} now={now} i={i} />
      ))}
      {all.length > 20 && <p className="t-small">Showing the newest 20 of {all.length}.</p>}
      {all.some((c) => phaseOf(c, now) === "settling") && <p className="note">Fights past their bell settle once Reflector publishes the closing price.</p>}
    </div>
  );
}

function Account() {
  const w = useWallet();
  const glide = useGlide();
  const address = w.address!;
  const room = usePoll(() => agon.rooms.balance(address), [address, w.activity.length], 20_000);
  const [amount, setAmount] = useState("5");
  const [name, setName] = useState(w.name);
  const [saved, setSaved] = useState<string | null>(null);
  const move = async (dir: "deposit" | "withdraw") => {
    const v = xlmToStroops(amount);
    const tx = dir === "deposit" ? await agon.rooms.deposit(address, v) : await agon.rooms.withdraw(address, v);
    await w.send(tx, dir === "deposit" ? `Deposited ${amount} XLM to your room wallet` : `Withdrew ${amount} XLM from your room wallet`);
    room.reload();
  };
  const wrapErr = (p: Promise<unknown>) => p.catch(w.report);
  return (
    <div className="stack" style={{ gap: 12, marginTop: 14 }}>
      <section className="panel">
        <div className="row between">
          <h2>Room wallet</h2>
          <span className="t-num">{room.data === undefined ? "…" : `${stroopsToXlm(room.data)} XLM`}</span>
        </div>
        <p className="t-small" style={{ marginTop: 6 }}>Rooms bets come out of this balance inside the Rooms contract, so a round can be played on a session key without the key ever being able to move your XLM. Withdrawals pay only your own account.</p>
        <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          <input className="input" style={{ maxWidth: 130 }} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount in XLM" />
          <button className="btn grow" disabled={!!w.busy} onClick={() => wrapErr(move("deposit"))}>
            Deposit
          </button>
          <button className="btn ghost grow" disabled={!!w.busy || !room.data} onClick={() => wrapErr(move("withdraw"))}>
            Withdraw
          </button>
        </div>
        <SignNote />
        {room.error && <ErrorBox error={room.error} onRetry={room.reload} />}
      </section>

      <section className="panel">
        <div className="row between">
          <h2>Rooms session key</h2>
          <span className={`chip-tag ${w.session ? "up" : ""}`}>{w.session ? "active" : "off"}</span>
        </div>
        <div className="grid2" style={{ marginTop: 12 }}>
          <div>
            <div className="t-small up" style={{ fontWeight: 600 }}>It can</div>
            <ul className="perm">
              {["Bet Up or Down in any room", "Run until its expiry ledger", "Be forgotten by this browser at any time"].map((t) => (
                <li key={t}>
                  <span className="up" aria-hidden="true">✓</span> {t}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className="t-small down" style={{ fontWeight: 600 }}>It can't</div>
            <ul className="perm">
              {["Withdraw or transfer XLM", "Touch Clash, Royale or squad vaults", "Outlive its expiry ledger"].map((t) => (
                <li key={t}>
                  <span className="down" aria-hidden="true">✕</span> {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
        {w.session ? (
          <>
            <dl className="kv" style={{ marginTop: 12 }}>
              <dt>Key</dt>
              <dd>{w.session.publicKey.slice(0, 8)}… (Ed25519, in this browser)</dd>
              <dt>Context rule</dt>
              <dd>#{w.session.ruleId}: Rooms contract only</dd>
              <dt>Expires at ledger</dt>
              <dd>{w.session.validUntil}</dd>
            </dl>
            <button className="btn ghost block" style={{ marginTop: 12 }} onClick={w.endSession}>
              Forget this key
            </button>
          </>
        ) : (
          <>
            <p className="t-small" style={{ marginTop: 12 }}>Adds an Ed25519 key to your smart account as a context rule scoped to the Rooms contract, valid for 2 hours. Bets then go through without a passkey prompt each round.</p>
            <button className="btn block" style={{ marginTop: 12 }} disabled={!!w.busy} onClick={() => wrapErr(w.startSession(2))}>
              Start a 2-hour session
            </button>
          </>
        )}
      </section>

      <section className="panel">
        <h2>Smart account</h2>
        <dl className="kv" style={{ marginTop: 12 }}>
          <dt>Address</dt>
          <dd>
            <a className="link" href={contractUrl(address)} target="_blank" rel="noreferrer">
              {short(address, 6)}
            </a>
          </dd>
          <dt>Balance</dt>
          <dd>{w.balance === null ? "…" : `${stroopsToXlm(w.balance)} XLM`}</dd>
          <dt>Account code</dt>
          <dd>OpenZeppelin smart account</dd>
          <dt>Signer</dt>
          <dd>WebAuthn passkey (secp256r1)</dd>
        </dl>
        <div className="field-label">Fighter name (off-chain, shown to other players)</div>
        <div className="row" style={{ gap: 8 }}>
          <input className="input grow" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} aria-label="Fighter name" />
          <button
            className="btn"
            onClick={() =>
              api.setName(address, name.trim()).then(
                () => setSaved("Saved."),
                (e: Error) => setSaved(`Not saved: ${e.message}`),
              )
            }
          >
            Save
          </button>
        </div>
        {saved && <p className="t-small" style={{ marginTop: 6 }}>{saved}</p>}
      </section>

      <section className="panel">
        <div className="row between">
          <h2>Your transactions</h2>
          <span className="t-small">this browser</span>
        </div>
        {w.activity.length === 0 ? (
          <p className="t-small" style={{ marginTop: 8 }}>Nothing yet. Every action you take shows here with its testnet hash.</p>
        ) : (
          <div className="list" style={{ marginTop: 6 }}>
            {w.activity.map((a, i) => (
              <m.div key={a.hash + a.at} {...reveal(i)} layout={glide} className="lrow">
                <span className="grow" style={{ minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 14 }}>{a.label}</span>
                  <span className="t-small">
                    {new Date(a.at).toLocaleTimeString()} · {a.via === "session" ? "session key" : "passkey"}
                  </span>
                </span>
                <TxLink hash={a.hash} />
              </m.div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
