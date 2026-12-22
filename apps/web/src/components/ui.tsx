/**
 * Agon's port of Clashy's styled kit (projects/clashy/app/src/ui/kit.tsx): the same pieces and names,
 * rebuilt for the DOM. Every screen is built from these. The art they show is Agon's (docs/ART.md).
 */
import { useId, useState, type ReactNode } from "react";
import { useWidth } from "../lib/hooks";
import { Link, useNavigate } from "react-router-dom";
import { PRODUCT, TOO_DEAR, formatUsd, stroopsToXlm, txUrl } from "@agon/sdk";
import { houseName } from "../lib/demo";
import { Pill, useCountUp } from "./motion";

/* ---------- art ---------- */
export const ART = {
  mascot: "/art/mascot.webp",
  win: "/art/mascot-win.webp",
  ko: "/art/mascot-ko.webp",
  empty: "/art/empty.webp",
  mark: "/art/mark.webp",
  clash: "/art/tile-clash.webp",
  rooms: "/art/tile-rooms.webp",
  royale: "/art/tile-royale.webp",
  squads: "/art/tile-squads.webp",
  trophy: "/art/trophy.webp",
  crest: "/art/crest.webp",
  banner: "/art/banner.webp",
  radar: "/art/radar.webp",
  // More of the same cel-shaded set (Dec 18, prompts in docs/ART.md).
  lost: "/art/glaux-lost.webp",
  draw: "/art/glaux-draw.webp",
  refund: "/art/glaux-refund.webp",
  think: "/art/glaux-think.webp",
  setup: "/art/glaux-setup.webp",
  storm: "/art/glaux-storm.webp",
  search: "/art/glaux-search.webp",
  wait: "/art/glaux-wait.webp",
  wave: "/art/glaux-wave.webp",
  cheer: "/art/glaux-cheer.webp",
  rankUp: "/art/rank-up.webp",
  bell: "/art/bell.webp",
  sundial: "/art/sundial.webp",
  reflector: "/art/reflector-shield.webp",
  amphora: "/art/amphora-lots.webp",
  escrow: "/art/escrow-chest.webp",
  scroll: "/art/scroll-quill.webp",
  seal: "/art/seal-ring.webp",
  emptyRing: "/art/empty-ring.webp",
  emptyBracket: "/art/empty-bracket.webp",
  laurel: "/art/laurel-empty.webp",
  arena: "/art/arena-night.webp",
  clashScene: "/art/clash-scene.webp",
  // Landing v2 (Dec 19): new scenes in the black, cyan and laurel-gold set.
  stadium: "/art/stadium.webp",
  scale: "/art/stakes-scale.webp",
  oracle: "/art/oracle-lighthouse.webp",
  podium: "/art/podium.webp",
  // The arena set (Dec 21): full scenes, and Talos the house bot.
  faceoff: "/art/arena-faceoff.webp",
  faceoffTall: "/art/arena-faceoff-tall.webp",
  bellStrike: "/art/bell-strike.webp",
  pot: "/art/season-pot.webp",
  vault: "/art/squad-vault.webp",
  ring: "/art/royale-ring.webp",
  tunnel: "/art/lost-tunnel.webp",
  talos: "/art/talos.webp",
} as const;

export const AVATARS = Array.from({ length: 8 }, (_, i) => `/art/av-${i + 1}.webp`);
/** The house bots keep faces of their own, so no player is mistaken for one. */
const HOUSE_FACES: Record<string, string> = { Talos: "/art/talos-face.webp", Milon: AVATARS[6], Atalanta: AVATARS[1] };
const FACES = AVATARS.filter((a) => !Object.values(HOUSE_FACES).includes(a));
/** Each face in three colours on three grounds, like player 2 in a fighting game (scripts/portrait-colours.py): 54 looks. */
const LOOKS = ["", "-gold", "-marble"].flatMap((c) => ["", "-sea", "-stone"].map((g) => `${c}${g}.webp`));
/** FNV-1a, mixed once more so the low digits spread evenly. */
const hash = (s: string) => {
  let h = [...s].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619), 2166136261);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};
