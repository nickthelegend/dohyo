/** The three best on clay stands in the hall of a royale: squads of the week, and a finished game of Closest. */
import type { CSSProperties, ReactNode } from "react";
import { ART, pairOf } from "../art";
import { usePicture } from "../lib/names";
import { MLink, reveal } from "./motion";

export interface OnStand {
  to: string;
  /** Who stands there. Undefined while it isn't known yet: then the stand is empty, never somebody else. */
  who?: string;
  place: number;
  name: ReactNode;
  /** On the front of the stand. */
  score: string;
}

/** `best` first: the middle, then left, then right. A stand nobody has yet says so, or is just empty. */
export function Hall({ label, best, open }: { label: string; best: (OnStand | undefined)[]; open?: string }) {
  return (
    <section className="hall" aria-label={label} style={{ "--wide": `url(${ART.royaleFloor})`, "--tall": `url(${ART.royaleTall})` } as CSSProperties}>
      {[0, 1, 2].map((i) => (
        <Stand key={i} i={i} s={best[i]} open={open} />
      ))}
    </section>
  );
}

function Stand({ i, s, open }: { i: number; s?: OnStand; open?: string }) {
  const picture = usePicture(s?.who);
  const man = s?.who ? pairOf(s.who, null, { a: picture }).a : null;
  const stand = (
    <span className="hall-stand">
      <img src={ART.block} alt="" />
      {/* All three cheer: a fighter ready to charge has feet wider than the stand. */}
      {man && <img className="hall-man" src={man.win || man.ready} alt="" />}
      {(s || open) && <b className="num">{s ? s.place : i + 1}</b>}
      {s && <span className="num">{s.score}</span>}
    </span>
  );
  const spot = `hall-pod h${i + 1}`;
  return s ? (
    <MLink {...reveal(i)} className={spot} to={s.to}>
      {stand}
      <span className="hall-says">{s.name}</span>
    </MLink>
  ) : (
    <span className={`${spot} empty`}>
      {stand}
      {open && (
        <span className="hall-says">
          <b>{open}</b>
        </span>
      )}
    </span>
  );
}
