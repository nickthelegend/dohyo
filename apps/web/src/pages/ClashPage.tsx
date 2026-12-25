/**
 * One clash. The two real lines are the picture, with the ring as a strip above them; before the bell it is the coin's
 * chart with your line on it. The row under it holds the one thing you can do right now, and Share. Prices, steps,
 * scoring and the coach wait in the Details sheet.
 * Everything is read from the Clash contract and Reflector.
 */
import { CAST, RIVAL_BOT, TAUNTS, large } from "../art";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { contractFor, PRODUCT, RESOLUTION, clashChannel, closesAt, formatUsd, personUntil, market, priceToNumber, statusOf, stroopsToXlm, txUrl, type Clash, type ClashCard, type Side } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { mayPlay } from "../lib/limits";
import { api, type Crowd } from "../lib/server";
import { usePoll, useMedia, useNow, utc, clock, short } from "../lib/hooks";
import { agon, clashEnd, phaseOf, useClashes, type Phase } from "../lib/arena";
import { houseName } from "../lib/demo";
import { botComes, missed } from "../lib/corner";
import { rematchTerms, useOpenClash } from "../lib/fight";
import { notToday } from "../lib/offer";
import { pct, settleLine, useRace, type Race as RaceData } from "../lib/live";
import { useQuote, useOffer } from "../lib/prices";
import { did } from "../lib/goals";
import { ContractLink, ErrorBox, Loading, SignNote, bare, useHouse, useNames, nameOf } from "../components/common";
import { AreaChart, CoinToken, LiveDot, Seg } from "../components/ui";
import { Bar } from "../components/shell";
import { Coach } from "../components/Coach";
import { Late } from "../components/Late";
import { NewCall } from "./Calls";
import { Race, type Corner } from "../components/Race";
import { Sheet } from "../components/sheet";
import { Stage, type StageProps } from "../components/Stage";
import { Ring, type RingHandle } from "../bout/Ring";
import { useBout } from "../bout/useBout";
import { useAgain } from "../bout/again";
import { TournamentCard, useCard } from "../bout/Card";
import { pairOf } from "../fighters";
import { usePicture } from "../lib/names";
import { RingFace, Taunts } from "../components/Push";
import { Crest } from "../chat/crest";
import { CallPick } from "../components/Desk";
import { Decides } from "../components/Decides";
import { PriceChart, Quote } from "../components/PriceChart";
import { useAct } from "../components/join";
import { AcceptWar, useMyVaults } from "../components/war";
import { Chat } from "../chat/Chat";
import { Icon } from "../chat/Message";
import { stickerById } from "../chat/stickers";
import { social, store, useStore, useTalk, useThread } from "../lib/social";
import { AnimatePresence, m } from "../components/motion";
import { feel } from "../lib/feel";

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
      <div className="screen">
        <Bar back="/play/clash" />
        <div className="wrap">
          <ErrorBox error={!c.error || /NotFound/.test(c.error) ? `There is no fight #${id}.` : c.error} onRetry={c.reload} />
        </div>
      </div>
    );
  if (!c.data) return <Loading label={`Loading fight #${id}`} />;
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
  const race = useRace(c, now, true);
  const bells = useBells(c, now);
  const [sheet, setSheet] = useState<"details" | "share" | "post" | "join" | "chat" | null>(null);
  const start = Number(c.start_ts);
  const end = clashEnd(c);
  const done = ph === "won" || ph === "draw" || ph === "void";
  const bSide = c.b_open && !c.joiner ? undefined : c.b;
  const am = move(c.a, bells.a);
  const bm = bSide ? move(bSide, bells.b) : null;
  const off = ph === "expired" || ph === "cancelled" || ph === "void";
  // The oracle's verdict closes the lines the moment it is published, a few seconds before the contract pays.
  const oracle = ph === "settling" && !race.final && am !== null && bm !== null;
  const shown = oracle ? { ...race, final: true, a: settleLine(race.a, race.span, am), b: settleLine(race.b, race.span, bm), aNow: am, bNow: bm } : race;
  const begun = ph === "live" || ph === "settling" || ph === "won" || (ph === "draw" && race.final);
  const label = (who: string | null | undefined, fallback: string) => (who && who === w.address ? "You" : who ? nameOf(names, who) : fallback);
  const beside = useMedia("(min-width: 1240px)");
  // On a desk the stickers have room between the buttons, and the lines get their row.
  const roomy = useMedia("(min-width: 1400px), (min-width: 1000px) and (max-width: 1239px)");
  const s = useStore();
  const id = String(c.id);
  useEffect(() => store.watch(id), [id]);
  // Three claps of the wood before the bell, and how it ended for you.
  const left = ph === "waiting" ? start - now : 0;
  useEffect(() => {
    if (left > 0 && left <= 3) feel("clap");
  }, [left]);
  const before = useRef(ph);
  useEffect(() => {
    const was = before.current;
    before.current = ph;
    if (was !== ph && ph === "won" && (c.creator === w.address || c.joiner === w.address)) feel(c.winner === w.address ? "win" : "lose");
  }, [ph, c, w.address]);
  // Squad against squad: the server knows both crests. The names and the vaults are on chain either way.
  const isWar = [c.creator, c.joiner ?? c.invited].every((a) => !!a && / \(squad\)$/.test(names[a] ?? ""));
  const war = usePoll(() => (isWar ? social.card({ kind: "clash", id }) : Promise.resolve(undefined)), [isWar, id], 0);
  const sides = war.data?.kind === "clash" ? war.data.war : undefined;
  const blocked = useQuote(c.a.market.symbol).down;
  // The same two as everywhere on this page, in the belts of this bout.
  const [pa, pb] = [usePicture(c.creator), usePicture(c.joiner)];
  // The house's wrestlers are known once the Season contract's register has been read, a moment after the page opens.
  const [ha, hb] = [houseName(c.creator), houseName(c.joiner)];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pair = useMemo(() => pairOf(c.creator, c.joiner, { a: pa, b: pb }), [c.creator, c.joiner, pa, pb, ha, hb]);
  const facts = useBout(String(c.id), !!c.joiner, ph === "won");
  // Your card, once the Season contract has counted this fight, and only while this is the last star on it.
  const yours = !!w.address && (c.creator === w.address || c.joiner === w.address);
  const card = useCard(yours && facts.counted && now - end < 1_800 ? w.address : null, facts.counted);
  // Somebody else's fight, seen while it ran and seen to its end, is one of the small goals.
  const saw = useRef(false);
  useEffect(() => {
    if (yours || document.visibilityState === "hidden") return;
    if (ph === "live") saw.current = true;
    else if (saw.current && (oracle || done)) (saw.current = false), void did("watch");
  }, [now, ph, yours, oracle, done]);
  const ring = useRef<RingHandle>(null);
  const cheered = useCallback((side: "a" | "b") => ring.current?.cheer(side), []);
  const talk = <Chat channel={clashChannel(id)} label="Message the ringside" />;
  // Two bots and not a word: the ring takes the whole width until somebody writes, or presses Chat.
  const said = s.thread(clashChannel(id)).messages.length > 0;
  const [talking, setTalking] = useState(false);
  const column = beside && (talking || said || !(ha && hb));
  const inDock = roomy || (beside && !column);
  const open = (what: NonNullable<typeof sheet>) => (what === "chat" && beside ? setTalking(true) : setSheet(what));

  return (
    <div className="screen clash">
      <div className="room-cols">
      <div className="clash-main">
      <Bar back="/play/clash" title={`${isWar ? "War" : "Fight"} #${c.id}`} />
      {off ? (
        <CalledOff c={c} ph={ph} pair={pair}>
          <Dock c={c} ph={ph} now={now} open={setSheet} reload={reload} />
        </CalledOff>
      ) : (
        <>
          <div className="fight-pic">
            <Picture
              c={c}
              now={now}
              ph={ph}
              race={shown}
              feed={race.line && !blocked}
              begun={begun}
              sure={oracle}
              you={w.address}
              war={sides}
              pair={pair}
              facts={facts}
              ring={ring}
              corners={[
                { who: c.creator, name: label(c.creator, "Corner A"), face: pair.a.face, squad: sides?.a },
                { who: c.joiner, name: label(c.joiner, "Corner B"), face: pair.b?.face, squad: sides?.b },
              ]}
              foot={
                <div className="track-foot">
                  <Decides lines />
                  <Watching c={c} live={ph === "live"} names={names} war={sides} faces={[pair.a.face, pair.b?.face]} yours={yours} onCheer={cheered} />
                </div>
              }
            />
            <Taunts list={s.taunts} />
          </div>
          {ph === "live" ? !inDock && <Throw clash={id} /> : ph === "waiting" ? <Meanwhile c={c} now={now} /> : ph === "settling" ? <Late due={end} now={now} yours={yours} /> : card ? <TournamentCard t={card} fresh className="fight-card" /> : null}
        </>
      )}
      {!off && <Dock c={c} ph={ph} now={now} open={open} reload={reload} chat={!column} mid={ph === "live" && inDock ? <Throw clash={id} /> : null} />}
      </div>
      {column && (
        <aside className="room-chat" aria-label="Ringside chat">
          {talk}
        </aside>
      )}
      {beside && !column && <Listen channel={clashChannel(id)} />}
      </div>
      <Sheet open={sheet === "chat" && !beside} onClose={() => setSheet(null)} title="Ringside">
        {talk}
      </Sheet>

      <Sheet open={sheet === "details"} onClose={() => setSheet(null)} title={`Fight #${c.id}`}>
        <Steps c={c} ph={ph} now={now} />
        {!off && <BellPrices c={c} b={bSide} bells={bells} start={start} end={end} am={am} bm={bm} names={names} />}
        <OnChain c={c} />
        {!off && (
          <details className="fold">
            <summary>Reflector's records</summary>
            <PriceCard side={c.a} start={start} end={end} now={now} stored={done && !c.stale && c.a_start > 0n} />
            {bSide && bSide.market.symbol !== c.a.market.symbol && <PriceCard side={bSide} start={start} end={end} now={now} stored={done && !c.stale && c.b_start > 0n} />}
          </details>
        )}
        <Rules c={c} start={start} end={end} />
        <details className="fold">
          <summary>Ask the AI coach</summary>
          <Coach context={{ clash: Number(c.id) }} suggestions={["Explain this fight's score so far", `How has ${c.a.market.symbol} moved in the last hour?`]} />
        </details>
      </Sheet>
      <Sheet open={sheet === "share"} onClose={() => setSheet(null)} title={done ? "Share the result" : "Share the fight"}>
        {done && <Card c={c} />}
        <div className="pair">
          <CopyLink label="Copy link" main={!done} again={done && begun} />
          {done && (
            <a className="btn ghost" href={api.pictureUrl(c.id)} target="_blank" rel="noreferrer">
              Open card
            </a>
          )}
        </div>
        {!off && !!w.address && [c.creator, c.joiner].includes(w.address) && (
          <button className="btn ghost block" onClick={() => setSheet("post")}>
            Post to Calls
          </button>
        )}
      </Sheet>
      <Sheet open={sheet === "post"} onClose={() => setSheet(null)} title="New call">
        <NewCall clash={id} onDone={() => setSheet(null)} />
      </Sheet>
      <Sheet open={sheet === "join" && ph === "open"} onClose={() => setSheet(null)} title="Take the corner">
        <JoinPick c={c} onDone={() => (setSheet(null), reload())} />
      </Sheet>
    </div>
  );
}

