/** The practice games on one coin's live trades. The rules are in rules.ts. */
import { useEffect, useRef, useState } from "react";
import { Board, reachOf, type Hold, type Scale } from "./Board";
import { lastOf, type Trail } from "./feed";
import { Goal, Left, nowS, Stop, UpDown, useBeat, useStreak, type LiveProps } from "./kit";
import { pCell, pStay, worth, zoneFor } from "./odds";
import { brokeAt, callOf, candleOf, COL, fireAt, heightOf, judgeCell, pathPoints, rate, rowBand, rowOf, shapeOf, shareInside, type Cell, type Drawn } from "./rules";

const holdAt = (f: Trail, secs: number, spread?: number): Hold => ({ mid: lastOf(f), reach: reachOf(f, secs, spread) });
/** Starts a round once, however fast somebody taps. */
const ready = (f: Trail) => f.ready && lastOf(f) > 0;

/* ------------------------------ Tap Grid ------------------------------ */

const TAPS = 5;
export function TapGrid({ feed, finish, goal }: LiveProps) {
  const [grid, setGrid] = useState<{ base: number; h: number; reach: number; sigma: number } | null>(null);
  const [cells, setCells] = useState<Cell[]>([]);
  const ok = ready(feed);
  useEffect(() => {
    if (!ok) return;
    const reach = reachOf(feed, 34);
    setGrid({ base: lastOf(feed), h: reach / 4, reach, sigma: feed.sigma });
  }, [ok, feed]);
  const open = cells.some((c) => c.state === "open");
  const sum = cells.reduce((a, c) => a + (c.state === "hit" ? c.worth : 0), 0);
  useBeat(() => {
    if (!grid) return;
    const next = cells.map((c) => ({ ...c, state: judgeCell(feed.pts, c, grid.base, grid.h, nowS()) }));
    if (next.some((c, i) => c.state !== cells[i].state)) setCells(next);
  }, open);
  const done = cells.length === TAPS && !open;
  useEffect(() => {
    if (done) finish(sum);
    // Only the moment it is done matters.
  }, [done]);

  const value = (s: Scale, col: number, row: number) => {
    const g = grid!;
    const [lo, hi] = rowBand(g.base, g.h, row);
    return worth(pCell(lo / s.price - 1, hi / s.price - 1, g.sigma, col * COL - s.now, (col + 1) * COL - s.now), 99);
  };
  const tap = (s: Scale, x: number, y: number) => {
    if (!grid || cells.length >= TAPS) return;
    const [col, row] = [Math.floor(s.t(x) / COL), rowOf(grid.base, grid.h, s.p(y))];
    if (col * COL < s.now + 1 || cells.some((c) => c.col === col && c.row === row)) return;
    setCells([...cells, { col, row, worth: value(s, col, row), state: "open" }]);
  };
  return (
    <>
      <div className="g-board">
        <Board
          feed={feed}
          back={8}
          ahead={26}
          hold={grid && { mid: grid.base, reach: grid.reach }}
          follow
          onDown={tap}
          label={`${feed.symbol} price and a grid to tap on`}
          under={(s) => {
            if (!grid) return null;
            const out = [];
            const [top, low] = [rowOf(grid.base, grid.h, s.p(0)), rowOf(grid.base, grid.h, s.p(s.H))];
            for (let col = Math.floor(s.now / COL) + 1; col * COL < s.now + 27; col++) {
              for (let row = low; row <= top; row++) {
                const [lo, hi] = rowBand(grid.base, grid.h, row);
                const mine = cells.find((c) => c.col === col && c.row === row);
                const [x, y, w, h] = [s.x(col * COL), s.y(hi), s.x((col + 1) * COL) - s.x(col * COL), s.y(lo) - s.y(hi)];
                const shut = col * COL < s.now + 1;
                out.push(
                  <g key={`${col}:${row}`} className={`cell ${mine ? "on" : shut ? "shut" : ""}`}>
                    <rect x={x + 1.5} y={y + 1.5} width={Math.max(0, w - 3)} height={Math.max(0, h - 3)} rx="8" />
                    {!mine && !shut && cells.length < TAPS && (
                      <text x={x + w / 2} y={y + h / 2 + 5}>
                        {value(s, col, row)}
                      </text>
                    )}
                  </g>,
                );
              }
            }
            return out;
          }}
          over={(s) =>
            grid &&
            cells.map((c) => {
              const [lo, hi] = rowBand(grid.base, grid.h, c.row);
              const [x, y, w, h] = [s.x(c.col * COL), s.y(hi), s.x((c.col + 1) * COL) - s.x(c.col * COL), s.y(lo) - s.y(hi)];
              return (
                <g key={`${c.col}:${c.row}`} className={`cell mine ${c.state}`}>
                  <rect x={x + 1.5} y={y + 1.5} width={w - 3} height={h - 3} rx="8" />
                  <text x={x + w / 2} y={y + h / 2 + 6}>
                    {c.state === "miss" ? "✕" : c.state === "hit" ? `+${c.worth}` : c.worth}
                  </text>
                </g>
              );
            })
          }
        />
      </div>
      <div className="g-dock row">
        <span className="g-dots" role="img" aria-label={`${TAPS - cells.length} taps left`}>
          {Array.from({ length: TAPS }, (_, i) => (
            <i key={i} className={cells[i]?.state ?? ""} />
          ))}
        </span>
        {/* What to do stands here until the first tap: over the grid it would hide numbers you can tap. */}
        {cells.length ? (
          <>
            <b className="g-sum num">{sum}</b>
            <button className="btn ghost" disabled={open} onClick={() => finish(sum)}>
              Finish
            </button>
          </>
        ) : (
          <p className="g-ask">{goal}</p>
        )}
      </div>
    </>
  );
}

