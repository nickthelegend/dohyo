/** Practice: small games on real prices, for points in this browser. No stake, no contract, no passkey. */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { useParams, Navigate } from "react-router-dom";
import { Bar } from "../components/shell";
import { BackBtn, CoinToken } from "../components/ui";
import { AnimatePresence, m, MLink, reveal, SPRING } from "../components/motion";
import { FAST, GAMES, type Game } from "../games/catalog";
import { useTrail } from "../games/feed";
import { Glyph } from "../games/glyphs";
import type { GameProps, LiveProps } from "../games/kit";
import { CandleCall, DrawLine, HotStreak, PathPick, Rocket, SafeZone, TapGrid } from "../games/live";
import { record, useScores } from "../games/points";
import { CoinRace, Mines, MoreOrLess, Rewind } from "../games/still";
import { PracticeBout } from "../bout/PracticeBout";
import { useMyFighter } from "../bout/cast";
import { useMine } from "../bout/mine";
import { wrestler } from "../fighters";

const LIVE: Record<string, ComponentType<LiveProps>> = { "tap-grid": TapGrid, "draw-the-line": DrawLine, rocket: Rocket, "hot-streak": HotStreak, "safe-zone": SafeZone, "path-pick": PathPick, "candle-call": CandleCall };
const STILL: Record<string, ComponentType<GameProps>> = { "coin-race": CoinRace, rewind: Rewind, mines: Mines, "more-or-less": MoreOrLess };

export default function Practice() {
  const { game } = useParams();
  if (!game) return <Hall />;
  if (game === "bout") return <PracticeBout />;
  const g = GAMES.find((x) => x.slug === game);
  return g ? <Table key={g.slug} g={g} /> : <Navigate to="/practice" replace />;
}

function Hall() {
  const scores = useScores();
  const me = useMyFighter(useMine().fighter);
  return (
    <div className="screen practice">
      <Bar back="/play" title="Practice" />
      <nav className="hall-tiles" aria-label="Practice games">
        <MLink to="/practice/bout" className="hall-tile hall-bout" {...reveal(0)}>
          <img src={wrestler(me, "").push} alt="" />
          <img className="b" src={wrestler("iwao", "-white").push} alt="" />
          <b>Fight</b>
        </MLink>
        {GAMES.map((g, i) => (
          <MLink key={g.slug} to={`/practice/${g.slug}`} className="hall-tile" {...reveal(i + 1)}>
            <Glyph of={g.slug} />
            <b>{g.name}</b>
            {scores[g.slug] && <span className="num gold">{scores[g.slug].best}</span>}
          </MLink>
        ))}
      </nav>
      <p className="hall-foot">Points only. Prices from Coinbase.</p>
    </div>
  );
}

function Table({ g }: { g: Game }) {
  const [round, setRound] = useState(0);
  const [end, setEnd] = useState<{ points: number; best: boolean } | null>(null);
  const table = useRef<HTMLElement>(null);
  const me = useMyFighter(useMine().fighter);
  // The same fighter as in the hall: cheering for a new best, sitting for nothing, standing otherwise.
  const man = useMemo(() => {
    const w = wrestler(me, "");
    return { best: w.win ?? w.ready, none: w.sit ?? w.ready, some: w.ready };
  }, [me]);
  useEffect(() => {
    // Loaded while the round runs, so they stand there the moment it is over.
    for (const src of Object.values(man)) new Image().src = src;
  }, [man]);
  const [symbol, setSymbol] = useState(FAST[0]);
  const best = useScores()[g.slug]?.best ?? 0;
  const finish = useCallback((points: number) => setEnd((was) => was ?? { points, best: record(g.slug, points) }), [g.slug]);
  const again = () => {
    setEnd(null);
    setRound((n) => n + 1);
  };
  const Still = STILL[g.slug];
  const how = end && (end.best ? "best" : end.points ? "some" : "none");
  return (
    <div className="screen game">
      <header className="bar">
        <BackBtn to="/practice" />
        <h1 className="bar-title lines-1">{g.name}</h1>
        <span className="bar-end">
          {best > 0 && (
            <span className="g-best">
              Best <b className="num">{best}</b>
            </span>
          )}
          <span className="chip-tag">Practice</span>
        </span>
      </header>
      <section ref={table} className={`g-table ${end ? "over" : ""}`} aria-label={g.name}>
        {g.live ? <Live key={symbol} g={g} symbol={symbol} onSymbol={(s) => (setSymbol(s), again())} round={round} finish={finish} /> : <Still key={round} goal={g.goal} finish={finish} />}
        <AnimatePresence>
          {end && how && (
            // As tall as the buttons it takes the place of, which differ from game to game.
            <m.div className="g-end" role="status" style={{ minHeight: table.current?.querySelector<HTMLElement>(".g-dock")?.offsetHeight }} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0, transition: SPRING }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
              <m.img
                className={`g-man ${how}`}
                src={man[how]}
                alt=""
                initial={{ y: 40 }}
                animate={end.best ? { y: [40, 0, -22, 0, -12, 0], transition: { duration: 0.95, times: [0, 0.22, 0.42, 0.62, 0.8, 1], ease: "easeInOut" } } : { y: 0, transition: SPRING }}
              />
              <span>
                <b className={`num ${end.best ? "gold" : ""}`}>{end.points}</b>
                <i>{end.best ? "New best" : end.points ? "points" : "Not this time"}</i>
              </span>
              <button className="btn lg" autoFocus onClick={again}>
                Again
              </button>
            </m.div>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}

function Live({ g, symbol, onSymbol, round, finish }: { g: Game; symbol: string; onSymbol: (s: string) => void; round: number; finish: (points: number) => void }) {
  const feed = useTrail(symbol);
  const Play = LIVE[g.slug];
  return (
    <>
      <div className="g-coins" role="group" aria-label="Coin">
        {FAST.map((s) => (
          <button key={s} aria-pressed={s === symbol} onClick={() => s !== symbol && onSymbol(s)}>
            <CoinToken sym={s} size={24} /> {s}
          </button>
        ))}
        <span>Coinbase</span>
      </div>
      <Play key={round} feed={feed} goal={g.goal} finish={finish} />
    </>
  );
}
