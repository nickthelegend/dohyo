/**
 * One clash. The arena fills the top (the clock, both corners, the bell); under it the race between the bells,
 * and beside it the one thing you can do right now: take the corner, cheer, settle, or fight again.
 * Everything is read from the Clash contract and Reflector.
 */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { DEPLOYMENT, RESOLUTION, market, priceToNumber, statusOf, stroopsToXlm, type Clash, type Side } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api, type Crowd } from "../lib/server";
import { usePoll, useNow, utc, clock, short } from "../lib/hooks";
import { agon, clashEnd, phaseOf, useClashes, type Phase } from "../lib/arena";
import { houseName } from "../lib/demo";
import { rematchTerms, useOpenClash } from "../lib/fight";
import { useRace } from "../lib/live";
import { AccountGate, CoinPicker, ContractLink, ErrorBox, Loading, SignNote, Xlm, useHouse, useNames, nameOf } from "../components/common";
import { ART, AreaChart, Avatar, BackBtn, BalancePill, CoinToken, DirPick } from "../components/ui";
import { Coach } from "../components/Coach";
import { Race } from "../components/Race";
import { Stage } from "../components/Stage";
import { AnimatePresence, m } from "../components/motion";

export default function ClashPage() {
  const { id = "" } = useParams();
  const w = useWallet();
  const now = useNow();
  // Around the final bell the page asks more often, so the payout lands on screen with the ledger it happened in.
  const [hot, setHot] = useState(false);
  const c = usePoll(() => agon.clash.get(BigInt(id)), [id, w.activity.length], hot ? 2_500 : 8_000);
  const ph = c.data ? phaseOf(c.data, now) : null;
  useEffect(() => setHot(ph === "settling" || ph === "open"), [ph]);
  if (!/^\d{1,12}$/.test(id) || (c.error && !c.data))
    return (
      <div className="page narrow">
        <div className="title-row">
          <BackBtn to="/play/clash" />
        </div>
        <ErrorBox error={!c.error || /NotFound/.test(c.error) ? `There is no clash #${id}.` : c.error} onRetry={c.reload} />
      </div>
    );
  if (!c.data) return <Loading label={`Loading clash #${id}`} />;
  return <Fight key={id} c={c.data} ph={ph!} now={now} reload={c.reload} />;
}

/** Reflector's prices at the two bells, straight from the oracle: what the contract will read, or has read. */
interface Bells {
  a: [number | null, number | null];
  b: [number | null, number | null];
}
function useBells(c: Clash, now: number): Bells {
  const start = Number(c.start_ts);
  const end = clashEnd(c);
  const known = !c.b_open || !!c.joiner;
  const stored = c.a_start > 0n && c.a_end > 0n;
  const read = (m: Side["market"], ts: number) => agon.oracle.at(m, ts).then((p) => (p ? priceToNumber(p.price) : null));
  const opened = !stored && now >= start + 15;
  const closed = !stored && now >= end + 15;
  const at0 = usePoll(async () => (opened ? [await read(c.a.market, start), known ? await read(c.b.market, start) : null] : [null, null]), [opened, start, known], opened && !closed ? 6_000 : 0);
  const at1 = usePoll(async () => (closed ? [await read(c.a.market, end), known ? await read(c.b.market, end) : null] : [null, null]), [closed, end, known], closed && now < end + 600 ? 2_000 : 0);
  if (stored) return { a: [priceToNumber(c.a_start), priceToNumber(c.a_end)], b: [priceToNumber(c.b_start), priceToNumber(c.b_end)] };
  return { a: [at0.data?.[0] ?? null, at1.data?.[0] ?? null], b: [at0.data?.[1] ?? null, at1.data?.[1] ?? null] };
}
const move = (s: Side, p: [number | null, number | null]) => (p[0] && p[1] ? ((p[1] - p[0]) / p[0]) * 100 * (s.up ? 1 : -1) : null);