/** The ring and the two lines under it: now, or once more from the opening bell. */
function Picture({ c, now, ph, race, feed, begun, sure, corners, foot, ...stage }: {
  c: Clash; now: number; ph: Phase; race: RaceData; feed: boolean; begun: boolean; sure: boolean; corners: [Corner, Corner]; foot: ReactNode;
} & Pick<StageProps, "you" | "war" | "pair" | "facts" | "ring">) {
  // A link to a finished fight can ask for the replay. Whoever wants less movement gets the result.
  const [asked] = useSearchParams();
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const again = useAgain(c, race, asked.has("again") && !still);
  const { view: past } = again;
  const running = ph === "live" || ph === "settling";
  // While it runs: the fight itself, or one corner's coin. Every bell brings the fight back.
  const [view, setView] = useState<"a" | "b" | null>(null);
  useEffect(() => setView(null), [ph]);
  const lines = past?.race ?? race;
  return (
    <>
      <Stage key={again.n} {...stage} c={past?.c ?? c} now={past?.now ?? now} race={lines} feed={past ? true : feed} sure={!past && sure} again={again.n > 0 || !!past} />
      <section className="track" aria-label={begun ? "The fight so far" : "The price"}>
        {begun && !(running && view) && (race.a.length > 0 || feed) ? (
          <>
            {running ? (
              <div className="track-coin over">
                <Which c={c} value={view} onChange={setView} fight />
              </div>
            ) : (
              again.can && (
                <div className="track-coin over">
                  <button className="btn ghost sm replay" onClick={past ? again.stop : again.play}>
                    <Icon d={past ? "M7 5v14l9-7zM18.5 5v14" : "M8 5v14l11-7z"} size={18} /> {past ? "Skip" : "Watch again"}
                  </button>
                  {past && <span className="replay-day num">{dayOf(Number(c.start_ts))}</span>}
                </div>
              )
            )}
            <Race race={lines} start={Number(c.start_ts)} live={past ? past.live : ph === "live"} head={running || again.can} a={corners[0]} b={corners[1]} />
            {foot}
          </>
        ) : (
          <Coin c={c} now={now} you={stage.you} view={view} onView={setView} fight={running && feed} />
        )}
      </section>
    </>
  );
}
/** On the viewer's own clock, like every other time in the app. */
const dayOf = (t: number) => new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** The coins of a fight, and while it runs the fight itself. */
function Which({ c, value, onChange, fight }: { c: Clash; value: "a" | "b" | null; onChange: (v: "a" | "b" | null) => void; fight?: boolean }) {
  const two = !(c.b_open && !c.joiner) && c.b.market.symbol !== c.a.market.symbol;
  if (!two && !fight) return null;
  return (
    <Seg
      sm
      label="What to show"
      value={value ?? (fight ? "fight" : "a")}
      onChange={(k) => onChange(k === "fight" ? null : k)}
      items={[...(fight ? [{ key: "fight" as const, label: "Fight" }] : []), { key: "a" as const, label: c.a.market.symbol }, ...(two ? [{ key: "b" as const, label: c.b.market.symbol }] : [])]}
    />
  );
}