/** A player's illustrated avatar, picked from their address so it never changes (Clashy's default pfps). */
export function avatarOf(address?: string | null) {
  const bot = houseName(address);
  if (bot && HOUSE_FACES[bot]) return HOUSE_FACES[bot];
  if (!address) return AVATARS[0];
  const h = hash(address);
  return FACES[h % FACES.length].replace(".webp", LOOKS[Math.floor(h / FACES.length) % LOOKS.length]);
}
export function Avatar({ address, size = 40, ring, className }: { address?: string | null; size?: number; ring?: "you" | "opp" | "gold"; className?: string }) {
  const img = <img className={`av ${className ?? ""}`} src={avatarOf(address)} width={size} height={size} alt="" loading="lazy" />;
  if (!ring) return img;
  return <span className={`av-ring ${ring === "gold" ? "" : ring}`}>{img}</span>;
}

/* ---------- money ---------- */
/** "12.40 XLM" with the decimals dimmed, like Clashy's Money. */
export function Money({ stroops, size = 26, unit = "XLM", shown = 2, className }: { stroops: bigint | number; size?: number; unit?: string; shown?: number; className?: string }) {
  // Counts up from 0 if on screen at first render (see useCountUp); later balance changes show at once.
  const [ref, n] = useCountUp(Number(stroops));
  const s = stroopsToXlm(Math.round(n), shown);
  const [w, c] = s.split(".");
  return (
    <span ref={ref} className={`money t-num ${className ?? ""}`} style={{ fontSize: size, letterSpacing: -size * 0.035 }}>
      {w}
      {c !== undefined && <span className="cents">.{c}</span>}
      {unit && <span className="cents" style={{ fontSize: Math.max(12, size * 0.46), marginLeft: size * 0.16 }}>{unit}</span>}
    </span>
  );
}

