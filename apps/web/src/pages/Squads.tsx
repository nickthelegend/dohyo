/**
 * Squads: Clashy's Squads tab and squad discover (app/src/app/(tabs)/clans.tsx, squads/discover.tsx): the
 * crest, the "join your first squad" card, the top-squads podium and the list. The registry of forming
 * squads is off-chain (Agon server); each deployed vault and its balance are on chain.
 */
import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { stroopsToXlm, xlmBalance } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { myMember, type Squad } from "../lib/squad";
import { usePoll } from "../lib/hooks";
import { AccountGate, ErrorBox } from "../components/common";
import { ART, Avatar, BackBtn, BalancePill, Pending, SkeletonRows } from "../components/ui";
import { MLink, reveal } from "../components/motion";

export default function Squads() {
  const w = useWallet();
  const list = usePoll(() => api.get<Squad[]>("/squads"), [w.activity.length], 20_000);
  const vaults = usePoll(
    async () => {
      const ss = (list.data ?? []).filter((s) => s.vault);
      const bals = await Promise.all(ss.map(async (s) => [s.id, await xlmBalance(s.vault)] as const));
      return new Map(bals);
    },
    [list.data?.map((s) => s.vault).join(",")],
    30_000,
  );
  const formRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const all = (list.data ?? []).slice().reverse();
  const mine = all.filter((s) => s.members.some((m) => m.address === w.address));
  const ranked = all.filter((s) => s.vault).sort((a, b) => Number((vaults.data?.get(b.id) ?? 0n) - (vaults.data?.get(a.id) ?? 0n)));
  const top = ranked.slice(0, 3);
  const go = (r: React.RefObject<HTMLDivElement | null>) => r.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  return (
    <div className="page narrow">
      <div className="title-row">
        <BackBtn to="/play" />
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      <div style={{ display: "grid", placeItems: "center" }}>
        <img className="float" src={ART.crest} alt="" width={150} height={150} />
      </div>
      <section className="card pad" style={{ marginTop: 10, borderRadius: 24 }}>
        <h1 className="t-title" style={{ fontSize: 26 }}>{mine.length ? "Your squads" : "Join your first squad"}</h1>
        <p className="t-small" style={{ marginTop: 6 }}>
          Three players, one smart-account vault that needs two of your three passkeys to move. The squad opens and joins clashes as one corner.
        </p>
        <button className="btn block" style={{ marginTop: 14, height: 52 }} onClick={() => go(listRef)}>
          Find a squad
        </button>
        <button className="btn ghost block" style={{ marginTop: 8, height: 52 }} onClick={() => go(formRef)}>
          Start a squad
        </button>
      </section>

      {mine.length > 0 && (
        <>
          <div className="t-caps dim" style={{ margin: "22px 4px 8px", fontSize: 11.5 }}>Yours</div>
          <div className="list">
            {mine.map((s) => (
              <SquadRow key={s.id} s={s} bal={vaults.data?.get(s.id)} />
            ))}
          </div>
        </>
      )}

      <div ref={listRef} style={{ scrollMarginTop: 16 }} />
      <h2 className="t-h2" style={{ marginTop: 26 }}>Top squads</h2>
      <p className="t-small">By vault balance, read live from each vault on testnet.</p>
      {list.loading && !list.data ? (
        <SkeletonRows n={1} h={160} />
      ) : list.error ? (
        <div style={{ marginTop: 10 }}>
          <ErrorBox error={list.error} onRetry={list.reload} />
        </div>
      ) : top.length === 0 ? (
        <div className="card flat" style={{ marginTop: 10 }}>
          <Pending art={ART.cheer} title="No squad vaults yet" body="Form one: you plus two friends, each with their own passkey account." />
        </div>
      ) : (
        <div className="card" style={{ marginTop: 12, paddingBottom: 0, overflow: "hidden" }}>
          <div className="podium">
            {[1, 0, 2].map((i) => {
              const s = top[i];
              const p = `p${i + 1}`;
              if (!s)
                return (
                  <div key={i} className={`pod ${p} empty`}>
                    <span className="av" style={{ width: 44, height: 44, border: "2px dashed var(--s4)", background: "transparent" }} />
                    <div className="who dim">Your squad?</div>
                    <div className="pts">spot open</div>
                    <div className="step">{i + 1}</div>
                  </div>
                );
              return (
                <Link key={s.id} to={`/squads/${s.id}`} className={`pod ${p}`}>
                  {i === 0 && <img className="crown" src={ART.royale} alt="" />}
                  <img src={ART.squads} alt="" width={i === 0 ? 64 : 50} height={i === 0 ? 64 : 50} style={{ objectFit: "contain" }} />
                  <div className="who lines-1">{s.name}</div>
                  <div className="pts">{vaults.data?.get(s.id) === undefined ? "…" : `${stroopsToXlm(vaults.data.get(s.id)!, 1)} XLM`}</div>
                  <div className="step">{i + 1}</div>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <div className="t-caps dim" style={{ margin: "22px 4px 4px", fontSize: 11.5 }}>All squads</div>
      {list.data && all.length > 0 ? (
        <div className="list">
          {all.map((s, i) => (
            <SquadRow key={s.id} s={s} bal={vaults.data?.get(s.id)} i={i} />
          ))}
        </div>
      ) : list.data ? (
        <p className="t-small">No squads yet.</p>
      ) : null}

      <div ref={formRef} style={{ marginTop: 26, scrollMarginTop: 16 }}>
        <AccountGate why="Squad members each need their own passkey account.">
          <CreateSquad />
        </AccountGate>
      </div>
    </div>
  );
}

function SquadRow({ s, bal, i = 0 }: { s: Squad; bal?: bigint; i?: number }) {
  return (
    <MLink {...reveal(i)} to={`/squads/${s.id}`} className="lrow">
      <span style={{ display: "flex" }} aria-hidden="true">
        {s.members.map((m, i) => (
          <span key={m.address} style={{ marginLeft: i ? -12 : 0 }}>
            <Avatar address={m.address} size={36} />
          </span>
        ))}
      </span>
      <span className="grow">
        <span className="t-label lines-1" style={{ display: "block" }}>{s.name}</span>
        <span className="t-small">
          {s.members.length} member{s.members.length === 1 ? "" : "s"} · {s.vault ? `vault ${bal === undefined ? "…" : `${stroopsToXlm(bal)} XLM`}` : `forming ${s.members.length}/3`}
        </span>
      </span>
      {s.vault ? <span className="chip-tag up">2 of 3</span> : <span className="chip-tag">forming</span>}
      <span className="chev" style={{ color: "var(--muted)" }}>›</span>
    </MLink>
  );
}

function CreateSquad() {
  const w = useWallet();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const create = async () => {
    setErr(null);
    try {
      const me = await myMember(w.kit, w.address!, w.name);
      const s = await api.post<Squad>("/squads", { name: name.trim(), member: me });
      nav(`/squads/${s.id}`);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <section className="card pad">
      <h2 className="t-h2">Start a squad</h2>
      <div className="field-label">Squad name</div>
      <input className="input" maxLength={32} placeholder="e.g. Iron Lotus" value={name} onChange={(e) => setName(e.target.value)} aria-label="Squad name" />
      <p className="note left">Your passkey becomes the first of three vault signers. Share the squad link; when two friends join, anyone deploys the vault (an OpenZeppelin smart account with the threshold policy set to 2).</p>
      <button className="btn block" style={{ marginTop: 12 }} disabled={!name.trim()} onClick={() => void create()}>
        Start squad
      </button>
      {err && (
        <div style={{ marginTop: 10 }}>
          <ErrorBox error={err} />
        </div>
      )}
    </section>
  );
}
