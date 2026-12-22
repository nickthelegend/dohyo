/** The fight that is on, small enough to stand under the chart: both fighters, their scores and the clock. */
import { Link } from "react-router-dom";
import { stroopsToXlm, type Clash } from "@agon/sdk";
import { clock } from "../lib/hooks";
import { clashEnd, phaseOf } from "../lib/arena";
import { houseName, kindOfAll } from "../lib/demo";
import { pct, type Race } from "../lib/live";
import { bare, nameOf, useNames } from "./common";
import { SideText } from "./clash-bits";
import { ART, LiveDot } from "./ui";

export function Strip({ c, now, race }: { c: Clash; now: number; race: Race }) {
  const names = useNames();
  const ph = phaseOf(c, now);
  const left = ph === "live" ? clashEnd(c) - now : ph === "open" || ph === "waiting" ? Number(c.start_ts) - now : 0;
  const kind = kindOfAll([c.creator, c.joiner]);
  const { aNow: a, bNow: b } = race;
  const lead = ph === "won" ? (c.winner === c.creator ? "a" : "b") : a === null || b === null || a === b ? null : a > b ? "a" : "b";
  const side = (k: "a" | "b") => {
    const who = k === "a" ? c.creator : c.joiner;
    const s = k === "a" ? c.a : c.b_open && !c.joiner ? undefined : c.b;
    return (
      <span className={`strip-side ${k} ${lead === k ? "lead" : ""}`}>
        {ph !== "open" && ph !== "waiting" && <span className="num">{pct(k === "a" ? a : b)}</span>}
        <span>
          <b className="lines-1">{who ? bare(nameOf(names, who)) : "Open corner"}</b>
          {s && <SideText s={s} />}
        </span>
      </span>
    );
  };
  return (
    <Link className="strip" to={`/clash/${c.id}`} aria-label={`Watch clash ${c.id}`}>
      <img src={houseName(c.joiner) === "Talos" || !c.joiner ? ART.faceoff : ART.clashScene} alt="" width={1536} height={1024} />
      {side("a")}
      <span className="strip-mid">
        {left > 0 ? (
          <b className="num" role="timer">
            {clock(left)}
          </b>
        ) : (
          <b className="word">{ph === "won" ? `${bare(nameOf(names, c.winner))} won` : ph === "settling" ? "Bell!" : "Dead heat"}</b>
        )}
        <span>
          {ph === "live" && <LiveDot />} {stroopsToXlm(c.stake * 2n, 0)} XLM {kind && <span className="chip-tag">{kind}</span>}
        </span>
      </span>
      {side("b")}
    </Link>
  );
}