/** A corner's own coin: before the bell, for a coin without a live line, and one tap away while the fight runs. */
function Coin({ c, now, you, view, onView, fight }: { c: Clash; now: number; you?: string | null; view: "a" | "b" | null; onView: (v: "a" | "b" | null) => void; fight: boolean }) {
  // Yours; in an open fight the corner a visitor would take; otherwise the left one.
  const mine = you && you === c.joiner ? "b" : you === c.creator || c.b_open || c.joiner ? "a" : "b";
  const k = view ?? mine;
  const side = c[k];
  const same = c.a.market.symbol === c.b.market.symbol || (c.b_open && !c.joiner);
  return (
    <>
      <div className="track-coin">
        <Which c={c} value={same ? (view && "a") : fight ? view : k} onChange={onView} fight={fight} />
        {same && !fight && (
          <b className="track-sym">
            <CoinToken sym={side.market.symbol} size={30} /> {side.market.symbol}
          </b>
        )}
        <Quote symbol={side.market.symbol} />
      </div>
      <PriceChart key={side.market.symbol} symbol={side.market.symbol} bet={now < clashEnd(c) ? { up: side.up, start: Number(c.start_ts), end: clashEnd(c) } : undefined} />
    </>
  );
}

/** Minutes to go: another fight, one that is already on. The clock in the top bar leads back. */
function Meanwhile({ c, now }: { c: Clash; now: number }) {
  const list = useClashes();
  const on = (list.data ?? []).find((x) => x.id !== c.id && phaseOf(x, now) === "live" && clashEnd(x) - now > 20);
  return on ? <OtherFight key={String(on.id)} on={on} same={on.creator === c.creator && on.joiner === c.joiner} now={now} /> : null;
}
function OtherFight({ on, same, now }: { on: Clash; /** The same two as on this page. */ same: boolean; now: number }) {
  const names = useNames();
  const { aNow: a, bNow: b } = useRace(on, now);
  const [na, nb] = [on.creator, on.joiner].map((x) => bare(nameOf(names, x)));
  return (
    <Link className="meanwhile" to={`/clash/${on.id}`}>
      <LiveDot />
      <span className="grow">
        <b className="lines-1">
          Live now: {same ? "their last fight" : `${na} vs ${nb}`}, #{String(on.id)}
        </b>
        <span className="lines-1">
          {a !== null && b !== null && a !== b ? `${a > b ? na : nb} leads, ` : ""}
          {on.a.market.symbol} <i className={on.a.up ? "up" : "down"}>{on.a.up ? "▲" : "▼"}</i> against {on.b.market.symbol} <i className={on.b.up ? "up" : "down"}>{on.b.up ? "▲" : "▼"}</i>
        </span>
      </span>
      <b className="num">{clock(clashEnd(on) - now)}</b>
    </Link>
  );
}

