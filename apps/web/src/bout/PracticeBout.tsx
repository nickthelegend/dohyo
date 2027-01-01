/**
 * A practice bout: a real hour out of the last year, fought in 36 seconds against one of the house. No account, no
 * money, no points, and it says which hour it was. Up or Down starts it; after that only the prices move anything.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { TECHNIQUES, formatUsd, technique, techniqueBy, type TechniqueId } from "@dohyo/sdk";
import { PLAYABLE, wrestler } from "../fighters";
import { Race } from "../components/Race";
import { Bar } from "../components/shell";
import { CoinToken } from "../components/ui";
import { Sheet } from "../components/sheet";
import { UpDown } from "../games/kit";
import { feel } from "../lib/feel";
import { did, useGoals } from "../lib/goals";
import { useSize } from "../lib/hooks";
import { candles, product, type Race as RaceData } from "../lib/live";
import { hhmm } from "../lib/prices";
import { useMyFighter } from "./cast";
import { lineAt, moveAt, pullFrom, someHour, taleOf, type Hour, type Past, type Tale } from "./hour";
import { fightAs, noteBout, useMine } from "./mine";
import { Ring, Tug, type RingHandle } from "./Ring";
import type { Phase } from "./engine";

/** Seconds: stamping and salt, the three claps, the hour itself, the words over the throw, and until the result can be read under the ring. */
const RITUAL = 3.2;
const CLAP = 0.56;
const OPEN = RITUAL + 3 * CLAP;
const LONG = 36;
const CALL = 2.1;
const SHOW = 2.6;

/** The three of the house, each with a coin of their own. */
const RIVALS = [
  { name: "Iwao", drawing: "iwao", coin: "ETH" },
  { name: "Kashi", drawing: "kashi", coin: "SOL" },
  { name: "Sugi", drawing: "sugi", coin: "BTC" },
] as const;
const mineAgainst = (coin: string) => (coin === "BTC" ? "ETH" : "BTC");

interface Match {
  rival: (typeof RIVALS)[number];
  up: { a: boolean; b: boolean };
  hour: Omit<Hour, "pull">;
}
const load = (s: string, from: number, to: number) => candles(product(s)!, from, to);
async function nextMatch(n: number): Promise<Match> {
  const rival = RIVALS[n % RIVALS.length];
  return { rival, up: { a: true, b: Math.random() < 0.5 }, hour: await someHour(mineAgainst(rival.coin), rival.coin, load) };
}
/** On the viewer's own clock, like every other time in the app. */
const day = (t: number) => new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function PracticeBout() {
  const [turn, setTurn] = useState(0);
  const [match, setMatch] = useState<Match | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let gone = false;
    setError(null);
    nextMatch(turn).then(
      (m) => !gone && setMatch(m),
      (e: Error) => !gone && setError(e.message),
    );
    return () => {
      gone = true;
    };
  }, [turn, tries]);
  return <Bout key={turn} match={match} error={error} retry={() => setTries((n) => n + 1)} again={() => (setMatch(null), setTurn((n) => n + 1))} turn={turn} />;
}

