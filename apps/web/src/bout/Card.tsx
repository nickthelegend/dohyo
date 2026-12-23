/** The card of fifteen, and the ways somebody has won. Both come from the server, which read them off the chain. */
import { useEffect, useState } from "react";
import { CARD, MOVE_UP, TECHNIQUES, type TechniqueId, type Tournament } from "@agon/sdk";
import { social } from "../lib/social";
import "./card.css";

const STAR = "M12 1.8l3.1 6.4 7 .9-5.1 4.9 1.3 7L12 17.6 5.7 21l1.3-7L1.9 9.1l7-.9z";

/** White star won, dark star lost, and the places still free. `fresh` marks the last one as just earned. */
export function TournamentCard({ t, fresh, className = "" }: { t: Tournament; fresh?: boolean; className?: string }) {
  // Its own goal, not all their wins: those stand right above it on a profile. Won, it can hold more than it needed.
  const wins = t.up ? `${t.wins} wins` : `${t.wins} of ${MOVE_UP} wins`;
  const end = t.up ? "Card won" : MOVE_UP - t.wins > t.left ? "Card lost" : null;
  return (
    <section className={`tcard ${t.up ? "made" : ""} ${className}`} aria-label={`Tournament card: ${wins}, ${t.losses} lost, ${end ?? `${t.left} ${t.left === 1 ? "fight" : "fights"} left`}`}>
      <div>
        <p>
          <b className="num">{wins}</b>
          {end && <span>{end}</span>}
        </p>
        <svg viewBox={`0 0 ${CARD * 25 - 1} 24`} aria-hidden="true">
          {Array.from({ length: CARD }, (_, i) => (
            <path key={i} d={STAR} transform={`translate(${i * 25})`} className={`${i < t.bouts.length ? (t.bouts[i] ? "w" : "l") : ""} ${fresh && i === t.bouts.length - 1 ? "new" : ""}`} />
          ))}
        </svg>
      </div>
    </section>
  );
}

/** The six ways to win, with how often. The ones nobody has seen from them yet stay a question mark. */
export function Ways({ won }: { won: Partial<Record<TechniqueId, number>> }) {
  return (
    <ul className="tways" aria-label={`Ways to win: ${TECHNIQUES.filter((x) => won[x.id]).length} of ${TECHNIQUES.length}`}>
      {TECHNIQUES.map((x) => (
        <li key={x.id} className={won[x.id] ? "got" : ""} aria-label={won[x.id] ? `${x.en}, ${won[x.id]} times` : "Not found yet"}>
          {won[x.id] ? (
            <>
              <b>{x.en}</b>
              <span className="num">×{won[x.id]}</span>
            </>
          ) : (
            "?"
          )}
        </li>
      ))}
    </ul>
  );
}

/** Your card as it stands after a fight. Asked again whenever `key` changes, so the new star is on it. */
export function useCard(address: string | null | undefined, key: unknown): Tournament | null {
  const [t, set] = useState<Tournament | null>(null);
  useEffect(() => {
    if (!address || !key) return set(null);
    let gone = false;
    social.profile(address).then((p) => !gone && set(p.tournament ?? null), () => undefined);
    return () => {
      gone = true;
    };
  }, [address, key]);
  return t;
}
