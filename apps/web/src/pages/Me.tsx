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
import { scriptedKind } from "../lib/demo";
import { AccountGate, ErrorBox, SignNote, TxLink, useNames, nameOf } from "../components/common";
import { VersusRow } from "../components/clash-bits";
import { ART, AreaChart, Avatar, BackBtn, BalancePill, Money, Pending, RANKS, RankBadge, SectionHead, SkeletonRows, UnderTabs, tierOf } from "../components/ui";
import { CountUp, m, reveal, useGlide } from "../components/motion";

export default function Me() {
  const w = useWallet();
  return (
    <div className="page narrow">
      <div className="title-row">
        <h1 className="t-title">Profile</h1>
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      <div style={{ marginTop: 14 }}>
        <AccountGate why="Create an account to fight.">{w.address && <Profile address={w.address} own />}</AccountGate>
      </div>
    </div>
  );
}

export function PlayerPage() {
  const { address = "" } = useParams();
  const w = useWallet();
  const valid = /^[CG][A-Z2-7]{55}$/.test(address);
  return (
    <div className="page narrow">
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
  const [tab, setTab] = useState<"clashes" | "wallet">("clashes");
  const wins = (clash.data?.wins ?? 0) + (royale.data?.wins ?? 0);
  const tier = tierOf(wins);
  const kind = scriptedKind(address);
  const name = own ? w.name || nameOf(names, address) : nameOf(names, address);
  const net = clash.data ? clash.data.returned - clash.data.staked : null;
  const worth = bal.data !== undefined && room.data !== undefined ? bal.data + room.data : undefined;

  // Cumulative clash P&L, one point per settled fight, oldest first.
  const settled = (history.data ?? []).filter((c) => statusOf(c.status) === "Settled" || statusOf(c.status) === "Refunded").sort((a, b) => Number(a.settled_at) - Number(b.settled_at));
  let run = 0;
  const pnl = [0, ...settled.map((c) => (run += c.winner ? (c.winner === address ? 1 : -1) * Number(c.stake) / 1e7 : 0))];
  const pnlLabels = ["start", ...settled.map((c) => `#${c.id} · ${utc(Number(c.settled_at))}`)];

  return (
    <div>
      <div className="banner">
        <img src={ART.banner} alt="" />
      </div>
      <div className="prof-head">
        <Avatar address={address} size={96} ring={own ? "you" : "gold"} />
        <div className="row" style={{ gap: 8, paddingBottom: 6 }}>
          <RankBadge wins={wins} size={40} />
          {own && (
            <button className="btn sm ghost" onClick={() => w.disconnect()}>
              Sign out
            </button>
          )}
        </div>
      </div>
      <div className="prof-name">{name}</div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 4 }}>
        <a className="t-small link num" href={contractUrl(address)} target="_blank" rel="noreferrer">
          {short(address, 6)} ↗
        </a>
        <span className="chip-tag" style={{ textTransform: "capitalize" }}>{tier} rank</span>
        {kind === "demo" && <span className="chip-tag demo">demo player (browser script)</span>}
        {kind === "probe" && <span className="chip-tag demo">probe account</span>}
        {own && <span className="chip-tag you">you</span>}
      </div>

      <div className="t-small" style={{ marginTop: 18 }}>Net worth</div>
      <div>{worth === undefined ? bal.error ? <span className="t-small">unavailable</span> : <span className="skel" style={{ display: "inline-block", width: 180, height: 44 }} /> : <Money stroops={worth} size={44} />}</div>
      <div className="t-small">account + room wallet, on testnet</div>

      <div className="grid3" style={{ marginTop: 14 }}>
        <div className="stat card">
          <div className="k">Account</div>
          <div className="v">{bal.data === undefined ? "…" : <CountUp value={Number(bal.data)} format={(n) => stroopsToXlm(Math.round(n), 1)} />}</div>
        </div>
        <div className="stat card">
          <div className="k">Room wallet</div>
          <div className="v">{room.data === undefined ? "…" : <CountUp value={Number(room.data)} format={(n) => stroopsToXlm(Math.round(n), 1)} />}</div>
        </div>
        <div className="stat card">
          <div className="k">Clash net</div>
          <div className={`v ${net === null ? "" : net > 0n ? "up" : net < 0n ? "down" : ""}`}>{net === null ? "…" : <CountUp value={Number(net)} format={(n) => `${net > 0n ? "+" : ""}${stroopsToXlm(Math.round(n), 1)}`} />}</div>
        </div>
      </div>

      <div className="chart-card" style={{ marginTop: 12 }}>
        <div className="row between" style={{ marginBottom: 4 }}>
          <span className="t-label">Clash P&amp;L</span>
          <span className="t-small">{settled.length} settled fights · XLM</span>
        </div>
        {history.error ? (
          <ErrorBox error={history.error} onRetry={history.reload} />
        ) : history.loading && !history.data ? (
          <div className="skel" style={{ height: 160 }} />
        ) : settled.length === 0 ? (
          <Pending art={ART.laurel} title="No settled fights yet" body={own ? "Your P&L line starts with your first settled clash." : "This player has no settled clashes."} />
        ) : (
          <AreaChart values={pnl} labels={pnlLabels} h={160} color={run >= 0 ? "var(--up)" : "var(--down)"} fmt={(v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}`} ariaLabel={`Cumulative clash result, now ${run >= 0 ? "+" : ""}${run.toFixed(2)} XLM`} />
        )}
      </div>

      <div className="grid2" style={{ marginTop: 12 }}>
        <div className="card" style={{ padding: 14 }}>
          <div className="t-small">Clashes</div>
          {clash.error ? (
            <ErrorBox error={clash.error} onRetry={clash.reload} />
          ) : (
            <>
              <div className="t-h2 num" style={{ fontSize: 22, marginTop: 2 }}>{clash.data ? `${clash.data.wins}W · ${clash.data.losses}L` : "…"}</div>
              <div className="t-small">{clash.data ? `${clash.data.fights} fought · ${clash.data.draws} draws` : ""}</div>
            </>
          )}
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="t-small">Royales</div>
          <div className="t-h2 num" style={{ fontSize: 22, marginTop: 2 }}>{royale.data ? `${royale.data.wins} won` : royale.error ? "—" : "…"}</div>
          <div className="t-small">{royale.data ? `${royale.data.played} played` : ""}</div>
        </div>
      </div>

      <SectionHead title="Rank" more="Leaderboard" to="/leaderboard" />
      <div className="ladder" role="list" aria-label="Ranks by on-chain wins">
        {RANKS.map((r) => (
          <div key={r.t} role="listitem" className={`rung ${r.t === tier ? "on" : ""}`} aria-current={r.t === tier ? "true" : undefined}>
            <img src={`/art/rank-${r.t}.webp`} alt="" />
            <div className="n">{r.label}</div>
            <div className="t-small" style={{ fontSize: 11.5 }}>{r.at}+ wins</div>
          </div>
        ))}
      </div>

      {own ? (
        <>
          <div style={{ marginTop: 22 }}>
            <UnderTabs
              label="Profile sections"
              value={tab}
              onChange={setTab}
              items={[
                { key: "clashes", label: "Clashes" },
                { key: "wallet", label: "Wallet & keys" },
              ]}
            />
          </div>
          {tab === "clashes" ? <History list={history} now={now} /> : <Account />}
        </>
      ) : (
        <>
          <SectionHead title="Clashes" />
          <History list={history} now={now} />
        </>
      )}
    </div>
  );
}

function History({ list, now }: { list: Loadable<Clash[]>; now: number }) {
  if (list.loading && !list.data) return <SkeletonRows n={3} />;
  if (list.error) return <ErrorBox error={list.error} onRetry={list.reload} />;
  const all = list.data ?? [];
  if (!all.length)
    return (
      <div className="card flat" style={{ marginTop: 10 }}>
        <Pending art={ART.search} title="No clashes yet" body="Open one from Play and it shows here." action={<Link className="btn sm" to="/play/clash">Open a clash</Link>} />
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
      <section className="card pad">
        <div className="row between">
          <h2 className="t-h2">Room wallet</h2>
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

      <section className="card pad">
        <div className="row between">
          <h2 className="t-h2">Rooms session key</h2>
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

      <section className="card pad">
        <h2 className="t-h2">Smart account</h2>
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

      <section className="card pad">
        <div className="row between">
          <h2 className="t-h2">Your transactions</h2>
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
