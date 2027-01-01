import { actions } from "../lib/action";
/**
 * One quick bout, from the open corner to the payment. Everything on it comes from the contract: the page only shows
 * what has been decided, and it shows it once in fourteen seconds, as a fight.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { DEPLOYMENT, QUICKNET, QUICK_COINS, RESOLUTION, priceToNumber, statusOf, stroopsToXlm, txUrl, type QuickBout } from "@dohyo/sdk";
import { large } from "../art";
import { pairOf } from "../fighters";
import { useAgain } from "../bout/again";
import { Ring, type RingHandle } from "../bout/Ring";
import { Icon } from "../chat/Message";
import { agon } from "../lib/arena";
import { houseName } from "../lib/demo";
import { feel } from "../lib/feel";
import { useMedia, useNow } from "../lib/hooks";
import { mayPlay } from "../lib/limits";
import type { Race as RaceData } from "../lib/live";
import { usePicture } from "../lib/names";
import { useQuote } from "../lib/prices";
import { asFight, foughtAt, quickPull, quickRace, quickWay, sceneOf } from "../lib/quick";
import { api } from "../lib/server";
import { quickPath, FOR_FRIEND, GIVES_UP, hasSeen, noteSeen, useDrawnMinutes, useFinish, useOpenQuick, usePayment, useQuickBout, xlmOf, type Missing } from "../lib/useQuick";
import { useWallet } from "../lib/wallet";
import { ContractLink, ErrorBox, bare, nameOf, useHouse, useNames } from "../components/common";
import { Loading } from "../components/Loading";
import { CoinChips } from "../components/Desk";
import { Drum } from "../components/Drum";
import { PriceChart, Quote } from "../components/PriceChart";
import { QuickStage } from "../components/QuickStage";
import { Race } from "../components/Race";
import { useAct } from "../components/join";
import { CheckBout } from "../components/CheckBout";
import { Sheet } from "../components/sheet";
import { Bar } from "../components/shell";
import { CoinToken } from "../components/ui";
import { BellPrices, CopyLink, More } from "./ClashPage";
import { LAST_DAY } from "./QuickLobby";

/** Seconds the drawn five minutes take on the screen. */
const LONG = 10;
const NO_RACE: RaceData = { a: [], b: [], aNow: null, bNow: null, final: false, span: RESOLUTION, line: false };

export default function QuickPage() {
  const { opener = "", n = "" } = useParams();
  const named = /^[CG][A-Z2-7]{55}$/.test(opener) && /^\d{1,9}$/.test(n) && Number(n) > 0;
  return named ? <Loads key={`${opener}:${n}`} opener={opener} n={Number(n)} /> : <Nobody error="There is no such bout." />;
}
const Nobody = ({ error, onRetry }: { error: string; onRetry?: () => void }) => (
  <div className="screen">
    <Bar back="/play/quick" title="Quick" />
    <div className="wrap">
      <ErrorBox error={error} onRetry={onRetry} />
    </div>
  </div>
);
function Loads({ opener, n }: { opener: string; n: number }) {
  const b = useQuickBout(opener, n);
  const { restoring } = useWallet();
  // Your own account needs a moment to come back after a reload. Until then an ending you haven't seen stays unseen.
  const whose = restoring && !!b.data && b.data.over_at > 0n && !hasSeen(b.data);
  if (b.data && !whose) return <Bout b={b.data} reload={b.reload} />;
  // Trying again brings no bout that was never opened.
  if (b.error) return /NoSuchBout/.test(b.error) ? <Nobody error="There is no such bout." /> : <Nobody error={b.error} onRetry={b.reload} />;
  return <Loading label="Loading the bout" />;
}

