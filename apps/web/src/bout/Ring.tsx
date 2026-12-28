/**
 * The ring on a page: the canvas with the two in it, the words that jump out over them, and the sound. It is told who
 * stands there, where the fight is and how far ahead somebody is; it never works out who won.
 */
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import type { GoalLevel } from "@dohyo/sdk";
import type { Wrestler } from "../fighters";
import { feel, feelOn, setFeel } from "../lib/feel";
import { emOf, fit } from "../lib/fit";
import { useMedia } from "../lib/hooks";
import { createBout, type Bout, type Phase, type Seen, type Side } from "./engine";
import { RING, firstLook, lastLook, picture, type Look } from "./cut";
import { Hall } from "./sound";
import "./bout.css";

export type Tone = "teal" | "bone" | "gold" | "red" | "ink";
export interface RingHandle {
  /** From -1 (b is far ahead) to 1, and how close the final bell is, from 0 to 1. */
  score(lead: number, near: number): void;
  cheer(side: Side, combo?: number): void;
  shout(text: string, tone?: Tone): void;
  /** How it ended, in the place of the names. */
  call(text: string, tone?: Tone): void;
  /** Where the two stand right now, in CSS pixels of the ring. Null until the pictures are there. */
  see(): Seen | null;
}
export interface RingProps {
  ref?: Ref<RingHandle>;
  a: Wrestler;
  b: Wrestler | null;
  /** "even" is a draw, or a fight that was called off. */
  phase: Phase;
  /** False while the first scores are on their way: the ring shows once it knows where they stand. */
  ready?: boolean;
  /** False while it isn't known yet who stands there: nothing is loaded for somebody else. */
  cast?: boolean;
  /** How many seconds of this phase had passed when it began here. */
  at?: number;
  winner?: Side | null;
  /** 1 for half a minute of practice, 0.2 for a real fight. */
  pace?: number;
  coins?: boolean;
  /** What to call out when the lead changes hands: "You lead!" */
  leads: Record<Side, string>;
  /** Whose small goals gave their salt a colour. */
  salts?: Record<Side, GoalLevel>;
  label: string;
  /** For a ring that plays by itself, as on the landing: no sound, no button for it, and nothing is called out. */
  quiet?: boolean;
  /** Names, clock and the like. The words keep clear of it. */
  children?: ReactNode;
}

type Shout = { n: number; lines: string[]; tone: Tone; top: number; size: number; pop: number; call?: boolean; left?: string };
/** The outline, and how far a line reaches sideways while it stands askew: 7 degrees as it lands (bout.css), then 3. */
const [OUTLINE, LANDING, STANDING] = [0.17, 0.122, 0.053];

