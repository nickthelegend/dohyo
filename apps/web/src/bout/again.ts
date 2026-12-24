/**
 * Watching a finished fight again: five minutes, or an hour, in twenty seconds. The ring and the lines are the ones of
 * the live page; only the clock is another (lib/replay.ts).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Clash } from "@dohyo/sdk";
import { clashEnd } from "../lib/arena";
import { feel } from "../lib/feel";
import type { Race } from "../lib/live";
import { LONG, RITUAL, canWatchAgain, clockAt, raceAt } from "../lib/replay";

/** The same fight before anybody had settled it: the page reads the phase from this and the clock. */
const undecided = (c: Clash): Clash => ({ ...c, status: { tag: "Matched", values: undefined } as unknown as Clash["status"], winner: undefined });

export interface Again {
  /** What the ring and the lines show now, or null when they show how it stands. */
  view: { c: Clash; now: number; race: Race; live: boolean } | null;
  /** Goes up with every replay. The ring starts anew with it. */
  n: number;
  /** There is something to watch. */
  can: boolean;
  play(): void;
  stop(): void;
}
/**
 * `auto`: the link asked for it, so the result waits behind the ring until the replay begins. `long`: how many seconds
 * the fight itself takes. `ready`: false while the contract hasn't decided, for a bout that is only ever seen this way.
 */
export function useAgain(c: Clash, race: Race, auto: boolean, { long = LONG, ready = true }: { long?: number; ready?: boolean } = {}): Again {
  const can = canWatchAgain(race);
  const [n, setN] = useState(0);
  /** Seconds into the replay; null when none is on. */
  const [at, setAt] = useState<number | null>(null);
  const [waits, setWaits] = useState(auto);
  const start = Number(c.start_ts);
  const span = clashEnd(c) - start;
  const play = useCallback(() => {
    feel("pop");
    setWaits(false);
    setN((x) => x + 1);
    setAt(0);
  }, []);
  const stop = useCallback(() => {
    setWaits(false);
    setAt(null);
  }, []);

  const on = at !== null;
  useEffect(() => {
    if (!on) return;
    let raf = 0;
    let [drawn, claps] = [0, 0];
    const from = performance.now();
    const tick = () => {
      const s = (performance.now() - from) / 1000;
      const clap = Math.max(0, Math.min(3, Math.floor(s - RITUAL + 4)));
      if (clap > claps && s < RITUAL) feel("clap");
      claps = clap;
      if (s >= RITUAL + long) return setAt(null);
      // Twenty-five times a second is as smooth as a line gets; the ring itself moves with every frame.
      if (s - drawn > 0.04) setAt((drawn = s));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [on, n, long]);

  // A link that asks for the replay gets it once the lines are there. Without them it shows the result after a moment.
  const began = useRef(false);
  const lines = can && race.a.length > 2;
  useEffect(() => {
    if (!waits || !ready || began.current) return;
    const go = () => {
      began.current = true;
      if (can) play();
      else stop();
    };
    const t = setTimeout(go, lines ? 700 : 6_000);
    return () => clearTimeout(t);
  }, [waits, ready, lines, can, play, stop]);

  if (!on && !waits) return { view: null, n, can, play, stop };
  const now = on ? clockAt(at, start, span, long) : start - RITUAL - 2;
  return { view: { c: undecided(c), now: now < start ? now : Math.min(now, start + span - 0.001), race: raceAt(race, now - start), live: on && now >= start }, n, can, play, stop };
}
