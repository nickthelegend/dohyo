/**
 * Squads: three members, one vault, two signatures to move it. Every squad hangs in the hall as a pennant with its
 * three faces and its vault. Members, invites, vaults and records are read from the Squads contract.
 */
import { pic } from "../art";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { stroopsToXlm, type SquadRecord } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { allSquads, myMember, startSquad, type Squad } from "../lib/squad";
import { usePoll } from "../lib/hooks";
import { agon } from "../lib/arena";
import { hasPerson, kindOfAll } from "../lib/demo";
import { api, type SquadWaiting } from "../lib/server";
import { ErrorBox } from "../components/common";
import { Avatar, SkeletonRows } from "../components/ui";
import { Bar } from "../components/shell";
import { useAct } from "../components/join";
import { MLink, reveal } from "../components/motion";

export default function Squads() {
  const w = useWallet();
  const [every, setEvery] = useState(false);
  const list = usePoll(allSquads, [w.activity.length], 20_000);
  const all = list.data ?? [];
  const records = usePoll(
    async () => new Map(await Promise.all(all.filter((s) => s.vault).map(async (s) => [s.id, await agon.squads.record(BigInt(s.id))] as const))),
    [all.map((s) => s.vault).join(",")],
    30_000,
  );
  const waiting = usePoll(() => api.waitingSquads(), [], 10_000);
  const rec = (s: Squad) => records.data?.get(s.id);
  const wants = (s: Squad) => !!waiting.data?.some((x) => x.id === s.id);
  const mine = all.filter((s) => s.members.some((x) => x.address === w.address));
  const people = (s: Squad) => hasPerson(s.members.map((x) => x.address));
  // Yours first, then people's before our own tests, those looking for a fight, the vaults by wins, and the ones still looking for members.
  const ranked = [...all].sort(
    (a, b) =>
      Number(mine.includes(b)) - Number(mine.includes(a)) ||
      Number(people(b)) - Number(people(a)) ||
      Number(wants(b)) - Number(wants(a)) ||
      Number(!!b.vault) - Number(!!a.vault) ||
      (rec(b)?.stats.wins ?? 0) - (rec(a)?.stats.wins ?? 0) ||
      Number((rec(b)?.balance ?? 0n) - (rec(a)?.balance ?? 0n)),
  );
  return (
    <div className="screen squads-page">
      <section className="vault-scene">
        <img {...pic("vault")} />
        <Bar title="Squads" />
        <div className="vault-in">
          <h2>Three keys. Two open it.</h2>
          {mine.length > 0 && (
            <Link className="btn lg" to={`/squads/${mine[0].id}`}>
              Open {mine[0].name}
            </Link>
          )}
          <CreateSquad second={mine.length > 0} />
        </div>
      </section>
      {list.error && !list.data ? (
        <div className="wrap">
          <ErrorBox error={list.error} onRetry={list.reload} />
        </div>
      ) : !list.data ? (
        <div className="wrap">
          <SkeletonRows n={2} h={120} />
        </div>
      ) : (
        <>
          <div className="pennants">
            {(every ? ranked : ranked.slice(0, 6)).map((s, i) => (
              <Pennant key={s.id} s={s} r={rec(s)} i={i} you={mine.includes(s)} wants={waiting.data?.find((x) => x.id === s.id)} />
            ))}
          </div>
          {ranked.length > 6 && (
            <div className="wrap rows-foot">
              <button className="more" aria-expanded={every} onClick={() => setEvery((x) => !x)}>
                {every ? "Fewer" : "All"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Pennant({ s, r, i, you, wants }: { s: Squad; r?: SquadRecord; i: number; you: boolean; wants?: SquadWaiting }) {
  const open = 3 - s.members.length;
  const kind = kindOfAll(s.members.map((x) => x.address));
  return (
    <MLink {...reveal(i)} to={`/squads/${s.id}`} className={`pennant ${you ? "you" : ""}`} aria-label={`${s.name}: ${s.members.map((x) => x.name).join(", ")}`}>
      <span className="faces" aria-hidden="true">
        {s.members.map((x) => (
          <Avatar key={x.address} address={x.address} size={52} />
        ))}
        {Array.from({ length: open }, (_, k) => (
          <span key={k} className="seat" />
        ))}
      </span>
      <b className="lines-2">{s.name}</b>
      {s.vault ? r ? <span className="num pn-sum">{stroopsToXlm(r.balance, 1)} XLM in the vault</span> : <span className="pn-sum skel" /> : <span className="pn-sum">{open === 1 ? "1 seat open" : `${open} seats open`}</span>}
      {!!r?.stats.wins && <span className="num gold">{r.stats.wins} won</span>}
      {wants ? <span className="chip-tag gold">Wants a fight, {wants.stake} XLM each</span> : you ? <span className="chip-tag you">Yours</span> : kind && <span className="chip-tag">{kind}</span>}
    </MLink>
  );
}

function CreateSquad({ second }: { second: boolean }) {
  const w = useWallet();
  const act = useAct();
  const nav = useNavigate();
  const { hash } = useLocation();
  const [name, setName] = useState("");
  useEffect(() => {
    if (hash === "#start") document.getElementById("start")?.focus();
  }, [hash]);
  const create = act(async (who) => {
    const me = await myMember(w.kit, who);
    nav(`/squads/${await startSquad(name.trim(), me, w.sendNew)}`);
  });
  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) create();
      }}
    >
      <input className="input" id="start" maxLength={32} placeholder="Iron Lotus" value={name} onChange={(e) => setName(e.target.value)} aria-label="Squad name" />
      <button className={`btn ${second ? "ghost" : ""} lg`} disabled={!name.trim() || !!w.busy}>
        {w.busy ? <span className="spinner" /> : null} Start squad
      </button>
    </form>
  );
}
