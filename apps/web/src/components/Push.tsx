/**
 * The push: the two in a fight shove each other across the ring as their prices move. Where they stand is who is ahead
 * and by how much; it is a picture, and only the price at the final bell decides. So the ring's edge can't be reached
 * while a fight runs, and the loser leaves the ring once Reflector's two prices have said who that is.
 */
import { useEffect, useRef, useState } from "react";
import { useMotionTemplate, useReducedMotion, useSpring, useTransform } from "motion/react";
import { AnimatePresence, m } from "./motion";
import { ART, Avatar } from "./ui";
import { houseName } from "../lib/demo";
import { stickerById } from "../chat/stickers";
import type { Taunt } from "../lib/social";

/** How far the pair stands from the middle, -1 to 1, for a gap between two scores in %. Never quite the edge. */
export const pushOf = (a: number | null, b: number | null) => (a === null || b === null ? 0 : Math.tanh((a - b) / 0.12));

/* ---- the ring, seen from a seat: straw bales around a disc of clay ---- */
const CX = 500;
const CY = 150;
const RX = 452;
const RY = 112;
const at = (deg: number, k = 1) => {
  const r = (deg * Math.PI) / 180;
  return [CX + Math.cos(r) * RX * k, CY + Math.sin(r) * RY * k] as const;
};
const BALES = 30;
const bales = Array.from({ length: BALES }, (_, i) => {
  const from = (i * 360) / BALES + 1.1;
  const to = ((i + 1) * 360) / BALES - 1.1;
  const pts = [0, 0.25, 0.5, 0.75, 1].map((k) => at(from + (to - from) * k));
  // Nearer bales are thicker.
  const near = (Math.sin(((from + to) / 2) * (Math.PI / 180)) + 1) / 2;
  return { d: pts.map(([x, y], k) => `${k ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(""), w: 12 + near * 13, front: near > 0.5 };
});
const Bales = ({ front }: { front: boolean }) => (
  <>
    {bales
      .filter((b) => b.front === front)
      .map((b) => (
        <g key={b.d} fill="none" strokeLinecap="round">
          <path d={b.d} stroke="#04181d" strokeWidth={b.w + 6} />
          <path d={b.d} stroke="#c8932b" strokeWidth={b.w} />
          <path d={b.d} stroke="#f0c765" strokeWidth={b.w * 0.34} transform={`translate(0 ${(-b.w * 0.2).toFixed(1)})`} />
        </g>
      ))}
  </>
);

/** The face of whoever stands in the ring, for every other place on a fight's page that means the same fighter. */
export function RingFace({ who, corner, size, ring }: { who?: string | null; corner: "a" | "b"; size: number; ring?: "you" | "opp" | "gold" }) {
  // Talos is himself in the ring; everybody else fights as the owl of their corner.
  if (corner === "b" && houseName(who) === "Talos") return <Avatar address={who} size={size} ring={ring} />;
  const face = <span className={`ring-face ${corner}`} style={{ width: size, height: size }} />;
  return ring ? <span className={`av-ring ${ring === "gold" ? "" : ring}`}>{face}</span> : face;
}

export interface PushProps {
  /** Scores in %, null before the bell. */
  a: number | null;
  b: number | null;
  /** The house's Talos stands in corner B. */
  talos: boolean;
  /** Whether anybody has taken corner B. */
  taken: boolean;
  phase: "before" | "live" | "bell" | "over";
  winner: "a" | "b" | null;
  label: string;
}

export function Push({ a, b, talos, taken, phase, winner, label }: PushProps) {
  const still = useReducedMotion();
  const p = phase === "before" ? 0 : pushOf(a, b);
  const pos = useSpring(p, { stiffness: 46, damping: 13 });
  const kick = useSpring(0, { stiffness: 320, damping: 9 });
  const apart = useSpring(phase === "before" ? 1 : 0, { stiffness: 190, damping: 17 });
  const [dust, setDust] = useState<{ n: number; to: 1 | -1 } | null>(null);
  const was = useRef(p);
  useEffect(() => {
    if (still) pos.jump(p);
    else pos.set(p);
    const d = p - was.current;
    if (Math.abs(d) < 0.012) return;
    was.current = p;
    if (still || phase !== "live") return;
    kick.set(Math.sign(d) * Math.min(1, 0.35 + Math.abs(d) * 5));
    const back = setTimeout(() => kick.set(0), 90);
    setDust((x) => ({ n: (x?.n ?? 0) + 1, to: d > 0 ? 1 : -1 }));
    return () => clearTimeout(back);
  }, [p, phase, still, pos, kick]);
  useEffect(() => {
    apart.set(phase === "before" ? 1 : 0);
  }, [phase, apart]);

  // The ring is 90.4 units of its box wide; the pair moves over the inner two thirds of it.
  const xa = useTransform([pos, kick, apart], ([x, k, g]: number[]) => x * 24 + k * 1.1 - 12.4 - g * 7);
  const xb = useTransform([pos, kick, apart], ([x, k, g]: number[]) => x * 24 + k * 1.1 + 12.4 + g * 7);
  const ra = useTransform([pos, kick, apart], ([x, k, g]: number[]) => (5 + x * 7 + k * 4) * (1 - g));
  const rb = useTransform([pos, kick, apart], ([x, k, g]: number[]) => (-5 + x * 7 + k * 4) * (1 - g));
  const ta = useMotionTemplate`translateX(${xa}cqw) rotate(${ra}deg)`;
  const tb = useMotionTemplate`translateX(${xb}cqw) rotate(${rb}deg)`;
  const over = phase === "over" && !!winner;
  const art = (side: "a" | "b") => {
    if (side === "b" && talos) return ART.talos;
    const pose = !over ? "" : winner === side ? "-win" : "-ko";
    return `/art/mascot${pose}${side === "b" ? "-b" : ""}.webp`;
  };
  const share = Math.round(50 + (over ? (winner === "a" ? 50 : -50) : p * 48));
  return (
    <div className={`push is-${phase} ${over ? `out-${winner === "a" ? "b" : "a"}` : ""}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}>
      <img className="push-bg" src={ART.arena} alt="" width={1280} height={853} fetchPriority="high" />
      <div className="push-box">
        <svg className="push-ring" viewBox="0 0 1000 330" aria-hidden="true">
          <defs>
            <radialGradient id="clay" cx="0.5" cy="0.42" r="0.62">
              <stop offset="0" stopColor="#c08a3c" />
              <stop offset="0.6" stopColor="#8a5f28" />
              <stop offset="1" stopColor="#4d3417" />
            </radialGradient>
            <linearGradient id="clay-side" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#6b4a20" />
              <stop offset="1" stopColor="#1c160c" />
            </linearGradient>
          </defs>
          {/* The raised mound, then the disc on top of it. */}
          <path d={`M22 ${CY}A478 124 0 0 0 978 ${CY}L998 218A498 108 0 0 1 2 218Z`} fill="url(#clay-side)" stroke="#04181d" strokeWidth="5" />
          <ellipse cx={CX} cy={CY} rx={RX + 26} ry={RY + 12} fill="#7a5524" stroke="#04181d" strokeWidth="5" />
          <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="url(#clay)" />
          <path d="M452 118L444 186M548 118L556 186" stroke="#f3ead8" strokeWidth="9" strokeLinecap="round" opacity="0.92" />
          <Bales front={false} />
        </svg>
        <div className="push-men">
          <m.div className="push-man a" style={over ? undefined : { transform: ta }} animate={over ? { transform: winner === "a" ? "translateX(4cqw) rotate(0deg)" : "translateX(-41cqw) rotate(-7deg)" } : undefined} transition={{ type: "spring", stiffness: 120, damping: 16 }}>
            <img src={art("a")} alt="" width={640} height={640} />
          </m.div>
          {taken ? (
            <m.div className={`push-man b ${talos ? "talos" : ""}`} style={over ? undefined : { transform: tb }} animate={over ? { transform: winner === "b" ? "translateX(-4cqw) rotate(0deg)" : `translateX(41cqw) rotate(${talos ? 16 : 7}deg)` } : undefined} transition={{ type: "spring", stiffness: 120, damping: 16 }}>
              <img src={art("b")} alt="" width={640} height={640} />
            </m.div>
          ) : (
            <span className="push-man b seat" aria-hidden="true" />
          )}
          {dust && !still && (
            <m.span key={dust.n} className="push-dust" style={{ left: `${50 + p * 24 + dust.to * 17}%`, scaleX: dust.to }} aria-hidden="true">
              <i />
              <i />
              <i />
            </m.span>
          )}
        </div>
        <svg className="push-ring front" viewBox="0 0 1000 330" aria-hidden="true">
          <Bales front />
        </svg>
      </div>
    </div>
  );
}

/** Stickers thrown by the two and by the crowd: up from the thrower's side, and gone. */
export function Taunts({ list }: { list: Taunt[] }) {
  const still = useReducedMotion();
  return (
    <div className="taunts" role="status">
      <AnimatePresence>
        {list.map((t) => {
          const s = stickerById(t.sticker);
          if (!s) return null;
          const lane = (t.key * 37) % 11;
          const x = t.side === 0 ? 8 + lane : t.side === 1 ? 82 - lane : 40 + lane * 1.8;
          return (
            <m.figure key={t.key} style={{ left: `${x}%` }} initial={{ opacity: 0, y: still ? -120 : 40, scale: still ? 1 : 0.5 }} animate={{ opacity: 1, y: -120, scale: 1 }} exit={{ opacity: 0, y: still ? -120 : -210 }} transition={{ type: "spring", stiffness: 150, damping: 17 }}>
              <img src={s.src} alt={`${s.name} sticker`} width={132} height={132} />
              <figcaption className="lines-1">{t.name || "Fighter"}</figcaption>
            </m.figure>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
