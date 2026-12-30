/** A page with nothing in it yet: one wrestler in the hall, what they say, one line and one button. */
import type { ReactNode } from "react";
import { ART } from "../art";
import { wrestler } from "../fighters";
import { m, reveal } from "./motion";

export function Scene({ who = "kaji", says, line, children }: { /** Whose drawing stands there. */ who?: string; says: ReactNode; line: string; children: ReactNode }) {
  const man = wrestler(who, "");
  return (
    <section className="scene">
      <img className="hall-bg" src={ART.arena} alt="" />
      <div className="scene-man">
        <img src={man.win ?? man.ready} alt="" />
        <m.b {...reveal(1)} className="scene-says">
          {says}
        </m.b>
      </div>
      <div className="scene-in">
        <h2>{line}</h2>
        {children}
      </div>
    </section>
  );
}
