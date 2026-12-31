/**
 * The ring of a real fight: who stands in which corner, the clock between them, and the two at each other by how far
 * ahead they are. The numbers belong to the lines below it. Who wins comes from Reflector's two prices and the contract.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { Link } from "react-router-dom";
import { personUntil, stroopsToXlm, techniqueBy, type Clash, type ClashCard, type Side, type SquadBrief } from "@dohyo/sdk";
import { useReducedMotion } from "motion/react";
import { feel } from "../lib/feel";
import { brief, nameIn } from "../lib/fit";
import { clock, useWidth } from "../lib/hooks";
import { clashEnd, phaseOf, type Phase } from "../lib/arena";
import { houseName } from "../lib/demo";
import { pct, type Race } from "../lib/live";
import type { pairOf } from "../fighters";
import { leadIn, stanceOf, type BoutFacts } from "../bout/facts";
import { Ring, type RingHandle } from "../bout/Ring";
import { KindTag, bare, nameOf, useHouse, useNames } from "./common";
import { botComes } from "../lib/corner";
import { CoinToken, LiveDot } from "./ui";
import { m } from "./motion";
import { Keys } from "./war";
import { Crest } from "../chat/crest";
import { Fit, Name } from "./Fit";
import "../warmup.css";

const SAYS: Partial<Record<Phase, string>> = { waiting: "Starts in", live: "Ends in" };
const WORD: Partial<Record<Phase, string>> = { settling: "Time!", draw: "Dead heat", void: "No price", open: "A bot steps in", expired: "No rival", cancelled: "Called off" };

/** Who stands in a corner and what they called, in one tag: the same one as over the chart on Home. */
export function Fighter({ side, coin, who, name, corner, out, lead, won, move, squad }: { squad?: SquadBrief; side?: Side; /** A coin nobody calls up or down. */ coin?: string; who?: string | null; name: string; corner: "a" | "b"; out: boolean; lead?: boolean; won?: boolean; /** The score so far, in %. */ move?: number | null }) {
  const sym = side?.market.symbol ?? coin;
  const called = (
    <span className="st-call">
      {squad && sym && <CoinToken sym={sym} size={20} />}
      {side ? <b className={side.up ? "up" : "down"}>{side.up ? "▲ up" : "▼ down"}</b> : <b>{coin ?? "Any coin"}</b>}
    </span>
  );
  return (
    <div className={`st-fighter ${corner} ${out ? "beaten" : ""}`} data-lead={lead || undefined} data-won={won || undefined}>
      {squad ? (
        <Link to={`/squads/${squad.id}`} aria-label={`Squad ${squad.name}`}>
          <Crest s={squad} size={44} />
        </Link>
      ) : sym ? (
        <CoinToken sym={sym} size={44} />
      ) : (
        <i className="wu-none">?</i>
      )}
      <span className="st-id">
        <span className="st-who">
          {squad || who ? <Name name={squad ? squad.name : name} /> : <b className="lines-1">Open seat</b>}
          <KindTag a={who} />
        </span>
        {called}
      </span>
      {move !== undefined && move !== null && <b className="st-move num">{pct(move)}</b>}
      {squad && <Keys vault={who} />}
    </div>
  );
}

export interface StageProps {
  c: Clash;
  now: number;
  /** The scores to stand by: Reflector's own once they are out. */
  race: Race;
  /** Whether a live line exists right now. Without one the two stand still, and the screen says why. */
  feed: boolean;
  you?: string | null;
  /** Both closing prices are available while payment is pending. */
  priced: boolean;
  war?: ClashCard["war"];
  pair: ReturnType<typeof pairOf>;
  facts: BoutFacts;
  ring: RefObject<RingHandle | null>;
  /** A finished fight that is watched again, in seconds instead of minutes. */
  again?: boolean;
}

