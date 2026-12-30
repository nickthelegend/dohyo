import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMedia } from "./hooks";
import type { Race } from "./live";
import { glide, reversed } from "./settle";

/** Called in a fight keyed by its id. Save the last estimate actually drawn before either on-chain read finishes. */
export function useVerdict(race: Race, oracle: [number, number] | null) {
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const last = useRef<Race | null>(null);
  const [progress, setProgress] = useState(0);
  const ready = race.final || !!oracle;
  useLayoutEffect(() => {
    if (!ready && race.aNow !== null && race.bNow !== null) last.current = race;
  }, [ready, race]);
  useEffect(() => {
    if (!ready || still || !last.current) return;
    const start = performance.now();
    let frame: number;
    const step = (now: number) => {
      const k = Math.min(1, Math.max(0, now - start) / 650);
      setProgress(1 - (1 - k) ** 3);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [ready, still]);
  const from = last.current;
  const target = race.final ? [race.aNow!, race.bNow!] : oracle;
  if (!target) return { shown: race, changed: false };
  const [a, b] = target;
  const changed = race.final && !!from && reversed(from, a, b);
  // Opening an old result has no live estimate to transition from.
  const shown = !from && race.final ? race : glide(from ?? race, a, b, still || !from ? 1 : progress, race.final);
  return { shown, changed };
}
