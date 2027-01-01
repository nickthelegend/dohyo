/**
 * The ring of a Live bout: the same two, the same ring and the same ending as in every other fight. Between the names
 * stands what matters now: who picked what, how long until the start, how long until the end, who won.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { LIVE, stroopsToXlm, txUrl } from "@dohyo/sdk";
import { useReducedMotion } from "motion/react";
import { feel } from "../lib/feel";
import { brief, nameIn } from "../lib/fit";
import { clock, useWidth } from "../lib/hooks";
import { houseName } from "../lib/demo";
import type { Race } from "../lib/live";
import { leadOn, type Scene } from "../lib/livebout";
import { pct } from "../lib/pct";
import type { pairOf } from "../fighters";
import type { Phase } from "../bout/engine";
import { Ring, type RingHandle } from "../bout/Ring";
import { Fit } from "./Fit";
import { Fighter } from "./Stage";
import { bare, nameOf, useHouse, useNames } from "./common";
import { m } from "./motion";
import { CoinToken } from "./ui";

/** A stake in words: "2", and "0.5" where it isn't whole. */
export const xlmOf = (stroops: bigint) => stroopsToXlm(stroops, stroops % 10_000_000n ? undefined : 0);

const stance = (scene: Scene, left: number): Phase =>
  scene === "live" ? "live" : scene === "paying" ? "hold" : scene === "won" ? "over" : scene === "even" || scene === "back" ? "even" : scene === "ready" && left <= 4 ? "ready" : "rest";