/** A sticker over the ring: one tap throws it, and both fighters and everybody watching see it. */
function Throw({ clash }: { clash: string }) {
  const w = useWallet();
  const act = useAct();
  const talk = useTalk();
  return (
    <div className="throw" role="group" aria-label="Throw a sticker over the ring">
      {TAUNTS.map((id) => {
        const s = stickerById(id)!;
        return (
          <button key={id} aria-label={`Throw ${s.name}`} onClick={act(async (who) => void (await talk(who, () => social.act("taunt.throw", { clash, sticker: id }).catch(w.report))))}>
            <img src={s.src} alt="" width={48} height={48} />
          </button>
        );
      })}
    </div>
  );
}

/** A fight that never happened: the money first, then the way back in. Two who did meet bow to each other; nobody is thrown. */
function CalledOff({ c, ph, pair, children }: { c: Clash; ph: Phase; pair: ReturnType<typeof pairOf>; children: ReactNode }) {
  const names = useNames();
  const w = useWallet();
  const both = !!c.joiner;
  const locked = ph === "expired";
  const mine = c.creator === w.address || (both && c.joiner === w.address);
  return (
    <section className="off" aria-label={`Fight ${c.id}`}>
      {both && pair.b ? (
        <div className="off-ring">
          <Ring a={pair.a} b={pair.b} phase="even" pace={0.22} leads={{ a: "", b: "" }} label={`${nameOf(names, c.creator)} and ${nameOf(names, c.joiner!)} bow`} />
        </div>
      ) : (
        <img {...large(locked ? "search" : "refund")} />
      )}
      <div>
        <h2>{locked ? "No rival came" : both ? "Both stakes returned" : "Stake returned"}</h2>
        <p className="off-sum num">
          {stroopsToXlm(both ? c.stake * 2n : c.stake)} <span>XLM</span>
        </p>
        <p className="off-to">
          {locked ? "Waiting to go back to " : "Back with "}
          {mine ? "you" : both ? `${nameOf(names, c.creator)} and ${nameOf(names, c.joiner)}` : nameOf(names, c.creator)}
        </p>
        {children}
      </div>
    </section>
  );
}

