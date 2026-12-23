/** What a goal leaves on any page it is reached on: a star on the tab that leads to the card, and a little salt. */
import { useEffect, useRef, type CSSProperties } from "react";
import { useReducedMotion } from "motion/react";
import type { GoalId, GoalLevel } from "@dohyo/sdk";
import { useGoals } from "../lib/goals";
import { handful, saltOf } from "./salt";
import "./goals.css";

export const STAR = "M12 1.8l3.1 6.4 7 .9-5.1 4.9 1.3 7L12 17.6 5.7 21l1.3-7L1.9 9.1l7-.9z";
export const GOAL: Record<GoalId, { word: string; full: string }> = {
  practice: { word: "Practice fight", full: "Finish a practice fight" },
  cheer: { word: "Cheer a fight", full: "Cheer in somebody else's fight" },
  down: { word: "Call Down", full: "Call Down in a practice fight" },
  watch: { word: "Watch to the bell", full: "Watch somebody else's fight to the bell" },
  say: { word: "Squad chat", full: "Say something in your squad's chat" },
};
export const Star = () => (
  <svg className="goal-mark" viewBox="0 0 24 24" aria-hidden="true">
    <path d={STAR} className="goal-back" />
    <path d={STAR} />
  </svg>
);

const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** A handful of salt in the air, square grains as in the ring. `stay`: without movement they hang there instead of not being there. */
export function Throw({ level, n = 16, w, h, to = 0, stay }: { level: GoalLevel; n?: number; w: number; h: number; to?: 1 | 0; stay?: boolean }) {
  const box = useRef<HTMLElement>(null);
  const still = useReducedMotion();
  const grains = still && !stay ? 0 : handful(level, n);
  useEffect(() => {
    const run = [...(box.current?.children ?? [])].map((el, i) => {
      const [x, up, fall] = [(to || (i % 2 ? 1 : -1)) * rand(0.12, 1) * w, rand(0.45, 1) * h, rand(0.3, 0.7) * h];
      const at = (u: number) => ({ transform: `translate(${x * u}px, ${-4 * up * u * (1 - u) + fall * u * u}px) scale(${1 - u * 0.3})`, opacity: 1 - u ** 4 });
      const move = el.animate(Array.from({ length: 11 }, (_, k) => at(k / 10)), { duration: rand(750, 1_250), fill: "both" });
      if (still) move.pause(), (move.currentTime = rand(200, 700));
      return move;
    });
    return () => run.forEach((m) => m.cancel());
    // One throw for as long as it is on the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <span ref={box} className="throw-salt" aria-hidden="true">
      {Array.from({ length: grains }, (_, i) => (
        <i key={i} style={{ background: saltOf(level, i), "--g": `${3 + (i % 3)}px` } as CSSProperties} />
      ))}
    </span>
  );
}

/**
 * On the tab that leads to your card: a star lands there when a goal is reached, whatever page that happens on, and
 * stays until the card has been looked at. It keeps inside the tab, so it is never over a chart or a button.
 */
export function GoalStar() {
  const { goals, fresh } = useGoals();
  return (
    <span className="goal-star" data-on={fresh.length || undefined}>
      {fresh.length > 0 && (
        <span key={fresh.length} aria-hidden="true">
          <Throw level={goals!.level} n={12} w={24} h={22} />
          <Star />
        </span>
      )}
      <span className="sr-only" role="status">
        {fresh.length > 0 && `Goal reached: ${fresh.map((id) => GOAL[id].word).join(", ")}`}
      </span>
    </span>
  );
}
