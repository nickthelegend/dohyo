/** The practice games that don't run on one coin's trades: a race of four, an old hour, and today's changes. */
import { useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { CoinToken } from "../components/ui";
import { useSize } from "../lib/hooks";
import type { Candle } from "../lib/live";
import { useFrame } from "./Board";
import { POOL } from "./catalog";
import { dayChanges, someHour, useTrail, type Trail } from "./feed";
import { priceAt } from "./ticks";
import { Goal, Left, nowS, Stop, UpDown, useBeat, useStreak, type GameProps } from "./kit";
import { dealMines, minePoints, placeOf, racePoints, shuffled, verdict, type Tile } from "./rules";

const says = (e: unknown) => (e instanceof Error ? e.message : String(e));
const signed = (x: number, dp = 2) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(dp)}%`;

/** Something the page has to ask for once before a round. */
function useAsk<T>(ask: () => Promise<T>, turn = 0) {
  const [got, set] = useState<{ turn: number; data?: T; error?: string } | null>(null);
  const [n, again] = useState(0);
  useEffect(() => {
    let off = false;
    ask()
      .then((data) => !off && set({ turn, data }))
      .catch((e) => !off && set({ turn, error: says(e) }));
    return () => {
      off = true;
    };
    // `ask` is a new function on every render; the turn says when to ask again.
  }, [turn, n]);
  const now = got?.turn === turn ? got : null;
  return { data: now?.data, error: now?.error, retry: () => (set(null), again((x) => x + 1)) };
}
function Wait({ error, retry }: { error?: string; retry: () => void }) {
  return error ? (
    <div className="g-wait">
      <p>{error}</p>
      <button className="btn ghost" onClick={retry}>
        Try again
      </button>
    </div>
  ) : (
    <div className="g-wait">
      <span className="spinner big" role="status" aria-label="Loading" />
    </div>
  );
}

/* ------------------------------ Coin Race ------------------------------ */

const RACE = 30;
const RUNNERS = [
  ["BTC", "#f7931a"],
  ["ETH", "#8fa2ff"],
  ["SOL", "#c07bff"],
  ["XRP", "#eef9fa"],
] as const;
export function CoinRace({ finish, goal }: GameProps) {
  const feeds: Trail[] = [useTrail("BTC"), useTrail("ETH"), useTrail("SOL"), useTrail("XRP")];
  const [go, setGo] = useState<{ at: number; mine: number } | null>(null);
  const [box, W, H] = useSize();
  const now = useFrame();
  const ok = feeds.every((f) => f.ready);
  const error = feeds.find((f) => f.error)?.error;
  // Before the start: how the last half minute went, so there is something to go by.
  const zero = go?.at ?? now - RACE;
  const move = (f: Trail, t: number) => ((priceAt(f.pts, t) ?? 0) / (priceAt(f.pts, zero) ?? 1) - 1) * 100;
  const until = Math.min(now, zero + RACE);
  const moves = feeds.map((f) => (ok ? move(f, until) : 0));
  useBeat(() => {
    if (nowS() < go!.at + RACE) return;
    const end = feeds.map((f) => move(f, go!.at + RACE));
    finish(racePoints(placeOf(end, go!.mine)));
  }, !!go);
  const top = Math.max(0.004, ...feeds.flatMap((f) => (ok ? f.pts.filter((x) => x.t >= zero && x.t <= until).map((x) => Math.abs((x.p / (priceAt(f.pts, zero) ?? x.p) - 1) * 100)) : []))) * 1.15;
  const x = (t: number) => ((t - zero) / RACE) * (W - 58) + 8;
  const y = (m: number) => H / 2 - (m / top) * (H / 2 - 30);
  // Heads that would lie on each other stand side by side, one above the other.
  const heads = moves.map((m, i) => ({ i, y: y(m) })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < heads.length; k++) heads[k].y = Math.max(heads[k].y, heads[k - 1].y + 34);
  const over = heads.length ? Math.max(0, heads[heads.length - 1].y - (H - 20)) : 0;
  return (
    <>
      <div className="g-board">
        <div ref={box} className="board" role="img" aria-label="Four coins, from the same start">
          {ok && W > 0 && (
            <svg width={W} height={H} aria-hidden="true">
              <line x1="0" x2={W} y1={y(0)} y2={y(0)} className="g-from" />
              {feeds.map((f, i) => {
                const pts = [{ t: zero, p: priceAt(f.pts, zero)! }, ...f.pts.filter((q) => q.t > zero && q.t <= until), { t: until, p: priceAt(f.pts, until)! }];
                const d = pts.map((q, k) => `${k ? "L" : "M"}${x(q.t).toFixed(1)} ${y((q.p / pts[0].p - 1) * 100).toFixed(1)}`).join("");
                return <path key={f.symbol} d={d} className="g-lane" style={{ stroke: RUNNERS[i][1], opacity: go && go.mine !== i ? 0.35 : 1, strokeWidth: go?.mine === i ? 4 : 2.5 }} />;
              })}
            </svg>
          )}
          {ok &&
            W > 0 &&
            heads.map((h) => (
              <span key={h.i} className={`g-head ${go?.mine === h.i ? "mine" : ""}`} style={{ transform: `translate(${Math.min(x(until), W - 50)}px, ${h.y - over - 15}px)` }}>
                <CoinToken sym={RUNNERS[h.i][0]} size={30} />
              </span>
            ))}
          {!ok && (error ? <span className="board-err">{error}</span> : <span className="spinner big" role="status" aria-label="Loading the prices" />)}
        </div>
        {!go && ok && <Goal>{goal}</Goal>}
        {go && <Left s={go.at + RACE - now} />}
      </div>
      <div className="g-dock">
        <div className="g-runners" role="group" aria-label="Your coin">
          {RUNNERS.map(([sym], i) => (
            <button key={sym} disabled={!ok || !!go} aria-pressed={go?.mine === i} onClick={() => setGo({ at: nowS(), mine: i })}>
              <CoinToken sym={sym} size={30} />
              <b>{sym}</b>
              <i className={`num ${moves[i] > 0 ? "up" : moves[i] < 0 ? "down" : ""}`}>{ok ? signed(moves[i], 3) : "…"}</i>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

/* ------------------------------ Rewind ------------------------------ */

const SHOWN = 42;
const HIDDEN = 16;
export function Rewind({ finish, goal }: GameProps) {
  const [turn, setTurn] = useState(0);
  const [call, setCall] = useState<boolean | null>(null);
  const [seen, setSeen] = useState(0);
  const hour = useAsk(() => someHour(["BTC", "ETH", "SOL", "XRP", "XLM", "ADA", "LINK", "AVAX"]), turn);
  const s = useStreak(finish);
  const rows = hour.data?.rows.slice(0, SHOWN + HIDDEN) ?? [];
  const v = rows.length ? verdict(rows[SHOWN - 1].c, rows[SHOWN + HIDDEN - 1].c) : "same";
  const over = call !== null && seen >= HIDDEN;
  useBeat(
    () => {
      if (seen < HIDDEN) return setSeen(seen + 1);
    },
    call !== null && !over,
    110,
  );
  useEffect(() => {
    if (!over) return;
    if (v !== "same" && (v === "up") === call) return s.win();
    if (v === "same") return;
    const id = setTimeout(s.lose, 900);
    return () => clearTimeout(id);
    // Once, when the last candle is out.
  }, [over]);
  const next = () => {
    setCall(null);
    setSeen(0);
    setTurn(turn + 1);
  };
  const lost = over && v !== "same" && (v === "up") !== call;
  return (
    <>
      <div className="g-board">
        {rows.length ? <Old rows={rows} seen={call === null ? 0 : seen} call={call} /> : <Wait error={hour.error} retry={hour.retry} />}
        {rows.length > 0 && call === null && <Goal>{goal}</Goal>}
        {over && (
          <p className="g-goal">
            <CoinToken sym={hour.data!.symbol} size={28} /> {hour.data!.symbol}, {new Date(rows[0].t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
          </p>
        )}
      </div>
      <div className="g-dock">
        {over && !lost ? (
          <button className="btn lg block" onClick={next}>
            {v === "same" ? "It didn't move. Next" : `Go for ${s.next}`}
          </button>
        ) : (
          <UpDown off={!rows.length || call !== null} onPick={setCall} />
        )}
        <Stop pot={s.pot} off={call !== null && !over} onClick={s.stop} />
      </div>
    </>
  );
}
/** An hour of candles with its end hidden, and the end coming out one by one. */
function Old({ rows, seen, call }: { rows: Candle[]; seen: number; call: boolean | null }) {
  const [box, W, H] = useSize();
  const shown = rows.slice(0, SHOWN + seen);
  // The scale knows only what is on screen, or it would give the end away.
  const [lo, hi] = [Math.min(...shown.map((c) => c.l)), Math.max(...shown.map((c) => c.h))];
  const pad = (hi - lo) * 0.28 || hi * 0.001;
  const y = (p: number) => 10 + ((hi + pad - p) / (hi - lo + 2 * pad)) * (H - 20);
  const w = W / (SHOWN + HIDDEN);
  const cut = rows[SHOWN - 1].c;
  return (
    <div ref={box} className="board" role="img" aria-label="An hour of a coin's past, its end hidden">
      {W > 0 && (
        <svg width={W} height={H} aria-hidden="true">
          <rect x={w * SHOWN} y="0" width={w * HIDDEN} height={H} className="g-next" />
          {call !== null && <rect x={w * SHOWN} y={call ? 0 : y(cut)} width={w * HIDDEN} height={call ? y(cut) : H - y(cut)} className={call ? "g-up" : "g-down"} />}
          <line x1={w * SHOWN} x2={W} y1={y(cut)} y2={y(cut)} className="g-from" />
          {shown.map((c, i) => (
            <g key={c.t} className={`g-old ${c.c >= c.o ? "u" : "d"}`}>
              <line x1={w * (i + 0.5)} x2={w * (i + 0.5)} y1={y(c.h)} y2={y(c.l)} />
              <rect x={w * (i + 0.16)} width={w * 0.68} y={y(Math.max(c.o, c.c))} height={Math.max(1.5, Math.abs(y(c.o) - y(c.c)))} rx="1" />
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}

/* ------------------------------ Mines ------------------------------ */

const TILES = 16;
const MINES = 4;
export function Mines({ finish, goal }: GameProps) {
  const day = useAsk(dayChanges);
  const tiles = useMemo<Tile[] | null>(() => (day.data ? dealMines(day.data, POOL, TILES, MINES) : null), [day.data]);
  const [open, setOpen] = useState<number[]>([]);
  const hit = open.find((i) => tiles?.[i].mine);
  const safe = open.length - (hit === undefined ? 0 : 1);
  const points = minePoints(safe, TILES, MINES);
  const [stopped, setStopped] = useState(false);
  const over = hit !== undefined || stopped || safe === TILES - MINES;
  useEffect(() => {
    if (!over) return;
    const id = setTimeout(() => finish(hit === undefined ? points : 0), 1_300);
    return () => clearTimeout(id);
  }, [over]);
  // However it ended, the four turn over, one after the other: that's what everybody wants to see.
  const still = useReducedMotion();
  const [turned, setTurned] = useState(0);
  useBeat(() => setTurned(still ? MINES : turned + 1), over && turned < MINES, still ? 0 : 200);
  const mines = tiles?.flatMap((t, i) => (t.mine && i !== hit ? [i] : [])) ?? [];
  return (
    <>
      <div className="g-board tiles">
        {tiles ? (
          <div className="g-mines" role="group" aria-label="Sixteen coins">
            {tiles.map((t, i) => {
              const bad = over && t.mine && (i === hit || mines.indexOf(i) < turned);
              const shown = open.includes(i) || bad;
              return (
                <button key={t.symbol} className={`${shown ? "open" : ""} ${bad ? "mine" : ""} ${hit === i ? "hit" : ""} ${over && !shown && !t.mine ? "spared" : ""}`} disabled={shown || over} onClick={() => setOpen([...open, i])} aria-label={shown ? `${t.symbol} ${signed(t.change)}` : t.symbol}>
                  <CoinToken sym={t.symbol} size={34} />
                  {bad && <i>{t.symbol}</i>}
                  <b>{shown ? <span className={`num ${t.change < 0 ? "down" : "up"}`}>{signed(t.change, Math.abs(t.change) >= 10 ? 1 : 2)}</span> : t.symbol}</b>
                </button>
              );
            })}
          </div>
        ) : (
          <Wait error={day.error ?? (day.data ? "Too few coins trade right now" : undefined)} retry={day.retry} />
        )}
      </div>
      <div className="g-dock">
        <p className="g-ask">{goal}</p>
        <button className="btn lg block" disabled={!safe || over} onClick={() => setStopped(true)}>
          {safe ? `Stop with ${points}` : "Tap a coin"}
        </button>
      </div>
    </>
  );
}

/* ------------------------------ More or Less ------------------------------ */

export function MoreOrLess({ finish, goal }: GameProps) {
  const day = useAsk(dayChanges);
  const all = day.data;
  const order = useRef<string[] | null>(null);
  if (all && !order.current) order.current = shuffled(POOL.filter((s) => all.has(s)));
  const [n, setN] = useState(0);
  const [pick, setPick] = useState<0 | 1 | null>(null);
  const s = useStreak(finish);
  const o = order.current;
  const at = (i: number) => o![i % o!.length];
  const pair = o ? [at(n), at(n + 1)] : [];
  const change = (sym: string) => all!.get(sym)!;
  const choose = (i: 0 | 1) => {
    if (pick !== null) return;
    setPick(i);
    const right = change(pair[i]) >= change(pair[1 - i]);
    setTimeout(() => {
      if (!right) return s.lose();
      s.win();
      setPick(null);
      setN(n + 1);
    }, 1_200);
  };
  return (
    <>
      <div className="g-board tiles">
        {o && o.length > 2 ? (
          <div className="g-pair" role="group" aria-label={goal}>
            {pair.map((sym, i) => {
              // The coin from the last round keeps its number: that's what you play against.
              const shown = pick !== null || (i === 0 && n > 0);
              const best = change(sym) >= change(pair[1 - i]);
              return (
                <button key={sym} disabled={pick !== null} className={pick === null ? "" : `${best ? "best" : "least"} ${pick === i ? "picked" : ""}`} onClick={() => choose(i as 0 | 1)}>
                  <CoinToken sym={sym} size={72} />
                  <b>{sym}</b>
                  <span className={`num ${shown ? (change(sym) < 0 ? "down" : "up") : ""}`}>{shown ? signed(change(sym)) : "?"}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <Wait error={day.error} retry={day.retry} />
        )}
      </div>
      <div className="g-dock">
        <p className="g-ask">{goal}</p>
        <Stop pot={s.pot} off={pick !== null} onClick={s.stop} />
      </div>
    </>
  );
}
