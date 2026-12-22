/**
 * The arena: one clash as a scene. Cyan corner on the left, marble on the right, the clock between them, and
 * both scores under the fighters. The bell is the moment the page is built around: it strikes when the fight
 * starts and when it ends, then the arena waits for Reflector and the numbers roll to the prices that decide.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { RESOLUTION, stroopsToXlm, type Clash, type Side } from "@agon/sdk";
import { clock } from "../lib/hooks";
import { clashEnd, phaseOf, type Phase } from "../lib/arena";
import { houseName } from "../lib/demo";
import { pct, type Race } from "../lib/live";
import { KindTag, nameOf, useNames } from "./common";
import { ART, Avatar, CoinToken, LiveDot } from "./ui";
import { AnimatePresence, EASE_OUT, m, useRoll } from "./motion";
import { useReducedMotion } from "motion/react";

/** Which corner a viewer's eye goes to: the winner once decided, the leader while it runs. */
function ahead(c: Clash, race: Race, ph: Phase): "a" | "b" | null {
  if (ph === "won") return c.winner === c.creator ? "a" : "b";
  if (ph === "draw" || ph === "void" || race.aNow === null || race.bNow === null || race.aNow === race.bNow) return null;
  return race.aNow > race.bNow ? "a" : "b";
}

const PILL: Record<Phase, string> = {
  open: "Open: anyone can take the other corner",
  waiting: "Matched: waiting for the bell",
  live: "Live",
  settling: "Final bell",
  won: "Settled",
  draw: "Draw",
  void: "Void",
  expired: "Expired",
  cancelled: "Cancelled",
};

function Score({ v, on }: { v: number | null; on: boolean }) {
  const shown = useRoll(v, 320);
  return <div className={`st-score num ${on ? "on" : ""}`}>{pct(shown)}</div>;
}

function Fighter({ side, who, score, corner, lead, out, you, started }: { side?: Side; who?: string | null; score: number | null; corner: "a" | "b"; lead: boolean; out: boolean; you: boolean; started: boolean }) {
  const names = useNames();
  return (
    <div className={`st-fighter ${corner} ${lead ? "lead" : ""} ${out ? "out" : ""}`}>
      {started ? <Score v={score} on={lead} /> : null}
      <div className="st-name">
        {who ? <Avatar address={who} size={40} ring={corner === "a" ? "you" : "opp"} /> : <span className="st-seat" aria-hidden="true">?</span>}
        <span className="st-id">
          <span className="st-who">
            <b className="lines-1">{who ? nameOf(names, who) : "Open corner"}</b>
            {you ? <span className="chip-tag you">you</span> : <KindTag a={who} />}
          </span>
          <span className="st-call">
            {side ? (
              <>
                <CoinToken sym={side.market.symbol} size={20} /> {side.market.symbol} <b className={side.up ? "up" : "down"}>{side.up ? "▲ up" : "▼ down"}</b>
              </>
            ) : (
              "picks any coin"
            )}
          </span>
        </span>
      </div>
    </div>
  );
}

/** Plays the bell once when a fight crosses its start or end while the page is open. */
function useBell(ph: Phase) {
  const prev = useRef(ph);
  const [bell, setBell] = useState<"start" | "end" | null>(null);
  useEffect(() => {
    const was = prev.current;
    prev.current = ph;
    const hit = was === "waiting" && ph === "live" ? "start" : was === "live" && ph !== "live" ? "end" : null;
    if (!hit) return;
    setBell(hit);
    const t = setTimeout(() => setBell(null), 2_600);
    return () => clearTimeout(t);
  }, [ph]);
  return bell;
}