function Bout({ b, reload }: { b: QuickBout; reload: () => void }) {
  const w = useWallet();
  const names = useNames();
  const now = useNow();
  const { house } = useHouse();
  const [q] = useSearchParams();
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const st = statusOf(b.status);
  const over = st === "Won" || st === "Even";
  const saved = w.activity.some((x) => x.quickOpener === b.a);
  const you = w.guest === b.a || saved ? b.a : w.address;
  const yours = !!you && (you === b.a || you === b.b);
  const friend = q.has(FOR_FRIEND);
  const [sheet, setSheet] = useState<"share" | "details" | null>(null);

  // A bout kept for a friend stays kept, also after our server was started anew.
  useEffect(() => {
    if (!friend || st !== "Open" || you !== b.a) return;
    const keep = () => void api.holdQuick(b.a, b.n).catch(() => undefined);
    keep();
    const t = setInterval(keep, 60_000);
    return () => clearInterval(t);
  }, [friend, st, you, b.a, b.n]);
  const missing = useFinish(b, reload);
  const paid = usePayment(b);

  /* ---- the drawn minutes, once they are drawn ---- */
  const rows = useDrawnMinutes(b);
  const race = useMemo(() => quickRace(b, rows.a, rows.b) ?? NO_RACE, [b, rows.a, rows.b]);
  const fight = useMemo(() => asFight(b), [b]);
  const pull = useMemo(() => quickPull(b, rows.a, rows.b), [b, rows.a, rows.b]);
  const way = useMemo(() => quickWay(b, rows.a, rows.b), [b, rows.a, rows.b]);
  // Whoever was here before the number sees the draw first, and so does a player who comes back and hasn't seen it.
  const [auto] = useState(() => st === "Open" || st === "Matched" || (q.has("again") && !still));
  const [first] = useState(() => auto || !hasSeen(b));
  const again = useAgain(fight, race, first && (auto || yours), { long: LONG, ready: over });
  const view = over ? again.view : null;
  const start = Number(b.start_ts);
  const scene = sceneOf(b, view?.now ?? null);
  const [landed, setLanded] = useState<number | null>(null);
  useEffect(() => setLanded(scene === "draw" ? performance.now() : null), [again.n, scene === "draw"]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useRef(scene);
  useEffect(() => {
    const was = shown.current;
    shown.current = scene;
    if (scene !== "won" && scene !== "even") return;
    noteSeen(b);
    if (yours && was !== scene && scene === "won") feel(b.winner === you ? "win" : "lose");
  }, [scene, b, yours, you]);

  /* ---- who stands there ---- */
  const [pa, pb] = [usePicture(b.a), usePicture(b.b)];
  const [ha, hb] = [houseName(b.a), houseName(b.b)];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pair = useMemo(() => pairOf(b.a, b.b, { a: pa, b: pb }), [b.a, b.b, pa, pb, ha, hb]);
  const ring = useRef<RingHandle>(null);
  const label = (who?: string) => (who && who === you ? "You" : bare(nameOf(names, who)));
  const joins = st === "Open" && you !== b.a;
  const [coin, setCoin] = useState<string>(() => QUICK_COINS.find((c) => c !== b.a_coin)!);
  const done = scene === "won" || scene === "even";
  const when = start ? foughtAt(b) : null;

  return (
    <div className="screen clash quick-page">
      <div className="room-cols">
        <div className="clash-main">
          <Bar back="/play/quick" title="Quick" />
          {scene === "back" ? (
            <Returned b={b} pair={pair} yours={yours} label={label}>
              <Again b={b} you={you} />
            </Returned>
          ) : (
            <>
              <div className="fight-pic">
                <QuickStage b={b} scene={scene} at={view?.now ?? start} race={view?.race ?? race} landed={landed} missing={scene === "drawing" && st === "Matched" ? missing : null} you={you} pair={pair} pull={pull} way={way} paid={paid} ring={ring} />
                <section className="track" aria-label={scene === "open" ? "The price now" : scene === "drawing" || scene === "draw" ? "The last day" : "The drawn minutes"}>
                  {scene === "open" ? (
                    <Live coin={joins ? coin : b.a_coin} onCoin={joins ? setCoin : undefined} not={b.a_coin} />
                  ) : scene === "drawing" || scene === "draw" ? (
                    <Drum b={b} landed={landed} />
                  ) : (
                    <>
                      <div className="track-coin over">
                        {done && again.can && (
                          <button className="btn ghost sm replay" onClick={again.play}>
                            <Icon d="M8 5v14l11-7z" size={18} /> Watch again
                          </button>
                        )}
                        <span className="replay-day num">
                          {done ? when!.date : when!.day}
                        </span>
                      </div>
                      <Race
                        race={view?.race ?? race}
                        start={start}
                        live={!!view?.live}
                        head
                        falls={!b.rise}
                        mark
                        a={{ who: b.a, name: label(b.a), face: pair.a.face }}
                        b={{ who: b.b, name: label(b.b), face: pair.b?.face }}
                      />
                    </>
                  )}
                </section>
              </div>
              <Dock>
                {scene === "open" ? (
                  joins ? (
                    <Join b={b} coin={coin} onDone={reload} />
                  ) : (
                    <TakeBack b={b} friend={friend || !house?.ready} onDone={reload} />
                  )
                ) : done ? (
                  <Again b={b} you={you} />
                ) : st === "Matched" ? (
                  <span className="dock-note">{missing ? <GivesUp b={b} now={now} missing={missing} /> : "About half a minute"}</span>
                ) : (
                  <button className="btn lg ghost" onClick={again.stop}>
                    Skip
                  </button>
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
        <CopyLink label="Copy link" main again={again.can} />
      </Sheet>
      <Sheet open={sheet === "details"} onClose={() => setSheet(null)} title={when ? `${when.day}, ${when.from}` : "Quick bout"}>
        <CheckBout bout={b} />
        <BellPrices
          c={fight}
          b={fight.b}
          bells={{ a: [priceToNumber(b.a_start), priceToNumber(b.a_end)], b: [priceToNumber(b.b_start), priceToNumber(b.b_end)] }}
          start={start}
          end={start + RESOLUTION}
          times={when && [when.from, when.to]}
          am={race.aNow}
          bm={race.bNow}
          names={names}
        />
        <p className="links">
          {paid && (
            <a className="link" href={txUrl(paid)} target="_blank" rel="noreferrer">
              Payout transaction ↗
            </a>
          )}
          <a className="link" href={`https://api.drand.sh/${QUICKNET.chainHash}/public/${b.draw_round}`} target="_blank" rel="noreferrer">
            Drand round {String(b.draw_round)} ↗
          </a>
          <span>
            Contract <ContractLink id={DEPLOYMENT.quick!} />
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

/** The price of now, until somebody has joined: your coin's, or the one you are about to pick. */
function Live({ coin, onCoin, not }: { coin: string; onCoin?: (c: string) => void; not: string }) {
  useQuote(coin);
  return (
    <>
      {onCoin ? (
        <CoinChips value={coin} onChange={onCoin} coins={QUICK_COINS} offered={(c) => c !== not} label="Your coin" />
      ) : (
        <div className="track-coin">
          <b className="track-sym">
            <CoinToken sym={coin} size={30} /> {coin}
          </b>
          <Quote symbol={coin} />
        </div>
      )}
      <PriceChart key={coin} symbol={coin} {...LAST_DAY} />
    </>
  );
}

function Join({ b, coin, onDone }: { b: QuickBout; coin: string; onDone: () => void }) {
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
    await w.send(await agon.quick.join(b.a, b.n, who, coin), `Joined a quick bout with ${coin} for ${stake} XLM`);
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

function TakeBack({ b, friend, onDone }: { b: QuickBout; friend: boolean; onDone: () => void }) {
  const w = useWallet();
  const act = useAct();
  const back = b.a === w.guest ? () => void actions.run(() => w.reclaimGuest().then(onDone, w.report)) : act(async (who) => {
    await w.send(await agon.quick.takeBack(who), `Took back ${xlmOf(b.stake)} XLM`);
    onDone();
  });
  return (
    <>
      {friend ? <CopyLink label="Copy link" main /> : <span className="dock-note">About half a minute</span>}
      <button className="btn ghost" disabled={!!w.busy} onClick={back}>
        {w.busy ? <span className="spinner" /> : null} Take it back
      </button>
    </>
  );
}

const hhmm = (t: number) => foughtAt({ start_ts: BigInt(t) }).from;
/** Until when a late price or number is waited for. After that the contract gives both stakes back. */
const GivesUp = ({ b, now, missing }: { b: QuickBout; now: number; missing: NonNullable<Missing> }) => {
  const until = Number(b.joined_at) + GIVES_UP;
  return <>{now < until ? `No ${missing} by ${hhmm(until)}? Both stakes go back` : "Both stakes go back"}</>;
};

/** Once more with the same coin and stake, or with others. */
function Again({ b, you }: { b: QuickBout; you: string | null }) {
  const w = useWallet();
  const act = useAct();
  const open = useOpenQuick();
  const nav = useNavigate();
  const yours = !!you && (you === b.a || you === b.b);
  if (w.guest === b.a)
    return (
      <>
        <button className="btn lg" disabled={!!w.busy || w.restoring} onClick={() => void actions.run(() => w.guestFight(b.a_coin, Number(b.stake) / 1e7).then((next) => nav(quickPath(next)), w.report))}>
          {w.busy === "Test key in this browser" && <span className="spinner" />} Again
        </button>
        <button className="btn ghost save-quick" disabled={!!w.busy || w.restoring} onClick={() => void actions.run(() => w.saveGuest()).catch(w.report)}>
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
      <Link className="btn lg" to="/play/quick">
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
      <Link className="btn ghost" to={`/play/quick?coin=${coin}&stake=${stake}`}>
        Change
      </Link>
    </>
  );
}

const WHY: Record<string, string> = { NoPrice: "One price never came", NoNumber: "The number never came", TooLate: "Nobody finished it in time" };
/** The money first, then why, then the way back in. Two who did meet bow to each other; nobody is thrown. */
function Returned({ b, pair, yours, label, children }: { b: QuickBout; pair: ReturnType<typeof pairOf>; yours: boolean; label: (who?: string) => string; children: ReactNode }) {
  const both = !!b.b;
  return (
    <section className="off" aria-label="Quick bout">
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
        <CheckBout bout={b} />
        <Dock>{children}</Dock>
      </div>
    </section>
  );
}