function Fight({ c, ph, now, reload }: { c: Clash; ph: Phase; now: number; reload: () => void }) {
  const w = useWallet();
  const names = useNames();
  const race = useRace(c, now);
  const bells = useBells(c, now);
  const start = Number(c.start_ts);
  const end = clashEnd(c);
  const done = ph === "won" || ph === "draw" || ph === "void";
  const bSide = c.b_open && !c.joiner ? undefined : c.b;
  const am = move(c.a, bells.a);
  const bm = bSide ? move(bSide, bells.b) : null;
  const oracle = ph === "settling" && am !== null && bm !== null ? { a: am, b: bm } : null;
  const youA = !!w.address && w.address === c.creator;
  const playing = youA || (!!w.address && w.address === c.joiner);
  const drawn = ph === "live" || ph === "settling" || done;
  const unfought = ph === "expired" || ph === "cancelled";
  // The oracle's verdict closes the line the moment it is published, a few seconds before the contract pays.
  const shown = oracle && !race.final ? { ...race, final: true, a: [...race.a.filter((p) => p.t < race.span - 5), { t: race.span, v: oracle.a }], b: [...race.b.filter((p) => p.t < race.span - 5), { t: race.span, v: oracle.b }] } : race;
  const label = (who: string | null | undefined, fallback: string) => (who && who === w.address ? "You" : who ? nameOf(names, who) : fallback);

  return (
    <div className="page">
      <div className="title-row">
        <span className="row" style={{ gap: 6 }}>
          <BackBtn to="/play/clash" />
          <h1 className="t-h2">Clash #{String(c.id)}</h1>
        </span>
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      <Stage c={c} now={now} race={race} oracle={oracle} you={w.address} />

      <div className="cols areas fight-cols">
        <div className="a-act side">
          <Act c={c} ph={ph} now={now} playing={playing} youA={youA} reload={reload} />
        </div>
        <div className="a-top stack" style={{ gap: 14 }}>
          <section className="panel">
            <div className="row between wrap" style={{ gap: 6 }}>
              <h2>{drawn ? "The race" : unfought ? `${c.a.market.symbol} right now` : "Where the prices are"}</h2>
              <Watching c={c} live={ph === "live"} names={names} />
            </div>
            {drawn && (race.line || race.final || oracle) ? (
              <>
                <Race race={shown} elapsed={Math.max(0, now - start)} live={ph === "live"} aName={label(c.creator, "Corner A")} bName={label(c.joiner, "Corner B")} />
                <p className="sub">
                  {race.line
                    ? "The line is Coinbase's public price feed, for watching. The ringed ends are Reflector's prices, and only those decide."
                    : "There is no free live feed for this market, so only Reflector's two prices are drawn. Those are the ones that decide."}
                </p>
              </>
            ) : drawn ? (
              <p className="sub" style={{ padding: "28px 0" }}>There is no free live feed for this market. Reflector's closing price lands about 30 seconds after the final bell.</p>
            ) : (
              <PriceCard side={c.a} start={unfought ? now - 3600 : start} end={unfought ? now + RESOLUTION : end} now={now} stored={false} />
            )}
          </section>
        </div>
        <div className="a-rest stack" style={{ gap: 14 }}>
          {!unfought && <BellPrices c={c} b={bSide} bells={bells} start={start} end={end} am={am} bm={bm} names={names} />}
          {done && <ShareCard c={c} />}
          {!unfought && <details className="panel">
            <summary>Reflector's five-minute records around this fight</summary>
            <PriceCard side={c.a} start={start} end={end} now={now} stored={done && !c.stale && c.a_start > 0n} />
            {bSide && bSide.market.symbol !== c.a.market.symbol && <PriceCard side={bSide} start={start} end={end} now={now} stored={done && !c.stale && c.b_start > 0n} />}
          </details>}
          <Rules c={c} start={start} end={end} />
          <Coach context={{ clash: Number(c.id) }} suggestions={["Explain this fight's score so far", `How has ${c.a.market.symbol} moved in the last hour?`]} />
        </div>
      </div>
    </div>
  );
}

/** How many browsers have this fight open, and a cheer for each corner. */
function Watching({ c, live, names }: { c: Clash; live: boolean; names: Record<string, string> }) {
  const [crowd, setCrowd] = useState<Crowd | null>(null);
  const beat = usePoll(() => api.watch(c.id).then((x) => (setCrowd(x), x)), [c.id], 6_000);
  if (beat.error || !crowd) return null;
  const cheer = (k: 0 | 1) => api.watch(c.id, k).then(setCrowd, () => undefined);
  return (
    <span className="crowd">
      <span>{crowd.watching === 1 ? "You're watching alone" : `${crowd.watching} watching`}</span>
      {live && c.joiner && (
        <>
          {([c.creator, c.joiner] as string[]).map((who, k) => (
            <button key={who} className={k ? "b" : "a"} onClick={() => cheer(k as 0 | 1)} aria-label={`Cheer for ${nameOf(names, who)}, ${crowd.cheers[k]} so far`}>
              <Avatar address={who} size={24} /> Cheer
              <AnimatePresence mode="popLayout" initial={false}>
                <m.b key={crowd.cheers[k]} className="num" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.18 }}>
                  {crowd.cheers[k]}
                </m.b>
              </AnimatePresence>
            </button>
          ))}
        </>
      )}
    </span>
  );
}

