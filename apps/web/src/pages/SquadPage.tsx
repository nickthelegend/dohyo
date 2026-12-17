import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Agon, contractUrl, market, nextBoundary, stroopsToXlm, xlmToStroops, xlmBalance } from "@agon/sdk";
import { FighterCard, fighterArt } from "../components/hud";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { cosign, myMember, propose, type Proposal, type Squad } from "../lib/squad";
import { usePoll, useNow, utc } from "../lib/hooks";
import { AccountGate, ErrorBox, Loading, MarketSelect, TxLink, Who, Xlm } from "../components/common";

const agon = new Agon();

export default function SquadPage() {
  const { id = "" } = useParams();
  const w = useWallet();
  const sq = usePoll(() => api.get<Squad>(`/squads/${id}`), [id, w.activity.length], 10_000);
  if (sq.loading && !sq.data) return <Loading label="Loading squad" />;
  if (sq.error)
    return (
      <div className="wrap" style={{ padding: "32px var(--side)" }}>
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
    <div className="wrap" style={{ paddingBottom: 48 }}>
      <div className="pagehead">
        <div className="label">
          <Link to="/play/squads">Squads</Link> · 2-of-3 passkey vault
        </div>
        <h1>{s.name}</h1>
      </div>
      <div className="split">
        <div className="stack" style={{ gap: 20 }}>
          <section className="card">
            <div className="card-head">
              <span className="label">Members</span>
              <span className="dim" style={{ fontSize: 12 }}>each signs with their own passkey</span>
            </div>
            <div className="roster" style={{ padding: 16, gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
              {[0, 1, 2].map((i) => {
                const m = s.members[i];
                return m ? (
                  <FighterCard
                    key={i}
                    img={fighterArt(i)}
                    tone={m.address === w.address ? "volt" : undefined}
                    name={<Who a={m.address} you={w.address} />}
                    sub={`passkey ${m.credentialId.slice(0, 8)}…`}
                    status={s.vault ? <span className="tag live">signer</span> : null}
                  />
                ) : (
                  <div key={i} className="slot-open">
                    <span className="dim label">open slot {i + 1}/3</span>
                  </div>
                );
              })}
            </div>
            {!s.vault && (
              <div className="card-body stack" style={{ borderTop: "1px solid var(--line)" }}>
                <p className="muted" style={{ margin: 0, fontSize: 14 }}>
                  Share this page's link. Each friend signs in with their own passkey account and joins.
                </p>
                <AccountGate why="Join with your passkey account.">
                  {!member && s.members.length < 3 && (
                    <button className="btn primary" disabled={busy} onClick={() => act(async () => api.post(`/squads/${s.id}/join`, { member: await myMember(w.kit, w.address!, w.name) }))}>
                      Join this squad
                    </button>
                  )}
                  {member && s.members.length === 3 && (
                    <button className="btn primary" disabled={busy} onClick={() => act(() => api.post(`/squads/${s.id}/deploy`, {}))}>
                      {busy ? <span className="spinner" /> : null} Deploy the vault
                    </button>
                  )}
                </AccountGate>
              </div>
            )}
          </section>
          {s.vault && <Proposals s={s} />}
          {err && <ErrorBox error={err} />}
        </div>
        <aside className="stack sticky" style={{ gap: 20 }}>
          {s.vault ? <Vault s={s} /> : <section className="card pad muted">The vault deploys once three members are in.</section>}
          {s.vault && member && <SquadClash s={s} />}
        </aside>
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
    <section className="card">
      <div className="card-head">
        <span className="label">Vault</span>
        <span className="tag live">2 of 3</span>
      </div>
      <div className="card-body stack" style={{ gap: 12 }}>
        <div className="vault-top">
          <img className="vault-seal" src="/art/ui/squad-seal.png" alt="" />
          <div>
            <div className="label">Vault balance</div>
            <div className="vault-bal">{bal.data === undefined ? "…" : <Xlm v={bal.data} />}</div>
            <div className="dim" style={{ fontSize: 12 }}>any 2 of 3 passkeys move it</div>
          </div>
        </div>
        <dl className="kv">
          <dt>Address</dt>
          <dd>
            <a href={contractUrl(s.vault)} target="_blank" rel="noreferrer">
              {s.vault.slice(0, 10)}…
            </a>
          </dd>
          <dt>Balance</dt>
          <dd>{bal.data === undefined ? "…" : <Xlm v={bal.data} />}</dd>
          <dt>Deployed</dt>
          <dd>
            <TxLink hash={s.deployTx} />
          </dd>
        </dl>
        {member && (
          <div className="row">
            <input className="input" style={{ maxWidth: 110 }} inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="XLM to send to the vault" />
            <button className="btn grow" disabled={!!w.busy} onClick={() => w.transfer(s.vault, Number(amt), `Sent ${amt} XLM to squad ${s.name}'s vault`).catch(w.report)}>
              Fund vault
            </button>
          </div>
        )}
      </div>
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
    <section className="card">
      <div className="card-head">
        <span className="label">Fight as the squad</span>
      </div>
      <div className="card-body stack" style={{ gap: 12 }}>
        <div className="seg" role="group" aria-label="Action">
          <button aria-pressed={mode === "open"} onClick={() => setMode("open")}>
            Open
          </button>
          <button aria-pressed={mode === "join"} onClick={() => setMode("join")}>
            Join
          </button>
        </div>
        {mode === "join" && <input className="input" placeholder="Clash #" value={clashId} onChange={(e) => setClashId(e.target.value.replace(/\D/g, ""))} aria-label="Clash number" />}
        <MarketSelect value={sym} onChange={setSym} />
        <div className="seg" role="group" aria-label="Direction">
          <button className="up" aria-pressed={up} onClick={() => setUp(true)}>
            ▲ Up
          </button>
          <button className="down" aria-pressed={!up} onClick={() => setUp(false)}>
            ▼ Down
          </button>
        </div>
        {mode === "open" && <input className="input" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} aria-label="Stake in XLM" />}
        <button className="btn primary block" onClick={() => void go()}>
          Propose
        </button>
        <p className="dim" style={{ margin: 0, fontSize: 13 }}>
          Proposing signs nothing. The stake leaves the vault only when two members' passkeys sign the same authorisation.
        </p>
        {ok && <div className="okbox">{ok}</div>}
        {err && <ErrorBox error={err} />}
      </div>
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
    <section className="card">
      <div className="card-head">
        <span className="label">Signing inbox</span>
        <span className="tag">off-chain inbox · on-chain check</span>
      </div>
      {list.loading && !list.data ? (
        <Loading />
      ) : list.error ? (
        <div className="card-body">
          <ErrorBox error={list.error} onRetry={list.reload} />
        </div>
      ) : list.data!.length === 0 ? (
        <div className="card-body dim">No proposals yet. A member proposes a fight; two passkeys sign it.</div>
      ) : (
        <div className="card-body stack" style={{ gap: 12 }}>
          {list.data!.map((pr) => (
            <div key={pr.id} className="card" style={{ padding: 14 }}>
              <div className="row between wrap-row">
                <b>{pr.summary}</b>
                {pr.status === "submitted" ? <span className="tag live">sent</span> : pr.status === "failed" ? <span className="tag red">failed</span> : <span className="tag amber">{pr.signers.length}/2 signed</span>}
              </div>
              <div className="dim" style={{ fontSize: 13, marginTop: 4 }}>
                proposed by <Who a={pr.createdBy} /> · signed by {pr.signers.length ? pr.signers.map((a) => <Who key={a} a={a} />).reduce((x, y) => <>{x}, {y}</>) : "nobody yet"}
              </div>
              {pr.hash && (
                <div style={{ marginTop: 6 }}>
                  <TxLink hash={pr.hash} />
                </div>
              )}
              {pr.error && <ErrorBox error={pr.error} />}
              {pr.status === "collecting" && me && !pr.signers.includes(me.address) && (
                <button className="btn sm primary" style={{ marginTop: 8 }} disabled={!!busy} onClick={() => void sign(pr)}>
                  {busy === pr.id ? <span className="spinner" /> : null} Sign with my passkey
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {err && (
        <div className="card-body">
          <ErrorBox error={err} />
        </div>
      )}
    </section>
  );
}
