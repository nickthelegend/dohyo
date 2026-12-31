/**
 * Squads: three members, one vault, two signatures to move it. Every squad hangs in the hall as a pennant with its
 * three faces and its vault. Members, invites, vaults and records are read from the Squads contract.
 */
import { pic } from "../art";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { statusOf, stroopsToXlm, type Clash, type SquadRecord } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { allSquads, myMember, startSquad, type Squad } from "../lib/squad";
import { usePoll } from "../lib/hooks";
import { agon, useClashes } from "../lib/arena";
import { social } from "../lib/social-client";
import { hasPerson, kindOfAll } from "../lib/demo";
import { wantKind } from "../lib/register";
import { api, type SquadWaiting } from "../lib/server";
import { ErrorBox, KindTag, bare, nameOf, useNames } from "../components/common";
import { Avatar, SkeletonRows } from "../components/ui";
import { Bar } from "../components/shell";
import { useAct } from "../components/join";
import { MLink, reveal } from "../components/motion";

export default function Squads() {
  const w = useWallet();
  // Looks again once the register of house bots has answered.
  useNames();
  const [every, setEvery] = useState(false);
  const list = usePoll(allSquads, [w.activity.length], 20_000);
  const all = list.data ?? [];
  // Who here is a bot is the first thing asked: until it is known a bot's face passes for a person's.
  useEffect(() => list.data?.forEach((s) => s.members.forEach((x) => wantKind(x.address))), [list.data]);
  const vaults = all.flatMap((s) => s.vault || []);
  const records = usePoll(() => agon.squads.records(vaults), [vaults.join()], 30_000);
  // The level counts wars won, which our server adds up from the contracts. Without it a pennant just has no level.
  const levels = usePoll(async () => new Map((await social.discover()).map((s) => [s.id, s.level])), [], 60_000);
  const fights = useClashes(w.activity.length, 30_000);
  const waiting = usePoll(() => api.waitingSquads(), [], 10_000);
  const rec = (s: Squad) => records.data?.get(s.vault);
  const wants = (s: Squad) => !!waiting.data?.some((x) => x.id === s.id);
  const mine = all.filter((s) => s.members.some((x) => x.address === w.address));
  const people = (s: Squad) => hasPerson(s.members.filter((x) => x.address !== s.secondKey).map((x) => x.address));
  // Yours first, then people's before our own tests, those looking for a fight, the vaults by level and wins, and the ones still looking for members.
  const ranked = [...all].sort(
    (a, b) =>
      Number(mine.includes(b)) - Number(mine.includes(a)) ||
      Number(people(b)) - Number(people(a)) ||
      Number(wants(b)) - Number(wants(a)) ||
      Number(!!b.vault) - Number(!!a.vault) ||
      (levels.data?.get(b.id) ?? 0) - (levels.data?.get(a.id) ?? 0) ||
      (rec(b)?.stats.wins ?? 0) - (rec(a)?.stats.wins ?? 0) ||
      Number((rec(b)?.balance ?? 0n) - (rec(a)?.balance ?? 0n)),
  );
  // Our test runs made many squads of one name. At first sight each name of theirs hangs here once.
  const names = new Set<string>();
  const first = ranked.filter((s) => people(s) || mine.includes(s) || (!names.has(s.name) && names.add(s.name))).slice(0, 6);
  const shown = every ? ranked : first;
  return (
    <div className="screen squads-page">
      <section className="vault-scene">
        <img {...pic("vault")} />
        <Bar title="Squads" />
        <div className="vault-in">
          <h2>
            Three keys.
            <br />
            One pot.
          </h2>
          {mine.length > 0 && (
            <Link className="btn lg" to={`/squads/${mine[0].id}`}>
              <span className="lines-1">Open {mine[0].name}</span>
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
            {shown.map((s, i) => (
              <Pennant
                key={s.id}
                s={s}
                r={rec(s)}
                level={levels.data?.get(s.id)}
                last={lastOf(s, fights.data, all)}
                i={i}
                you={mine.includes(s)}
                wants={waiting.data?.find((x) => x.id === s.id)}
              />
            ))}
          </div>
          {ranked.length > first.length && (
            <div className="wrap rows-foot">
              <button className="btn ghost" aria-expanded={every} onClick={() => setEvery((x) => !x)}>
                {every ? "Fewer" : "All squads"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface Last {
  won: boolean | null;
  against: string;
  /** The name of the squad, if it was one. */
  squad?: string;
}
/** The newest fight a vault has finished, if it is among the newest fights at all. */
function lastOf(s: Squad, fights: Clash[] | null | undefined, all: Squad[]): Last | undefined {
  const c = s.vault ? fights?.find((x) => x.joiner && (x.creator === s.vault || x.joiner === s.vault) && ["Settled", "Refunded"].includes(statusOf(x.status))) : undefined;
  if (!c) return undefined;
  const against = c.creator === s.vault ? c.joiner! : c.creator;
  return { won: c.winner ? c.winner === s.vault : null, against, squad: all.find((x) => x.vault === against)?.name };
}

function Pennant({ s, r, level, last, i, you, wants }: { s: Squad; r?: SquadRecord; level?: number; last?: Last; i: number; you: boolean; wants?: SquadWaiting }) {
  const names = useNames();
  const open = 3 - s.members.length;
  const kind = kindOfAll(s.members.filter((x) => x.address !== s.secondKey).map((x) => x.address));
  return (
    <MLink {...reveal(i)} to={`/squads/${s.id}`} className={`pennant ${you ? "you" : ""}`} aria-label={`${s.name}: ${s.members.map((x) => x.name).join(", ")}`}>
      <span className="faces" aria-hidden="true">
        {s.members.map((x) => (
          <Avatar key={x.address} address={x.address === s.secondKey ? s.founder : x.address} size={52} />
        ))}
        {Array.from({ length: open }, (_, k) => (
          <span key={k} className="seat" />
        ))}
      </span>
      <b className="lines-2">{s.name}</b>
      {s.secondKey && <span className="pn-sum">Second key</span>}
      {level !== undefined && <span className="num pn-level">Level {level}</span>}
      {!s.vault ? (
        <span className="pn-sum">{open === 1 ? "1 seat open" : `${open} seats open`}</span>
      ) : r ? (
        <>
          <span className="num pn-vault">
            {stroopsToXlm(r.balance, r.balance % 10_000_000n ? 1 : 0)} XLM
          </span>
          <span className="pn-sum lines-2">
            {last
              ? `${last.won === null ? "Drew with" : last.won ? "Beat" : "Lost to"} ${last.squad ?? bare(nameOf(names, last.against))}`
              : r.stats.fights
                ? `${r.stats.wins} won${r.stats.losses ? `, ${r.stats.losses} lost` : ""}`
                : "No wins yet"}
            {last && <KindTag a={last.against} />}
          </span>
        </>
      ) : (
        <span className="pn-sum skel" />
      )}
      {wants ? <span className="chip-tag gold">Wants a fight, {wants.stake} XLM each</span> : you ? <span className="chip-tag you">Yours</span> : null}
      {kind && <span className="chip-tag">{kind}</span>}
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
        else document.getElementById("start")?.focus();
      }}
    >
      <input className="input" id="start" maxLength={32} placeholder="Name your squad" value={name} onChange={(e) => setName(e.target.value)} aria-label="Squad name" />
      <button className={`btn ${second ? "ghost" : ""} lg`} disabled={!!w.busy}>
        {w.busy ? <span className="spinner" /> : null} Start squad
      </button>
    </form>
  );
}