/** How many browsers have this fight open, and a cheer for each corner. Everybody's cheers are seen and heard in the ring; none of them moves anybody. */
function Watching({ c, live, names, war, faces, yours, onCheer }: { c: Clash; live: boolean; yours: boolean; names: Record<string, string>; war?: ClashCard["war"]; faces: (string | undefined)[]; onCheer: (side: "a" | "b") => void }) {
  const [crowd, setCrowd] = useState<Crowd | null>(null);
  const had = useRef<Crowd | null>(null);
  useEffect(() => {
    const was = had.current;
    had.current = crowd;
    if (was && crowd) ([0, 1] as const).forEach((k) => crowd.cheers[k] > was.cheers[k] && onCheer(k ? "b" : "a"));
  }, [crowd, onCheer]);
  const beat = usePoll(() => api.watch(c.id).then((x) => (setCrowd(x), x)), [c.id], 6_000);
  if (beat.error || !crowd) return null;
  const cheer = (k: 0 | 1) => api.watch(c.id, k).then((x) => (setCrowd(x), yours || void did("cheer")), () => undefined);
  return (
    <span className="crowd">
      {live &&
        c.joiner &&
        ([c.creator, c.joiner] as string[]).map((who, k) => (
          <button key={who} className={k ? "b" : "a"} onClick={() => cheer(k as 0 | 1)} aria-label={`Cheer for ${nameOf(names, who)}, ${crowd.cheers[k]} so far`}>
            {war ? <Crest s={k ? war.b : war.a} size={26} /> : <RingFace who={who} src={faces[k]} corner={k ? "b" : "a"} size={26} />}
            <AnimatePresence mode="popLayout" initial={false}>
              <m.b key={crowd.cheers[k]} className="num" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.18 }}>
                {crowd.cheers[k]}
              </m.b>
            </AnimatePresence>
          </button>
        ))}
      <span className="num eyes" aria-label={`${crowd.watching} watching`}>
        <Icon d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" size={20} /> {crowd.watching}
      </span>
    </span>
  );
}