/* ---------- coins ---------- */
const LOGO: Record<string, string> = {
  BTC: "/coins/btc.png",
  ETH: "/coins/eth.png",
  SOL: "/coins/sol.png",
  XRP: "/coins/xrp.png",
  ADA: "/coins/ada.png",
  AVAX: "/coins/avax.png",
  LINK: "/coins/link.png",
  UNI: "/coins/uni.png",
  MATIC: "/coins/pol.png",
  XAU: "/coins/gold.svg",
  EUR: "/coins/eurusd.svg",
  GBP: "/coins/gbpusd.svg",
};
// Only in the practice games: no contract settles on these.
for (const c of "BNB DOGE LTC ZEC NEAR ONDO SUI TAO WLD AERO ENA INJ AAVE ARB OP TIA RENDER LDO PENDLE SEI".split(" ")) LOGO[c] = `/coins/${c.toLowerCase()}.webp`;
const DISC: Record<string, [string, string]> = {
  XLM: ["#0f0f12", "✦"],
  DOT: ["#e6007a", "●"],
  ATOM: ["#2e3148", "⚛"],
  CHF: ["#d52b1e", "₣"],
  CAD: ["#d52b1e", "$"],
  MXN: ["#006847", "$"],
  BRL: ["#007a2e", "R$"],
  ARS: ["#2f6fa8", "$"],
  THB: ["#2d2a4a", "฿"],
};
/** A market's real logo where we have it, else a coloured disc with its currency sign. */
export function CoinToken({ sym, size = 36 }: { sym: string; size?: number }) {
  if (sym === "XLM")
    return (
      <span className="coin" style={{ width: size, height: size, background: "#fff" }} aria-hidden="true">
        <img src="/coins/xlm.svg" alt="" style={{ width: "70%", height: "70%", objectFit: "contain" }} />
      </span>
    );
  if (LOGO[sym])
    return (
      <span className="coin" style={{ width: size, height: size, background: "#fff" }} aria-hidden="true">
        <img src={LOGO[sym]} alt="" />
      </span>
    );
  const [bg, g] = DISC[sym] ?? ["#16262c", sym.slice(0, 1)];
  return (
    <span className="coin" style={{ width: size, height: size, background: bg, fontSize: size * (g.length > 1 ? 0.34 : 0.46) }} aria-hidden="true">
      {g}
    </span>
  );
}
/* ---------- small pieces ---------- */
export const LiveDot = () => <span className="live-dot" aria-hidden="true" />;
export function BackBtn({ to }: { to?: string }) {
  const nav = useNavigate();
  return (
    <button className="back" aria-label="Back" onClick={() => (to ? nav(to) : history.length > 1 ? nav(-1) : nav("/play"))}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" />
      </svg>
    </button>
  );
}
export function Chips<K extends string | number>({ items, value, onChange, light, label }: { items: { key: K; label: ReactNode }[]; value: K; onChange: (k: K) => void; light?: boolean; label: string }) {
  return (
    <div className={`chips ${light ? "light" : ""}`} role="group" aria-label={label}>
      {items.map((it) => (
        <button key={String(it.key)} aria-pressed={it.key === value} onClick={() => onChange(it.key)}>
          {it.label}
        </button>
      ))}
    </div>
  );
}
/** Clashy's stake picker: a dark track, the chosen option a white pill. */
/** `unit` is written once, after the numbers, and still read out with each of them. */
export function Seg<K extends string | number>({ items, value, onChange, label, sm, unit }: { items: { key: K; label: ReactNode; disabled?: boolean }[]; value: K; onChange: (k: K) => void; label: string; sm?: boolean; unit?: string }) {
  const pill = useId();
  return (
    <div className={`seg has-pill ${sm ? "sm" : ""}`} role="group" aria-label={label}>
      {items.map((it) => (
        <button key={String(it.key)} aria-pressed={it.key === value} aria-label={unit ? `${it.key} ${unit}` : undefined} disabled={it.disabled} onClick={() => onChange(it.key)}>
          {it.key === value && <Pill id={`seg-${pill}`} />}
          {it.label}
        </button>
      ))}
      {unit && (
        <i className="seg-unit" aria-hidden="true">
          {unit}
        </i>
      )}
    </div>
  );
}
/** Up / Down, as Clashy's big Long / Short buttons. */
export function DirPick({ up, onChange, sm, lockUp, lockDown }: { up: boolean; onChange: (up: boolean) => void; sm?: boolean; lockUp?: boolean; lockDown?: boolean }) {
  return (
    <div className={`dir ${sm ? "sm" : ""}`} role="group" aria-label="Direction">
      <button className="u" aria-pressed={up} disabled={lockUp} onClick={() => onChange(true)}>
        <span className="arr" aria-hidden="true">▲</span> Up
      </button>
      <button className="d" aria-pressed={!up} disabled={lockDown} onClick={() => onChange(false)}>
        <span className="arr" aria-hidden="true">▼</span> Down
      </button>
    </div>
  );
}
/** One option of a short list, with a picture. */
export function Choice({ on, onClick, icon, title, sub }: { on: boolean; onClick: () => void; icon: ReactNode; title: string; sub: string }) {
  return (
    <button className="choice" aria-pressed={on} onClick={onClick}>
      <span className="c-icon">{icon}</span>
      <span>
        <span className="c-title">{title}</span>
        <span className="c-sub">{sub}</span>
      </span>
    </button>
  );
}

/* ---------- states ---------- */
/** Nothing here yet: one picture, one line and, if there is one, the way to change that. */
export function Empty({ art, children }: { art: string; children: ReactNode }) {
  return (
    <div className="nothing">
      <img src={art} alt="" width={640} height={640} loading="lazy" />
      <p>{children}</p>
    </div>
  );
}

