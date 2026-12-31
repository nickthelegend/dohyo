/** The fight that is on, small enough to stand under the chart: both fighters, their scores and the clock. */
import { pairOf, pic } from "../art";
import { usePicture } from "../lib/names";
import { Link } from "react-router-dom";
import { stroopsToXlm, type Clash } from "@dohyo/sdk";
import { clock, useWidth } from "../lib/hooks";
import { clashEnd, phaseOf } from "../lib/arena";
import { kindOfAll } from "../lib/demo";
import { isLate } from "../lib/late";
import { pct, type Race } from "../lib/live";
import { KindTag, bare, nameOf, useNames } from "./common";
import { SideText } from "./clash-bits";
import { LiveDot } from "./ui";
import { Fit, Name } from "./Fit";

export function Strip({ c, now, race }: { c: Clash; now: number; race: Race }) {
  const names = useNames();
  const [box, W] = useWidth(360);
  const wide = W >= 860;
  const ph = phaseOf(c, now);
  const left = ph === "live" ? clashEnd(c) - now : ph === "open" || ph === "waiting" ? Number(c.start_ts) - now : 0;
  const begun = ph !== "open" && ph !== "waiting";
  const kind = kindOfAll([c.creator, c.joiner]);
  const { aNow: a, bNow: b } = race;
  const lead = ph === "won" ? (c.winner === c.creator ? "a" : "b") : a === null || b === null || a === b ? null : a > b ? "a" : "b";
  const [pa, pb] = [usePicture(c.creator), usePicture(c.joiner)];
  const pair = pairOf(c.creator, c.joiner, { a: pa, b: pb });
  const man = (k: "a" | "b") => {
    const f = pair[k];
    const src = f && ((ph === "won" ? (lead === k ? f.win : f.sit) : ph === "live" ? f.push : undefined) ?? f.ready);
    return src && <img className={`strip-man ${k}`} src={src} alt="" />;
  };
  const score = (k: "a" | "b") => <span className={`strip-score num ${k} ${lead === k ? "lead" : ""}`}>{begun && pct(k === "a" ? a : b)}</span>;
  const who = (k: "a" | "b") => {
    const it = k === "a" ? c.creator : c.joiner;
    const s = k === "a" ? c.a : c.b_open && !c.joiner ? undefined : c.b;
    return (
      <span className={`strip-who ${k}`}>
        <Name name={it ? bare(nameOf(names, it)) : "Open corner"} />{!kind && <KindTag a={it} />}
        {s && <SideText s={s} />}
      </span>
    );
  };
  return (
    <Link ref={box} className="strip" data-tour="strip" to={`/clash/${c.id}${ph === "won" ? "?again" : ""}`} aria-label={`Watch fight ${c.id}`}>
      <img className="strip-bg" {...pic("arena")} />
      {man("a")}
      {man("b")}
      {score("a")}
      {left > 0 ? (
        <b className="strip-clock num" role="timer">
          {clock(left)}
        </b>
      ) : (
        <b className="strip-clock word">{ph === "won" ? <Fit text={`${bare(nameOf(names, c.winner))} won`} w={wide ? (W - 448) * 0.42 : W * 0.38} h={wide ? 54 : 38} most={wide ? 26 : 19} least={wide ? 18 : 14} /> : ph === "settling" ? (isLate(clashEnd(c), now) ? "Result late" : "Bell!") : "Dead heat"}</b>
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
