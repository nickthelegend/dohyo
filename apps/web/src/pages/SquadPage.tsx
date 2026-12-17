/**
 * One squad, in Clashy's squad screen layout (app/src/app/squads/[id].tsx): crest and name, the vault card
 * with its big balance, the three members, "fight as the squad" and the signing inbox as votes. The vault is
 * an OpenZeppelin smart account on testnet; the proposal inbox is off-chain and its signatures are checked
 * on chain.
 */
import { useState } from "react";
import { useParams } from "react-router-dom";
import { contractUrl, market, nextBoundary, stroopsToXlm, xlmToStroops, xlmBalance } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { cosign, myMember, propose, type Proposal, type Squad } from "../lib/squad";
import { usePoll, useNow, utc } from "../lib/hooks";
import { AccountGate, CoinPicker, ErrorBox, Loading, TxLink, Who } from "../components/common";
import { ART, Avatar, BackBtn, BalancePill, DirPick, Money, Pending, Seg, SkeletonRows } from "../components/ui";
import { agon } from "../lib/arena";

export default function SquadPage() {
  const { id = "" } = useParams();
  const w = useWallet();
  const sq = usePoll(() => api.get<Squad>(`/squads/${id}`), [id, w.activity.length], 10_000);
  if (sq.loading && !sq.data) return <Loading label="Loading squad" />;
  if (sq.error)
    return (
      <div className="page narrow">
        <div className="title-row">
          <BackBtn to="/play/squads" />
        </div>
        <ErrorBox error={sq.error} onRetry={sq.reload} />
      </div>
    );
  return <SquadView s={sq.data!} reload={sq.reload} />;
}