export function Stage({ c, now, race, feed, you, priced, war, pair, facts, ring, again }: StageProps) {
  const names = useNames();
  const still = useReducedMotion();
  const phase = phaseOf(c, now);
  const ph = phase === "won" && !race.final ? "settling" : phase;
  const { house } = useHouse();
  const bots = botComes(house, c.stake, c.invited);
  const [start, end] = [Number(c.start_ts), clashEnd(c)];
  const { aNow: a, bNow: b } = race;
  const ahead = ph === "won" ? (c.winner === c.creator ? "a" : "b") : ph === "draw" || ph === "void" || a === null || b === null || a === b ? null : a > b ? "a" : "b";
  const decided = ph === "won" && race.final;
  const winner = decided ? (ahead === "a" ? c.creator : c.joiner) : null;
  const left = ph === "live" ? end - now : ph === "open" ? personUntil(c.start_ts, bots) - now : ph === "waiting" ? start - now : 0;
  const pot = `${stroopsToXlm(c.stake * 2n, 0)} XLM`;
  const playing = !!you && (you === c.creator || you === c.joiner);
  const lost = playing && !!winner && winner !== you;
  const [hud, W] = useWidth(390);
  const wide = W >= 700;
  const called = (who?: string | null) => nameIn(bare(nameOf(names, who)), W);
  const nameA = c.creator === you ? "You" : called(c.creator);
  const nameB = c.joiner === you ? "You" : c.joiner ? called(c.joiner) : "";
  const way = decided && facts.technique ? techniqueBy(facts.technique) : undefined;

  /* ---- the two in the ring ---- */
  const lead = ph === "live" || ph === "settling" ? leadIn(a, b, facts.pull) : 0;
  const fighting = !decided && (ph === "live" || ph === "settling");
  // The scores stand in the tags from the first bell on, and stay there with the result.
  const shows = a !== null && b !== null && (fighting || decided || ph === "draw");
  const near = ph === "live" ? Math.min(1, Math.max(0, (60 - left) / 60)) : ph === "settling" && !decided ? 1 : 0;
  const stance = stanceOf({ ph, left, decided, known: a !== null && b !== null, feed });
  // The first look waits for the first scores, so nobody is seen jumping to where they stand. A few seconds at most.
  const [patient, setPatient] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setPatient(false), 5_000);
    return () => clearTimeout(t);
  }, []);
  // A plain account may be one of the house. Nobody is drawn until the register has been read, which brings the names too.
  const cast = !patient || Object.keys(names).length > 0 || ![c.creator, c.joiner].some((x) => x?.startsWith("G") && !houseName(x));
  const ready = !((ph === "live" || ph === "settling") && patient && feed && (a === null || b === null));
  useEffect(() => ring.current?.score(lead, near), [ring, lead, near, ready, stance]);

  /* ---- the bells and the verdict, for whoever is here when they come ---- */
  const seen = useRef({ ph, decided, left, way: way?.id });
  /** Whether it was decided before these eyes. Who opens a fight that is over reads how it was won; it isn't called out. */
  const there = useRef(false);
  useEffect(() => {
    const was = seen.current;
    seen.current = { ph, decided, left, way: way?.id };
    if (was.ph === "waiting" && ph === "live") feel("bell"), ring.current?.shout("Fight!", "teal");
    if (was.ph === "live" && ph !== "live") feel("bell"), decided || ring.current?.shout("Bell!");
    // In a replay these ten seconds take half a second.
    if (ph === "live" && left <= 10 && left > 0 && left !== was.left && !again) feel("clap");
    if (decided && !was.decided && was.ph !== "won") (there.current = true), ring.current?.call(lost ? "Out!" : winner === you ? "You win!" : `${ahead === "a" ? nameA : nameB} wins!`, lost ? "red" : "gold");
    else if (way && !was.way && was.decided && there.current) ring.current?.call(way.en, "gold");
    if (ph === "draw" && was.ph !== "draw") ring.current?.call("Dead heat");
  }, [ring, ph, decided, left, way, lost, winner, you, ahead, nameA, nameB, again]);

  return (
    <section className={`stage is-${ph} ${decided ? "decided" : ""}`} aria-label={`Fight ${c.id}`} data-technique={way?.id}>
      <Ring
        ref={ring}
        a={pair.a}
        b={pair.b}
        phase={stance}
        ready={ready}
        cast={cast}
        at={stance === "ready" ? Math.max(0, 5 - left) : 0}
        winner={decided ? ahead : null}
        pace={again ? 1 : 0.22}
        coins
        salts={facts.looks}
        leads={{ a: nameA === "You" ? "You lead!" : `${nameA} leads!`, b: nameB === "You" ? "You lead!" : `${nameB} leads!` }}
        label={`${nameA} against ${nameB || "an open corner"}`}
      >
        <div ref={hud} className="fight-hud">
          <Fighter squad={war?.a} side={c.a} who={c.creator} name={nameA} corner="a" out={decided && ahead === "b"} won={decided && ahead === "a"} lead={fighting && ahead === "a"} move={shows ? a : null} />
          <div className="st-mid">
            {left > 0 ? (
              <>
                <span className="st-say">
                  {ph === "live" && feed && !again && <LiveDot />} {ph === "live" && !feed ? "No live price" : ph === "open" ? (bots ? "Bot steps in" : "Closes in") : SAYS[ph]}
                </span>
                <b className={`st-clock num ${ph === "live" && left <= 10 ? "hot" : ""}`} role="timer" aria-label={`${ph === "live" ? "Final bell in" : ph === "open" ? "Open for" : "Bell in"} ${clock(left)}`}>
                  {clock(left)}
                </b>
              </>
            ) : winner ? (
              <m.b key="won" className={`st-clock word ${lost ? "" : "won"}`} initial={{ opacity: 0, scale: still ? 1 : 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 320, damping: 18 }}>
                {playing ? winner === you ? "You win" : "You lose" : <Fit text={`${called(winner)} wins`} w={wide ? W * 0.32 : W - 40} h={wide ? 48 : 34} most={wide ? 42 : 27} least={wide ? 20 : 15} />}
              </m.b>
            ) : (
              <>
                <b className="st-clock word">{WORD[ph]}</b>
                {ph === "settling" && <span className="st-say num">{priced ? "Waiting for payout" : now - end < 30 ? `Final price in ~${30 - Math.max(0, now - end)} s` : "Waiting for the price"}</span>}
              </>
            )}
            {way && <span className="st-say">{way.en}</span>}
          </div>
          <Fighter squad={war?.b} side={c.b_open && !c.joiner ? undefined : c.b} who={c.joiner} name={nameB} corner="b" out={decided && ahead === "a"} won={decided && ahead === "b"} lead={fighting && ahead === "b"} move={shows ? b : null} />
        </div>
      </Ring>
      {/* The pot stands between the two, and goes to whoever won it. */}
      <span className="st-pot wu-pot num" role="status" data-to={decided && !still ? ahead : undefined}>
        {ph !== "draw" && ph !== "void" && <CoinToken sym="XLM" size={30} />}
        <b>{again && !winner ? `Replay, ${pot}` : ph === "draw" || ph === "void" ? "Both stakes went back" : !winner ? `Winner gets ${pot}` : ph !== "won" ? `${pot} on its way` : lost ? `${pot} to ${brief(called(winner))}` : `${pot} paid out`}</b>
      </span>
    </section>
  );
}