/* ------------------------------ Draw the Line ------------------------------ */

const DRAW = 20;
export function DrawLine({ feed, finish, goal }: LiveProps) {
  const [hold, setHold] = useState<Hold | null>(null);
  const [line, setLine] = useState<Drawn[]>([]);
  const [start, setStart] = useState<number | null>(null);
  const [share, setShare] = useState(0);
  const band = 2 * feed.sigma;
  const add = (s: Scale, x: number, y: number, first?: boolean) => {
    if (start !== null) return;
    const at = { t: Math.min(DRAW, Math.max(0, s.t(x) - s.now)), p: s.p(Math.min(s.H - 14, Math.max(14, y))) };
    setLine((was) => (first || !was.length ? [at] : at.t > was[was.length - 1].t + 0.12 ? [...was, at] : was));
  };
  const drop = () => {
    if (start !== null) return;
    // A tap or a stub isn't a line yet.
    if (line.length < 2 || line[line.length - 1].t - line[0].t < DRAW * 0.6) return setLine([]);
    setStart(nowS());
  };
  useBeat(() => {
    const now = nowS();
    const x = shareInside(feed.pts, line, start!, now, DRAW, band);
    setShare(x);
    if (now >= start! + DRAW) finish(Math.round(100 * x));
  }, start !== null);
  return (
    <>
      <div className="g-board">
        <Board
          feed={feed}
          back={8}
          ahead={22}
          from={start ?? undefined}
          hold={hold}
          onDown={(s, x, y) => {
            if (start !== null) return;
            setHold(hold ?? holdAt(feed, 24, 2.2));
            add(s, x, y, true);
          }}
          onMove={add}
          onUp={drop}
          label={`${feed.symbol} price with room to draw what comes next`}
          under={(s) => {
            if (!line.length) return <rect x={s.x(s.now)} y="0" width={s.x(s.now + DRAW) - s.x(s.now)} height={s.H} className="g-next" />;
            const from = start ?? s.now;
            const at = [{ t: 0, p: line[0].p }, ...line, ...(start === null ? [] : [{ t: DRAW, p: line[line.length - 1].p }])];
            const at0 = (q: Drawn, k = 1) => `${s.x(from + q.t).toFixed(1)} ${s.y(q.p * k).toFixed(1)}`;
            const d = `M${at.map((q) => at0(q)).join("L")}`;
            // What counts as inside: the same share above and below your line, as the score measures it.
            const inside = `M${at.map((q) => at0(q, 1 + band)).join("L")}L${[...at].reverse().map((q) => at0(q, 1 - band)).join("L")}Z`;
            return (
              <>
                <path d={inside} className="g-band" />
                <path d={d} className="g-mine" />
              </>
            );
          }}
        />
        {!line.length && ready(feed) && <Goal>{goal}</Goal>}
        {start !== null && <Left s={start + DRAW - nowS()} />}
      </div>
      <div className="g-dock row">
        <span className="g-meter" role="img" aria-label={`${Math.round(share * 100)}% inside`}>
          <i style={{ width: `${share * 100}%` }} />
        </span>
        <b className="g-sum num">{Math.round(share * 100)}%</b>
      </div>
    </>
  );
}