type Stage = "pick" | "ready" | "live" | "over";
function Bout({ match, error, retry, again, turn }: { match: Match | null; error: string | null; retry: () => void; again: () => void; turn: number }) {
  const ring = useRef<RingHandle>(null);
  const mine = useMine();
  const me = useMyFighter(mine.fighter);
  const name = "You";
  const salt = useGoals().goals?.level ?? 0;
  const rival = match?.rival ?? RIVALS[turn % RIVALS.length];
  const [stage, setStage] = useState<Stage>("pick");
  const [landed, setLanded] = useState(false);
  const [run, setRun] = useState<{ hour: Hour; up: { a: boolean; b: boolean }; tale: Tale; from: number } | null>(null);
  /** The part of the hour that has been fought, 0 to 1, and the three claps before it. */
  const [k, setK] = useState(0);
  const [count, setCount] = useState(0);
  const [end, setEnd] = useState<{ way: TechniqueId | null; fresh: boolean; done: boolean } | null>(null);
  /** The words over the throw are gone. The clock doesn't come back after them: it has nothing left to say. */
  const [said, setSaid] = useState(false);

  // They leap in, and then they wait for you.
  useEffect(() => {
    if (landed) return;
    const t = setTimeout(() => setLanded(true), 1_500);
    return () => clearTimeout(t);
  }, [landed]);

  const go = (up: boolean) => {
    if (!match) return;
    const calls = { a: up, b: match.up.b };
    const hour = { ...match.hour, pull: pullFrom(match.hour.a.before, match.hour.b.before, calls.a === calls.b) };
    feel("pop");
    if (!up) void did("down");
    setRun({ hour, up: calls, tale: taleOf(hour, calls), from: performance.now() });
    setStage("ready");
  };

  useEffect(() => {
    if (!run) return;
    const { tale, from } = run;
    let raf = 0;
    let [clap, last, drawn, live] = [0, 11, -1, false];
    const tick = () => {
      const s = (performance.now() - from) / 1000;
      if (s < OPEN) {
        const n = s < RITUAL ? 0 : 3 - Math.floor((s - RITUAL) / CLAP);
        if (n && n !== clap) setCount((clap = n)), feel("clap");
        raf = requestAnimationFrame(tick);
        return;
      }
      const now = Math.min(1, (s - OPEN) / LONG);
      const left = Math.ceil(LONG - (s - OPEN));
      ring.current?.score(tale.lead(now), now < 1 ? Math.max(0, (s - OPEN - LONG + 10) / 10) : 0);
      if (!live && now < 1) {
        live = true;
        setStage("live");
        feel("bell");
        ring.current?.shout("Fight!", "teal");
      }
      if (left <= 10 && left > 0 && left < last) (last = left), feel("clap");
      if (now - drawn > 0.0012 || now === 1) setK((drawn = now));
      if (now < 1) return void (raf = requestAnimationFrame(tick));
      const way = tale.winner && technique(tale.path, tale.winner);
      setEnd({ way, fresh: noteBout(tale.winner === "a", way), done: false });
      setStage("over");
      if (tale.winner === "a") ring.current?.call(techniqueBy(way!)!.en, "gold");
      else ring.current?.call(tale.winner ? "Out!" : "A draw", tale.winner ? "red" : "ink");
      feel(tale.winner === "a" ? "win" : "lose");
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run]);
  useEffect(() => {
    if (stage !== "over") return;
    // Without the movement the loser sits there at once. On a wide screen the words are over them, so the two can have
    // the names' room right away; on a phone the words stand above the winner.
    const beside = matchMedia("(prefers-reduced-motion: reduce) and (min-width: 1000px)").matches;
    const t = [setTimeout(() => setSaid(true), beside ? 0 : CALL * 1000), setTimeout(() => (setEnd((e) => e && { ...e, done: true }), void did("practice")), SHOW * 1000)];
    return () => t.forEach(clearTimeout);
  }, [stage]);

  /* ---- cheering changes how it looks and sounds, and nothing else ---- */
  const combo = useRef({ n: 0, at: 0 });
  const [loud, setLoud] = useState(0);
  const cheer = useCallback(() => {
    const t = performance.now();
    combo.current = { n: t - combo.current.at < 900 ? combo.current.n + 1 : 1, at: t };
    ring.current?.cheer("a", combo.current.n);
    setLoud(combo.current.n);
  }, []);
  useEffect(() => {
    if (!loud) return;
    const t = setTimeout(() => setLoud(0), 900);
    return () => clearTimeout(t);
  }, [loud]);

  const winner = run?.tale.winner ?? null;
  const phase: Phase = stage === "pick" ? (landed ? "rest" : "enter") : stage === "over" ? (winner ? "over" : "even") : stage;
  const coins = { a: match?.hour.a.symbol ?? mineAgainst(rival.coin), b: match?.hour.b.symbol ?? rival.coin };
  const calls = run?.up ?? { a: true, b: match?.up.b ?? true };
  const left = Math.max(0, Math.ceil(LONG * (1 - k)));
  const live = stage === "live";
  const race: RaceData | null = run && {
    a: lineAt(run.hour.a.hour, run.up.a, k),
    b: lineAt(run.hour.b.hour, run.up.b, k),
    aNow: moveAt(run.hour.a.hour, run.up.a, k),
    bNow: moveAt(run.hour.b.hour, run.up.b, k),
    final: stage === "over",
    span: 3_600,
    line: true,
  };
  const pair = { a: wrestler(me, ""), b: wrestler(rival.drawing, "-white") };
  // Their faces ride on the lines from the first second, so they are fetched while somebody is still choosing.
  useEffect(() => {
    for (const src of [pair.a.face, pair.b.face]) new Image().src = src;
  }, [pair.a.face, pair.b.face]);
  const won = winner === "a";
  // While somebody still flies the clock stands at nothing; the words come with the result.
  const clock = stage === "ready" ? (count ? String(count) : "Ready") : `0:${String(left).padStart(2, "0")}`;
  const verdict = winner ? (won ? "You win" : `${rival.name} wins`) : "A draw";
  return (
    <div className="screen practice-bout" data-stage={stage} data-busy={stage !== "pick" && !end?.done ? "" : undefined}>
      <Bar back="/practice" title={end?.done ? verdict : "Practice"} />
      <Ring
        ref={ring}
        a={pair.a}
        b={pair.b}
        phase={phase}
        winner={winner}
        salts={{ a: salt, b: 0 }}
        leads={{ a: "You lead!", b: `${rival.name} leads!` }}
        label={`${name} against ${rival.name}${live ? "" : stage === "over" ? `. ${verdict}` : ""}`}
      >
        {stage === "pick" ? (
          <h1 className="bout-name">
            {coins.a}: up or down?
            <small>{match ? `${rival.name} has ${coins.b} ${calls.b ? "▲ up" : "▼ down"}. Better call wins.` : `Against ${rival.name}`}</small>
          </h1>
        ) : said ? null : (
          <div className="bout-hud">
            <Who name={name} coin={coins.a} up={calls.a} />
            <b className={`bout-clock ${stage === "ready" ? "word" : "num"} ${live && left <= 10 ? "hot" : ""}`}>{clock}</b>
            <Who name={rival.name} coin={coins.b} up={calls.b} b />
            <Tug lead={run && stage !== "ready" ? run.tale.lead(k) : 0} label="How far ahead you are" />
          </div>
        )}
      </Ring>
      <span className={`combo ${loud > 2 ? "on" : ""}`} aria-hidden="true">
        ×{loud}
      </span>
      <section className="bout-lines" aria-label="Prices">
        {race && run && stage !== "ready" ? (
          <Race race={race} start={run.hour.start} live={live} a={{ name, face: pair.a.face }} b={{ name: rival.name, face: pair.b.face }} />
        ) : match ? (
          <PastChart past={match.hour.a} start={match.hour.start} />
        ) : error ? (
          <div className="err" role="alert">
            <p>No prices, so no fight. {error}</p>
            <button className="btn sm" onClick={retry}>
              Try again
            </button>
          </div>
        ) : (
          <div className="skel past" aria-label="Loading a real hour" />
        )}
      </section>
      <Dock>
        {stage === "pick" ? (
          <>
            <div className="bout-cast" role="group" aria-label="Your fighter">
              {PLAYABLE.map(([d, n]) => (
                <button key={d} aria-label={n} aria-pressed={d === me} onClick={() => (feel("pop"), fightAs(d))}>
                  <img src={wrestler(d, "").face} alt="" width={64} height={64} />
                </button>
              ))}
            </div>
            <UpDown off={!match} onPick={go} />
            <p className="bout-note">A real hour from the past, played fast. No money.</p>
          </>
        ) : stage === "over" && !end?.done ? (
          <>
            {/* The bell has rung: nothing left to press, so the result stands where the button was. */}
            <p className={`bout-verdict ${won ? "won" : ""}`} role="status">
              {verdict}
            </p>
            {match && <Note start={match.hour.start} />}
          </>
        ) : !end?.done ? (
          <>
            <button className={`btn lg cheer ${loud ? "beat" : ""}`} onPointerDown={cheer} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.repeat && cheer()}>
              <i key={loud} aria-hidden="true" />
              Cheer
            </button>
            {match && <Note start={match.hour.start} />}
          </>
        ) : (
          <>
            <Found won={won} way={end.way} fresh={end.fresh} />
            <div className="bout-end">
              <button className="btn lg" autoFocus onClick={again}>
                Again
              </button>
              <Link className="btn lg ghost" to="/play/clash">
                Fight
              </Link>
            </div>
            {match && <Note start={match.hour.start} />}
          </>
        )}
      </Dock>
    </div>
  );
}
const Dock = ({ children }: { children: React.ReactNode }) => <div className="bout-dock">{children}</div>;
const Note = ({ start }: { start: number }) => (
  <p className="bout-note">
    Replay of {day(start)}, {hhmm(start)} to {hhmm(start + 3_600)}. The price decides.
  </p>
);
const Who = ({ name, coin, up, b }: { name: string; coin: string; up: boolean; b?: boolean }) => (
  <div className={`bout-who ${b ? "b" : ""}`}>
    <b className="lines-1">{name}</b>
    <span>
      <CoinToken sym={coin} size={20} /> {coin} <em className={up ? "up" : "down"}>{up ? "▲ Up" : "▼ Down"}</em>
    </span>
  </div>
);