/** The most the network asks for the call being signed, while the passkey prompt is up. It usually charges less. */
export function FeeLine({ xlm }: { xlm: string }) {
  return (
    <p className="fee-line" role="status">
      Network fee about <b className="num">{xlm} XLM</b>, paid by {PRODUCT}
    </p>
  );
}

/** The relay's account is being filled before it can pay. */
export function MoreLine() {
  return (
    <p className="fee-line" role="status">
      Getting more test XLM
    </p>
  );
}

/** Nobody can pay for a new fight right now, so here is a real one: every link is its record on Stellar. */
const PAST: [string, string][] = [
  ["Account", "2be4192e463a94dafd40a807e430f1eb99340d60f9fb6d43a3090e9f9f117223"],
  ["Opened", "c7e95ac6675936db86e3806af2a5e0d1ac0b7a4d52474bdc7acb5305e6e70d7d"],
  ["Joined", "e18f8e835bd8636fc1dd6ae9b076e4dbf557ca230944feb2a1abeaa9d8764e19"],
  ["Paid", "7d5a1065f4ac30eea27b96788c888f8b28eeadd67a098d94ee8535eb7f20e695"],
  ["Scored", "3a88b6930550e5153fdbdc8998fdd53bb6290cd83322a6618cdf14030c0ceab6"],
];
function PastFight() {
  return (
    <div className="past">
      <Link to="/clash/83">
        <b>Past fight, Dec 22</b> Clash #83, Talos won the 4 XLM pot
      </Link>
      <p className="links">
        {PAST.map(([step, hash]) => (
          <a key={step} className="link" href={txUrl(hash)} target="_blank" rel="noreferrer">
            {step} ↗
          </a>
        ))}
      </p>
    </div>
  );
}
/** Instead of a button that would fail: why there are no new fights, and a real one to look at. */
export function OutOfXlm({ why }: { why: string }) {
  return (
    <div className="out" role="status">
      <b>{why}</b>
      <PastFight />
    </div>
  );
}
const cantPay = (msg: string) => msg.includes(TOO_DEAR) || /friendbot|isn't letting this server/i.test(msg);

export function ErrorLine({ msg, onRetry, retry = "Retry" }: { msg: string; onRetry?: () => void; retry?: string }) {
  return (
    <div className="err" role="alert">
      <span className="x" aria-hidden="true">!</span>
      <div className="grow">
        <div>{msg}</div>
        {cantPay(msg) && <PastFight />}
        {onRetry && (
          <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={onRetry}>
            {retry}
          </button>
        )}
      </div>
    </div>
  );
}
export function SkeletonRows({ n = 3, h = 70 }: { n?: number; h?: number }) {
  return (
    <div className="stack" style={{ gap: 8 }} role="status" aria-label="Loading from testnet">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="skel" style={{ height: h }} />
      ))}
    </div>
  );
}