export function Stage({ c, now, race, you, size = "full", to, foot, oracle }: { c: Clash; now: number; race: Race; you?: string | null; size?: "full" | "hero"; to?: string; foot?: ReactNode; oracle?: { a: number; b: number } | null }) {
  const names = useNames();
  const still = useReducedMotion();
  const ph = phaseOf(c, now);
  const bell = useBell(ph);
  const start = Number(c.start_ts);
  const end = clashEnd(c);
  const seatTaken = !!c.joiner;
  const vsHouse = houseName(c.joiner) === "Talos" || !seatTaken;
  // Between the final bell and the contract's payout, Reflector's own two prices already say who won.
  const known: Race = oracle && !race.final ? { ...race, aNow: oracle.a, bNow: oracle.b } : race;
  const lead = ahead(c, known, ph);
  const decided = ph === "won" || (!!oracle && ph === "settling" && !!lead);
  const winner = decided ? (lead === "a" ? c.creator : c.joiner) : null;
  const left = ph === "live" ? end - now : ph === "open" || ph === "waiting" ? start - now : 0;
  const pot = stroopsToXlm(c.stake * 2n);
  const started = ph === "live" || ph === "settling" || ph === "won" || (ph === "draw" && race.final);
  const share = known.aNow !== null && known.bNow !== null ? 50 + Math.max(-1, Math.min(1, (known.aNow - known.bNow) * 4)) * 44 : 50;
  const since = Math.max(0, now - end);

  return (
    <section className={`stage ${size} is-${ph} ${bell ? "bell" : ""} ${lead ? `lead-${lead}` : ""} ${decided ? "decided" : ""}`} aria-label={`Clash ${c.id}`}>
      <div className="st-scene" aria-hidden="true">
        <img src={vsHouse ? ART.faceoff : ART.clashScene} alt="" width={1536} height={1024} className={vsHouse ? "" : "fists"} />
        <span className="st-glow a" />
        <span className="st-glow b" />
      </div>
      <AnimatePresence>
        {bell && (
          <m.div key={bell} className="st-bell" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.12 } }} exit={{ opacity: 0, transition: { duration: 0.35, ease: EASE_OUT } }} role="status">
            <m.img src={ART.bellStrike} alt="" width={1536} height={1024} initial={{ scale: still ? 1 : 1.08 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 260, damping: 11 }} />
            {!still && [0, 1, 2].map((i) => <span key={i} className="st-ring" style={{ animationDelay: `${i * 170}ms` }} />)}
            <m.b initial={{ opacity: 0, y: still ? 0 : 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: EASE_OUT, delay: 0.1 }}>
              {bell === "start" ? "Fight!" : "Final bell"}
            </m.b>
          </m.div>
        )}
      </AnimatePresence>

      <div className="st-top">
        <span className={`st-pill ${ph === "live" ? "live" : ""}`}>
          {ph === "live" && <LiveDot />}
          {PILL[ph]}
        </span>
        <span className="st-pot">
          <b className="num">{pot} XLM</b> pot · {(c.rounds * RESOLUTION) / 60} min
        </span>
      </div>

      <div className="st-mid">
        {left > 0 ? (
          <>
            <div className="st-clock num" role="timer" aria-label={`${ph === "live" ? "Final bell" : "Bell"} in ${clock(left)}`}>
              {clock(left)}
            </div>
            <div className="st-note">{ph === "live" ? "to the final bell" : ph === "open" ? "for a rival to step in" : "to the bell"}</div>
          </>
        ) : ph === "settling" && !decided ? (
          <>
            <div className="st-clock word">Bell!</div>
            <div className="st-note" role="status">
              Reflector publishes the closing price about 30 s after it · {since}s
            </div>
          </>
        ) : winner ? (
          <m.div key="won" initial={{ opacity: 0, scale: still ? 1 : 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 320, damping: 18 }}>
            <div className="st-clock word won">{you && winner === you ? "You win" : you && (you === c.creator || you === c.joiner) ? "You lose" : `${nameOf(names, winner)} wins`}</div>
            <div className="st-note">{ph === "won" ? `The contract paid ${pot} XLM` : `Reflector has spoken. The contract is paying ${pot} XLM`}</div>
          </m.div>
        ) : (
          <>
            <div className="st-clock word">{ph === "draw" ? "Draw" : ph === "void" ? "No price" : ph === "expired" ? "No rival" : "Called off"}</div>
            <div className="st-note">{ph === "void" ? "Reflector skipped a price, so both stakes went back" : ph === "draw" ? "Both stakes went back" : ph === "expired" ? "Nobody took the corner, so the stake goes back" : "The stake went back to its owner"}</div>
          </>
        )}
      </div>

      <div className="st-corners">
        <Fighter side={c.a} who={c.creator} score={known.aNow} corner="a" lead={lead === "a"} out={decided && lead === "b"} you={!!you && you === c.creator} started={started} />
        <Fighter side={c.b_open && !seatTaken ? undefined : c.b} who={c.joiner} score={known.bNow} corner="b" lead={lead === "b"} out={decided && lead === "a"} you={!!you && you === c.joiner} started={started} />
      </div>
      <div className="st-tug" role="meter" aria-label={`Who is ahead in clash ${c.id}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share)}>
        <i style={{ transform: `scaleX(${(started ? share : 50) / 100})` }} />
      </div>
      {foot}
      {to && <Link className="st-link" to={to} aria-label={`Open clash ${c.id}, ${nameOf(names, c.creator)} against ${c.joiner ? nameOf(names, c.joiner) : "an open corner"}`} />}
    </section>
  );
}
