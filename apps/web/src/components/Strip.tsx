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
  const begun = ph !== "open" && ph !== "waiting";
  const kind = kindOfAll([c.creator, c.joiner]);
  const { aNow: a, bNow: b } = race;
  const lead = ph === "won" ? (c.winner === c.creator ? "a" : "b") : a === null || b === null || a === b ? null : a > b ? "a" : "b";
  const talos = houseName(c.joiner) === "Talos" || !c.joiner;
  const score = (k: "a" | "b") => <span className={`strip-score num ${k} ${lead === k ? "lead" : ""}`}>{begun && pct(k === "a" ? a : b)}</span>;
  const who = (k: "a" | "b") => {
    const it = k === "a" ? c.creator : c.joiner;
    const s = k === "a" ? c.a : c.b_open && !c.joiner ? undefined : c.b;
    return (
      <span className={`strip-who ${k}`}>
        <b className="lines-1">{it ? bare(nameOf(names, it)) : "Open corner"}</b>
        {s && <SideText s={s} />}
      </span>
    );
  };
  return (
    <Link className="strip" to={`/clash/${c.id}`} aria-label={`Watch clash ${c.id}`}>
      <img className="strip-bg" src={ART.arena} alt="" width={1280} height={853} />
      <img className="strip-man a" src="/art/mascot.webp" alt="" width={640} height={640} />
      <img className={`strip-man b ${talos ? "" : "flip"}`} src={talos ? ART.talos : "/art/mascot-b.webp"} alt="" width={640} height={640} />
      {score("a")}
      {left > 0 ? (
        <b className="strip-clock num" role="timer">
          {clock(left)}
        </b>
      ) : (
        <b className="strip-clock word">{ph === "won" ? `${bare(nameOf(names, c.winner))} won` : ph === "settling" ? "Bell!" : "Dead heat"}</b>
      )}
      {score("b")}
      {who("a")}
      <span className="strip-pot">
        {ph === "live" && <LiveDot />} {stroopsToXlm(c.stake * 2n, 0)} XLM pot {kind && <span className="chip-tag">{kind}</span>}
      </span>
      {who("b")}
    </Link>
  );
}
