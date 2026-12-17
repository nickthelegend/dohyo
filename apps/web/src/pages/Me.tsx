import { useState } from "react";
import { Agon, xlmToStroops, stroopsToXlm, contractUrl } from "@agon/sdk";
import { FighterCard, Permissions, RankBadge, tierOf } from "../components/hud";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { usePoll } from "../lib/hooks";
import { AccountGate, ErrorBox, Loading, TxLink, Xlm, SignNote } from "../components/common";

const agon = new Agon();

export default function Me() {
  const w = useWallet();
  return (
    <div className="wrap">
      <div className="pagehead">
        <div className="label">Your corner</div>
        <h1>Account</h1>
      </div>
      <AccountGate why="Create an account to fight.">{w.address && <Account />}</AccountGate>
    </div>
  );
}

function Account() {
  const w = useWallet();
  const address = w.address!;
  const room = usePoll(() => agon.rooms.balance(address), [address, w.activity.length], 20_000);
  const clash = usePoll(() => agon.clash.stats(address), [address, w.activity.length]);
  const royale = usePoll(() => agon.royale.stats(address), [address, w.activity.length]);
  const [amount, setAmount] = useState("5");
  const [name, setName] = useState(w.name);
  const [saved, setSaved] = useState(false);

  const move = async (dir: "deposit" | "withdraw") => {
    const v = xlmToStroops(amount);
    const tx = dir === "deposit" ? await agon.rooms.deposit(address, v) : await agon.rooms.withdraw(address, v);
    await w.send(tx, dir === "deposit" ? `Deposited ${amount} XLM to your room wallet` : `Withdrew ${amount} XLM from your room wallet`);
    room.reload();
  };
  const wrapErr = (p: Promise<unknown>) => p.catch(w.report);

  return (
    <div className="split" style={{ paddingBottom: 48 }}>
      <div className="stack" style={{ gap: 20 }}>
        <section className="card">
          <div className="card-head">
            <span className="label">Smart account</span>
            <span className="tag live">
              <span className="dot" /> passkey
            </span>
          </div>
          <div className="card-body stack">
            <dl className="kv">
              <dt>Address</dt>
              <dd>
                <a href={contractUrl(address)} target="_blank" rel="noreferrer">
                  {address}
                </a>
              </dd>
              <dt>Balance</dt>
              <dd>{w.balance === null ? "…" : <Xlm v={w.balance} />}</dd>
              <dt>Account code</dt>
              <dd>OpenZeppelin smart account (stellar-accounts 0.8)</dd>
              <dt>Signer</dt>
              <dd>WebAuthn passkey (secp256r1)</dd>
            </dl>
            <div className="field">
              <label className="label" htmlFor="name">
                Fighter name (off-chain, shown to other players)
              </label>
              <div className="row">
                <input id="name" className="input grow" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} />
                <button
                  className="btn"
                  onClick={() =>
                    api.setName(address, name.trim()).then(
                      () => setSaved(true),
                      () => setSaved(false),
                    )
                  }
                >
                  Save
                </button>
              </div>
              {saved && <span className="dim">Saved.</span>}
            </div>
            <button className="btn ghost sm" style={{ alignSelf: "flex-start" }} onClick={() => w.disconnect()}>
              Sign out
            </button>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <span className="label">Room wallet</span>
            <span className="mono">{room.data === undefined ? "…" : <Xlm v={room.data} />}</span>
          </div>
          <div className="card-body stack">
            <p className="muted" style={{ margin: 0 }}>
              Rooms bets come out of this balance inside the Rooms contract, so a round can be played on a session key without the key ever being able to move your XLM. Withdrawals pay only your own account.
            </p>
            <div className="row wrap-row">
              <input className="input" style={{ maxWidth: 140 }} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount in XLM" />
              <button className="btn primary" disabled={!!w.busy} onClick={() => wrapErr(move("deposit"))}>
                Deposit
              </button>
              <button className="btn" disabled={!!w.busy || !room.data} onClick={() => wrapErr(move("withdraw"))}>
                Withdraw
              </button>
            </div>
            <SignNote />
            {room.error && <ErrorBox error={room.error} onRetry={room.reload} />}
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <span className="label">Rooms session key</span>
            {w.session ? <span className="tag live">active</span> : <span className="tag">off</span>}
          </div>
          <div className="card-body stack">
            <Permissions
                title="What this key can do"
                can={["Bet Up or Down in any room", "Run until its expiry ledger", "Be forgotten by this browser at any time"]}
                cant={["Withdraw or transfer XLM", "Touch Clash, Royale or squad vaults", "Outlive its expiry ledger"]}
              />
            {w.session ? (
              <>
                <dl className="kv">
                  <dt>Key</dt>
                  <dd>{w.session.publicKey.slice(0, 8)}… (Ed25519, held in this browser)</dd>
                  <dt>Context rule</dt>
                  <dd>#{w.session.ruleId}: calls to the Rooms contract only</dd>
                  <dt>Expires at ledger</dt>
                  <dd>{w.session.validUntil}</dd>
                </dl>
                <button className="btn ghost sm" style={{ alignSelf: "flex-start" }} onClick={w.endSession}>
                  Forget this key
                </button>
              </>
            ) : (
              <>
                <p className="muted" style={{ margin: 0 }}>
                  Adds an Ed25519 key to your smart account as a context rule scoped to the Rooms contract, valid for 2 hours. Bets then go through without a passkey prompt each round.
                </p>
                <button className="btn" style={{ alignSelf: "flex-start" }} disabled={!!w.busy} onClick={() => wrapErr(w.startSession(2))}>
                  Start a 2-hour session
                </button>
              </>
            )}
          </div>
        </section>
      </div>

      <aside className="stack" style={{ gap: 20 }}>
        <section className="card">
          <div className="card-head">
            <span className="label">Record</span>
            {clash.data && <RankBadge wins={clash.data.wins + (royale.data?.wins ?? 0)} size={32} />}
          </div>
          <div className="card-body">
            <FighterCard
              img="/art/kit/fighter-salute.png"
              tone="volt"
              name={w.name || "Unnamed fighter"}
              sub={clash.data ? `${tierOf(clash.data.wins + (royale.data?.wins ?? 0))} rank · ${clash.data.wins + (royale.data?.wins ?? 0)} on-chain wins` : "reading the contracts…"}
            />
            <div style={{ height: 14 }} />
            {clash.loading && !clash.data ? (
              <Loading />
            ) : clash.error ? (
              <ErrorBox error={clash.error} onRetry={clash.reload} />
            ) : (
              <dl className="kv">
                <dt>Clashes</dt>
                <dd>
                  {clash.data!.fights} fought · {clash.data!.wins}W {clash.data!.losses}L {clash.data!.draws}D
                </dd>
                <dt>Clash staked / returned</dt>
                <dd>
                  {stroopsToXlm(clash.data!.staked)} / {stroopsToXlm(clash.data!.returned)} XLM
                </dd>
                {royale.data && (
                  <>
                    <dt>Royales</dt>
                    <dd>
                      {royale.data.played} played · {royale.data.wins} won
                    </dd>
                  </>
                )}
              </dl>
            )}
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <span className="label">Your transactions</span>
            <span className="dim" style={{ fontSize: 12 }}>this browser</span>
          </div>
          <div className="card-body stack" style={{ gap: 10 }}>
            {w.activity.length === 0 && <p className="dim" style={{ margin: 0 }}>Nothing yet. Every action you take shows here with its testnet hash.</p>}
            {w.activity.map((a) => (
              <div key={a.hash + a.at} className="row between" style={{ alignItems: "flex-start" }}>
                <div className="grow" style={{ fontSize: 14 }}>
                  {a.label}
                  <div className="dim" style={{ fontSize: 12 }}>
                    {new Date(a.at).toLocaleTimeString()} · {a.via === "session" ? "session key" : "passkey"}
                  </div>
                </div>
                <TxLink hash={a.hash} />
              </div>
            ))}
          </div>
        </section>
      </aside>
    </div>
  );
}