/* ---------- charts (Clashy PriceChart: area, dashed start line, end label; crosshair on hover/touch) ---------- */
export function AreaChart({ values, labels, h = 220, color, startAt = 0, from: origin = "start", fmt = (v: number) => formatUsd(v), ariaLabel }: { values: number[]; labels?: string[]; h?: number; color?: string; startAt?: number; from?: string; fmt?: (v: number) => string; ariaLabel: string }) {
  const id = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);
  // Drawn at the width it has, so the labels are never squeezed or stretched.
  const [box, W] = useWidth(640);
  if (values.length < 2) return <div className="skel" style={{ height: h }} />;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo || Math.abs(hi) * 0.001 || 1) * 0.12;
  const L = lo - pad;
  const H = hi + pad;
  const x = (i: number) => 8 + (i * (W - 90)) / Math.max(1, values.length - 1);
  const y = (v: number) => 10 + (1 - (v - L) / (H - L)) * (h - 20);
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const last = values[values.length - 1];
  // A fight still waiting for its bell has no start price yet, so no start line.
  const begun = startAt < values.length - 1;
  const from = values[begun ? startAt : 0];
  const c = color ?? (last >= from ? "#30D158" : "#FF453A");
  const sy = y(from);
  // "start" stands at the end of the line the price has left, so the two never cross.
  const right = Math.abs(sy - y(last)) > 34;
  const hi_ = hover ?? values.length - 1;
  const move = (clientX: number, el: SVGSVGElement) => {
    const r = el.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    const i = Math.round(((px - 8) / (W - 90)) * (values.length - 1));
    setHover(Math.max(0, Math.min(values.length - 1, i)));
  };
  return (
    <div ref={box} className="area-chart" style={{ height: h }}>
    <svg
      viewBox={`0 0 ${W} ${h}`}
      height={h}
      role="img"
      aria-label={ariaLabel}
      onMouseMove={(e) => move(e.clientX, e.currentTarget)}
      onMouseLeave={() => setHover(null)}
      onTouchMove={(e) => move(e.touches[0].clientX, e.currentTarget)}
      onTouchEnd={() => setHover(null)}
    >
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c} stopOpacity="0.35" />
          <stop offset="1" stopColor={c} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L${x(values.length - 1)},${h} L${x(0)},${h} Z`} fill={`url(#g${id})`} />
      {begun && <line x1="0" x2={W} y1={sy} y2={sy} stroke="rgba(255,255,255,0.45)" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />}
      <path d={d} fill="none" stroke={c} strokeWidth="2.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      {begun && (
        <text x={right ? W - 4 : 10} textAnchor={right ? "end" : "start"} y={sy - 7} fill="#7AF0F9" fontSize="13" fontWeight="600" stroke="#070D10" strokeWidth="5" paintOrder="stroke" strokeLinejoin="round">
          {origin}
        </text>
      )}
      {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={h} stroke="rgba(255,255,255,0.35)" vectorEffect="non-scaling-stroke" />}
      <circle cx={x(hi_)} cy={y(values[hi_])} r="5" fill="#000507" stroke={c} strokeWidth="2.4" vectorEffect="non-scaling-stroke" />
      <g transform={`translate(${Math.min(W - 74, x(hi_) + 8)}, ${Math.max(2, Math.min(h - 24, y(values[hi_]) - 11))})`}>
        <rect width="70" height="24" rx="8" fill={c} />
        <text x="35" y="16.5" textAnchor="middle" fill="#03140A" fontSize="13" fontWeight="700">
          {fmt(values[hi_])}
        </text>
      </g>
      {hover !== null && labels?.[hover] && (
        <text x={Math.min(W - 60, Math.max(4, x(hover) - 28))} y={h - 6} fill="#9DB0B5" fontSize="13">
          {labels[hover]}
        </text>
      )}
    </svg>
    </div>
  );
}

/* ---------- ranks (Agon's own thresholds, from on-chain wins) ---------- */
export type Tier = "bronze" | "silver" | "gold" | "platinum" | "obsidian" | "diamond";
export const RANKS: { t: Tier; label: string; at: number }[] = [
  { t: "bronze", label: "Bronze", at: 0 },
  { t: "silver", label: "Silver", at: 2 },
  { t: "gold", label: "Gold", at: 6 },
  { t: "platinum", label: "Platinum", at: 12 },
  { t: "obsidian", label: "Obsidian", at: 25 },
  { t: "diamond", label: "Diamond", at: 50 },
];
export function tierOf(wins: number): Tier {
  return [...RANKS].reverse().find((r) => wins >= r.at)!.t;
}
export function RankBadge({ wins, size = 40 }: { wins: number; size?: number }) {
  const t = tierOf(wins);
  return <img src={`/art/rank-${t}.webp`} width={size} height={size} alt={`${t} rank`} title={`${t[0].toUpperCase()}${t.slice(1)} · ${wins} on-chain wins`} style={{ objectFit: "contain" }} />;
}
