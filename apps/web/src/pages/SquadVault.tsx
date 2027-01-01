import { actions } from "../lib/action";
/**
 * One squad: the amount the three of them share in the middle, the three keys around it, and the vote that moves it.
 * Members, record and vault are read from the Squads contract; the vault is an OpenZeppelin smart account. Only the
 * inbox that passes a half-signed fight between members is off chain, and the vault checks every signature itself.
 */
import { ART, pairOf } from "../art";
import { usePicture } from "../lib/names";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { botLeft, hasQuick, DEPLOYMENT, JOIN_LEAD, PRODUCT, RESOLUTION, market, nextBoundary, xlmToStroops, type Clash } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { SQUAD_STAKES, api, type SquadMatch, type SquadWaiting } from "../lib/server";
import { MISSING_SECOND, storedSecond } from "../lib/second-key";
import { voteWords, timely, canFightAs, canPlayAlone, cosign, cosignSecond, needsSecond, playAlone, fillWithHouse, houseSeats, payOut, inviteFor, inviteLink, joinSquad, loadSquad, myMember, propose, renewInvite, type Proposal, type Squad, type SquadMember } from "../lib/squad";
import { useTalk } from "../lib/social";
import { notToday } from "../lib/offer";
import { useOffer } from "../lib/prices";
import { setSquadMatch, squadMatch } from "../lib/social-client";
import { clock, usePoll, useNow } from "../lib/hooks";
import { ContractLink, ErrorBox, KindTag, TxLink, useHouse, useNames, nameOf } from "../components/common";
import { Loading } from "../components/Loading";
import { Empty, Money, Seg } from "../components/ui";
import { FightList } from "../components/clash-bits";
import { Bar } from "../components/shell";
import { Sheet } from "../components/sheet";
import { CallPick } from "../components/Desk";
import { useAct } from "../components/join";
import { CallOutButton } from "../components/war";
import { agon, pastFights } from "../lib/arena";
import { scriptedKind } from "../lib/demo";
import { m, reveal } from "../components/motion";

/** `back`: where the arrow leads, or nothing when the squad's own list stands beside it. */
export interface Visit {
  /** The squad's crest. */
  crest: ReactNode;
  level?: number;
  /** What somebody who isn't in it can do here. */
  acts: ReactNode;
  /** Where the people have no column beside the page. */
  onPeople?: () => void;
}
/** `visit` is there for somebody who isn't in the squad: they get the whole page, without its channels. */
export default function SquadVault({ back, visit, top }: { back?: string; visit?: Visit; /** What else stands in the top row. */ top?: ReactNode }) {
  const { id = "" } = useParams();
  const w = useWallet();
  const [invite] = useState(() => inviteFor(id));
  const sq = usePoll(() => loadSquad(id), [id, w.activity.length], 8_000);
  if (sq.error && !sq.data)
    return (
      <div className="screen">
        <Bar back={back} />
        <div className="wrap">
          <ErrorBox error={/NoSuchSquad/.test(sq.error) ? `There is no squad #${id}.` : sq.error} onRetry={sq.reload} />
        </div>
      </div>
    );
  if (!sq.data) return <Loading label="Loading squad" />;
  return <SquadView s={sq.data} invite={invite ?? inviteFor(sq.data.id)} reload={sq.reload} back={back} visit={visit} top={top} />;
}

/** One of the three, as the wrestler they are everywhere else. */
function Man({ who, up }: { who: string; up: boolean }) {
  const picture = usePicture(who);
  const man = pairOf(who, null, { a: picture }).a;
  return <img className="key-man" src={(up && man.win) || man.ready} alt="" />;
}

