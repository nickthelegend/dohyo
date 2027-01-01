import { actions } from "../lib/action";
/**
 * One Live bout, from the open corner to the payment. Everybody who looks sees the same signed prices that the contract
 * pays by: the lines, the ring and the two percentages all come from them (lib/signed.ts).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { DEPLOYMENT, LIVE, LIVE_COINS, bellScore, statusOf, stroopsToXlm, txUrl, type LiveBout } from "@dohyo/sdk";
import { large } from "../art";
import { pairOf } from "../fighters";
import { Ring, type RingHandle } from "../bout/Ring";
import { agon } from "../lib/arena";
import { houseName } from "../lib/demo";
import { feel } from "../lib/feel";
import { hhmm } from "../lib/hooks";
import { mayPlay } from "../lib/limits";
import { livePull, liveRace, percent, sceneOf, warmUpRace } from "../lib/livebout";
import { usePicture } from "../lib/names";
import { pct } from "../lib/pct";
import { useQuote } from "../lib/prices";
import { api } from "../lib/server";
import { QUIET, useSeconds, useSigned } from "../lib/signed";
import { FOR_FRIEND, livePath, useBotPick, useFinish, useLiveBout, useLiveList, useOpenLive, usePayment } from "../lib/useLive";
import { useWallet } from "../lib/wallet";
import { BoutStage, botWhy, xlmOf } from "../components/BoutStage";
import { CheckBout } from "../components/CheckBout";
import { ContractLink, ErrorBox, bare, nameOf, useHouse, useNames } from "../components/common";
import { CoinChips } from "../components/Desk";
import { useAct } from "../components/join";
import { Loading } from "../components/Loading";
import { PriceChart, Quote } from "../components/PriceChart";
import { Race } from "../components/Race";
import { Sheet } from "../components/sheet";
import { Bar } from "../components/shell";
import { CoinToken, LiveDot } from "../components/ui";
import { CopyLink, More } from "./ClashPage";
import { LAST_MINUTES } from "./LiveLobby";

/** Exchanges as people write them. */
const EXCHANGE: Record<string, string> = { KRAKEN: "Kraken", OKX: "OKX", GATE: "Gate" };

export default function LivePage() {
  const { opener = "", n = "" } = useParams();
  const named = /^[CG][A-Z2-7]{55}$/.test(opener) && /^\d{1,9}$/.test(n) && Number(n) > 0;
  return named ? <Loads key={`${opener}:${n}`} opener={opener} n={Number(n)} /> : <Nobody error="There is no such bout." />;
}
const Nobody = ({ error, onRetry }: { error: string; onRetry?: () => void }) => (
  <div className="screen">
    <Bar back="/play/live" title="Live" />
    <div className="wrap">
      <ErrorBox error={error} onRetry={onRetry} />
    </div>
  </div>
);
function Loads({ opener, n }: { opener: string; n: number }) {
  const b = useLiveBout(opener, n);
  if (b.data) return <Bout b={b.data} reload={b.reload} />;
  // Trying again brings no bout that was never opened.
  if (b.error) return /NoSuchBout/.test(b.error) ? <Nobody error="There is no such bout." /> : <Nobody error={b.error} onRetry={b.reload} />;
  return <Loading label="Loading the bout" />;
}