/** How it was won, and which of the six ways you have found. Tapping it shows them; the others stay a question mark. */
function Found({ won, way, fresh }: { won: boolean; way: TechniqueId | null; fresh: boolean }) {
  const { ways } = useMine();
  const [open, setOpen] = useState(false);
  const t = way && techniqueBy(way);
  return (
    <>
      <button className="found" onClick={() => setOpen(true)} aria-label={`${ways.length} of ${TECHNIQUES.length} ways to win found`}>
        {t ? (
          <span>
            {won ? <b>{t.en}</b> : t.en}
            {won && fresh ? ", new" : ""}
          </span>
        ) : (
          <span>Exactly level</span>
        )}
        <span className="found-dots" aria-hidden="true">
          {TECHNIQUES.map((x) => (
            <i key={x.id} className={`${ways.includes(x.id) ? "got" : ""} ${fresh && x.id === way ? "new" : ""}`} />
          ))}
        </span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Ways to win" small>
        <div className="ways">
          {TECHNIQUES.map((x) => (
            <span key={x.id} className={ways.includes(x.id) ? "got" : ""}>
              {ways.includes(x.id) ? x.en : "?"}
              {ways.includes(x.id) && <i>{x.ja}</i>}
            </span>
          ))}
        </div>
      </Sheet>
    </>
  );
}