/* ------------------------------ Rocket ------------------------------ */

export function Rocket({ feed, finish, goal }: LiveProps) {
  const [go, setGo] = useState<{ at: number; hold: Hold; sigma: number } | null>(null);
  const [points, setPoints] = useState(0);
  // Down, in one piece or not: from here nothing counts on.
  const [down, setDown] = useState(false);
  const end = (n: number) => (setDown(true), setPoints(n), finish(n));
  const last = useRef(0);
  useBeat(() => {
    const now = nowS();
    const h = heightOf(lastOf(feed), go!.hold.mid, go!.sigma);
    if (h <= fireAt(now - go!.at)) return end(0);
    setPoints((p) => p + rate(h) * (now - last.current));
    last.current = now;
  }, !!go && !down);
  const launch = () => {
    last.current = nowS();
    setGo({ at: nowS(), hold: { mid: lastOf(feed), reach: feed.sigma * Math.sqrt(30) * 2.4 }, sigma: feed.sigma });
  };
  return (
    <>
      <div className="g-board">
        <Board
          feed={feed}
          back={26}
          ahead={9}
          hold={go?.hold}
          label={`${feed.symbol} price flying over a fire that climbs`}
          under={(s) => {
            const from = go?.at ?? s.now;
            const mid = go?.hold.mid ?? s.price;
            const unit = (go?.sigma ?? feed.sigma) * Math.sqrt(30);
            const y = (t: number) => s.y(mid * Math.exp(fireAt(Math.max(0, t - from)) * unit));
            const [a, b] = [Math.max(from, s.now - 26), s.now + 9];
            const d = `M0 ${y(a)}L${s.x(a)} ${y(a)}L${s.x(b)} ${y(b)}`;
            return (
              <>
                <path d={`${d}V${s.H}H0Z`} className="g-fire" />
                <path d={d} className="g-fire-line" />
              </>
            );
          }}
        />
        {!go && ready(feed) && <Goal>{goal}</Goal>}
        {go && <span className="g-left num">{Math.floor(points)}</span>}
      </div>
      <div className="g-dock">
        {go ? (
          <button className="btn lg block" onClick={() => end(Math.floor(points))}>
            Land with {Math.floor(points)}
          </button>
        ) : (
          <button className="btn lg block" disabled={!ready(feed)} onClick={launch}>
            Launch
          </button>
        )}
      </div>
    </>
  );
}

/* ------------------------------ Hot Streak ------------------------------ */

