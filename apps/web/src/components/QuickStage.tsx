/**
 * The ring of a quick bout: the same two, the same ring and the same ending as in every other fight. What stands between
 * the names is another thing: the minutes that count are real and past, so their day and their time are said the whole
 * way, and whether the rise or the fall wins them.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { RESOLUTION, txUrl, type QuickBout, type TechniqueId } from "@dohyo/sdk";
import { useReducedMotion } from "motion/react";
import { feel } from "../lib/feel";
import { brief, nameIn } from "../lib/fit";
import { useWidth } from "../lib/hooks";
import { houseName } from "../lib/demo";
import type { Race } from "../lib/live";
import { LANDS, TURNS, foughtAt, type Scene } from "../lib/quick";
import { xlmOf, type Missing } from "../lib/useQuick";
import type { pairOf } from "../fighters";
import { leadIn } from "../bout/facts";
import type { Phase } from "../bout/engine";
import { Ring, type RingHandle } from "../bout/Ring";
import { Reel, type Landed } from "./Drum";
import { Fit } from "./Fit";
import { Fighter } from "./Stage";
import { bare, nameOf, useNames } from "./common";
import { m } from "./motion";
import { CoinToken } from "./ui";

const STANCE: Record<Scene, Phase> = { open: "rest", drawing: "rest", draw: "ready", live: "live", won: "over", even: "even", back: "even" };

export function QuickStage({ b, scene, at, race, landed, missing, you, pair, pull, way, paid, ring }: {
  b: QuickBout;
  scene: Scene;
  /** While the drawn minutes run: the second of them, in unix time. */
  at: number;
  race: Race | null;
  landed: Landed;
  missing: Missing;
  you?: string | null;
  pair: ReturnType<typeof pairOf>;
  pull: number | null;
  way: TechniqueId | null;
  /** The transaction that paid. */
  paid: string | null;
  ring: RefObject<RingHandle | null>;
}) {
  const names = useNames();
  const still = useReducedMotion();
  const [hud, W] = useWidth(390);
  const wide = W >= 700;
  const called = (who?: string | null) => nameIn(bare(nameOf(names, who)), W);
  const nameA = b.a === you ? "You" : called(b.a);
  const nameB = b.b === you ? "You" : b.b ? called(b.b) : "";
  const winner = scene === "won" ? (b.winner === b.a ? "a" : "b") : null;
  const playing = !!you && (you === b.a || you === b.b);
  const lost = playing && !!winner && b.winner !== you;
  const pot = `${xlmOf(b.stake * 2n)} XLM`;
  const when = b.start_ts > 0n ? foughtAt(b) : null;
  const clock = foughtAt({ start_ts: BigInt(Math.floor(at)) }).from;
  // Both can rise in a bout of falls, and then the smaller rise wins: "biggest fall" would be wrong there.
  const rule = `${b.rise ? "▲ Higher" : "▼ Lower"} line ${winner ? "won" : "wins"}`;

  const left = Number(b.start_ts) + RESOLUTION - at;
  const lead = scene === "live" && race ? leadIn(race.aNow, race.bNow, pull) : 0;
  const near = scene === "live" ? Math.min(1, Math.max(0, (60 - left) / 60)) : 0;
  // A plain account may be one of the house: nobody is drawn until the register has been read, a few seconds at most.
  const [patient, setPatient] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setPatient(false), 5_000);
    return () => clearTimeout(t);
  }, []);
  const cast = !patient || Object.keys(names).length > 0 || ![b.a, b.b].some((x) => x?.startsWith("G") && !houseName(x));
  useEffect(() => ring.current?.score(lead, near), [ring, lead, near, scene]);

  /* ---- what is called out ---- */
  const was = useRef(scene);
  useEffect(() => {
    const before = was.current;
    was.current = scene;
    if (before === "draw" && scene === "live") feel("bell"), ring.current?.shout("Fight!", "teal");
    if (before === scene || !["draw", "live"].includes(before)) return;
    if (winner) feel("bell"), ring.current?.call(lost ? "Out!" : b.winner === you ? "You win!" : `${winner === "a" ? nameA : nameB} wins!`, lost ? "red" : "gold");
    if (scene === "even") feel("bell"), ring.current?.call("Dead heat");
  }, [ring, scene, winner, lost, you, b.winner, nameA, nameB]);
  useEffect(() => {
    if (scene !== "draw" || landed === null) return;
    const wait = (s: number, f: () => void) => setTimeout(f, Math.max(0, landed + s * 1000 - performance.now()));
    const all = [wait(LANDS, () => feel("clap")), wait(TURNS, () => (feel("pop"), ring.current?.shout(b.rise ? "Higher line wins!" : "Lower line wins!", b.rise ? "teal" : "red")))];
    return () => all.forEach(clearTimeout);
  }, [ring, scene, landed, b.rise]);

  const drawing = scene === "drawing" || scene === "draw";
  return (
    <section className={`stage quick is-${scene} ${winner ? "decided" : ""}`} aria-label="Quick bout" data-technique={way ?? undefined}>
      <Ring
        ref={ring}
        a={pair.a}
        b={pair.b}
        phase={STANCE[scene]}
        cast={cast}
        winner={winner}
        pace={1}
        coins
        leads={{ a: nameA === "You" ? "You lead!" : `${nameA} leads!`, b: nameB === "You" ? "You lead!" : `${nameB} leads!` }}
        label={`${nameA} against ${nameB || "an open corner"}`}
      >
        <div ref={hud} className="fight-hud">
          <Fighter coin={b.a_coin} who={b.a} name={nameA} corner="a" out={winner === "b"} won={winner === "a"} lead={lead > 0.04} move={race && (scene === "live" || winner) ? race.aNow : null} />
          <div className="st-mid">
            {scene === "live" ? (
              <>
                <span className="st-say">{when!.day}</span>
                <b className="st-clock num" role="timer" aria-label={`${when!.day}, ${clock}`}>
                  {clock}
                </b>
              </>
            ) : winner ? (
              <m.b key="won" className={`st-clock word ${lost ? "" : "won"}`} initial={{ opacity: 0, scale: still ? 1 : 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 320, damping: 18 }}>
                {playing ? lost ? "You lose" : "You win" : <Fit text={`${called(b.winner)} wins`} w={wide ? W * 0.32 : W - 40} h={wide ? 48 : 34} most={wide ? 42 : 27} least={wide ? 20 : 15} />}
              </m.b>
            ) : drawing && !missing ? null : (
              <b className="st-clock word">{scene === "even" ? "Dead heat" : missing === "price" ? "Price is late" : missing === "number" ? "Number is late" : "Rival wanted"}</b>
            )}
            {missing && !winner && scene !== "even" && <span className="st-say">Asked again by itself</span>}
            {(scene === "live" || winner) && <b className={`st-way ${b.rise ? "up" : "down"}`}>{rule}</b>}
          </div>
          <Fighter coin={b.b_coin} who={b.b} name={nameB} corner="b" out={winner === "a"} won={winner === "b"} lead={lead < -0.04} move={race && (scene === "live" || winner) ? race.bNow : null} />
          {drawing && <Reel b={b} landed={landed} />}
        </div>
      </Ring>
      {winner || scene === "even" ? (
        <Paid hash={paid} to={winner && !still ? winner : undefined}>
          {scene === "even" ? "Both stakes went back" : lost ? `${pot} to ${brief(called(b.winner))}` : `${pot} paid out`}
        </Paid>
      ) : (
        <span className="st-pot wu-pot num" role="status">
          <CoinToken sym="XLM" size={30} />
          <b>{pot}</b>
        </span>
      )}
    </section>
  );
}
/** The payment, as a link to it on the network. It goes over to whoever won it. */
function Paid({ hash, to, children }: { hash: string | null; to?: "a" | "b"; children: string }) {
  const inside = (
    <b>
      {children}
      {hash && " ↗"}
    </b>
  );
  return hash ? (
    <a className="st-pot wu-pot num st-paid" data-to={to} href={txUrl(hash)} target="_blank" rel="noreferrer">
      {inside}
    </a>
  ) : (
    <span className="st-pot wu-pot num" data-to={to} role="status">
      {inside}
    </span>
  );
}
