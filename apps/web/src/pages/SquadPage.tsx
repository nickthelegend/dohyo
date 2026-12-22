/**
 * One squad: the vault and its balance, the three keys, "fight as the squad", and the votes. Members, record
 * and vault are read from the Squads contract; the vault is an OpenZeppelin smart account. Only the inbox that
 * passes a half-signed fight between members is off chain, and the vault checks every signature itself.
 */
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { DEPLOYMENT, market, nextBoundary, stroopsToXlm, xlmToStroops } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { cosign, fillWithHouse, inviteFor, inviteLink, joinSquad, loadSquad, myMember, propose, renewInvite, type Proposal, type Squad } from "../lib/squad";
import { usePoll, useNow, utc } from "../lib/hooks";
import { AccountGate, CoinPicker, ContractLink, ErrorBox, KindTag, Loading, SignNote, TxLink, useHouse, useNames, nameOf } from "../components/common";
import { ART, Avatar, BackBtn, BalancePill, DirPick, Money, Pending, SectionHead, Seg, SkeletonRows } from "../components/ui";
import { VersusRow } from "../components/clash-bits";
import { agon, allClashes } from "../lib/arena";
import { scriptedKind } from "../lib/demo";
import { m, reveal } from "../components/motion";

export default function SquadPage() {
  const { id = "" } = useParams();
  const w = useWallet();
  const [invite] = useState(() => inviteFor(id));
  const sq = usePoll(() => loadSquad(id), [id, w.activity.length], 8_000);
  if (sq.error && !sq.data)
    return (
      <div className="page narrow">
        <div className="title-row">
          <BackBtn to="/play/squads" />
        </div>
        <ErrorBox error={/NoSuchSquad/.test(sq.error) ? `There is no squad #${id}.` : sq.error} onRetry={sq.reload} />
      </div>
    );
  if (!sq.data) return <Loading label="Loading squad" />;
  return <SquadView s={sq.data} invite={invite ?? inviteFor(sq.data.id)} reload={sq.reload} />;
}