const usd = (n: number | null) => (n === null ? "–" : `$${n.toPrecision(6)}`);
/** The only numbers the contract reads: one Reflector price per corner at each bell. */
function BellPrices({ c, b, bells, start, end, am, bm, names }: { c: Clash; b?: Side; bells: Bells; start: number; end: number; am: number | null; bm: number | null; names: Record<string, string> }) {
  const rows = [
    { who: nameOf(names, c.creator), s: c.a, p: bells.a, mv: am },
    ...(b ? [{ who: c.joiner ? nameOf(names, c.joiner) : "Open corner", s: b, p: bells.b, mv: bm }] : []),
  ];
  return (
    <section className="panel">
      <h2>The prices that decide</h2>
      <p className="sub">The contract asks Reflector for these itself. Nobody can send it a number.</p>
      <div className="bells" role="table" aria-label="Reflector prices at both bells">
        <div role="row" className="bh">
          <span role="columnheader">Corner</span>
          <span role="columnheader">{utc(start)}</span>
          <span role="columnheader">{utc(end)}</span>
          <span role="columnheader">Score</span>
        </div>
        {rows.map((r, i) => (
          <div role="row" key={i}>
            <span role="cell" className="bw">
              <CoinToken sym={r.s.market.symbol} size={28} />
              <span className="lines-1">
                <b className="lines-1">{r.who}</b>
                <span>
                  {r.s.market.symbol} <i className={r.s.up ? "up" : "down"}>{r.s.up ? "▲ up" : "▼ down"}</i>
                </span>
              </span>
            </span>
            <span role="cell" className="num">{usd(r.p[0])}</span>
            <span role="cell" className="num">{usd(r.p[1])}</span>
            <span role="cell" className="num sc">{r.mv === null ? "–" : `${r.mv >= 0 ? "+" : "−"}${Math.abs(r.mv).toFixed(3)}%`}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The side column: what happens next, and the one button that matters in this phase. */
function Act({ c, ph, now, playing, youA, reload }: { c: Clash; ph: Phase; now: number; playing: boolean; youA: boolean; reload: () => void }) {
  const w = useWallet();
  const names = useNames();
  const { house } = useHouse();
  const start = Number(c.start_ts);
  const end = clashEnd(c);
  const keeper = usePoll(() => api.keeper(), [], 60_000);
  const st = statusOf(c.status);
  const pot = stroopsToXlm(c.stake * 2n);
  const canSettle = st === "Matched" && now >= end + 60;
  const canCancel = (st === "Open" && (youA || now >= start)) || (st === "Matched" && now >= end + 86400);
  const settle = async () => {
    await w.send(await agon.clash.settle(c.id), `Settled clash #${c.id}`);
    reload();
  };
  const cancel = async () => {
    await w.send(await agon.clash.cancel(c.id), `Cancelled clash #${c.id}`);
    reload();
  };
  const settledTx = keeper.data?.log.find((l) => l.hash && l.action === `settle clash #${c.id}`)?.hash;
  const decided = ph === "won" || ph === "draw" || ph === "void";
  const unfought = ph === "expired" || ph === "cancelled";
  const steps: { t: string; s: string; on: "done" | "now" | "next" }[] = unfought ? [
    { t: "Stake locked", s: `${stroopsToXlm(c.stake)} XLM from ${nameOf(names, c.creator)}`, on: "done" },
    { t: "No rival", s: ph === "expired" ? `Nobody took the corner before ${utc(start)}` : "Nobody took the corner", on: "done" },
    { t: "Stake returned", s: ph === "expired" ? "Agon's keeper sends it back. Anyone else can too" : `All of it, to ${nameOf(names, c.creator)}`, on: ph === "expired" ? "now" : "done" },
  ] : [
    { t: "Both stakes locked", s: c.joiner ? `${pot} XLM sits in the contract` : ph === "open" ? `Needs a rival before ${utc(start)}` : "Nobody took the corner", on: c.joiner ? "done" : ph === "open" ? "now" : "next" },
    { t: "Opening bell", s: `Reflector's ${utc(start)} price`, on: ph === "waiting" ? "now" : c.joiner && now >= start ? "done" : "next" },
    { t: "Final bell", s: `Reflector's ${utc(end)} price, published about 30 s later`, on: ph === "live" ? "now" : c.joiner && now >= end ? "done" : "next" },
    { t: ph === "won" ? `${nameOf(names, c.winner)} paid` : decided ? "Both refunded" : "Winner paid", s: ph === "won" ? `${pot} XLM in one transfer` : ph === "void" ? "Reflector never published one of the prices" : ph === "draw" ? "Dead heat" : "By the contract, in one transfer", on: decided ? "done" : ph === "settling" ? "now" : "next" },
  ];
  return (
    <>
      {decided && <Rematch c={c} playing={playing} />}
      {ph === "open" && !youA && (
        <AccountGate why="Take the other corner with a passkey account.">
          <JoinCard c={c} onDone={reload} />
        </AccountGate>
      )}
      {ph === "open" && youA && (
        <section className="panel" style={{ textAlign: "center" }}>
          <img className="state-art float" src={ART.search} alt="" width={96} height={96} />
          <h2>Waiting for a rival</h2>
          <p className="sub">
            {c.invited
              ? houseName(c.invited)
                ? `${houseName(c.invited)} is on the way. He answers in seconds.`
                : `Only ${nameOf(names, c.invited)} can take this corner. Send them the link.`
              : house?.ready
                ? "Send this page to a friend. If nobody shows up, the house bot steps in before the bell."
                : "Send this page to a friend. Their passkey locks the same stake."}
          </p>
          <CopyLink label="Copy challenge link" />
        </section>
      )}
      <section className="panel">
        <h2>{decided || unfought ? "How it went" : "What happens next"}</h2>
        <ol className="steps">
          {steps.map((s) => (
            <li key={s.t} className={s.on}>
              <b>{s.t}</b>
              <span>{s.s}</span>
            </li>
          ))}
        </ol>
        {canSettle && (
          <div style={{ marginTop: 12 }}>
            <p className="sub">Anyone can settle now. {keeper.data?.keeper ? "Agon's keeper is on it too." : ""}</p>
            <AccountGate why="Settling needs a signed transaction.">
              <button className="btn block" style={{ marginTop: 10 }} disabled={!!w.busy} onClick={() => settle().catch(w.report)}>
                Settle now
              </button>
            </AccountGate>
          </div>
        )}
        {canCancel && w.address && (
          <button className="btn ghost block" style={{ marginTop: 12 }} disabled={!!w.busy} onClick={() => cancel().catch(w.report)}>
            {st === "Open" ? "Cancel and refund" : "Refund (oracle never answered)"}
          </button>
        )}
        <p className="sub" style={{ marginTop: 12 }}>
          Clash contract <ContractLink id={DEPLOYMENT.clash!} />
          {settledTx && (
            <>
              {" "}
              · <a className="link" href={`https://stellar.expert/explorer/testnet/tx/${settledTx}`} target="_blank" rel="noreferrer">payout transaction ↗</a>
            </>
          )}
        </p>
      </section>
      {unfought && (
        <section className="panel">
          <h2>Get a rival in seconds</h2>
          <p className="sub">{house?.ready ? "Talos, the house bot, answers in seconds and puts up his own testnet XLM." : "Open a clash and send a friend the link."}</p>
          <Link className="btn block" style={{ marginTop: 12, height: 52 }} to="/play/clash">
            {house?.ready ? "Fight Talos" : "Open a clash"}
          </Link>
        </section>
      )}
      {(ph === "live" || ph === "waiting" || ph === "settling") && (
        <section className="panel">
          <h2>{playing ? "Bring a crowd" : "Your turn next"}</h2>
          <p className="sub">{playing ? "Anyone with the link can watch this fight live. No account needed." : "Same rules, your call. You can be in the ring before this one ends."}</p>
          {playing ? null : (
            <Link className="btn opp block" style={{ marginTop: 12, height: 52 }} to="/play/clash">
              {house?.ready ? "Fight Talos yourself" : "Open your own clash"}
            </Link>
          )}
          <CopyLink label="Copy link to watch" />
        </section>
      )}
    </>
  );
}

/** Same coin, same stake, same rival, one tap. */
function Rematch({ c, playing }: { c: Clash; playing: boolean }) {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const open = useOpenClash();
  const list = useClashes(w.activity.length, 8_000);
  const rival = w.address === c.creator ? c.joiner : c.creator;
  const pair = [c.creator, c.joiner];
  const next = (list.data ?? []).find((x) => x.id > c.id && ["open", "waiting", "live"].includes(phaseOf(x, now)) && pair.includes(x.creator) && (pair.includes(x.joiner ?? "") || pair.includes(x.invited ?? "")) && x.creator !== (x.joiner ?? x.invited));
  const terms = playing && w.address ? rematchTerms(c, w.address) : null;
  return (
    <section className="panel hot">
      {next ? (
        <>
          <h2>The rematch is on</h2>
          <p className="sub">
            {nameOf(names, next.creator)} opened clash #{String(next.id)}
            {phaseOf(next, now) === "open" ? `. The corner closes in ${clock(Number(next.start_ts) - now)}.` : "."}
          </p>
          <Link className="btn opp block lg" style={{ marginTop: 14 }} to={`/clash/${next.id}`}>
            {next.invited === w.address && phaseOf(next, now) === "open" ? "Accept the rematch" : "Go to the rematch"}
          </Link>
        </>
      ) : terms ? (
        <>
          <h2>Run it back</h2>
          <p className="sub">
            Same coins, same calls, {terms.stake} XLM each against {nameOf(names, rival)}.
          </p>
          <button className="btn opp block lg" style={{ marginTop: 14 }} disabled={!!w.busy} onClick={() => open(terms).catch(w.report)}>
            {w.busy ? <span className="spinner" /> : null} Rematch
          </button>
          <Link className="btn ghost block" style={{ marginTop: 8 }} to={`/play/clash?rematch=${c.id}`}>
            Change the terms
          </Link>
        </>
      ) : (
        <>
          <h2>Think you'd call it better?</h2>
          <p className="sub">Start from the same coins and stake, with your own call.</p>
          <Link className="btn opp block lg" style={{ marginTop: 14 }} to={`/play/clash?rematch=${c.id}`}>
            Fight this one yourself
          </Link>
        </>
      )}
      <Link to="/play/clash" className="btn text" style={{ marginTop: 6 }}>
        Clash again from scratch
      </Link>
    </section>
  );
}

function CopyLink({ label }: { label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button className="btn ghost block" style={{ marginTop: 12 }} onClick={() => navigator.clipboard.writeText(location.href).then(() => setCopied(true), () => setCopied(false))}>
      {copied ? "Link copied" : label}
    </button>
  );
}

function PriceCard({ side, start, end, now, stored }: { side: Side; start: number; end: number; now: number; stored: boolean }) {
  // Live: Reflector's latest records. Over: the fight's own window, read boundary by boundary.
  const over = now >= end;
  const hist = usePoll(
    async () => {
      if (!over) return (await agon.oracle.history(side.market, 14)).slice().reverse();
      const ts: number[] = [];
      for (let t = start - 6 * RESOLUTION; t <= end; t += RESOLUTION) ts.push(t);
      return (await Promise.all(ts.map((t) => agon.oracle.at(side.market, t)))).filter((p): p is NonNullable<typeof p> => !!p);
    },
    [side.market.symbol, over ? end : Math.floor(now / 60)],
    0,
  );
  const pts = (hist.data ?? []).filter((p) => Number(p.timestamp) <= Math.max(end, start));
  const idx = pts.findIndex((p) => Number(p.timestamp) >= start);
  const vals = pts.map((p) => priceToNumber(p.price));
  return (
    <div className="chart-card" style={{ textAlign: "left" }}>
      <div className="row between" style={{ marginBottom: 6 }}>
        <span className="row" style={{ gap: 8 }}>
          <CoinToken sym={side.market.symbol} size={24} />
          <span className="t-label">{side.market.symbol} / USD</span>
        </span>
        <span className="t-small">{over ? "Reflector, before and during the fight" : "Reflector, every 5 minutes"}</span>
      </div>
      {hist.error ? (
        <ErrorBox error={hist.error} onRetry={hist.reload} />
      ) : hist.data && vals.length < 2 ? (
        <p className="t-small" style={{ padding: "40px 24px", textAlign: "center" }}>
          {!over
            ? "Reflector has no records for this window yet."
            : stored
              ? "Reflector's rolling history no longer covers this window. The start and end prices above are the ones the contract stored when it settled."
              : "Reflector's rolling history no longer covers this window."}
        </p>
      ) : (
        <AreaChart values={vals} labels={pts.map((p) => utc(p.timestamp))} startAt={idx < 0 ? vals.length - 1 : idx} h={200} fmt={(v) => v.toPrecision(5)} ariaLabel={`${side.market.symbol} price over ${vals.length} Reflector records; the dashed line is the start price`} />
      )}
    </div>
  );
}

function JoinCard({ c, onDone }: { c: Clash; onDone: () => void }) {
  const w = useWallet();
  const [sym, setSym] = useState(c.a.market.symbol === "BTC" ? "ETH" : "BTC");
  const [up, setUp] = useState(true);
  const invited = c.invited && c.invited !== w.address;
  const join = async () => {
    const side = c.b_open ? { market: { feed: market(sym).feed, symbol: sym }, up } : c.b;
    const tx = await agon.clash.join(c.id, w.address!, side);
    await w.send(tx, `Joined clash #${c.id} for ${stroopsToXlm(c.stake)} XLM`);
    onDone();
  };
  return (
    <section className="panel">
      <div className="row between">
        <h2>Take the other corner</h2>
        <Xlm v={c.stake} />
      </div>
      {invited ? (
        <div style={{ marginTop: 10 }}>
          <ErrorBox error={`This challenge is reserved for ${short(c.invited!)}.`} />
        </div>
      ) : c.b_open ? (
        <>
          <div className="field-label">Your coin</div>
          <CoinPicker value={sym} onChange={setSym} label="Your coin" />
          <div className="field-label">Your call</div>
          <DirPick up={up} onChange={setUp} sm />
        </>
      ) : (
        <p className="t-small" style={{ marginTop: 6 }}>
          You fight as <b style={{ color: "var(--ink)" }}>{c.b.market.symbol}</b> <span className={c.b.up ? "up" : "down"}>{c.b.up ? "▲ up" : "▼ down"}</span>.
        </p>
      )}
      <button className="btn opp lg block" style={{ marginTop: 14 }} disabled={!!w.busy || !!invited} onClick={() => join().catch(w.report)}>
        {w.busy ? <span className="spinner" /> : null} Lock {stroopsToXlm(c.stake)} XLM and fight
      </button>
      <SignNote />
    </section>
  );
}

function ShareCard({ c }: { c: Clash }) {
  const url = api.cardUrl(c.id);
  const [failed, setFailed] = useState(false);
  return (
    <section className="panel">
      <div className="row between">
        <h2>Share the result</h2>
        <span className="t-small">drawn from the on-chain result</span>
      </div>
      {failed ? (
        <p className="t-small" style={{ marginTop: 8 }}>The share card comes from the Agon server, which isn't reachable right now.</p>
      ) : (
        <img src={url} alt={`Clash #${c.id} result card`} onError={() => setFailed(true)} style={{ width: "100%", borderRadius: 14, marginTop: 10, aspectRatio: "1200 / 630", objectFit: "cover", background: "var(--s3)" }} />
      )}
      <div className="grid2" style={{ marginTop: 10 }}>
        <CopyLink label="Copy link" />
        <a className="btn ghost" style={{ marginTop: 12 }} href={url} target="_blank" rel="noreferrer" download={`agon-clash-${c.id}.svg`}>
          Open card
        </a>
      </div>
    </section>
  );
}

function Rules({ c, start, end }: { c: Clash; start: number; end: number }) {
  return (
    <details className="panel">
      <summary>How this fight is scored</summary>
      <div className="stack" style={{ gap: 8, marginTop: 10, fontSize: 15.5 }}>
        <p>
          Each corner's score is its coin's % move from the Reflector price at <b>{utc(start)}</b> to the price at <b>{utc(end)}</b>, flipped for a down call. The contract reads both prices itself with <code>price(asset, timestamp)</code>, so nobody can time the result.
        </p>
        <p className="t-small">The higher score takes both stakes in one transfer. Equal scores, or a boundary Reflector never published, refund both. The bar under the fighters is the same gap, drawn.</p>
        <p className="t-small">Fights last five minutes at the shortest because that is how often Reflector publishes a price on testnet. A one-minute fight would need a second oracle or a price somebody already knew.</p>
        {c.stale && <ErrorBox error="An oracle price for one of the boundaries was missing, so the contract refunded both corners." />}
      </div>
    </details>
  );
}