function Bout({ b, reload }: { b: LiveBout; reload: () => void }) {
  const w = useWallet();
  const names = useNames();
  const { house } = useHouse();
  const [q] = useSearchParams();
  const st = statusOf(b.status);
  const over = st !== "Open" && st !== "Matched";
  const now = useSeconds(!over);
  const saved = w.activity.some((x) => x.liveOpener === b.a);
  const you = w.guest === b.a || saved ? b.a : w.address;
  const yours = !!you && (you === b.a || you === b.b);
  const friend = q.has(FOR_FRIEND);
  const [sheet, setSheet] = useState<"share" | "details" | null>(null);

  // A bout kept for a friend stays kept, also after our server was started anew.
  useEffect(() => {
    if (!friend || st !== "Open" || you !== b.a) return;
    const keep = () => void api.holdLive(b.a, b.n).catch(() => undefined);
    keep();
    const t = setInterval(keep, 60_000);
    return () => clearInterval(t);
  }, [friend, st, you, b.a, b.n]);
  const late = useFinish(b, reload);
  const paid = usePayment("live", b);

  /* ---- who stands there, and with what ---- */
  const pick = useBotPick(b);
  const bot = pick && house?.bots.find((x) => x.name === pick.bot)?.address;
  const rival = b.b ?? bot ?? undefined;
  const coin = b.b_coin ?? (bot ? pick.coin : undefined);
  const scene = sceneOf(b, now, !!coin);
  const [pa, pb] = [usePicture(b.a), usePicture(rival)];
  const [ha, hb] = [houseName(b.a), houseName(rival)];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pair = useMemo(() => pairOf(b.a, rival, { a: pa, b: pb }), [b.a, rival, pa, pb, ha, hb]);
  const ring = useRef<RingHandle>(null);
  const label = (who?: string) => (who && who === you ? "You" : bare(nameOf(names, who)));

  /* ---- the signed prices ---- */
  const [start, end] = [Number(b.start_ts), Number(b.end_ts)];
  const ticks = useSigned(start, end, !over);
  // The minutes before the start say how lively the two are, and that is how far the ring moves for a given gap.
  const [since] = useState(() => Math.floor(Date.now() / 1000) - 240);
  const from = start ? start - 240 : since;
  const before = useSigned(over ? 0 : from, start || Infinity, !over && (!start || now < start));
  const race = useMemo(() => liveRace(b, ticks), [b, ticks]);
  const waiting = scene === "picked" || scene === "ready";
  const minute = useMemo(() => {
    const last = before.at(-1)?.at;
    return waiting && coin && last ? warmUpRace(b.a_coin, coin, before.filter((t) => t.at >= last - LIVE.length)) : null;
  }, [waiting, before, b.a_coin, coin]);
  const pull = useMemo(() => (coin && !waiting ? livePull(before, b.a_coin, coin) : null), [before, waiting, b.a_coin, coin]);
  const dark = scene === "live" ? now - start > QUIET && now - (ticks.at(-1)?.at ?? start) > QUIET : scene === "paying" && late;

  const shown = useRef(scene);
  useEffect(() => {
    const was = shown.current;
    shown.current = scene;
    if (yours && was !== scene && scene === "won" && ["live", "paying"].includes(was)) feel(b.winner === you ? "win" : "lose");
  }, [scene, yours, you, b.winner]);

  const joins = st === "Open" && you !== b.a && !coin;
  const [mine, setMine] = useState<string>(() => LIVE_COINS.find((c) => c !== b.a_coin)!);
  const done = scene === "won" || scene === "even";
  const corner = (who: string | undefined, side: "a" | "b") => ({ who, name: label(who), face: pair[side]?.face });

  return (
    <div className="screen clash bout-page">
      <div className="room-cols">
        <div className="clash-main">
          <Bar back="/play/live" title="Live" />
          {scene === "back" ? (
            <Returned b={b} pair={pair} yours={yours} label={label}>
              <Again b={b} you={you} />
            </Returned>
          ) : (
            <>
              <div className="fight-pic">
                <BoutStage
                  a={b.a} b={rival} coins={[b.a_coin, coin]} stake={b.stake} winner={b.winner} scene={scene} race={race} left={(scene === "ready" ? start : end) - now}
                  why={pick?.move} late={late} you={you} pair={pair} pull={pull} paid={paid} ring={ring}
                />
                <section className="track" aria-label={scene === "open" ? "The price now" : waiting ? "The last minute" : "The race"}>
                  {scene === "open" || !coin ? (
                    <Now coin={joins ? mine : b.a_coin} onCoin={joins ? setMine : undefined} not={b.a_coin} />
                  ) : (
                    <>
                      <div className="track-coin over">
                        <span className={`track-says ${dark ? "gold" : ""}`} role={dark ? "status" : undefined}>
                          {waiting ? "Last minute" : dark ? "Prices are late" : done ? `${LIVE.length} seconds` : <><LiveDot /> {Object.values(EXCHANGE).join(" · ")}</>}
                        </span>
                      </div>
                      <Race race={minute ?? race} start={minute ? 0 : start} secs={minute ? "ago" : "in"} live={scene === "live" || waiting} head mark a={corner(b.a, "a")} b={corner(rival, "b")} />
                    </>
                  )}
                </section>
              </div>
              <Dock>
                {scene === "open" ? (
                  joins ? (
                    <Join b={b} coin={mine} onDone={reload} />
                  ) : (
                    <TakeBack b={b} friend={friend || !house?.ready} onDone={reload} />
                  )
                ) : done ? (
                  <Again b={b} you={you} />
                ) : (
                  <span className="dock-note">
                    {scene === "picked" ? "Its stake is on the way" : scene === "ready" ? "Both picks are locked" : scene === "paying" && late ? `No price by ${hhmm(end + LIVE.tooLate)}? Both stakes go back` : `Best coin gets ${xlmOf(b.stake * 2n)} XLM`}
                  </span>
                )}
                {done && (
                  <span className="dock-end">
                    <More label="Share" d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6" onClick={() => setSheet("share")} />
                    <More label="Details" d="M5 7h14M5 12h14M5 17h9" onClick={() => setSheet("details")} />
                  </span>
                )}
              </Dock>
            </>
          )}
        </div>
      </div>
      <Sheet small open={sheet === "share"} onClose={() => setSheet(null)} title="Share the bout">
        <CopyLink label="Copy link" main />
      </Sheet>
      <Sheet open={sheet === "details"} onClose={() => setSheet(null)} title={`${hhmm(start)}, ${LIVE.length} seconds`}>
        <Exchanges b={b} />
        <CheckBout bout={b} />
        {pick && <p className="bot-said num">{`${pick.bot} picked ${pick.coin}. ${botWhy(pick.move)}`}</p>}
        <p className="links">
          {paid && (
            <a className="link" href={txUrl(paid)} target="_blank" rel="noreferrer">
              Payout transaction ↗
            </a>
          )}
          <span>
            Contract <ContractLink id={DEPLOYMENT.live!} />
          </span>
        </p>
      </Sheet>
    </div>
  );
}
const Dock = ({ children }: { children: ReactNode }) => (
  <section className="dock" aria-label="What you can do">
    {children}
  </section>
);

