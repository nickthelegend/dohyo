/**
 * The arena: one clash as a scene, drawn to the edges. Your corner is on the left, the rival's on the right, the
 * clock in the empty sky between them and both scores on the floor. The bell strikes when the fight starts and when
 * it ends; then the arena waits for Reflector, and the numbers roll to the prices that decide.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { stroopsToXlm, type Clash, type ClashCard, type Side, type SquadBrief } from "@agon/sdk";
import { clock } from "../lib/hooks";
import { clashEnd, phaseOf, type Phase } from "../lib/arena";
import { houseName, kindOfAll } from "../lib/demo";
import { pct, type Race } from "../lib/live";
import { KindTag, nameOf, useNames } from "./common";
import { SideText } from "./clash-bits";
import { ART, Avatar, CoinToken, LiveDot } from "./ui";
import { AnimatePresence, EASE_OUT, m, useRoll } from "./motion";
import { Push, pushOf } from "./Push";
import { Keys } from "./war";
import { Crest } from "../chat/crest";
import type { Taunt } from "../lib/social";
import { useReducedMotion } from "motion/react";

/** Which corner a viewer's eye goes to: the winner once decided, the leader while it runs. */
function ahead(c: Clash, race: Race, ph: Phase): "a" | "b" | null {
  if (ph === "won") return c.winner === c.creator ? "a" : "b";
  if (ph === "draw" || ph === "void" || race.aNow === null || race.bNow === null || race.aNow === race.bNow) return null;
  return race.aNow > race.bNow ? "a" : "b";
}

const STATE: Partial<Record<Phase, string>> = { open: "Open corner", waiting: "Next bell", live: "Live" };
const WORD: Partial<Record<Phase, string>> = { settling: "Bell!", draw: "Dead heat", void: "No price", expired: "No rival", cancelled: "Called off" };

function Score({ v, on }: { v: number | null; on: boolean }) {
  const shown = useRoll(v, 320);
  return <div className={`st-score num ${on ? "on" : ""}`}>{pct(shown)}</div>;
}