function SquadView({ s, reload }: { s: Squad; reload: () => void }) {
  const w = useWallet();
  const member = s.members.find((m) => m.address === w.address);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>) => {
    setErr(null);
    setBusy(true);
    try {
      await fn();
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="page">
      <div className="title-row">
        <BackBtn to="/play/squads" />
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      <div className="row" style={{ gap: 14, marginTop: 4 }}>
        <img src={ART.crest} alt="" width={84} height={84} />
        <div className="grow" style={{ minWidth: 0 }}>
          <h1 className="t-title lines-1">{s.name}</h1>
          <div className="row" style={{ gap: 6, marginTop: 4, flexWrap: "wrap" }}>
            <span className={`chip-tag ${s.vault ? "up" : ""}`}>{s.vault ? "vault live · 2 of 3" : `forming ${s.members.length}/3`}</span>
            {member && <span className="chip-tag you">your squad</span>}
          </div>
        </div>
      </div>
      <div className="cols areas" style={{ marginTop: 16 }}>
        <div className="a-top">
          {s.vault ? (
            <Vault s={s} />
          ) : (
            <section className="hero-card war" style={{ cursor: "default" }}>
              <img className="hc-art" src={ART.squads} alt="" width={110} height={110} />
              <div className="hc-body">
                <div className="hc-title">Vault deploys at 3</div>
                <p className="hc-sub">Three passkeys, one OpenZeppelin smart account with a 2-of-3 threshold. Share this page's link; each friend joins with their own passkey account.</p>
              </div>
            </section>
          )}
        </div>
        <div className="a-rest stack" style={{ gap: 12 }}>
          <section className="card pad">
            <div className="row between">
              <h2 className="t-h2">Members</h2>
              <span className="t-small">each signs with their own passkey</span>
            </div>
            <div className="list" style={{ marginTop: 6 }}>
              {[0, 1, 2].map((i) => {
                const m = s.members[i];
                return m ? (
                  <div key={i} className="lrow">
                    <Avatar address={m.address} size={44} ring={m.address === w.address ? "you" : undefined} />
                    <span className="grow" style={{ minWidth: 0 }}>
                      <Who a={m.address} you={w.address} />
                      <span className="t-small num" style={{ display: "block" }}>passkey {m.credentialId.slice(0, 8)}…</span>
                    </span>
                    {s.vault && <span className="chip-tag up">signer</span>}
                  </div>
                ) : (
                  <div key={i} className="lrow" style={{ opacity: 0.6 }}>
                    <span className="av" style={{ width: 44, height: 44, border: "2px dashed #3a3a44", background: "transparent" }} />
                    <span className="t-small grow">open slot {i + 1}/3</span>
                  </div>
                );
              })}
            </div>
            {!s.vault && (
              <div style={{ marginTop: 12 }}>
                <AccountGate why="Join with your passkey account.">
                  {!member && s.members.length < 3 && (
                    <button className="btn block" disabled={busy} onClick={() => act(async () => api.post(`/squads/${s.id}/join`, { member: await myMember(w.kit, w.address!, w.name) }))}>
                      Join this squad
                    </button>
                  )}
                  {member && s.members.length === 3 && (
                    <button className="btn block" disabled={busy} onClick={() => act(() => api.post(`/squads/${s.id}/deploy`, {}))}>
                      {busy ? <span className="spinner" /> : null} Deploy the vault
                    </button>
                  )}
                  {member && s.members.length < 3 && <p className="t-small" style={{ textAlign: "center" }}>You're in. Waiting for {3 - s.members.length} more.</p>}
                </AccountGate>
              </div>
            )}
          </section>
          {s.vault && <Proposals s={s} />}
          {err && <ErrorBox error={err} />}
        </div>
        <div className="side a-act stack" style={{ gap: 12 }}>
          {s.vault && member ? (
            <SquadClash s={s} />
          ) : s.vault ? (
            <section className="card pad">
              <Pending art={ART.squads} title="Members only" body="Only this squad's three members can propose and sign its fights." />
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Vault({ s }: { s: Squad }) {
  const w = useWallet();
  const bal = usePoll(() => xlmBalance(s.vault), [s.vault, w.activity.length], 15_000);
  const [amt, setAmt] = useState("5");
  const member = s.members.some((m) => m.address === w.address);
  return (
    <section className="hero-card war" style={{ cursor: "default" }}>
      <img className="hc-art" src={ART.trophy} alt="" width={110} height={110} />
      <div className="hc-body">
        <div className="t-caps" style={{ color: "var(--brand-soft)", fontSize: 11.5 }}>Squad vault</div>
        <div style={{ marginTop: 4 }}>{bal.data === undefined ? bal.error ? <span className="t-small">balance unavailable</span> : <span className="skel" style={{ display: "inline-block", width: 140, height: 40 }} /> : <Money stroops={bal.data} size={40} />}</div>
        <p className="hc-sub">Any two of the three passkeys move it.</p>
        <dl className="kv" style={{ marginTop: 10 }}>
          <dt>Address</dt>
          <dd>
            <a className="link" href={contractUrl(s.vault)} target="_blank" rel="noreferrer">
              {s.vault.slice(0, 10)}…
            </a>
          </dd>
          <dt>Deployed</dt>
          <dd>
            <TxLink hash={s.deployTx} />
          </dd>
        </dl>
      </div>
      {member && (
        <div className="hc-actions row" style={{ gap: 8 }}>
          <input className="input" style={{ maxWidth: 110 }} inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="XLM to send to the vault" />
          <button className="btn grow" disabled={!!w.busy} onClick={() => w.transfer(s.vault, Number(amt), `Sent ${amt} XLM to squad ${s.name}'s vault`).catch(w.report)}>
            Fund vault
          </button>
        </div>
      )}
    </section>
  );
}

function SquadClash({ s }: { s: Squad }) {
  const w = useWallet();
  const now = useNow();
  const [mode, setMode] = useState<"open" | "join">("open");
  const [sym, setSym] = useState("ETH");
  const [up, setUp] = useState(true);
  const [stake, setStake] = useState("2");
  const [clashId, setClashId] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const start = nextBoundary(600, now); // leaves time for a second member to sign
  const go = async () => {
    setErr(null);
    setOk(null);
    try {
      const side = { market: { feed: market(sym).feed, symbol: sym }, up };
      let tx;
      let summary;
      if (mode === "open") {
        tx = await agon.clash.open({ creator: s.vault, a: side, b: { market: side.market, up: !up }, stake: xlmToStroops(stake), startTs: start, rounds: 1, invited: undefined });
        summary = `Open clash: ${sym} ${up ? "up" : "down"} vs ${sym} ${up ? "down" : "up"}, ${stake} XLM, starts ${utc(start)}`;
      } else {
        const c = await agon.clash.get(BigInt(clashId));
        tx = await agon.clash.join(c.id, s.vault, c.b_open ? side : c.b);
        summary = `Join clash #${c.id} for ${stroopsToXlm(c.stake)} XLM`;
      }
      const pr = await propose(s, tx, summary, w.address!);
      setOk(`Proposal ${pr.id} created. Two members sign it below (you can be one).`);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <section className="card pad">
      <h2 className="t-h2">Fight as the squad</h2>
      <div style={{ marginTop: 12 }}>
        <Seg label="Action" value={mode} onChange={setMode} items={[{ key: "open", label: "Open" }, { key: "join", label: "Join" }]} />
      </div>
      {mode === "join" && (
        <>
          <div className="field-label">Clash number</div>
          <input className="input" placeholder="Clash #" value={clashId} onChange={(e) => setClashId(e.target.value.replace(/\D/g, ""))} aria-label="Clash number" />
        </>
      )}
      <div className="field-label">Coin</div>
      <CoinPicker value={sym} onChange={setSym} label="Squad coin" />
      <div className="field-label">Call</div>
      <DirPick up={up} onChange={setUp} sm />
      {mode === "open" && (
        <>
          <div className="field-label">Stake (XLM)</div>
          <input className="input" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} aria-label="Stake in XLM" />
        </>
      )}
      <button className="btn block" style={{ marginTop: 14 }} onClick={() => void go()}>
        Propose
      </button>
      <p className="note left">Proposing signs nothing. The stake leaves the vault only when two members' passkeys sign the same authorisation.</p>
      {ok && <div className="ok" style={{ marginTop: 10 }}>{ok}</div>}
      {err && (
        <div style={{ marginTop: 10 }}>
          <ErrorBox error={err} />
        </div>
      )}
    </section>
  );
}

function Proposals({ s }: { s: Squad }) {
  const w = useWallet();
  const list = usePoll(() => api.get<Proposal[]>(`/squads/${s.id}/proposals`), [s.id], 5_000);
  const me = s.members.find((m) => m.address === w.address);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const sign = async (pr: Proposal) => {
    setErr(null);
    setBusy(pr.id);
    try {
      const done = await cosign(s, pr, me!);
      if (done.status === "failed") setErr(done.error ?? "The relay rejected the transaction.");
      list.reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="card pad">
      <div className="row between">
        <h2 className="t-h2">Squad votes</h2>
        <span className="chip-tag">off-chain inbox · on-chain check</span>
      </div>
      {list.loading && !list.data ? (
        <div style={{ marginTop: 10 }}>
          <SkeletonRows n={2} />
        </div>
      ) : list.error ? (
        <div style={{ marginTop: 10 }}>
          <ErrorBox error={list.error} onRetry={list.reload} />
        </div>
      ) : list.data!.length === 0 ? (
        <Pending art={ART.squads} title="No proposals yet" body="A member proposes a fight; two passkeys sign it." />
      ) : (
        <div className="stack" style={{ gap: 10, marginTop: 12 }}>
          {list.data!.map((pr) => (
            <div key={pr.id} className="card" style={{ padding: 14, background: "var(--s2)" }}>
              <div className="row between top" style={{ gap: 10 }}>
                <b style={{ minWidth: 0, overflowWrap: "anywhere" }}>{pr.summary}</b>
                {pr.status === "submitted" ? <span className="chip-tag up">sent</span> : pr.status === "failed" ? <span className="chip-tag down">failed</span> : <span className="chip-tag opp">{pr.signers.length}/2 signed</span>}
              </div>
              <div className="splitbar" style={{ marginTop: 10 }} aria-hidden="true">
                <i className="u" style={{ width: `${Math.min(2, pr.signers.length) * 50}%` }} />
              </div>
              <div className="t-small" style={{ marginTop: 6 }}>
                proposed by <Who a={pr.createdBy} strong={false} /> · signed by {pr.signers.length ? pr.signers.map((a) => <Who key={a} a={a} strong={false} />).reduce((x, y) => <>{x}, {y}</>) : "nobody yet"}
              </div>
              {pr.hash && (
                <div style={{ marginTop: 6 }}>
                  <TxLink hash={pr.hash} />
                </div>
              )}
              {pr.error && (
                <div style={{ marginTop: 6 }}>
                  <ErrorBox error={pr.error} />
                </div>
              )}
              {pr.status === "collecting" && me && !pr.signers.includes(me.address) && (
                <button className="btn sm block" style={{ marginTop: 10 }} disabled={!!busy} onClick={() => void sign(pr)}>
                  {busy === pr.id ? <span className="spinner" /> : null} Sign with my passkey
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {err && (
        <div style={{ marginTop: 10 }}>
          <ErrorBox error={err} />
        </div>
      )}
    </section>
  );
}
