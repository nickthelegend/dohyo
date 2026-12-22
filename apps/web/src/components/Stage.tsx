/**
 * The ring over a fight's lines: who stands in which corner, the clock between them, and the two shoving each other by
 * how far ahead they are. The numbers belong to the lines below it. The bell strikes over both.
 */
import { pic } from "../art";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { closesAt, stroopsToXlm, type Clash, type ClashCard, type Side, type SquadBrief } from "@agon/sdk";
import { useReducedMotion } from "motion/react";
import { feel } from "../lib/feel";
import { clock } from "../lib/hooks";
import { clashEnd, phaseOf, type Phase } from "../lib/arena";
import { kindOfAll } from "../lib/demo";
import type { Race } from "../lib/live";
import { KindTag, bare, nameOf, useNames } from "./common";
import { SideText } from "./clash-bits";
import { CoinToken, LiveDot } from "./ui";
import { AnimatePresence, EASE_OUT, m } from "./motion";
import { Push, RingFace } from "./Push";
import { Keys } from "./war";
import { Crest } from "../chat/crest";

const STATE: Partial<Record<Phase, string>> = { open: "until it closes", waiting: "to the bell", live: "Live" };
const WORD: Partial<Record<Phase, string>> = { settling: "Bell!", draw: "Dead heat", void: "No price", expired: "No rival", cancelled: "Called off" };

function Fighter({ side, who, corner, out, you, tag, squad }: { squad?: SquadBrief; side?: Side; who?: string | null; corner: "a" | "b"; out: boolean; you: boolean; tag: boolean }) {
  const names = useNames();
  return (
    <div className={`st-fighter ${corner} ${out ? "beaten" : ""}`}>
      {squad ? (
        <Link to={`/squads/${squad.id}`} aria-label={`Squad ${squad.name}`}>
          <Crest s={squad} size={52} />
        </Link>
      ) : who ? (
        <RingFace who={who} corner={corner} size={48} ring={corner === "a" ? "you" : "opp"} />
      ) : (
        <span className="st-seat" aria-hidden="true" />
      )}
      <span className="st-id">
        <span className="st-who">
          <b className="lines-1">{squad ? squad.name : who ? (you ? "You" : bare(nameOf(names, who))) : "Open corner"}</b>
          {tag && <KindTag a={who} />}
        </span>
        {side && (
          <span className="st-call">
            <CoinToken sym={side.market.symbol} size={20} /> <SideText s={side} />
          </span>
        )}
        {/* On a phone the ring starts right under the clock, so each label stands under its own fighter. */}
        <span className="st-tag">
          <KindTag a={who} />
        </span>
      </span>
      {squad && <Keys vault={who} />}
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
/** The gong, over the ring and the lines. */
export function BellStrike({ ph }: { ph: Phase }) {
  const bell = useBell(ph);
  const still = useReducedMotion();
  useEffect(() => {
    if (bell) feel("bell");
  }, [bell]);
  return (
    <AnimatePresence>
      {bell && (
        <m.div key={bell} className="st-bell" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.12 } }} exit={{ opacity: 0, transition: { duration: 0.35, ease: EASE_OUT } }} role="status">
          <m.img {...pic("bellStrike")} initial={{ scale: still ? 1 : 1.08 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 260, damping: 11 }} />
          {!still && [0, 1, 2].map((i) => <span key={i} className="st-ring" style={{ animationDelay: `${i * 170}ms` }} />)}
          <m.b initial={{ opacity: 0, y: still ? 0 : 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: EASE_OUT, delay: 0.1 }}>
            {bell === "start" ? "Fight!" : "Final bell"}
          </m.b>
        </m.div>
      )}
    </AnimatePresence>
  );
}

/** `race` holds the scores to stand by: Reflector's own once they are out. */
export function Stage({ c, now, race, you, sure, war }: { c: Clash; now: number; race: Race; you?: string | null; /** Reflector's two final prices are out, so the winner is certain before the contract pays. */ sure: boolean; war?: ClashCard["war"] }) {
  const names = useNames();
  const still = useReducedMotion();
  const ph = phaseOf(c, now);
  const end = clashEnd(c);
  const { aNow: a, bNow: b } = race;
  const lead = ph === "won" ? (c.winner === c.creator ? "a" : "b") : ph === "draw" || ph === "void" || a === null || b === null || a === b ? null : a > b ? "a" : "b";
  const decided = ph === "won" || (sure && ph === "settling" && !!lead);
  const winner = decided ? (lead === "a" ? c.creator : c.joiner) : null;
  const left = ph === "live" ? end - now : ph === "open" ? closesAt(c.start_ts) - now : ph === "waiting" ? Number(c.start_ts) - now : 0;
  const pot = `${stroopsToXlm(c.stake * 2n, 0)} XLM pot`;
  const started = ph === "live" || ph === "settling" || ph === "won" || (ph === "draw" && race.final);
  const playing = !!you && (you === c.creator || you === c.joiner);
  const lost = playing && !!winner && winner !== you;
  const kind = kindOfAll([c.creator, c.joiner]);
  return (
    <section className={`stage is-${ph} ${decided ? "decided" : ""}`} aria-label={`Clash ${c.id}`}>
      <Push
        a={started ? a : null}
        b={started ? b : null}
        who={{ a: c.creator, b: c.joiner }}
        taken={!!c.joiner}
        phase={decided || (ph === "draw" && race.final) ? "over" : ph === "live" ? "live" : ph === "settling" ? "bell" : "before"}
        winner={decided ? lead : null}
        label={`Who is ahead in clash ${c.id}`}
      />
      <Fighter squad={war?.a} side={c.a} who={c.creator} corner="a" out={decided && lead === "b"} you={!!you && you === c.creator} tag={!kind} />
      <div className="st-mid">
        {left > 0 ? (
          <b className="st-clock num" role="timer" aria-label={`${ph === "live" ? "Final bell" : ph === "open" ? "Closes" : "Bell"} in ${clock(left)}`}>
            {clock(left)}
          </b>
        ) : winner ? (
          <m.b key="won" className={`st-clock word ${lost ? "" : "won"}`} initial={{ opacity: 0, scale: still ? 1 : 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 320, damping: 18 }}>
            {playing ? (winner === you ? "You win" : "You lose") : `${bare(nameOf(names, winner))} wins`}
          </m.b>
        ) : (
          <b className="st-clock word">{WORD[ph]}</b>
        )}
        <span className={`st-pot num ${winner || left > 0 ? "" : "plain"}`} role="status">
          {left > 0 && (
            <i>
              {ph === "live" && <LiveDot />} {STATE[ph]}
            </i>
          )}
          {left > 0 ? pot : winner && ph === "won" && !lost ? `${pot.replace(" pot", "")} paid out` : winner ? `${pot} ${ph !== "won" ? "on its way" : lost ? `to ${bare(nameOf(names, winner))}` : ""}`.trim() : ph !== "settling" ? "Both stakes went back" : now - end < 30 ? `Reflector's price in ~${30 - Math.max(0, now - end)}s` : "Waiting for Reflector's price"}
          {kind && <span className="chip-tag">{kind}</span>}
        </span>
      </div>
      <Fighter squad={war?.b} side={c.b_open && !c.joiner ? undefined : c.b} who={c.joiner} corner="b" out={decided && lead === "a"} you={!!you && you === c.joiner} tag={!kind} />
    </section>
  );
}