/** Your coin in the hour before the bell, and an empty hour after it. */
function PastChart({ past, start }: { past: Past; start: number }) {
  const [box, W, H] = useSize();
  const ps = past.before;
  const [lo, hi] = [Math.min(...ps), Math.max(...ps)];
  const pad = (hi - lo) * 0.18 || hi * 0.001;
  const [top, bot] = [46, H - 26];
  const bell = W * 0.62;
  const x = (i: number) => (i / (ps.length - 1)) * bell;
  const y = (p: number) => bot - ((p - lo + pad) / (hi - lo + 2 * pad)) * (bot - top);
  const now = ps[ps.length - 1];
  const line = ps.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p).toFixed(1)}`).join("");
  return (
    <div ref={box} className="past" data-past={past.symbol} data-points={ps.length}>
      <p className="past-head">
        <CoinToken sym={past.symbol} size={26} /> {past.symbol} <span className="num">{formatUsd(now)}</span>
      </p>
      {W > 0 && H > 60 && (
        <svg width={W} height={H} role="img" aria-label={`${past.symbol} in the hour before the bell, ${formatUsd(now)} at the bell`}>
          <path d={`${line}V${bot}H0Z`} fill="var(--ink)" opacity="0.07" />
          <path d={line} fill="none" stroke="var(--ink)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
          <line x1={bell} x2={W} y1={y(now)} y2={y(now)} stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="3 7" />
          <line x1={bell} x2={bell} y1={top - 12} y2={bot} stroke="var(--ink)" strokeWidth="2" />
          <circle cx={bell} cy={y(now)} r="6" fill="var(--ink)" stroke="var(--bg)" strokeWidth="2" />
          <text x={(bell + W) / 2} y={Math.min(bot - 14, Math.max(top + 34, y(now) + 15))} textAnchor="middle" className="past-ask">
            ?
          </text>
          <text x="6" y={H - 7}>
            {hhmm(start - 3_600)}
          </text>
          <text x={bell} y={H - 7} textAnchor="middle">
            {hhmm(start)}
          </text>
          <text x={W - 6} y={H - 7} textAnchor="end">
            {hhmm(start + 3_600)}
          </text>
        </svg>
      )}
    </div>
  );
}