/** What decided: each exchange's own two moves, and under them the middle one of each, which is the score. */
function Exchanges({ b }: { b: LiveBout }) {
  const row = (name: string, a: number, other: number, last = false) => (
    <div role="row" key={name} className={last ? "sum" : undefined}>
      <span role="cell">{name}</span>
      <span role="cell" className="num">{pct(a)}</span>
      <span role="cell" className="num">{pct(other)}</span>
    </div>
  );
  return (
    <div className="exchanges" role="table" aria-label="How far each coin went">
      <div role="row" className="eh">
        <span role="columnheader">Exchange</span>
        <span role="columnheader"><CoinToken sym={b.a_coin} size={22} /> {b.a_coin}</span>
        <span role="columnheader"><CoinToken sym={b.b_coin!} size={22} /> {b.b_coin}</span>
      </div>
      {b.seen.map((s) => row(EXCHANGE[s.name] ?? s.name, percent(bellScore(s.a_start, s.a_end, true)), percent(bellScore(s.b_start, s.b_end, true))))}
      {row(b.seen.length > 2 ? "Middle one" : "Between both", percent(b.a_score), percent(b.b_score), true)}
    </div>
  );
}

/** The price of now, until somebody has joined: your coin's, or the one you are about to pick. */
function Now({ coin, onCoin, not }: { coin: string; onCoin?: (c: string) => void; not: string }) {
  const priced = useLiveList(onCoin ? 10_000 : 0).data?.coins;
  useQuote(coin);
  return (
    <>
      {onCoin ? (
        <CoinChips value={coin} onChange={onCoin} coins={LIVE_COINS} offered={(c) => c !== not && (!priced?.length || priced.includes(c))} label="Your coin" />
      ) : (
        <div className="track-coin">
          <b className="track-sym">
            <CoinToken sym={coin} size={30} /> {coin}
          </b>
          <Quote symbol={coin} />
        </div>
      )}
      <PriceChart key={coin} symbol={coin} {...LAST_MINUTES} />
    </>
  );
}