const LEG = 8;
export function HotStreak({ feed, finish, goal }: LiveProps) {
  const [leg, setLeg] = useState<{ at: number; up: boolean; price: number } | null>(null);
  const [hold, setHold] = useState<Hold | null>(null);
  const [flash, setFlash] = useState<"right" | "level" | null>(null);
  const s = useStreak(finish);
  useBeat(() => {
    if (nowS() < leg!.at + LEG) return;
    const v = callOf(feed.pts, leg!.at, leg!.at + LEG);
    if (v !== "same" && (v === "up") !== leg!.up) return s.lose();
    if (v !== "same") s.win();
    setFlash(v === "same" ? "level" : "right");
    setLeg(null);
    setHold(null);
  }, !!leg);
  return (
    <>
      <div className="g-board">
        <Board
          feed={feed}
          back={14}
          ahead={LEG + 1}
          from={leg?.at}
          hold={hold}
          spread={2.2}
          label={`${feed.symbol} price, live`}
          under={(q) =>
            leg && (
              <>
                <rect x={q.x(leg.at)} width={q.x(leg.at + LEG) - q.x(leg.at)} y={leg.up ? 0 : q.y(leg.price)} height={leg.up ? q.y(leg.price) : q.H - q.y(leg.price)} className={leg.up ? "g-up" : "g-down"} />
                <line x1={q.x(leg.at)} x2={q.x(leg.at + LEG)} y1={q.y(leg.price)} y2={q.y(leg.price)} className="g-from" />
                <line x1={q.x(leg.at + LEG)} x2={q.x(leg.at + LEG)} y1="0" y2={q.H} className="g-bell" />
              </>
            )
          }
        />
        {!leg && ready(feed) && <Goal>{flash === "right" ? `Right. ${s.pot} points` : flash === "level" ? "It didn't move. Again" : goal}</Goal>}
        {leg && <Left s={leg.at + LEG - nowS()} />}
      </div>
      <div className="g-dock">
        <UpDown
          off={!!leg || !ready(feed)}
          onPick={(up) => {
            setHold(holdAt(feed, 14, 2.2));
            setLeg({ at: nowS(), up, price: lastOf(feed) });
          }}
        />
        <Stop pot={s.pot} off={!!leg} onClick={s.stop} />
      </div>
    </>
  );
}

/* ------------------------------ Safe Zone ------------------------------ */

const STAY = 20;
export function SafeZone({ feed, finish, goal }: LiveProps) {
  const [half, setHalf] = useState(0);
  const [on, setOn] = useState<{ at: number; mid: number; hold: Hold; pays: number } | null>(null);
  const size = half || (ready(feed) ? zoneFor(0.5, feed.sigma, STAY) : 0);
  const pays = Math.min(250, Math.round(25 / Math.max(0.05, pStay(size, feed.sigma, STAY))));
  const drag = (s: Scale, _: number, y: number) => {
    if (on || !ready(feed)) return;
    const [min, max] = [zoneFor(0.1, feed.sigma, STAY), zoneFor(0.9, feed.sigma, STAY)];
    setHalf(Math.min(max, Math.max(min, Math.abs(s.p(y) / s.price - 1))));
  };
  useBeat(() => {
    const now = nowS();
    if (brokeAt(feed.pts, on!.at, now, on!.mid, size) !== null) finish(0);
    else if (now >= on!.at + STAY) finish(on!.pays);
  }, !!on);
  return (
    <>
      <div className="g-board">
        <Board
          feed={feed}
          back={14}
          ahead={STAY + 2}
          from={on?.at}
          hold={on?.hold}
          spread={2.7}
          onDown={drag}
          onMove={drag}
          label={`${feed.symbol} price and a zone it has to stay in`}
          under={(s) => {
            const [mid, from] = [on?.mid ?? s.price, on?.at ?? s.now];
            const [x, y, w, h] = [s.x(from), s.y(mid * (1 + size)), s.x(from + STAY) - s.x(from), s.y(mid * (1 - size)) - s.y(mid * (1 + size))];
            return (
              <g className="g-zone">
                <rect x={x} y={y} width={w} height={h} rx="4" />
                <line x1={x} x2={x + w} y1={y} y2={y} />
                <line x1={x} x2={x + w} y1={y + h} y2={y + h} />
                {!on && (
                  <>
                    <circle cx={x + w / 2} cy={y} r="12" />
                    <circle cx={x + w / 2} cy={y + h} r="12" />
                  </>
                )}
              </g>
            );
          }}
        />
        {!on && ready(feed) && <Goal>{goal}</Goal>}
        {on && <Left s={on.at + STAY - nowS()} />}
      </div>
      <div className="g-dock">
        <button
          className="btn lg block"
          disabled={!!on || !ready(feed)}
          onClick={() => {
            setHalf(size);
            setOn({ at: nowS(), mid: lastOf(feed), hold: holdAt(feed, STAY + 2 + 14 / 3, 2.7), pays });
          }}
        >
          {on ? `Hold on for ${on.pays}` : `Go for ${pays}`}
        </button>
      </div>
    </>
  );
}

