/** A small drawing of each game's move, in the board's own lines. */
import type { ReactNode } from "react";

const LINE = "M4 44L14 40L22 46L32 34L40 38L50 28";
const G: Record<string, ReactNode> = {
  "tap-grid": (
    <>
      {[0, 1, 2].flatMap((c) => [0, 1, 2].map((r) => <rect key={`${c}${r}`} x={54 + c * 15} y={12 + r * 15} width="12" height="12" rx="3" className={(c === 1 && r === 0) || (c === 2 && r === 1) ? "b" : "q"} />))}
      <path d="M4 44L14 38L22 42L32 30L42 34L50 26" />
    </>
  ),
  "draw-the-line": (
    <>
      <path d="M50 30C60 12 70 46 92 14" className="band" />
      <path d={LINE} />
      <path d="M50 28C60 12 70 46 92 14" className="b" />
    </>
  ),
  rocket: (
    <>
      <path d="M4 58L92 34V64H4Z" className="fire" />
      <path d="M4 46L18 48L30 36L44 40L58 24L72 28L90 10" />
      <circle cx="90" cy="10" r="5" className="b solid" />
    </>
  ),
  "hot-streak": (
    <>
      <path d="M12 52L30 38" className="u" />
      <path d="M36 40L54 26" className="u" />
      <path d="M60 28L78 12" className="u" />
      <path d="M69 12H79V22" className="u" />
    </>
  ),
  "safe-zone": (
    <>
      <rect x="34" y="20" width="58" height="26" rx="4" className="band" />
      <path d="M34 20H92M34 46H92" className="b" />
      <path d="M4 36L14 30L24 36L34 32L46 38L58 28L70 36L82 30L92 34" />
    </>
  ),
  "path-pick": (
    <>
      <path d="M8 40L28 20L48 40L68 20L88 40" className="b" />
      {[28, 48, 68, 88].map((x, i) => (
        <circle key={x} cx={x} cy={i % 2 ? 40 : 20} r="4.5" className="b solid" />
      ))}
    </>
  ),
  "candle-call": (
    <>
      <path d="M30 8V56M66 8V56" />
      <rect x="20" y="16" width="20" height="32" rx="4" className="u solid" />
      <rect x="56" y="28" width="20" height="9" rx="3" className="d solid" />
    </>
  ),
  "coin-race": (
    <>
      <path d="M6 32C26 30 36 14 78 12" className="gold" />
      <path d="M6 32C30 34 40 26 64 28" />
      <path d="M6 32C26 36 40 48 54 48" className="dim" />
      <circle cx="82" cy="12" r="7" className="gold solid" />
      <circle cx="68" cy="28" r="6" className="w solid" />
      <circle cx="58" cy="48" r="6" className="dim solid" />
    </>
  ),
  rewind: (
    <>
      {[10, 24, 38, 52].map((x, i) => (
        <g key={x} className={i === 1 ? "d" : "u"}>
          <path d={`M${x} ${10 + i * 2}V${52 - i * 3}`} />
          <rect x={x - 4} y={18 + (i % 2) * 6} width="8" height="18" rx="2" className="solid" />
        </g>
      ))}
      <path d="M64 6V58" className="dash" />
      <path d="M74 26C74 18 88 18 88 27C88 33 81 33 81 39M81 47V48" className="b" />
    </>
  ),
  mines: (
    <>
      {[0, 1, 2, 3].flatMap((c) => [0, 1, 2].map((r) => <rect key={`${c}${r}`} x={16 + c * 17} y={8 + r * 17} width="14" height="14" rx="4" className={c === 2 && r === 1 ? "d solid" : (c + r) % 3 === 0 ? "b" : "q"} />))}
    </>
  ),
  "more-or-less": (
    <>
      <circle cx="28" cy="32" r="17" className="u" />
      <path d="M28 40V24M21 31L28 24L35 31" className="u" />
      <circle cx="70" cy="32" r="17" className="d" />
      <path d="M70 24V40M63 33L70 40L77 33" className="d" />
    </>
  ),
  closest: (
    <>
      <path d="M4 40L18 34L30 40L44 26L58 30" />
      <path d="M58 14H92" className="gold" />
      <path d="M58 30H92" className="b" />
      <path d="M58 48H92" className="dim" />
      <circle cx="58" cy="30" r="5" className="w solid" />
    </>
  ),
};
export function Glyph({ of }: { of: string }) {
  return (
    <svg className="glyph" viewBox="0 0 96 64" aria-hidden="true">
      {G[of]}
    </svg>
  );
}