function SquadView({ s, invite, reload }: { s: Squad; invite: string | null; reload: () => void }) {
  const w = useWallet();
  const now = useNow();
  const member = s.members.find((x) => x.address === w.address);
  const rec = usePoll(() => (s.vault ? agon.squads.record(BigInt(s.id)) : Promise.resolve(null)), [s.id, s.vault, w.activity.length], 15_000);
  const fights = usePoll(async () => (s.vault ? (await allClashes()).filter((c) => c.creator === s.vault || c.joiner === s.vault) : []), [s.vault, w.activity.length], 30_000);
  const st = rec.data?.stats;
  const open = 3 - s.members.length;
  return (
    <div className="page">
      <div className="title-row">
        <span className="row" style={{ gap: 6 }}>
          <BackBtn to="/play/squads" />
          <span className="t-h2">Squad #{s.id}</span>
        </span>
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      <section className="scene-head squad-head">
        <img src={ART.vault} alt="" width={1536} height={1024} />
        <div className="sh-body">
          <h1>{s.name}</h1>
          {s.vault ? (
            <>
              <div className="squad-money">{rec.data ? <Money stroops={rec.data.balance} size={48} /> : rec.error ? <span className="t-small">Vault balance unavailable</span> : <span className="skel" style={{ display: "inline-block", width: 180, height: 48 }} />}</div>
              <p className="lead-text">
                in the vault. Any two of its three keys move it.
                {st && st.fights > 0 ? ` ${st.wins} won, ${st.losses} lost${st.draws ? `, ${st.draws} drawn` : ""}.` : ""}
              </p>
              {member ? <Fund s={s} /> : (
                <Link className="btn lg" style={{ marginTop: 18 }} to={`/play/clash?against=${s.vault}`}>
                  Call this squad out
                </Link>
              )}
            </>
          ) : (
            <>
              <p className="lead-text">
                {open === 1 ? "One seat is" : `${open} seats are`} still empty. The contract deploys the vault the moment the third member joins.
              </p>
              <Fill s={s} member={!!member} invite={invite} reload={reload} />
            </>
          )}
        </div>
      </section>

      <div className="members">
        {[0, 1, 2].map((i) => {
          const x = s.members[i];
          return x ? (
            <m.div key={x.address} {...reveal(i)} className={`member ${x.address === w.address ? "you" : ""}`}>
              <Avatar address={x.address} size={72} ring={x.address === w.address ? "you" : undefined} />
              <b className="lines-1">{x.name || "Fighter"}</b>
              <span className="row wrap" style={{ gap: 6, justifyContent: "center" }}>
                {x.address === w.address && <span className="chip-tag you">you</span>}
                {x.address === s.founder && <span className="chip-tag">founder</span>}
                <KindTag a={x.address} />
              </span>
              <span className="t-small">{x.credentialId ? "Signs with a passkey" : scriptedKind(x.address) === "house" ? "Signs from Agon's server" : "Signs with a plain key"}</span>
            </m.div>
          ) : (
            <div key={i} className="member empty">
              <span className="seat" />
              <b>Empty seat</b>
              <span className="t-small">Needs an invite</span>
            </div>
          );
        })}
      </div>

      <div className="cols areas fight-cols">
        <div className="a-act side">
          {s.vault && member ? <SquadClash s={s} /> : null}
          <details className="panel" open={!member || !s.vault}>
            <summary>Vault and contract</summary>
            <dl className="kv" style={{ marginTop: 10 }}>
              <dt>Squads contract</dt>
              <dd>
                <ContractLink id={DEPLOYMENT.squads!} />
              </dd>
              {s.vault && (
                <>
                  <dt>Vault</dt>
                  <dd>
                    <ContractLink id={s.vault} />
                  </dd>
                </>
              )}
              {s.deployTx && (
                <>
                  <dt>Vault deployed</dt>
                  <dd>
                    <TxLink hash={s.deployTx} />
                  </dd>
                </>
              )}
              <dt>Started</dt>
              <dd>{new Date(s.createdAt).toISOString().slice(0, 10)}</dd>
            </dl>
          </details>
        </div>
        <div className="a-top stack" style={{ gap: 14 }}>
          {!s.vault && (
            <section className="panel">
              <h2>What the vault can do</h2>
              <ul className="perm" style={{ marginTop: 10 }}>
                {["Hold XLM the three of you share", "Open and join clashes as one fighter", "Earn season points under its own name"].map((t) => (
                  <li key={t}>
                    <span className="up" aria-hidden="true">✓</span> {t}
                  </li>
                ))}
                <li>
                  <span className="down" aria-hidden="true">✕</span> Move anything on one signature
                </li>
              </ul>
            </section>
          )}
          {s.vault && <Proposals s={s} onSent={() => { fights.reload(); rec.reload(); }} />}
          {s.vault && (
            <section>
              <SectionHead title="Fights" />
              {fights.error ? (
                <ErrorBox error={fights.error} onRetry={fights.reload} />
              ) : !fights.data ? (
                <SkeletonRows n={2} />
              ) : fights.data.length ? (
                fights.data.slice(0, 12).map((c, i) => <VersusRow key={String(c.id)} c={c} now={now} i={i} />)
              ) : (
                <div className="card flat">
                  <Pending art={ART.search} title="This vault hasn't fought yet" body={member ? "Propose the first clash. Two of you sign it and the vault is in." : "Call the squad out and give it a reason."} />
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function Fund({ s }: { s: Squad }) {
  const w = useWallet();
  const [amt, setAmt] = useState("5");
  return (
    <div className="row" style={{ gap: 8, marginTop: 18, maxWidth: 360 }}>
      <input className="input" style={{ maxWidth: 110, height: 56 }} inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="XLM to send to the vault" />
      <button className="btn lg grow" disabled={!!w.busy} onClick={() => w.transfer(s.vault, Number(amt), `Sent ${amt} XLM to squad ${s.name}'s vault`).catch(w.report)}>
        Fund vault
      </button>
    </div>
  );
}

/** A squad that is still forming: share the link, take a seat, or give the empty ones to the house. */
function Fill({ s, member, invite, reload }: { s: Squad; member: boolean; invite: string | null; reload: () => void }) {
  const w = useWallet();
  const { house } = useHouse();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      reload();
    } catch (e) {
      w.report(e);
    } finally {
      setBusy(false);
    }
  };
  const open = 3 - s.members.length;
  if (!member)
    return (
      <AccountGate why="Join with your passkey account.">
        <section className="fill">
          <h2>{invite ? `${nameOfFounder(s)} saved you a seat` : "You need this squad's link"}</h2>
          <p className="sub">
            {invite ? "Your passkey becomes one of the three keys. When the third seat fills, the contract deploys the shared vault in the same transaction." : "Seats open only with the invite link from a member. Ask them to send it again."}
          </p>
          {invite && (
            <>
              <button className="btn opp lg block" style={{ marginTop: 14 }} disabled={busy || !!w.busy} onClick={() => act(async () => joinSquad(s.id, await myMember(w.kit, w.address!, w.name || "Fighter"), invite, w.send))}>
                {busy ? <span className="spinner" /> : null} Join this squad
              </button>
              <SignNote />
            </>
          )}
        </section>
      </AccountGate>
    );
  return (
    <section className="fill">
      <h2>Fill {open === 1 ? "the last seat" : "the other two seats"}</h2>
      {invite ? (
        <>
          <p className="sub">Whoever opens this link can take a seat, so send it only to people you'd share a vault with.</p>
          <button className="btn lg block" style={{ marginTop: 14 }} onClick={() => navigator.clipboard.writeText(inviteLink(s.id, invite)).then(() => setCopied(true), () => setCopied(false))}>
            {copied ? "Invite link copied" : "Copy the invite link"}
          </button>
          {house?.ready && (
            <>
              <button className="btn ghost block" style={{ marginTop: 8, height: 52 }} disabled={busy} onClick={() => act(() => fillWithHouse(s.id, invite, house.bots.filter((b) => b.name !== "Talos")))}>
                {busy ? <span className="spinner" /> : null} Seat house bots now
              </button>
              <p className="sub" style={{ marginTop: 10 }}>
                House bots co-sign whatever you sign, so you can try the vault alone. {open > 1 ? "With two of them in it, the server holds enough keys to move the vault: put in only what you'd play with." : ""}
              </p>
            </>
          )}
        </>
      ) : (
        <>
          <p className="sub">The invite link lives in the browser that started this squad.{w.address === s.founder ? " Not this one? Make a new link, and the old one stops working." : " Open it there to share it."}</p>
          {w.address === s.founder && (
            <button className="btn lg block" style={{ marginTop: 14 }} disabled={busy || !!w.busy} onClick={() => act(() => renewInvite(s.id, w.send))}>
              {busy ? <span className="spinner" /> : null} Make a new link
            </button>
          )}
        </>
      )}
    </section>
  );
}
const nameOfFounder = (s: Squad) => s.members.find((x) => x.address === s.founder)?.name || "A friend";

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
  // With a house seat the second signature takes seconds; two people need time to both open the page.
  const start = nextBoundary(s.members.some((x) => scriptedKind(x.address) === "house") ? 75 : 600, now);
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
      setOk(`"${pr.summary}" is up for a vote. Sign it in Squad votes.`);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <section className="panel">
      <h2>Fight as the squad</h2>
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
      <p className="note left">Proposing signs nothing. The stake leaves the vault only once two members have signed the same fight.</p>
      {ok && <div className="ok" style={{ marginTop: 10 }}>{ok}</div>}
      {err && (
        <div style={{ marginTop: 10 }}>
          <ErrorBox error={err} />
        </div>
      )}
    </section>
  );
}

function Proposals({ s, onSent }: { s: Squad; onSent: () => void }) {
  const w = useWallet();
  const list = usePoll(() => api.get<Proposal[]>(`/squads/${s.id}/proposals`), [s.id], 5_000);
  const names = useNames();
  const me = s.members.find((x) => x.address === w.address && x.credentialId);
  const who = (a: string) => (a === w.address ? "you" : s.members.find((x) => x.address === a)?.name || nameOf(names, a));
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const sign = async (pr: Proposal) => {
    setErr(null);
    setBusy(pr.id);
    try {
      const done = await cosign(s, pr, me!);
      if (done.status === "failed") setErr(done.error ?? "The relay rejected the transaction.");
      if (done.status === "submitted") onSent();
      list.reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="panel">
      <h2>Squad votes</h2>
      <p className="sub">Half-signed fights wait here, on Agon's server. The vault checks the signatures itself on chain.</p>
      {list.loading && !list.data ? (
        <div style={{ marginTop: 10 }}>
          <SkeletonRows n={2} />
        </div>
      ) : list.error ? (
        <div style={{ marginTop: 10 }}>
          <ErrorBox error={list.error} onRetry={list.reload} />
        </div>
      ) : list.data!.length === 0 ? (
        <Pending art={ART.scroll} title="No proposals yet" body="A member proposes a fight; two passkeys sign it." />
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
                Proposed by {who(pr.createdBy)}, signed by {pr.signers.length ? pr.signers.map(who).join(" and ") : "nobody yet"}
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