/* ------------------------------ Path Pick ------------------------------ */

const PATH = 8;
export function PathPick({ feed, finish, goal }: LiveProps) {
  const [legs, setLegs] = useState([true, false, true, false]);
  const [go, setGo] = useState<{ at: number; hold: Hold } | null>(null);
  const [n, setN] = useState(0);
  const ends = (i: number) => go!.at + PATH * (i + 1);
  const right = (i: number) => {
    const v = callOf(feed.pts, ends(i) - PATH, ends(i));
    return v !== "same" && (v === "up") === legs[i];
  };
  const good = [0, 1, 2, 3].filter((i) => i < n && right(i)).length;
  useBeat(() => {
    const over = Math.min(4, Math.floor((nowS() - go!.at) / PATH));
    if (over !== n) setN(over);
    if (over === 4) finish(pathPoints([0, 1, 2, 3].filter(right).length));
  }, !!go);
  const step = feed.sigma * Math.sqrt(PATH) * 1.1;
  return (
    <>
      <div className="g-board">
        <Board
          feed={feed}
          back={6}
          ahead={PATH * 4 + 1}
          from={go?.at}
          hold={go?.hold}
          spread={1.7}
          label={`${feed.symbol} price and your path through the next 32 seconds`}
          onDown={(s, x) => {
            const i = Math.floor((s.t(x) - s.now) / PATH);
            if (!go && i >= 0 && i < 4) setLegs(legs.map((up, k) => (k === i ? !up : up)));
          }}
          under={(s) => {
            const [from, base] = [go?.at ?? s.now, go?.hold.mid ?? s.price];
            let at = 0;
            return legs.map((up, i) => {
              const was = at;
              at += up ? step : -step;
              const [x1, x2, y1, y2] = [s.x(from + PATH * i), s.x(from + PATH * (i + 1)), s.y(base * (1 + was)), s.y(base * (1 + at))];
              const state = go && i < n ? (right(i) ? "right" : "wrong") : "";
              return (
                <g key={i} className={`leg ${state}`}>
                  {i % 2 === 0 && <rect x={x1} y="0" width={x2 - x1} height={s.H} className="g-next" />}
                  <line x1={x1} y1={y1} x2={x2} y2={y2} />
                  <circle cx={x2} cy={y2} r="6" />
                </g>
              );
            });
          }}
        />
        {!go && ready(feed) && <Goal>{goal}</Goal>}
        {go && <Left s={go.at + PATH * 4 - nowS()} />}
      </div>
      <div className="g-dock">
        <div className="g-legs" role="group" aria-label="Your path">
          {legs.map((up, i) => (
            <button key={i} aria-label={`Leg ${i + 1}: ${up ? "up" : "down"}`} disabled={!!go} className={`${up ? "u" : "d"} ${go && i < n ? (right(i) ? "right" : "wrong") : ""}`} onClick={() => setLegs(legs.map((x, k) => (k === i ? !x : x)))}>
              {go && i < n ? (right(i) ? "✓" : "✕") : up ? "▲" : "▼"}
            </button>
          ))}
        </div>
        <button className="btn lg block" disabled={!!go || !ready(feed)} onClick={() => setGo({ at: nowS(), hold: holdAt(feed, 35, 1.7) })}>
          {go ? `${good} of 4 right` : "Go for 100"}
        </button>
      </div>
    </>
  );
}

