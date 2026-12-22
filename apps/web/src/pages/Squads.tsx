/**
 * Squads: three members, one vault, two signatures to move it. The Squads contract keeps the members, the
 * invites, the vault and the record, so this whole page is read from testnet.
 */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DEPLOYMENT, stroopsToXlm, type SquadRecord } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { allSquads, myMember, startSquad, type Squad } from "../lib/squad";
import { usePoll } from "../lib/hooks";
import { agon } from "../lib/arena";
import { kindSuffix } from "../lib/demo";
import { AccountGate, ContractLink, ErrorBox, SignNote } from "../components/common";
import { ART, Avatar, BackBtn, BalancePill, Pending, SectionHead, SkeletonRows } from "../components/ui";
import { MLink, reveal } from "../components/motion";

export default function Squads() {
  const w = useWallet();
  const list = usePoll(allSquads, [w.activity.length], 20_000);
  const all = list.data ?? [];
  const records = usePoll(
    async () => new Map(await Promise.all(all.filter((s) => s.vault).map(async (s) => [s.id, await agon.squads.record(BigInt(s.id))] as const))),
    [all.map((s) => s.vault).join(",")],
    30_000,
  );
  const rec = (s: Squad) => records.data?.get(s.id);
  const mine = all.filter((s) => s.members.some((x) => x.address === w.address));
  const ranked = all
    .filter((s) => s.vault)
    .sort((a, b) => (rec(b)?.stats.wins ?? 0) - (rec(a)?.stats.wins ?? 0) || Number((rec(b)?.balance ?? 0n) - (rec(a)?.balance ?? 0n)));
  const forming = all.filter((s) => !s.vault);
  const scroll = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  return (
    <div className="page">
      <div className="title-row">
        <BackBtn to="/play" />
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      <section className="scene-head">
        <img src={ART.vault} alt="" width={1536} height={1024} />
        <div className="sh-body">
          <h1>{mine.length ? "Your squad fights as one" : "Three keys. Two open it."}</h1>
          <p className="lead-text">Three of you share a vault that needs two passkeys to move. It opens and joins clashes as one corner, so nobody can bet the pot alone.</p>
          <div className="row wrap" style={{ gap: 10, marginTop: 20 }}>
            {mine.length ? (
              <Link className="btn lg" to={`/squads/${mine[0].id}`}>
                Open {mine[0].name}
              </Link>
            ) : (
              <button className="btn lg" onClick={() => scroll("start")}>
                Start a squad
              </button>
            )}
            <button className="btn lg ghost" onClick={() => scroll("squads")}>
              Find a squad
            </button>
          </div>
        </div>
      </section>

      <div className="cols board-cols" id="squads" style={{ scrollMarginTop: 16 }}>
        <div>
          <SectionHead title="Squads by wins" note={all.length ? `${all.length} on chain` : undefined} />
          {list.error && !list.data ? (
            <ErrorBox error={list.error} onRetry={list.reload} />
          ) : !list.data ? (
            <SkeletonRows n={3} h={92} />
          ) : ranked.length === 0 ? (
            <div className="card flat">
              <Pending art={ART.cheer} title="No squad vaults yet" body="Start one, then send the link to two friends." />
            </div>
          ) : (
            <div className="squads">
              {ranked.map((s, i) => (
                <SquadCard key={s.id} s={s} r={rec(s)} i={i} you={mine.includes(s)} />
              ))}
            </div>
          )}
          {forming.length > 0 && (
            <>
              <SectionHead title="Still looking for members" />
              <div className="squads">
                {forming.map((s, i) => (
                  <SquadCard key={s.id} s={s} i={i} you={mine.includes(s)} />
                ))}
              </div>
            </>
          )}
        </div>
        <div className="side" id="start" style={{ scrollMarginTop: 16 }}>
          <AccountGate why="Squad members each need their own passkey account.">
            <CreateSquad />
          </AccountGate>
          <p className="note">
            Squads contract <ContractLink id={DEPLOYMENT.squads!} />
          </p>
        </div>
      </div>
    </div>
  );
}

function SquadCard({ s, r, i, you }: { s: Squad; r?: SquadRecord; i: number; you: boolean }) {
  const open = 3 - s.members.length;
  return (
    <MLink {...reveal(i)} to={`/squads/${s.id}`} className="squad-card">
      <span className="faces" aria-hidden="true">
        {s.members.map((x) => (
          <Avatar key={x.address} address={x.address} size={56} />
        ))}
        {Array.from({ length: open }, (_, k) => (
          <span key={k} className="seat" />
        ))}
      </span>
      <span className="grow">
        <span className="row" style={{ gap: 8 }}>
          <b className="lines-1">{s.name}</b>
          {you && <span className="chip-tag you">yours</span>}
        </span>
        <span className="t-small lines-1">{s.members.map((x) => x.name + kindSuffix(x.address)).join(", ")}</span>
      </span>
      <span className="sq-num">
        {s.vault ? (
          <>
            <b className="num">{r ? `${stroopsToXlm(r.balance, 1)} XLM` : "…"}</b>
            <span>{r ? (r.stats.fights ? `${r.stats.wins} won of ${r.stats.fights}` : "No fights yet") : ""}</span>
          </>
        ) : (
          <>
            <b>{open === 1 ? "1 seat" : `${open} seats`}</b>
            <span>open by invite</span>
          </>
        )}
      </span>
    </MLink>
  );
}

function CreateSquad() {
  const w = useWallet();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const create = async () => {
    const me = await myMember(w.kit, w.address!, w.name || "Fighter");
    nav(`/squads/${await startSquad(name.trim(), me, w.sendNew)}`);
  };
  return (
    <section className="panel">
      <h2>Start a squad</h2>
      <p className="sub">Your passkey is the first of the three keys. You get a link for the other two seats, or you can seat house bots and fight right away.</p>
      <div className="field-label">Squad name</div>
      <input className="input" maxLength={32} placeholder="Iron Lotus" value={name} onChange={(e) => setName(e.target.value)} aria-label="Squad name" />
      <button className="btn block lg" style={{ marginTop: 14 }} disabled={!name.trim() || !!w.busy} onClick={() => create().catch(w.report)}>
        {w.busy ? <span className="spinner" /> : null} Start squad
      </button>
      <SignNote />
    </section>
  );
}