function Join({ b, coin, onDone }: { b: LiveBout; coin: string; onDone: () => void }) {
  const w = useWallet();
  const act = useAct();
  const stake = xlmOf(b.stake);
  if (w.balance !== null && w.balance < b.stake)
    return (
      <button className="btn lg" disabled={!!w.busy} onClick={() => void actions.run(() => w.topUp()).catch(() => undefined)}>
        {w.busy ? <span className="spinner" /> : null}
        <span className="two">
          Get test XLM
          <i className="pays num">You have {stroopsToXlm(w.balance, 2)}</i>
        </span>
      </button>
    );
  const join = act(async (who) => {
    await mayPlay(b.stake);
    await w.send(await agon.live.join(b.a, b.n, who, coin), `Joined a Live bout with ${coin} for ${stake} XLM`);
    onDone();
  });
  return (
    <button className="btn lg" disabled={!!w.busy} onClick={join}>
      {w.busy ? <span className="spinner" /> : null}
      <span className="two">
        Fight for {stake} XLM
        <i className="pays num">Winner gets {xlmOf(b.stake * 2n)} XLM</i>
      </span>
    </button>
  );
}

function TakeBack({ b, friend, onDone }: { b: LiveBout; friend: boolean; onDone: () => void }) {
  const w = useWallet();
  const act = useAct();
  const back = b.a === w.guest ? () => void actions.run(() => w.reclaimGuest().then(onDone, w.report)) : act(async (who) => {
    await w.send(await agon.live.takeBack(who), `Took back ${xlmOf(b.stake)} XLM`);
    onDone();
  });
  return (
    <>
      {friend ? <CopyLink label="Copy link" main /> : <span className="dock-note">A bot answers in seconds</span>}
      <button className="btn ghost" disabled={!!w.busy} onClick={back}>
        {w.busy ? <span className="spinner" /> : null} Take it back
      </button>
    </>
  );
}

/** Once more with the same coin and stake, or with others. */
function Again({ b, you }: { b: LiveBout; you: string | null }) {
  const w = useWallet();
  const act = useAct();
  const open = useOpenLive();
  const nav = useNavigate();
  const yours = !!you && (you === b.a || you === b.b);
  if (w.guest === b.a)
    return (
      <>
        <button className="btn lg" disabled={!!w.busy || w.restoring} onClick={() => void actions.run(() => w.guestFight(b.a_coin, Number(b.stake) / 1e7).then((next) => nav(livePath(next)), w.report))}>
          {w.busy === "Test key in this browser" && <span className="spinner" />} Again
        </button>
        <button className="btn ghost save-test" disabled={!!w.busy || w.restoring} onClick={() => void actions.run(() => w.saveGuest()).catch(w.report)}>
          {w.busy && <span className="spinner" />}
          <span className="two">
            {w.address ? "Save to my account" : "Save it with a passkey"}
            <i className="pays">Move available test XLM</i>
          </span>
        </button>
      </>
    );
  if (!yours)
    return (
      <Link className="btn lg" to="/play/live">
        Fight
      </Link>
    );
  const [coin, rival] = you === b.a ? [b.a_coin, b.b] : [b.b_coin!, b.a];
  const stake = Number(b.stake) / 1e7;
  return (
    <>
      <button className="btn lg" disabled={!!w.busy} onClick={act((who) => open({ coin, stake, friend: !!rival && !houseName(rival) }, who))}>
        {w.busy ? <span className="spinner" /> : null} Again
      </button>
      <Link className="btn ghost" to={`/play/live?coin=${coin}&stake=${stake}`}>
        Change
      </Link>
    </>
  );
}

const WHY: Record<string, string> = { NoPrice: "Two exchanges had no price", TooLate: "The prices never came" };
/** The money first, then why, then the way back in. Two who did meet bow to each other; nobody is thrown. */
function Returned({ b, pair, yours, label, children }: { b: LiveBout; pair: ReturnType<typeof pairOf>; yours: boolean; label: (who?: string) => string; children: ReactNode }) {
  const both = !!b.b;
  return (
    <section className="off" aria-label="Live bout">
      {both && pair.b ? (
        <div className="off-ring">
          <Ring a={pair.a} b={pair.b} phase="even" pace={0.22} leads={{ a: "", b: "" }} label={`${label(b.a)} and ${label(b.b)} bow`} />
        </div>
      ) : (
        <img {...large("refund")} />
      )}
      <div>
        <h2>{both ? "Both stakes returned" : "Stake returned"}</h2>
        <p className="off-sum num">
          {xlmOf(both ? b.stake * 2n : b.stake)} <span>XLM</span>
        </p>
        <p className="off-to">{both ? WHY[statusOf(b.status)] : `Back with ${yours ? "you" : label(b.a)}`}</p>
        <Dock>{children}</Dock>
      </div>
    </section>
  );
}