const usd = (n: number | null) => (n === null ? "–" : `$${formatUsd(n, 1)}`);
/** The only numbers the contract reads: one Reflector price per corner at each bell. */
export function BellPrices({ c, b, bells, start, end, times, am, bm, names }: { c: Clash; b?: Side; bells: Bells; start: number; end: number; /** What the two bells are called, where the page speaks of the viewer's own clock. */ times?: [string, string] | null; am: number | null; bm: number | null; names: Record<string, string> }) {
  const rows = [
    { who: nameOf(names, c.creator), s: c.a, p: bells.a, mv: am },
    ...(b ? [{ who: c.joiner ? nameOf(names, c.joiner) : "Open corner", s: b, p: bells.b, mv: bm }] : []),
  ];
  return (
    <section>
      <h3>Bell prices</h3>
      <div className="bells" role="table" aria-label="Reflector prices at both bells">
        <div role="row" className="bh">
          <span role="columnheader">Corner</span>
          <span role="columnheader">{times?.[0] ?? utc(start).slice(0, 5)}</span>
          <span role="columnheader">{times?.[1] ?? utc(end).slice(0, 5)}</span>
          <span role="columnheader">Score</span>
        </div>
        {rows.map((r, i) => (
          <div role="row" key={i}>
            <span role="cell" className="bw">
              <CoinToken sym={r.s.market.symbol} size={28} />
              <span>
                <b className="lines-1">{r.who}</b>
                <i className={r.s.up ? "up" : "down"}>{r.s.up ? "▲ up" : "▼ down"}</i>
              </span>
            </span>
            <span role="cell" className="num">{usd(r.p[0])}</span>
            <span role="cell" className="num">{usd(r.p[1])}</span>
            <span role="cell" className="num sc">{pct(r.mv)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Where the money is, step by step. */
function Steps({ c, ph, now }: { c: Clash; ph: Phase; now: number }) {
  const names = useNames();
  const { house } = useHouse();
  const start = Number(c.start_ts);
  const end = clashEnd(c);
  const pot = stroopsToXlm(c.stake * 2n);
  const decided = ph === "won" || ph === "draw" || ph === "void";
  const unfought = ph === "expired" || ph === "cancelled";
  const steps: { t: string; s: string; on: "done" | "now" | "next" }[] = unfought
    ? [
        { t: "Stake locked", s: `${stroopsToXlm(c.stake)} XLM from ${nameOf(names, c.creator)}`, on: "done" },
        { t: "No rival", s: `Closed at ${utc(closesAt(start))}`, on: "done" },
        { t: "Stake returned", s: ph === "expired" ? `The keeper sends it back after ${utc(start)}` : `All of it, to ${nameOf(names, c.creator)}`, on: ph === "expired" ? "now" : "done" },
      ]
    : [
        { t: "Both stakes locked", s: c.joiner ? `${pot} XLM in the contract` : `Needs a rival before ${utc(personUntil(start, botComes(house, c.stake, c.invited)))}`, on: c.joiner ? "done" : ph === "open" ? "now" : "next" },
        { t: "Opening bell", s: utc(start), on: ph === "waiting" ? "now" : c.joiner && now >= start ? "done" : "next" },
        { t: "Final bell", s: `${utc(end)}, price about 30 s later`, on: ph === "live" ? "now" : c.joiner && now >= end ? "done" : "next" },
        { t: ph === "won" ? `${nameOf(names, c.winner)} paid` : decided ? "Both refunded" : "Winner paid", s: ph === "won" ? `${pot} XLM in one transfer` : ph === "void" ? "Reflector missed a price" : ph === "draw" ? "Dead heat" : "By the contract", on: decided ? "done" : ph === "settling" ? "now" : "next" },
      ];
  return (
    <ol className="steps">
      {steps.map((s) => (
        <li key={s.t} className={s.on}>
          <b>{s.t}</b>
          <span>{s.s}</span>
        </li>
      ))}
    </ol>
  );
}

/** The payout and the contract, as links. */
function OnChain({ c }: { c: Clash }) {
  const keeper = usePoll(() => api.keeper(), [], 60_000);
  const tx = keeper.data?.log.find((l) => l.hash && l.action === `settle clash #${c.id}`)?.hash;
  return (
    <p className="links">
      {tx && (
        <a className="link" href={txUrl(tx)} target="_blank" rel="noreferrer">
          Payout transaction ↗
        </a>
      )}
      <span>
        Contract <ContractLink id={contractFor("clash", c.id)} />
      </span>
    </p>
  );
}

/** One row: the action that fits this phase and this visitor, then Share and Details. */
function Dock({ c, ph, now, open, reload, chat, mid }: { c: Clash; ph: Phase; now: number; open: (s: "details" | "share" | "post" | "join" | "chat") => void; reload: () => void; chat?: boolean; /** Between the buttons, on a desk. */ mid?: ReactNode }) {
  const w = useWallet();
  const names = useNames();
  const { house } = useHouse();
  const act = useAct();
  const st = statusOf(c.status);
  const youA = !!w.address && w.address === c.creator;
  const playing = youA || (!!w.address && w.address === c.joiner);
  const start = Number(c.start_ts);
  const end = clashEnd(c);
  const reserved = !!c.invited && c.invited !== w.address;
  const invitedMine = useMyVaults().some((s) => s.vault === c.invited);
  const canSettle = st === "Matched" && now >= end + 60;
  const canCancel = (st === "Open" && (youA || now >= start)) || (st === "Matched" && now >= end + 86400);
  const settle = act(async () => {
    await w.send(await agon.clash.settle(c.id), `Settled fight #${c.id}`);
    reload();
  });
  const cancel = act(async () => {
    await w.send(await agon.clash.cancel(c.id), `Called off fight #${c.id}`);
    reload();
  });
  const take = act(async (who) => {
    await mayPlay(c.stake);
    await w.send(await agon.clash.join(c.id, who, c.b), `Joined fight #${c.id} for ${stroopsToXlm(c.stake)} XLM`);
    reload();
  });
  const spin = w.busy ? <span className="spinner" /> : null;
  // A squad that asks for a fight takes a bot as gladly as anybody else.
  const why = nameOf(names, c.creator).endsWith("(squad)") ? undefined : missed(c, ph, now, w.address);
  const another = (
    <Link className="btn lg" to="/play/clash">
      {house?.ready ? `Fight ${RIVAL_BOT}` : "Fight"}
    </Link>
  );
  let main;
  if (canSettle)
    main = (
      <button className="btn lg" disabled={!!w.busy} onClick={settle}>
        {spin} Settle now
      </button>
    );
  else if (why)
    main = (
      <>
        <span className="dock-note why">{why}</span>
        <Link className="btn lg" to={`/play/clash?instead=${c.id}`}>
          Challenge them
        </Link>
      </>
    );
  else if (ph === "won" || ph === "draw" || ph === "void") main = <Rematch c={c} playing={playing} />;
  else if (ph === "expired" && !youA) main = another;
  else if (ph === "expired")
    main = (
      <button className="btn lg" disabled={!!w.busy} onClick={cancel}>
        {spin} Send the stake back
      </button>
    );
  else if (ph === "cancelled")
    main = (
      <Link className="btn lg" to={`/play/clash?rematch=${c.id}`}>
        Rematch
      </Link>
    );
  else if (ph === "open" && youA)
    main = (
      <>
        <CopyLink label={<Fit desk="Copy challenge link" phone="Copy link" />} main />
        <span className="dock-note">{c.invited ? (houseName(c.invited) ? `${houseName(c.invited)} is on the way` : `Only ${nameOf(names, c.invited)} can join`) : "Waiting for a rival"}</span>
      </>
    );
  else if (ph === "open" && reserved && invitedMine) main = <AcceptWar c={c} />;
  else if (ph === "open" && reserved) main = <span className="dock-note">Reserved for {names[c.invited!] ? nameOf(names, c.invited) : short(c.invited!)}</span>;
  else if (ph === "open")
    main = c.b_open ? (
      <button className="btn lg" onClick={() => open("join")}>
        <Fit desk={`Take the corner for ${stroopsToXlm(c.stake, 0)} XLM`} phone={`Take it for ${stroopsToXlm(c.stake, 0)} XLM`} />
      </button>
    ) : (
      <button className="btn lg" disabled={!!w.busy} onClick={take}>
        {spin} <Fit desk={`Lock ${stroopsToXlm(c.stake)} XLM and fight`} phone={`Fight for ${stroopsToXlm(c.stake, 0)} XLM`} />
      </button>
    );
  else
    main = playing ? (
      <CopyLink label="Copy link to watch" main />
    ) : (
      another
    );
  return (
    <section className="dock" aria-label="What you can do">
      {main}
      {canCancel && !why && !(ph === "expired" && youA) && w.address && (
        <button className="btn ghost" disabled={!!w.busy} onClick={cancel}>
          {ph === "expired" ? <Fit desk="Send the stake back" phone="Send back" /> : st === "Open" ? <Fit desk="Cancel and refund" phone="Cancel" /> : "Refund"}
        </button>
      )}
      {mid}
      <span className="dock-end">
        {chat && <More label="Chat" d="M4 5h16v11H9l-5 4z" onClick={() => open("chat")} />}
        <More label="Share" d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6" onClick={() => open("share")} />
        <More label="Details" d="M5 7h14M5 12h14M5 17h9" onClick={() => open("details")} />
      </span>
    </section>
  );
}

/** Two buttons and three pictures share one row on a phone, so the words are shorter there. */
const Fit = ({ desk, phone }: { desk: string; phone: string }) => (
  <>
    <span className="on-desk">{desk}</span>
    <span className="on-phone">{phone}</span>
  </>
);
/** Hears a channel whose column is closed, so the first message opens it. */
function Listen({ channel }: { channel: string }) {
  useThread(channel);
  return null;
}

/** A second action: its word on a desk, its picture on a phone. */
export const More = ({ label, d, onClick }: { label: string; d: string; onClick: () => void }) => (
  <button className="btn ghost more-btn" aria-label={label} onClick={onClick}>
    <Icon d={d} size={22} />
    <span>{label}</span>
  </button>
);

/** Same coin, same stake, same rival, one tap. */
function Rematch({ c, playing }: { c: Clash; playing: boolean }) {
  const w = useWallet();
  const now = useNow();
  const open = useOpenClash();
  const list = useClashes(w.activity.length, 8_000);
  const pair = [c.creator, c.joiner];
  const next = (list.data ?? []).find((x) => x.id > c.id && ["open", "waiting", "live"].includes(phaseOf(x, now)) && pair.includes(x.creator) && (pair.includes(x.joiner ?? "") || pair.includes(x.invited ?? "")) && x.creator !== (x.joiner ?? x.invited));
  const terms = playing && w.address ? rematchTerms(c, w.address) : null;
  if (next)
    return (
      <Link className="btn lg" to={`/clash/${next.id}`}>
        {next.invited === w.address && phaseOf(next, now) === "open" ? <Fit desk={`Accept the rematch · ${clock(closesAt(next.start_ts) - now)}`} phone={`Accept · ${clock(closesAt(next.start_ts) - now)}`} /> : "Go to the rematch"}
      </Link>
    );
  if (terms)
    return (
      <>
        <button className="btn lg" disabled={!!w.busy} onClick={() => open(terms).catch(w.report)}>
          {w.busy ? <span className="spinner" /> : null} Rematch
        </button>
        <Link className="btn ghost" to={`/play/clash?rematch=${c.id}`}>
          <Fit desk="Change terms" phone="Change" />
        </Link>
      </>
    );
  return (
    <Link className="btn lg" to={`/play/clash?rematch=${c.id}`}>
      Fight
    </Link>
  );
}

/** `again`: whoever opens it sees the fight before the result. */
export function CopyLink({ label, main, again }: { label: ReactNode; main?: boolean; again?: boolean }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 2_000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button className={`btn ${main ? "lg" : "ghost"}`} onClick={() => navigator.clipboard.writeText(`${location.origin}${location.pathname}${again ? "?again" : ""}`).then(() => setCopied("yes"), () => setCopied("no"))}>
      {copied === "yes" ? "Link copied" : copied === "no" ? "Copy the address bar" : label}
    </button>
  );
}

function PriceCard({ side, start, end, now, stored, h = 200 }: { side: Side; start: number; end: number; now: number; stored: boolean; h?: number }) {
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
    <div className="records">
      <div className="records-h">
        <CoinToken sym={side.market.symbol} size={24} />
        <b>{side.market.symbol} / USD</b>
        <span className="src ring">Reflector</span>
      </div>
      {hist.error ? (
        <ErrorBox error={hist.error} onRetry={hist.reload} />
      ) : hist.data && vals.length < 2 ? (
        <p className="quiet-line">
          {!over
            ? "Reflector has no price here yet."
            : stored
              ? "Too old for Reflector's history. The contract kept both bell prices."
              : "Too old for Reflector's history."}
        </p>
      ) : (
        <AreaChart values={vals} labels={pts.map((p) => utc(p.timestamp))} startAt={idx < 0 ? vals.length - 1 : idx} h={h} ariaLabel={`${side.market.symbol} price over ${vals.length} Reflector records${idx < 0 ? "" : "; the dashed line is the start price"}`} />
      )}
    </div>
  );
}

/** The other corner of an open challenge: any coin, either way. */
function JoinPick({ c, onDone }: { c: Clash; onDone: () => void }) {
  const w = useWallet();
  const act = useAct();
  const [sym, setSym] = useState(c.a.market.symbol === "BTC" ? "ETH" : "BTC");
  const [up, setUp] = useState(true);
  const offer = useOffer();
  const offered = (s: string) => offer.ok(c.a.market.symbol, s, c.rounds);
  const join = act(async (who) => {
    await mayPlay(c.stake);
    await w.send(await agon.clash.join(c.id, who, { market: { feed: market(sym).feed, symbol: sym }, up }), `Joined fight #${c.id} for ${stroopsToXlm(c.stake)} XLM`);
    onDone();
  });
  return (
    <>
      <CallPick symbol={sym} onSymbol={setSym} offered={offered} up={up} onUp={setUp} label="Your coin" bet={{ start: Number(c.start_ts), end: clashEnd(c) }} />
      <button className="btn lg block" disabled={!!w.busy || !offered(sym)} onClick={join}>
        {w.busy ? <span className="spinner" /> : null} {offered(sym) ? `Lock ${stroopsToXlm(c.stake)} XLM and fight` : notToday(offer, sym)}
      </button>
      <SignNote />
    </>
  );
}

/** The result card, drawn by the server from the settled clash. */
function Card({ c }: { c: Clash }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <ErrorBox error={`The card needs the ${PRODUCT} server. Try again soon.`} />;
  return <img className="share-card" src={api.pictureUrl(c.id)} alt={`Fight #${c.id}, as a chat shows it`} onError={() => setFailed(true)} width={1200} height={630} />;
}

function Rules({ c, start, end }: { c: Clash; start: number; end: number }) {
  return (
    <details className="fold">
      <summary>How it is scored</summary>
      <p>
        Score = the coin's % move from {utc(start)} to {utc(end)}, flipped for a down call. Both prices are Reflector's, read by the contract itself, and each is the average of the five minutes before its bell.
      </p>
      <p>Nobody can join later than four minutes before the opening bell. After that, its price starts to show.</p>
      <p>The higher score takes both stakes. A tie or a missing price returns them.</p>
      <p>Reflector publishes every five minutes, so that is the shortest fight.</p>
      {c.stale && <ErrorBox error="Reflector missed a price, so both stakes went back." />}
    </details>
  );
}