export function Ring({ ref, a, b, phase, ready = true, cast = true, at = 0, winner = null, pace = 1, coins = false, leads, salts, label, quiet = false, children }: RingProps) {
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const [made, setBout] = useState<Bout | null>(null);
  const bout = ready ? made : null;
  const [failed, setFailed] = useState(false);
  const [words, setWords] = useState<Shout | null>(null);
  const hall = useRef<Hall>(null);
  hall.current ??= new Hall();
  const looks = useRef<{ a: Look; b: Look | null } | null>(null);
  const now = useRef({ leads, phase, winner, near: 0 });
  now.current.winner = winner;
  now.current.leads = leads;
  now.current.phase = phase;

  /* ---- the pictures, then the ring ---- */
  useEffect(() => {
    if (!cast) return;
    let gone = false;
    let own: Bout | null = null;
    // A fight that is over needs its last poses at once; one that goes on can wait for them.
    const look = async (w: Wrestler, side: Side): Promise<Look> => ({ ...(await firstLook(w)), ...(now.current.phase === "over" ? await lastLook(w, now.current.winner ? now.current.winner === side : undefined).catch(() => ({})) : {}) });
    void Promise.all([picture(RING), look(a, "a"), b && look(b, "b")]).then(
      ([ring, la, lb]) => {
        if (gone || !canvas.current) return;
        looks.current = { a: la, b: lb };
        own = createBout(canvas.current, { ring, a: la, b: lb, pace, coins, still, on: (k, p) => !quiet && hall.current!.beat(k, p) });
        setBout(own);
      },
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
      own?.stop();
      setBout(null);
    };
    // One ring for as long as the page is open. Who stands in it changes below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still, pace, coins, cast, quiet]);
  const [ida, idb] = [a.ready, b?.ready];
  // The end can wait for its pictures: they load once the two are at it.
  const late = phase !== "rest" && phase !== "enter";
  useEffect(() => {
    if (!bout) return;
    let gone = false;
    const put = async (more: boolean) => {
      const one = async (w: Wrestler, side: Side): Promise<Look> => ({ ...(await firstLook(w)), ...(more ? await lastLook(w, winner ? winner === side : undefined) : {}) });
      const [la, lb] = await Promise.all([one(a, "a"), b && one(b, "b")]);
      if (gone) return;
      looks.current = { a: la, b: lb };
      bout.cast(la, lb);
    };
    // A picture of how it ends that doesn't arrive leaves the crouch, which is there.
    void put(late).catch(() => put(false).catch(() => undefined));
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bout, ida, idb, late, winner]);

  const [sa, sb] = [salts?.a ?? 0, salts?.b ?? 0];
  useEffect(() => bout?.salts(sa, sb), [bout, sa, sb]);

  /* ---- where the fight is ---- */
  const begun = useRef<Bout | null>(null);
  useEffect(() => {
    if (!bout) return;
    // The first look at a page shows how things stand. So does whatever happened while nobody looked.
    const cut = (begun.current !== bout && phase !== "enter" && phase !== "ready") || document.visibilityState === "hidden";
    begun.current = bout;
    if (phase === "over") {
      if (winner) bout.end(winner, cut);
    } else bout.to(phase, { at, cut });
    // `at` belongs to the phase it came with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bout, phase, winner]);

  // The camera keeps heads below the names, whatever stands there.
  useEffect(() => {
    const el = over.current;
    if (!el) return;
    const tell = () => {
      bout?.under(el.offsetHeight);
      box.current?.style.setProperty("--names", `${el.offsetHeight || 60}px`);
    };
    const watch = new ResizeObserver(tell);
    watch.observe(el);
    tell();
    return () => watch.disconnect();
  }, [bout]);

  /* ---- the words ---- */
  const shout = useCallback(
    (text: string, tone: Tone = "ink", call = false) => {
      const el = box.current;
      if (!el) return;
      const [w, h] = [el.clientWidth, el.clientHeight];
      const seen = bout?.see();
      const hud = over.current?.firstElementChild;
      const under = hud ? hud.getBoundingClientRect().bottom - el.getBoundingClientRect().top : 0;
      // The words land a little larger than they stay, and nothing of them leaves the ring, then either.
      const put = (tall: number, x = 50) => {
        const wide = (2 * Math.min(x, 100 - x) * w) / 100 - 12;
        const most = Math.min(w > 700 ? 92 : 64, h * 0.26, tall);
        const set = fit(text, emOf(700, -0.035), { w: still ? wide : wide / 1.12, h: tall, most, least: w > 700 ? 30 : 20, edge: OUTLINE, askew: still ? STANDING : LANDING });
        const high = set.size * set.lines.length;
        // From its middle to its lowest corner while it stands most askew.
        const deep = (high + set.size * OUTLINE + set.wide * LANDING) / 2;
        return { ...set, high, deep, pop: (y: number) => Math.max(1, Math.min(2.1, wide / set.wide, (Math.min(y, h - y) - 2) / deep)) };
      };
      if (call && hud) {
        // Somebody flies through the picture and somebody stands in it, so these words take the names' place.
        const from = parseFloat(getComputedStyle(hud).paddingTop);
        // On a wide screen the one who flies comes up that high, so the words stand on the winner's side. Without the
        // movement nobody flies: the winner stands there with a fist up, and the free place is over the one who sits.
        const side = w > 700 && now.current.winner;
        const at = side ? (side === "a" ? (still ? 78 : 33) : still ? 22 : 67) : 50;
        const { lines, size, pop } = put((under - from) * 0.82, at);
        const top = (from + under) / 2 + 4;
        return setWords((was) => ({ n: (was?.n ?? 0) + 1, lines, tone, call, left: `${at}%`, top, size, pop: pop(top) }));
      }
      const { lines, size, high, deep, pop } = put(h * 0.3);
      const top = seen?.top ?? h * 0.4;
      const room = top - under;
      // Over their heads if there is room for it, else on the clay under their feet. Never on a face.
      const y = room > high + size * 0.8 ? under + room / 2 : Math.min(h - deep * 1.04 - 3, (seen?.floor ?? h * 0.75) + high / 2 + size * 0.12);
      setWords((x) => ({ n: (x?.n ?? 0) + 1, lines, tone, top: y, size, pop: pop(y) }));
    },
    [bout, still],
  );
  const told = useRef({ side: 0, lead: -1e9, edge: -1e9 });
  const hum = useCallback(
    (near: number) => {
      if (quiet) return;
      const p = now.current.phase;
      const loud = p === "live" || p === "hold" ? (pace > 0.6 ? 0.32 + near * 0.4 : near * 0.45) : (p === "enter" || p === "ready") && pace > 0.6 ? 0.18 : p === "over" && pace > 0.6 ? 0.06 : 0;
      hall.current!.hum(loud);
    },
    [pace, quiet],
  );
  const score = useCallback(
    (lead: number, near: number) => {
      bout?.score(lead, near);
      if (Math.abs(near - now.current.near) > 0.05 || (near === 0) !== (now.current.near === 0)) (now.current.near = near), hum(near);
      if (now.current.phase !== "live" || quiet) return;
      const t = performance.now() / 1000;
      const side = lead > 0.12 ? 1 : lead < -0.12 ? -1 : 0;
      const was = told.current;
      // The last 1.2 seconds belong to the bell: whatever is called out now would be gone before anybody has read it.
      if (near > (pace > 0.6 ? 0.88 : 0.98)) return;
      if (side && was.side && side !== was.side && t - was.lead > (pace > 0.6 ? 2.5 : 30)) (was.lead = t), shout(side > 0 ? now.current.leads.a : now.current.leads.b, side > 0 ? "teal" : "bone");
      else if (Math.abs(lead) > 0.78 && t - was.edge > (pace > 0.6 ? 9 : 60) && t - was.lead > 2) (was.edge = t), shout("On the edge!", "red");
      if (side) was.side = side;
    },
    [bout, pace, hum, shout, quiet],
  );
  useEffect(() => {
    hum(now.current.near);
    if (phase === "live") told.current = { side: 0, lead: -1e9, edge: performance.now() / 1000 - (pace > 0.6 ? 6 : 50) };
  }, [phase, hum, pace]);
  useEffect(() => {
    const h = hall.current!;
    document.addEventListener("visibilitychange", h.check);
    return () => {
      document.removeEventListener("visibilitychange", h.check);
      h.leave();
    };
  }, []);

  // Only while developing: what the browser tests read. The built app has no such window.
  useEffect(() => {
    if (!import.meta.env.DEV || !bout) return;
    Object.assign(window, { __bout: bout, __shout: shout });
  }, [bout, shout]);

  useImperativeHandle(
    ref,
    () => ({
      score,
      shout: (text, tone) => shout(text, tone),
      call: (text, tone) => shout(text, tone, true),
      cheer(side, combo = 1) {
        bout?.cheer(side, combo);
        if (!quiet) hall.current!.cheer(combo);
      },
      see: () => bout?.see() ?? null,
    }),
    [bout, score, shout, quiet],
  );

  const [loud, setLoud] = useState(() => feelOn("sound"));
  return (
    <div ref={box} className={`ring ${bout ? "on" : ""}`} data-ring={bout ? phase : "loading"} data-call={words?.call || undefined}>
      <canvas ref={canvas} role="img" aria-label={label} />
      {failed && <p className="ring-failed">The ring's pictures didn't load. The prices below still count.</p>}
      <div ref={over} className="ring-hud">
        {children}
      </div>
      <div className="ring-words" role="status">
        {words && (
          <b key={words.n} className={`shout ${words.tone} ${words.call ? "call" : ""}`} style={{ top: words.top, left: words.left, fontSize: words.size, "--pop": words.pop } as CSSProperties} onAnimationEnd={() => setWords((x) => (x?.n === words.n ? null : x))}>
            {words.lines.map((line, i) => (
              <span key={i}>{line} </span>
            ))}
          </b>
        )}
      </div>
      {!quiet && <button
        className="ring-sound"
        aria-label="Sound"
        aria-pressed={loud}
        onClick={() => {
          setFeel("sound", !loud);
          setLoud(!loud);
          if (loud) hall.current!.check();
          else feel("pop"), hum(now.current.near);
        }}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" />
          <path d={loud ? "M15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.5a8 8 0 0 1 0 11" : "M16 9.5l5 5M21 9.5l-5 5"} />
        </svg>
      </button>}
    </div>
  );
}

/** Who is ahead, as a bar from side to side. */
export function Tug({ lead, label }: { lead: number; label: string }) {
  const share = Math.round(50 + lead * 50);
  return (
    <div className="tug" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}>
      <i style={{ transform: `scaleX(${(50 + lead * 50) / 100})` }} />
    </div>
  );
}