function Fighter({ side, who, score, corner, lead, out, you, started, tag, squad }: { squad?: SquadBrief; side?: Side; who?: string | null; score: number | null; corner: "a" | "b"; lead: boolean; out: boolean; you: boolean; started: boolean; tag: boolean }) {
  const names = useNames();
  return (
    <div className={`st-fighter ${corner} ${lead ? "lead" : ""} ${out ? "out" : ""}`}>
      {started && <Score v={score} on={lead} />}
      <div className="st-name">
        {squad ? (
          <Link to={`/squads/${squad.id}`} aria-label={`Squad ${squad.name}`}>
            <Crest s={squad} size={52} />
          </Link>
        ) : who ? <Avatar address={who} size={44} ring={corner === "a" ? "you" : "opp"} /> : <span className="st-seat" aria-hidden="true" />}
        <span className="st-id">
          <span className="st-who">
            <b className="lines-1">{squad ? squad.name : who ? (you ? "You" : nameOf(names, who)) : "Open corner"}</b>
            {tag && <KindTag a={who} />}
          </span>
          {side && (
            <span className="st-call">
              <CoinToken sym={side.market.symbol} size={20} /> <SideText s={side} />
            </span>
          )}
        </span>
        {squad && <Keys vault={who} />}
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

/** Glaux against Talos when the house is in the other corner (or nobody is yet), two fists for everyone else. */
export function Scene({ house, push = 0 }: { house: boolean; push?: number }) {
  return (
    <div className="st-scene" aria-hidden="true">
      {house ? (
        <img src={ART.faceoff} alt="" width={1536} height={1024} fetchPriority="high" />
      ) : (
        <img className="fists" src={ART.clashScene} alt="" width={1280} height={853} style={{ transform: `translateX(${push.toFixed(2)}%) scale(1.07)` }} fetchPriority="high" />
      )}
    </div>
  );
}

export function Stage({ c, now, race, you, to, oracle, taunts, war, push = false, className = "" }: { c: Clash; now: number; race: Race; you?: string | null; to?: string; oracle?: { a: number; b: number } | null; taunts?: Taunt[]; war?: ClashCard["war"]; /** The live picture: the two shove each other over the ring. */ push?: boolean; className?: string }) {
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
  const pot = `${stroopsToXlm(c.stake * 2n)} XLM`;
  const started = ph === "live" || ph === "settling" || ph === "won" || (ph === "draw" && race.final);
  const share = known.aNow !== null && known.bNow !== null ? 50 + pushOf(known.aNow, known.bNow) * 44 : 50;
  const playing = !!you && (you === c.creator || you === c.joiner);
  const lost = playing && !!winner && winner !== you;
  const kind = kindOfAll([c.creator, c.joiner]);

  return (
    <section className={`stage is-${ph} ${push ? "ring" : vsHouse ? "duo" : "fists"} ${bell ? "bell" : ""} ${decided ? `decided won-${lead}` : ""} ${className}`} aria-label={`Clash ${c.id}`}>
      {push ? (
        <Push
          a={started ? known.aNow : null}
          b={started ? known.bNow : null}
          talos={houseName(c.joiner) === "Talos"}
          taken={seatTaken}
          phase={decided || (ph === "draw" && race.final) ? "over" : ph === "live" ? "live" : ph === "settling" ? "bell" : "before"}
          winner={decided ? lead : null}
          taunts={taunts}
          label={`Who is ahead in clash ${c.id}`}
        />
      ) : (
        <Scene house={vsHouse} push={started ? (share - 50) * 0.05 : 0} />
      )}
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

      <div className="st-mid">
        {left > 0 ? (
          <>
            <div className="st-state">
              {ph === "live" && <LiveDot />} {STATE[ph]}
              {kind && <span className="chip-tag">{kind}</span>}
            </div>
            <div className="st-clock num" role="timer" aria-label={`${ph === "live" ? "Final bell" : "Bell"} in ${clock(left)}`}>
              {clock(left)}
            </div>
            <div className="st-pot num">{pot} pot</div>
          </>
        ) : winner ? (
          <m.div key="won" initial={{ opacity: 0, scale: still ? 1 : 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 320, damping: 18 }}>
            <div className={`st-clock word ${lost ? "" : "won"}`}>{playing ? (winner === you ? "You win" : "You lose") : `${nameOf(names, winner)} wins`}</div>
            <div className="st-pot num">
              {pot} {ph !== "won" ? "on its way" : lost ? `to ${nameOf(names, winner)}` : "paid"}
              {kind && <span className="chip-tag">{kind}</span>}
            </div>
          </m.div>
        ) : (
          <>
            <div className="st-clock word">{WORD[ph]}</div>
            <div className="st-pot plain" role="status">
              {ph !== "settling" ? "Both stakes went back" : now - end < 30 ? `Reflector's price in ~${30 - Math.max(0, now - end)}s` : "Waiting for Reflector's price"}
            </div>
          </>
        )}
      </div>

      <div className="st-corners">
        <Fighter squad={war?.a} side={c.a} who={c.creator} score={known.aNow} corner="a" lead={lead === "a"} out={decided && lead === "b"} you={!!you && you === c.creator} started={started} tag={!kind} />
        <Fighter squad={war?.b} side={c.b_open && !seatTaken ? undefined : c.b} who={c.joiner} score={known.bNow} corner="b" lead={lead === "b"} out={decided && lead === "a"} you={!!you && you === c.joiner} started={started} tag={!kind} />
      </div>
      {started && !push && (
        <div className="st-tug" role="meter" aria-label={`Who is ahead in clash ${c.id}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share)}>
          <i style={{ transform: `scaleX(${share / 100})` }} />
        </div>
      )}
      {to && <Link className="st-link" to={to} aria-label={`Open clash ${c.id}, ${nameOf(names, c.creator)} against ${c.joiner ? nameOf(names, c.joiner) : "an open corner"}`} />}
    </section>
  );
}
