/** What every practice game shares: its beat, the words on the board, the two calls, and the streak's pot. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Trail } from "./feed";
import { potAfter } from "./rules";

export interface GameProps {
  goal: string;
  finish: (points: number) => void;
}
export interface LiveProps extends GameProps {
  feed: Trail;
}
export const nowS = () => Date.now() / 1000;

/** Runs the rules ten times a second while a round is on. Drawing only shows what they said. */
export function useBeat(f: () => void, on: boolean, ms = 100) {
  const latest = useRef(f);
  latest.current = f;
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => latest.current(), ms);
    return () => clearInterval(id);
  }, [on, ms]);
}

/** One line over the board. */
export const Goal = ({ children }: { children: ReactNode }) => <p className="g-goal">{children}</p>;
/** Seconds left, big and quiet. */
export const Left = ({ s }: { s: number }) => <span className="g-left num">{Math.max(0, Math.ceil(s))}</span>;

export function UpDown({ onPick, off, words = ["Up", "Down"] }: { onPick: (up: boolean) => void; off?: boolean; words?: [string, string] }) {
  return (
    <div className="dir sm" role="group" aria-label="Your call">
      <button className="u" disabled={off} onClick={() => onPick(true)}>
        <span className="arr" aria-hidden="true">▲</span> {words[0]}
      </button>
      <button className="d" disabled={off} onClick={() => onPick(false)}>
        <span className="arr" aria-hidden="true">▼</span> {words[1]}
      </button>
    </div>
  );
}

/** Right calls in a row: each doubles the pot, a wrong one ends the round with nothing, and you may stop in between. */
export function useStreak(finish: (points: number) => void) {
  const [right, setRight] = useState(0);
  return {
    right,
    pot: potAfter(right),
    next: potAfter(right + 1),
    win: () => setRight((n) => n + 1),
    lose: () => finish(0),
    stop: () => finish(potAfter(right)),
  };
}
export function Stop({ pot, off, onClick }: { pot: number; off?: boolean; onClick: () => void }) {
  return (
    <button className="btn ghost block g-stop" disabled={off || !pot} onClick={onClick}>
      {pot ? (
        <>
          Stop with <b className="num">{pot}</b>
        </>
      ) : (
        "Each right call doubles"
      )}
    </button>
  );
}
