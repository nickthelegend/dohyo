/**
 * Three small things a day, the same for everybody. They need no XLM and give none: they colour the salt your wrestler
 * throws before the bell. A picture is grey until its goal is reached, and a missed day takes nothing away.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useInView, useReducedMotion } from "motion/react";
import { GOAL_LEVELS, goalDay, goalLevel, goalsOf, type Clash, type GoalId, type GoalLevel } from "@dohyo/sdk";
import { pic } from "../art";
import { useJoin } from "../components/join";
import { Sheet } from "../components/sheet";
import { wrestler } from "../fighters";
import { phaseOf } from "../lib/arena";
import { feel } from "../lib/feel";
import { seen, useGoals } from "../lib/goals";
import { useStore, useUnlock } from "../lib/social";
import { useWallet } from "../lib/wallet";
import { useMyFighter } from "./cast";
import { GOAL, Star, Throw } from "./GoalStar";
import { useMine } from "./mine";
import { SALT } from "./salt";

const PICTURE: Partial<Record<GoalId, Parameters<typeof pic>[0]>> = { practice: "bot", cheer: "cheer", watch: "search", say: "squads" };

/** `fights`: the ones this page knows, so that a goal about watching leads straight to one that is on. */
export function Goals({ fights = [], now = 0 }: { fights?: Clash[]; now?: number }) {
  const { goals: said, fresh, off } = useGoals();
  const { standing, settled, me } = useStore();
  const { address } = useWallet();
  const still = useReducedMotion();
  const box = useRef<HTMLElement>(null);
  const inView = useInView(box, { amount: 0.6 });
  const [landing, land] = useState(false);
  const [open, setOpen] = useState(false);
  // What was reached elsewhere arrives here once somebody looks: grey first, then its colour, the star and the salt.
  const waiting = fresh.length;
  useEffect(() => {
    if (!inView || !waiting) return;
    const t = [setTimeout(() => (land(true), feel("pop")), still ? 0 : 450), setTimeout(() => (land(false), seen()), 2_200)];
    return () => t.forEach(clearTimeout);
  }, [inView, waiting, still]);

  if (off) return null;
  // Everybody has the same three, so they are known before the server has answered.
  const goals = said?.goals ?? goalsOf(goalDay(Date.now())).map((id) => ({ id, done: false }));
  const held = landing ? [] : fresh;
  const total = (said?.total ?? 0) - held.length;
  const level = goalLevel(total);
  const next: number | undefined = (GOAL_LEVELS as readonly number[])[level];
  const done = (g: { id: GoalId; done: boolean }) => g.done && !held.includes(g.id);
  const on = fights.filter((c) => c.joiner && c.creator !== address && c.joiner !== address);
  const fight = on.find((c) => phaseOf(c, now) === "live") ?? on.find((c) => phaseOf(c, now) === "waiting");
  const way = (id: GoalId) => {
    if (id === "practice" || id === "down") return "/practice/bout";
    if (id === "say") return me?.squads[0] ? `/squads/${me.squads[0].id}` : "/play/squads";
    return fight ? `/clash/${fight.id}` : "/play/clash#all";
  };
  const guest = settled && standing !== "ready" && standing !== "loading";
  return (
    <section ref={box} className={`fights goals ${goals.every(done) ? "made" : ""}`} aria-label="Today's goals">
      <div className="fights-h">
        <h2>Today</h2>
        {guest ? (
          <Count />
        ) : said && standing === "ready" ? (
          <button className="goal-salt" onClick={() => setOpen(true)} aria-label={next ? `${total} of ${next} goals to the next salt` : `${total} goals, every salt won`}>
            <Heap level={next ? ((level + 1) as GoalLevel) : 3} full={next ? total / next : 1} />
            Salt
          </button>
        ) : null}
      </div>
      <ul>
        {goals.map((g) => {
          const { word, full } = GOAL[g.id];
          const art = PICTURE[g.id];
          const just = landing && fresh.includes(g.id);
          return (
            <li key={g.id}>
              <Link to={way(g.id)} className={`goal ${done(g) ? "done" : ""} ${just ? "new" : ""}`} data-goal={g.id} aria-label={`${full}, ${g.done ? "done" : "not done yet"}`}>
                <span className="goal-pic" aria-hidden="true">
                  {art ? <img {...pic(art)} loading="lazy" /> : <Down />}
                  {just && <Throw level={level} w={92} h={74} />}
                </span>
                <b>{word}</b>
                <Star />
              </Link>
            </li>
          );
        })}
      </ul>
      <Sheet small open={open} onClose={() => setOpen(false)} title="Your salt">
        <Salts level={level} total={total} />
      </Sheet>
    </section>
  );
}
/** The arrow of the Down button, in the thick line of the other pictures. */
const Down = () => (
  <svg viewBox="0 0 100 100">
    <path d="M36 10h28v36h22L50 90 14 46h22z" fill="#ff453a" stroke="#04090b" strokeWidth="7" strokeLinejoin="round" />
    <path d="M42 17h8v36H36" fill="none" stroke="#ff9189" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** For whoever isn't signed in, or whose chat isn't open here: the server has nobody to count for. */
function Count() {
  const join = useJoin();
  const { unlock, busy, error } = useUnlock();
  return (
    <button className="more" disabled={busy} title={error ?? undefined} onClick={() => void join().then((who) => who && unlock(who))}>
      {busy ? <span className="spinner" /> : null} {error ? "Try again" : "Start counting"}
    </button>
  );
}

/** The four salts. A tap throws one, so everybody can see what they are doing it for. */
function Salts({ level, total }: { level: GoalLevel; total: number }) {
  const fighter = useMyFighter(useMine().fighter);
  const [show, setShow] = useState<{ level: GoalLevel; n: number }>({ level, n: 0 });
  return (
    <>
      <div className="salt-show" aria-hidden="true">
        <img className="salt-ring" {...pic("arena")} />
        <img className="salt-man" src={wrestler(fighter, "").ready} alt="" />
        <Throw key={show.n} level={show.level} n={46} w={190} h={120} to={1} stay />
      </div>
      <div className="salts" role="group" aria-label="Salts">
        {([0, 1, 2, 3] as const).map((l) => (
          <button key={l} className={l === level ? "mine" : ""} aria-pressed={l === show.level} aria-label={`${["White", "Pink", "Blue", "Pink and blue"][l]} salt, ${l ? `from ${GOAL_LEVELS[l - 1]} goals` : "from the start"}${l === level ? ", yours" : ""}`} onClick={() => (feel("pop"), setShow((s) => ({ level: l, n: s.n + 1 })))}>
            <Heap level={l} full={l <= level ? 1 : Math.min(1, total / GOAL_LEVELS[l - 1])} />
            <b className="num">{l && l === level + 1 ? `${total} / ${GOAL_LEVELS[l - 1]}` : l ? GOAL_LEVELS[l - 1] : 0}</b>
          </button>
        ))}
      </div>
      <p className="salt-note">You throw it before every fight. Only looks, so the server takes your app's word for it.</p>
    </>
  );
}

/** Salt piled into a point on its little dish, as it stands at a door in Japan: as full as somebody is on the way to it. */
export function Heap({ level, full }: { level: GoalLevel; full: number }) {
  const [one, two = one] = SALT[level];
  const top = 30 - 26 * Math.max(0, Math.min(1, full));
  const cone = (
    <>
      <path d="M9 30L22 5.4Q24 2.6 26 5.4L39 30z" fill={one} />
      <path d="M24 4Q25.200 4 26 5.4L39 30H28z" fill={two} />
      <path d="M24 4Q25.200 4 26 5.4L39 30H28z" fill="#04090b" fillOpacity="0.16" />
    </>
  );
  return (
    <svg className="heap" viewBox="0 0 48 38" aria-hidden="true">
      <g opacity="0.24">{cone}</g>
      <svg y={top} width="48" height={38 - top} viewBox={`0 ${top} 48 ${38 - top}`}>
        {cone}
      </svg>
      <path d="M3 30.500h42l-5 5.500H8z" className="heap-dish" />
    </svg>
  );
}