function SquadView({ s, invite, reload, back, visit, top }: { s: Squad; invite: string | null; reload: () => void; back?: string; visit?: Visit; top?: ReactNode }) {
  const w = useWallet();
  const now = useNow();
  const { hash } = useLocation();
  const [sheet, setSheet] = useState<"fight" | "vault" | null>(null);
  const member = s.members.find((x) => x.address === w.address);
  const solo = member?.address === s.founder ? s.secondKey : undefined;
  const here = !!solo && !!storedSecond(s.id, solo);
  const old = houseSeats(s) >= 2;
  const fightsAllowed = canFightAs(s);
  const passkeySeat = s.members.some((m) => m.credentialId);
  const rec = usePoll(() => (s.vault ? agon.squads.record(BigInt(s.id)) : Promise.resolve(null)), [s.id, s.vault, w.activity.length], 15_000);
  const fights = usePoll(async () => (s.vault ? pastFights(s.vault) : []), [s.vault, w.activity.length], 30_000);
  const votes = usePoll(() => (s.vault ? api.get<Proposal[]>(`/squads/${s.id}/proposals`) : Promise.resolve([])), [s.id, s.vault], 5_000);
  const match = usePoll(() => (fightsAllowed ? squadMatch(s.id) : Promise.resolve<SquadMatch>({})), [s.id, fightsAllowed, member?.address, votes.data?.[0]?.status], 5_000);
  const others = usePoll(async () => (fightsAllowed && member ? (await api.waitingSquads()).filter((x) => x.id !== s.id) : []), [s.id, fightsAllowed, member?.address], 8_000);
  const list = votes.data?.map((v) => timely(v, now));
  const current = list?.find((v) => v.status === "collecting") ?? list?.[0];
  const st = rec.data?.stats;
  // A war has a squad's vault in both corners.
  const names = useNames();
  const war = (c: Clash) => [c.creator, c.joiner].every((a) => !!a && / \(squad\)$/.test(names[a] ?? ""));
  // "Fight" beside the channels leads straight to the form.
  const nav = useNavigate();
  useEffect(() => {
    // On a fresh page your account comes back a moment later. Until then nobody knows whether you hold a key.
    if (hash !== "#fight" || w.restoring) return;
    if (fightsAllowed && member) setSheet("fight");
    nav({ hash: "" }, { replace: true });
  }, [hash, fightsAllowed, member, nav, w.restoring]);
  return (
    <div className="screen squad">
      <Bar back={back} title={visit ? "Squad" : back ? s.name : "Vault"}>
        {top}
      </Bar>
      <section className="keys" aria-label={s.name}>
        <img className="hall-bg" src={ART.arena} alt="" />
        <div className="keys-name">
          {visit && (
            <h2>
              {visit.crest} <span className="lines-2">{s.name}</span>
            </h2>
          )}
          {s.vault && (
            <p className="keys-k num">
              {visit?.level !== undefined && <b>Level {visit.level}</b>}
              {st && st.fights > 0 ? `${st.wins} won, ${st.losses} lost` : fights.data?.length ? `${fights.data.length} ${fights.data.length === 1 ? "fight" : "fights"}` : null}
            </p>
          )}
        </div>
        <div className="keys-row">
          {[0, 1, 2].map((i) => {
            const x = s.members[i];
            if (x && x.address === s.secondKey) return (
              <m.div key={x.address} {...reveal(i)} className="key second">
                <span className="key-tag"><b>{solo ? "Your second key" : "Second key"}</b></span>
                <Man who={s.founder} up={false} />
              </m.div>
            );
            const signed = !!x && current?.status === "collecting" && current.signers.includes(x.address);
            return x ? (
              <m.div key={x.address} {...reveal(i)} className={`key ${x.address === w.address ? "you" : ""} ${signed ? "signed" : ""}`}>
                <Link to={x.address === w.address ? "/me" : `/u/${x.address}`}>
                  <span className="key-tag">
                    <b className="lines-1">{x.address === w.address ? "You" : x.name || "Fighter"}</b>
                    {signed && <span className="chip-tag gold">Signed</span>} <KindTag a={x.address} />
                  </span>
                  <Man who={x.address} up={i === 1} />
                </Link>
              </m.div>
            ) : (
              <div key={i} className="key empty">
                <span className="key-tag">
                  <b>Open seat</b>
                </span>
                <span className="seat">?</span>
              </div>
            );
          })}
        </div>
        {s.vault && (
          <div className="keys-pot">
            <img src={ART.escrow} alt="" />
            <span className="squad-money">{rec.data ? <Money stroops={rec.data.balance} size={34} /> : rec.error ? <span>Vault unavailable</span> : <span className="skel" style={{ display: "inline-block", width: 120, height: 30 }} />}</span>
          </div>
        )}
      </section>
      {!s.vault && !w.restoring && (
        <div className="wrap">
          <Fill s={s} member={!!member} invite={invite} reload={reload} />
        </div>
      )}

      {solo && !here && <p className="wrap hint">{MISSING_SECOND}</p>}
      {s.registerUnavailable && <div className="wrap"><ErrorBox error="Can't check house seats yet." onRetry={reload} /></div>}
      {old && (
        <div className="wrap">
          <div className="fill">
            <b>Two of our bots: old squad.</b>
            <p>{!member ? "New squads get one at most." : passkeySeat ? "Withdraw to your seat wallet by passkey." : "No passkey seat. Withdrawals are unavailable."}</p>
            {member?.credentialId && <Payout s={s} me={member} balance={rec.data?.balance ?? 0n} reload={() => (rec.reload(), votes.reload())} />}
          </div>
        </div>
      )}

      {/* On this squad's turn the vote below says it all, and carries the button. */}
      {fightsAllowed && match.data && !(match.data.pair?.yourTurn && current?.status === "collecting") && <Match s={s} me={member?.address} state={match.data} now={now} reload={match.reload} />}
      {s.vault && <Vote s={s} list={list ?? []} error={votes.error} reload={votes.reload} onSent={() => (fights.reload(), rec.reload())} />}

      {/* Beside the squad's own list, that list has the button to fight. */}
      <section className="dock" aria-label="What you can do">
        {fightsAllowed && member ? (
          <>
            {back && (
              <button className="btn lg" onClick={() => setSheet("fight")}>
                Pick a fight
              </button>
            )}
            <Fund s={s} />
          </>
        ) : visit ? (
          visit.acts
        ) : fightsAllowed && back ? (
          <CallOutButton rival={s} className="btn lg" />
        ) : null}
        <span className="dock-end">
          {visit?.onPeople && (
            <button className="btn ghost" onClick={visit.onPeople}>
              Members
            </button>
          )}
          <button className="btn ghost" onClick={() => setSheet("vault")}>
            On chain
          </button>
        </span>
      </section>

      {here && member && fightsAllowed && list && !votes.error && !list.some((v) => v.status === "collecting") && (
        <div className="wrap">
          <div className="fill">
            <Payout quiet s={s} me={member} balance={rec.data?.balance ?? 0n} reload={() => (rec.reload(), votes.reload())} />
          </div>
        </div>
      )}
      <div className="wrap">
        {fights.error ? (
          <ErrorBox error={fights.error} onRetry={fights.reload} />
        ) : fights.data?.length ? (
          <>
            <FightList list={fights.data.filter(war)} now={now} title="Wars" max={3} wide />
            <FightList list={fights.data.filter((c) => !war(c))} now={now} title="Fights" max={6} wide />
          </>
        ) : (
          fights.data && s.vault && <Empty art={ART.emptyRing}>No fights yet</Empty>
        )}
      </div>

      <Sheet open={fightsAllowed && sheet === "fight"} onClose={() => setSheet(null)} title="Fight as the squad">
        <SquadClash s={s} others={others.data ?? []} held={rec.data?.balance ?? 0n} votes={votes.data ?? []} onDone={() => (match.reload(), votes.reload(), setSheet(null))} />
      </Sheet>
      <Sheet open={sheet === "vault"} onClose={() => setSheet(null)} title="On chain">
        <dl className="kv big">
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
          <dd>{new Date(s.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</dd>
        </dl>
        <h3>Keys</h3>
        <dl className="kv big">
          {s.members.map((x) => (
            <div key={x.address} style={{ display: "contents" }}>
              <dt>
                {x.name || "Fighter"}
                {x.address === s.founder ? ", founder" : ""} <KindTag a={x.address} />
              </dt>
              <dd>{x.credentialId ? "Passkey" : x.address === s.secondKey ? "Second key" : scriptedKind(x.address) === "house" ? `On ${PRODUCT}'s server` : "Plain key"}</dd>
            </div>
          ))}
        </dl>
        <h3>The vault</h3>
        <ul className="perm">
          {(old ? (passkeySeat ? ["Pays your seat wallet with your passkey"] : []) : ["Holds the squad’s test XLM", "Opens and joins fights", "Earns season points"]).map((t) => (
            <li key={t}>
              <span className="up" aria-hidden="true">✓</span> {t}
            </li>
          ))}
          <li>
            <span className="down" aria-hidden="true">✕</span> Never moves on one signature
          </li>
        </ul>
      </Sheet>
    </div>
  );
}

function Payout({ s, me, balance, reload, quiet }: { s: Squad; me: SquadMember; balance: bigint; reload: () => void; quiet?: boolean }) {
  const talk = useTalk();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const withdraw = async () => {
    setBusy(true);
    setError(null);
    try {
      const done = await talk(me.address, () => payOut(s, me, balance));
      if (done.status !== "submitted" && !needsSecond(s, done, me.address)) setError(done.error ?? "The payout hasn't been sent.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      reload();
    }
  };
  return (
    <>
      <button className={quiet ? "btn ghost" : "btn lg"} disabled={busy || balance <= 0n} onClick={() => void actions.run(withdraw)}>
        {busy && <span className="spinner" />} Withdraw all test XLM
      </button>
      {error && <ErrorBox error={error} />}
    </>
  );
}

function Fund({ s }: { s: Squad }) {
  const w = useWallet();
  const [amt, setAmt] = useState("5");
  return (
    <span className="fund">
      <input className="input" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="XLM to send to the vault" />
      <button className="btn ghost" disabled={!!w.busy} onClick={() => actions.run(() => w.transfer(s.vault, Number(amt), `Sent ${amt} XLM to squad ${s.name}'s vault`)).catch(w.report)}>
        {w.busy && <span className="spinner" />} Fund vault
      </button>
    </span>
  );
}

/** A squad that is still forming: share the link, take a seat, or invite one house bot. */
function Fill({ s, member, invite, reload }: { s: Squad; member: boolean; invite: string | null; reload: () => void }) {
  const w = useWallet();
  const ask = useAct();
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
  const spin = busy ? <span className="spinner" /> : null;
  const open = 3 - s.members.length;
  const seated = houseSeats(s) > 0;
  const alone = canPlayAlone(s, w.address);
  if (!member)
    return (
      <div className="fill">
        <h2>{invite ? `${nameOfFounder(s)} saved you a seat` : "You need the invite link"}</h2>
        {invite && (
          <button className="btn lg" disabled={busy || !!w.busy} onClick={ask((who) => act(async () => joinSquad(s.id, await myMember(w.kit, who), invite, w.send)))}>
            {spin} Join this squad
          </button>
        )}
        {!invite && (
          <Link className="btn lg" to="/play/squads">
            Start your own
          </Link>
        )}
      </div>
    );
  return (
    <div className="fill">
      <h2>{seated ? "Waiting for one friend" : open === 1 ? "One seat left" : "Two seats left"}</h2>
      {invite ? (
        <>
          <div className="pair">
            <button className="btn lg" onClick={() => navigator.clipboard.writeText(inviteLink(s.id, invite)).then(() => setCopied(true), () => setCopied(false))}>
              {copied ? "Invite link copied" : "Copy the invite link"}
            </button>
            {alone && (
              <button className="btn lg ghost" disabled={busy || !!w.busy} onClick={() => actions.run(() => act(() => playAlone(s, w.address!, invite)))}>
                {spin} Play alone
              </button>
            )}
            {house?.ready && !seated && !s.registerUnavailable && (
              <button className="btn lg ghost" disabled={busy} onClick={() => actions.run(() => act(() => fillWithHouse(s, invite, house.bots)))}>
                {spin} Seat one house bot
              </button>
            )}
          </div>
          <p>{alone ? "Your second key stays in this browser." : seated ? "Share the link." : "Anyone with the link can sit down."}</p>
        </>
      ) : w.address === s.founder ? (
        <>
          <button className="btn lg" disabled={busy || !!w.busy} onClick={() => actions.run(() => act(() => renewInvite(s.id, w.send)))}>
            {spin} Make a new link
          </button>
          <p>The old link stops working.</p>
        </>
      ) : (
        <p>{nameOfFounder(s)} has the invite link.</p>
      )}
      {seated && (
        <div className="pair">
          <Link className="btn ghost" to="/practice">Practice</Link>
          {hasQuick() && <Link className="btn ghost" to="/play/quick">Quick</Link>}
        </div>
      )}
    </div>
  );
}
const nameOfFounder = (s: Squad) => s.members.find((x) => x.address === s.founder)?.name || "A friend";

/** The squad's search for a rival, and the fight it leads to. The votes themselves are in the row below. */
function Match({ s, me, state, now, reload }: { s: Squad; me?: string; state: SquadMatch; now: number; reload: () => void }) {
  const w = useWallet();
  const talk = useTalk();
  const { waiting, pair } = state;
  if (!waiting && !pair) return null;
  const leave = () => talk(me!, () => setSquadMatch(s.id, null)).then(reload, w.report);
  return (
    <section className="votes a-top" aria-label="Squad against squad">
      <div className="vote">
        {waiting ? (
          <>
            <span className="grow">
              <b>Looking for a rival squad</b>
              <span className="num">
                {waiting.symbol} {waiting.up ? "up" : "down"}, {waiting.stake} XLM each
              </span>
            </span>
            {me && (
              <button className="btn ghost" onClick={() => void actions.run(leave)}>
                Stop looking
              </button>
            )}
          </>
        ) : (
          <>
            <span className="grow">
              <b>
                Against <Link to={`/squads/${pair!.rival.id}`}>{pair!.rival.name}</Link>
              </b>
              {!pair!.error && (
                <span>
                  {pair!.done ? "Both squads are in" : pair!.yourTurn ? "Two keys must sign" : `Waiting for ${pair!.rival.name} to sign`}, bell in <span className="num">{clock(pair!.startTs - now)}</span>
                </span>
              )}
              {pair!.error && <ErrorBox error={pair!.error} />}
            </span>
            {pair!.done && (
              <Link className="btn" to={`/clash/${pair!.clash}`}>
                Watch the fight
              </Link>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function SquadClash({ s, others, held, votes, onDone }: { s: Squad; others: SquadWaiting[]; /** What the vault holds. */ held: bigint; votes: Proposal[]; onDone: () => void }) {
  const w = useWallet();
  const talk = useTalk();
  const now = useNow();
  // Anyone takes a house bot too, so a squad on its own never waits. Another squad that is waiting comes first.
  const [mode, setMode] = useState<"open" | "rival" | "join">(others.length ? "rival" : "open");
  const [sym, setSym] = useState("ETH");
  const [up, setUp] = useState(true);
  const [stake, setStake] = useState("2");
  const [clashId, setClashId] = useState("");
  const [err, setErr] = useState<string | null>(null);
  // Leave more time if another member key needs to sign.
  const quick = houseSeats(s) === 1 && (Number(stake) || 0) * 1e7 <= Number(botLeft(held, votes));
  const start = nextBoundary(JOIN_LEAD + (quick ? 75 : 600), now);
  const offer = useOffer();
  // Joining a fight whose other corner was chosen takes that corner, whatever stands here.
  const still = mode !== "join" && !offer.ok(sym, null, 1);
  const go = async () => {
    setErr(null);
    try {
      if (mode === "rival") {
        await talk(w.address!, () => setSquadMatch(s.id, { symbol: sym, up, stake: Number(stake) }));
        return onDone();
      }
      const side = { market: { feed: market(sym).feed, symbol: sym }, up };
      let tx;
      if (mode === "open") {
        tx = await agon.clash.open({ creator: s.vault, a: side, b: { market: side.market, up: !up }, stake: xlmToStroops(stake), startTs: start, rounds: 1, invited: undefined });
      } else {
        const c = await agon.clash.get(BigInt(clashId));
        tx = await agon.clash.join(c.id, s.vault, c.b_open ? side : c.b);
      }
      await talk(w.address!, () => propose(s, tx));
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <>
      <Seg label="Action" value={mode} onChange={setMode} items={[{ key: "open", label: "Anyone" }, { key: "rival", label: "Rival squad" }, { key: "join", label: "Join" }]} />
      {mode === "rival" &&
        others.map((x) => (
          <button
            key={x.id}
            className="call-out"
            onClick={() => {
              setSym(x.symbol);
              setUp(!x.up);
              setStake(String(x.stake));
            }}
          >
            <b className="lines-1">{x.name}</b>
            <span className="num">
              {x.symbol} {x.up ? "up" : "down"}, {x.stake} XLM each
            </span>
          </button>
        ))}
      {mode === "join" && (
        <>
          <h3>Fight number</h3>
          <input className="input" placeholder="Fight #" value={clashId} onChange={(e) => setClashId(e.target.value.replace(/\D/g, ""))} aria-label="Fight number" />
        </>
      )}
      <CallPick symbol={sym} onSymbol={setSym} up={up} onUp={setUp} label="Squad coin" bet={{ start, end: start + RESOLUTION }} />
      {mode === "rival" && (
        <>
          <h3>Stake, each squad</h3>
          <Seg label="Stake" unit="XLM each" value={stake} onChange={setStake} items={SQUAD_STAKES.map((x) => ({ key: String(x), label: String(x) }))} />
        </>
      )}
      {mode === "open" && (
        <>
          <h3>Stake in XLM, each side</h3>
          <input className="input" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} aria-label="Stake in XLM" />
        </>
      )}
      <button className="btn lg block" disabled={still || !!w.busy} onClick={() => void actions.run(go)}>
        {w.busy && <span className="spinner" />} {still ? notToday(offer, sym) : mode === "rival" ? "Find a rival squad" : "Propose"}
      </button>
      <p className="hint">Nothing moves until two keys sign.</p>
      {err && <ErrorBox error={err} />}
    </>
  );
}

/** The vote in the middle of the page: the newest open one, with the earlier ones behind "All". */
function Vote({ s, list, error, reload, onSent }: { s: Squad; list: Proposal[]; error: string | null; reload: () => void; onSent: () => void }) {
  const w = useWallet();
  const talk = useTalk();
  const names = useNames();
  const me = s.members.find((x) => x.address === w.address && x.credentialId);
  const who = (a: string) => (a === w.address ? "you" : a === s.secondKey && w.address === s.founder ? "your second key" : s.members.find((x) => x.address === a)?.name || nameOf(names, a));
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [every, setEvery] = useState(false);
  const sign = async (pr: Proposal, second = false) => {
    setErr(null);
    setBusy(pr.id);
    try {
      const done = await talk(me!.address, () => second ? cosignSecond(s, pr, me!.address) : cosign(s, pr, me!));
      if (done.status === "failed") setErr(done.error ?? "The relay rejected the transaction.");
      if (done.status === "submitted") onSent();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
      reload();
    }
  };
  if (error) return <div className="wrap"><ErrorBox error={error} onRetry={reload} /></div>;
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => Number(b.status === "collecting") - Number(a.status === "collecting"));
  return (
    <section className="votes a-top" aria-label="Squad votes">
      {(every ? sorted : sorted.slice(0, 1)).map((pr) => (
        <div key={pr.id} className={`vote is-${pr.status}`}>
          <span className="grow">
            <b>{voteWords(pr)}</b>
            <span>
              {pr.signers.length ? `Signed by ${pr.signers.map(who).join(" and ")}` : `Proposed by ${who(pr.createdBy)}`}
              {pr.hash && (
                <>
                  {" "}
                  <TxLink hash={pr.hash} />
                </>
              )}
            </span>
            {pr.status === "collecting" && pr.needsTwo && <span>{pr.needsTwo}</span>}
            {pr.error && pr.error !== "Vote expired" && <ErrorBox error={pr.error} />}
          </span>
          {pr.status === "submitted" ? <span className="chip-tag up">sent</span> : pr.status === "failed" ? <span className="chip-tag down">{pr.error === "Vote expired" ? pr.error : "failed"}</span> : <span className="chip-tag num">{pr.signers.length}/2 signed</span>}
          {needsSecond(s, pr, w.address) && canFightAs(s) && storedSecond(s.id, s.secondKey!) && (
            <button className="btn" disabled={!!busy || !!w.busy} onClick={() => void actions.run(() => sign(pr, true))}>
              {busy === pr.id ? <span className="spinner" /> : null} Sign with second key
            </button>
          )}
          {pr.status === "collecting" && canFightAs(s) && me && !pr.signers.includes(me.address) && (
            <button className="btn" disabled={!!busy || !!w.busy} onClick={() => void actions.run(() => sign(pr))}>
              {busy === pr.id ? <span className="spinner" /> : null} Sign with my passkey
            </button>
          )}
        </div>
      ))}
      {list.length > 1 && (
        <button className="more" aria-expanded={every} onClick={() => setEvery((x) => !x)}>
          {every ? "Fewer" : "All votes"}
        </button>
      )}
      {err && <ErrorBox error={err} />}
    </section>
  );
}