export function BoutStage({ a, b, coins, stake, winner, scene, race, left = 0, why, late, you, pair, pull = null, paid, ring, label = "Live bout" }: {
  a: string;
  /** Also a bot whose stake is still on the way. */
  b?: string;
  coins: [string, string | undefined];
  stake: bigint;
  winner?: string;
  scene: Scene;
  race: Race | null;
  /** Seconds to the start, and then to the end. */
  left?: number;
  /** What the bot went by: how far its coin had gone in the last minute, in %. */
  why?: number;
  /** The prices of an end aren't there yet. */
  late?: boolean;
  you?: string | null;
  pair: ReturnType<typeof pairOf>;
  pull?: number | null;
  /** The transaction that paid. */
  paid: string | null;
  ring: RefObject<RingHandle | null>;
  label?: string;
}) {
  const names = useNames();
  const { house, error } = useHouse();
  const still = useReducedMotion();
  const [hud, W] = useWidth(390);
  const wide = W >= 700;
  const called = (who?: string | null) => nameIn(bare(nameOf(names, who)), W);
  const nameA = a === you ? "You" : called(a);
  const nameB = b === you && b ? "You" : b ? called(b) : "";
  const won = scene === "won" ? (winner === a ? "a" : "b") : null;
  const playing = !!you && (you === a || you === b);
  const lost = playing && !!won && winner !== you;
  const pot = `${xlmOf(stake * 2n)} XLM`;
  const running = scene === "live" || scene === "paying";
  const moving = race && (running || won || scene === "even") ? race : null;
  const lead = moving && running ? leadOn(moving, pull) : 0;
  const near = scene === "paying" ? 1 : scene === "live" ? Math.min(1, Math.max(0, (15 - left) / 15)) : 0;
  const secs = Math.max(0, Math.ceil(left));
  // A plain account may be one of the house: nobody is drawn until that is known, a few seconds at most.
  const [patient, setPatient] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setPatient(false), 5_000);
    return () => clearTimeout(t);
  }, []);
  const cast = !patient || !!house || !!error || Object.keys(names).length > 0 || ![a, b].some((x) => x?.startsWith("G") && !houseName(x));
  useEffect(() => ring.current?.score(lead, near), [ring, lead, near, scene]);

  /* ---- what is called out ---- */
  const was = useRef(scene);
  useEffect(() => {
    const before = was.current;
    was.current = scene;
    if (before === scene) return;
    if (before === "open" && coins[1] && ["picked", "ready"].includes(scene)) feel("pop"), ring.current?.shout(`${coins[1]}!`, "red");
    if (scene === "live" && before === "ready") feel("bell"), ring.current?.shout("Fight!", "teal");
    if (scene === "paying") feel("bell"), ring.current?.shout("Time!", "teal");
    if (!["live", "paying"].includes(before)) return;
    if (won) feel("clap"), ring.current?.call(lost ? "Out!" : winner === you ? "You win!" : `${won === "a" ? nameA : nameB} wins!`, lost ? "red" : "gold");
    if (scene === "even") ring.current?.call("Dead heat");
  }, [ring, scene, won, lost, you, winner, nameA, nameB, coins]);
  // Three claps before the start, and the last three seconds.
  useEffect(() => {
    if ((scene === "ready" || scene === "live") && secs > 0 && secs <= 3) feel("clap");
  }, [scene, secs]);

  return (
    <section className={`stage duo is-${scene} ${won ? "decided" : ""} ${late && scene === "paying" ? "is-late" : ""}`} aria-label={label} data-scene={scene}>
      <Ring
        ref={ring}
        a={pair.a}
        b={pair.b}
        phase={stance(scene, left)}
        cast={cast}
        winner={won}
        pace={1}
        coins
        leads={{ a: nameA === "You" ? "You lead!" : `${nameA} leads!`, b: nameB === "You" ? "You lead!" : `${nameB} leads!` }}
        label={`${nameA} against ${nameB || "an open corner"}`}
      >
        <div ref={hud} className="fight-hud">
          <Fighter coin={coins[0]} who={a} name={nameA} corner="a" out={won === "b"} won={won === "a"} lead={lead > 0.04} move={moving?.aNow ?? null} />
          <div className="st-mid">
            {scene === "live" ? (
              <>
                <span className="st-say">Live</span>
                <b className={`st-clock num ${secs <= 10 ? "last" : ""}`} role="timer" aria-label={`${secs} seconds left`}>
                  {clock(secs).slice(1)}
                </b>
              </>
            ) : scene === "ready" ? (
              <>
                <span className="st-say">Starts in</span>
                <b className="st-clock num" role="timer" aria-label={`Starts in ${secs} seconds`}>
                  {secs}
                </b>
              </>
            ) : won ? (
              <m.b key="won" className={`st-clock word ${lost ? "" : "won"}`} initial={{ opacity: 0, scale: still ? 1 : 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 320, damping: 18 }}>
                {playing ? lost ? "You lose" : "You win" : <Fit text={`${called(winner)} wins`} w={wide ? W * 0.32 : W - 40} h={wide ? 48 : 34} most={wide ? 42 : 27} least={wide ? 20 : 15} />}
              </m.b>
            ) : (
              <b className="st-clock word" role="status">
                {scene === "even" ? "Dead heat" : scene === "picked" ? `${nameB} picks ${coins[1]}` : scene === "paying" ? (late ? "A price is late" : "Time!") : "Rival wanted"}
              </b>
            )}
          </div>
          <Fighter coin={coins[1]} who={b} name={nameB} corner="b" out={won === "a"} won={won === "b"} lead={lead < -0.04} move={moving?.bNow ?? null} />
          {/* Under all three, so that a phone has room for both names. */}
          {scene === "paying" && <span className="st-say st-sub">{late ? "Asked again by itself" : "The contract is paying"}</span>}
          {why !== undefined && (scene === "picked" || scene === "ready") && <span className="st-say st-sub bot-why num">{botWhy(why)}</span>}
        </div>
      </Ring>
      {won || scene === "even" ? (
        <Paid hash={paid} to={won && !still ? won : undefined}>
          {scene === "even" ? "Both stakes went back" : lost ? `${pot} to ${brief(called(winner))}` : `${pot} paid out`}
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
/** Why a bot took its coin: of all but yours it did best in the last minute. It is always the same reason. */
export const botWhy = (move: number) => `Best of the rest, last ${LIVE.length} s: ${pct(move)}`;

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