/* ------------------------------ Candle Call ------------------------------ */

const FORM = 12;
const CANDLES = 5;
type Shape = "body" | "wick";
export function CandleCall({ feed, finish, goal }: LiveProps) {
  const [done, setDone] = useState<{ at: number; call: Shape; was: Shape | null }[]>([]);
  const [on, setOn] = useState<{ at: number; call: Shape } | null>(null);
  const good = done.filter((d) => d.was === d.call).length;
  useBeat(() => {
    if (nowS() < on!.at + FORM) return;
    const next = [...done, { ...on!, was: shapeOf(candleOf(feed.pts, on!.at, on!.at + FORM)) }];
    setDone(next);
    setOn(null);
    if (next.length === CANDLES) finish(next.filter((d) => d.was === d.call).length * 20);
  }, !!on);
  const pick = (call: Shape) => setOn({ at: nowS(), call });
  return (
    <>
      <div className="g-board">
        <Board
          feed={feed}
          back={FORM * 2.2}
          ahead={FORM}
          spread={2}
          label={`${feed.symbol} price, one candle every ${FORM} seconds`}
          over={(s) =>
            [...done, ...(on ? [on] : [])].map((d) => {
              const live = d === on;
              if (d.at + FORM < s.now - FORM * 2.2) return null;
              const c = candleOf(feed.pts, d.at, live ? s.now : d.at + FORM);
              const [x, w] = [s.x(d.at + FORM / 2), s.x(FORM) - s.x(0)];
              const [top, low] = [s.y(Math.max(c.o, c.c)), s.y(Math.min(c.o, c.c))];
              return (
                <g key={d.at} className={`g-candle ${c.c >= c.o ? "u" : "d"} ${live ? "live" : ""}`}>
                  <line x1={x} x2={x} y1={s.y(c.h)} y2={s.y(c.l)} />
                  <rect x={x - w * 0.32} width={w * 0.64} y={top} height={Math.max(3, low - top)} rx="4" />
                </g>
              );
            })
          }
        />
        {!on && ready(feed) && <Goal>{done.length ? (done[done.length - 1].was === null ? "It didn't move" : done[done.length - 1].was === done[done.length - 1].call ? "Right" : `It was a ${done[done.length - 1].was}`) : goal}</Goal>}
        {on && <Left s={on.at + FORM - nowS()} />}
      </div>
      <div className="g-dock">
        <div className="g-shapes" role="group" aria-label="Your call">
          {(["body", "wick"] as const).map((k) => (
            <button key={k} disabled={!!on || !ready(feed)} aria-pressed={on?.call === k} onClick={() => pick(k)}>
              <svg width="26" height="40" viewBox="0 0 26 40" aria-hidden="true">
                <path d="M13 2v36" />
                <rect x="4" y={k === "body" ? 7 : 16} width="18" height={k === "body" ? 26 : 8} rx="3" />
              </svg>
              {k === "body" ? "Body" : "Wick"}
            </button>
          ))}
        </div>
        <div className="row g-line">
          <span className="g-dots" role="img" aria-label={`${good} right of ${done.length}`}>
            {Array.from({ length: CANDLES }, (_, i) => (
              <i key={i} className={done[i] ? (done[i].was === done[i].call ? "hit" : "miss") : ""} />
            ))}
          </span>
          <b className="g-sum num">{good * 20}</b>
        </div>
      </div>
    </>
  );
}
