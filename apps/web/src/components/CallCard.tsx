/**
 * One call: who made it, what they said, and the fight itself as the picture. Before the bell it is the coin's chart
 * with their bet on it, while it runs the two lines, afterwards who won. Everything in the picture is read from chain.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { canAccept, personUntil, stroopsToXlm, type BetCard, type ClashCard, type Post } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { mayPlay } from "../lib/limits";
import { clock, useNow } from "../lib/hooks";
import { agon, phaseOf } from "../lib/arena";
import { useClashOf } from "../lib/calls";
import { isLate } from "../lib/late";
import { botComes } from "../lib/corner";
import { sideOf } from "../lib/fight";
import { useRace } from "../lib/live";
import { store, useTalk } from "../lib/social";
import { social } from "../lib/social-client";
import { KindTag, bare, nameOf, useHouse, useNames } from "./common";
import { useAct } from "./join";
import { Icon } from "../chat/Message";
import { PriceChart } from "./PriceChart";
import { Race } from "./Race";
import { Sheet } from "./sheet";
import { Avatar, CoinToken, LiveDot } from "./ui";

/** "now", "4 min", "2 h", and a date after a day. */
export function since(at: number, now: number): string {
  const s = Math.max(0, now - Math.floor(at / 1000));
  if (s < 60) return "now";
  if (s < 3_600) return `${Math.floor(s / 60)} min`;
  if (s < 86_400) return `${Math.floor(s / 3_600)} h`;
  return new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** Charts far down the page wait until somebody gets near them. */
function useNear() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current || near) return;
    const o = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "300px" });
    o.observe(ref.current);
    return () => o.disconnect();
  }, [near]);
  return [ref, near] as const;
}

function Head({ symbol, up, foe, state, children }: { symbol: string; up: boolean; foe?: ReactNode; state: ReactNode; children?: ReactNode }) {
  return (
    <header className="call-head">
      <CoinToken sym={symbol} size={40} />
      <span className="grow">
        <b>
          {symbol} <span className={up ? "up" : "down"}>{up ? "▲ Up" : "▼ Down"}</span>
        </b>
        {foe && <span className="call-foe">{foe}</span>}
      </span>
      <span className="call-state num">
        {state}
        {children}
      </span>
    </header>
  );
}

function ClashCall({ c, by }: { c: ClashCard; by: string }) {
  const w = useWallet();
  const act = useAct();
  const now = useNow();
  const names = useNames();
  const nav = useNavigate();
  const [ref, near] = useNear();
  const clash = useClashOf(c)!;
  const ph = phaseOf(clash, now);
  const race = useRace(near ? clash : undefined, now);
  const [me, foe] = c.a.player === by ? [c.a, c.b] : [c.b, c.a];
  const each = `${stroopsToXlm(BigInt(c.stake), 0)} XLM`;
  const pot = `${stroopsToXlm(BigInt(c.stake) * 2n, 0)} XLM`;
  const open = ph === "open";
  const { house } = useHouse();
  const free = personUntil(c.startTs, botComes(house, BigInt(c.stake), c.invited)) - now;
  const take = act(async (who) => {
    await mayPlay(BigInt(c.stake));
    const side = c.b.symbol ? sideOf(c.b.symbol, c.b.up) : sideOf(c.a.symbol, !c.a.up);
    await w.send(await agon.clash.join(BigInt(c.id), who, side), `Joined fight #${c.id} with a stake of ${each}`);
    nav(`/clash/${c.id}`);
  });
  const state =
    ph === "open" ? (
      free > 0 ? (
        <>
          <b>{clock(free)}</b> to take it
        </>
      ) : (
        "A bot steps in"
      )
    ) : ph === "waiting" ? (
      <>
        <b>{clock(c.startTs - now)}</b> to the start
      </>
    ) : ph === "live" ? (
      <>
        <b>
          <LiveDot /> {clock(c.endTs - now)}
        </b>
        {pot} pot
      </>
    ) : ph === "settling" ? (
      <>
        <b>{isLate(c.endTs, now) ? "Late" : "Time!"}</b>
        {pot} pot
      </>
    ) : ph === "won" ? (
      c.winner === by ? (
        <>
          <b className="gold">Won</b>
          {pot} paid out
        </>
      ) : (
        <>
          <b>Lost</b>
          {each}
        </>
      )
    ) : (
      <>
        <b>{ph === "draw" ? "Dead heat" : ph === "void" ? "No price" : "Called off"}</b>
        {ph === "cancelled" || ph === "expired" ? "stake went back" : "stakes went back"}
      </>
    );
  const drawn = ph === "live" || ph === "settling" || ph === "won";
  return (
    <div className={`call-card is-${ph}`} ref={ref}>
      <Head
        symbol={me.symbol}
        up={me.up}
        state={state}
        foe={
          foe.player ? (
            <>
              vs {bare(nameOf(names, foe.player))} <KindTag a={foe.player} />
            </>
          ) : c.invited ? (
            `for ${bare(nameOf(names, c.invited))}`
          ) : (
            `${each} each`
          )
        }
      />
      {(open || ph === "waiting" || drawn) && (
        <Link className="call-pic" to={`/clash/${c.id}`} aria-label={`Fight ${c.id}`}>
          {near &&
            (drawn ? (
              <Race race={race} start={c.startTs} live={ph === "live"} a={{ who: c.a.player, name: c.a.name, squad: c.war?.a }} b={{ who: c.b.player, name: c.b.name, squad: c.war?.b }} h={210} />
            ) : (
              <PriceChart small symbol={me.symbol} bet={{ up: me.up, start: c.startTs, end: c.endTs }} h={210} />
            ))}
        </Link>
      )}
      <div className="call-acts">
        {open && canAccept(c, w.address, now * 1000) ? (
          <button className="btn grow" disabled={!!w.busy} onClick={take}>
            {w.busy ? <span className="spinner" /> : null} Fight it for {each}
          </button>
        ) : open && !w.address && !c.invited ? (
          <button className="btn grow" disabled={!!w.busy} onClick={take}>
            Fight it for {each}
          </button>
        ) : (
          (ph === "live" || ph === "waiting") && (
            <Link className="btn grow" to={`/clash/${c.id}`}>
              Watch
            </Link>
          )
        )}
        {by !== w.address && (
          <Link className="btn ghost grow" to={`/play/clash?coin=${me.symbol}&call=${me.up ? "up" : "down"}`}>
            Same call
          </Link>
        )}
      </div>
    </div>
  );
}

function BetCall({ b, by }: { b: BetCard; by: string }) {
  const w = useWallet();
  const now = useNow();
  const [ref, near] = useNear();
  const on = b.status === "Open" && now < b.endTs;
  const xlm = (v: string) => `${stroopsToXlm(BigInt(v), 0)} XLM`;
  return (
    <div className="call-card" ref={ref}>
      <Head
        symbol={b.symbol}
        up={b.up}
        foe={b.roomName}
        state={
          on ? (
            <>
              <b>{clock((now < b.lockTs ? b.lockTs : b.endTs) - now)}</b>
              {xlm(b.amount)} on it
            </>
          ) : b.won === null ? (
            <>
              <b>{b.status === "Refunded" ? "Refunded" : "Time!"}</b>
              {xlm(b.amount)}
            </>
          ) : (
            <>
              <b className={b.won ? "gold" : ""}>{b.won ? "Won" : "Lost"}</b>
              {xlm(b.won ? b.payout : b.amount)} {b.won ? "paid out" : ""}
            </>
          )
        }
      />
      {on && <Link className="call-pic" to={`/rooms/${b.room}`} aria-label={b.roomName}>{near && <PriceChart small symbol={b.symbol} bet={{ up: b.up, start: b.lockTs, end: b.endTs }} h={210} />}</Link>}
      {on && by !== w.address && (
        <div className="call-acts">
          <Link className="btn grow" to={`/rooms/${b.room}`}>
            Bet against it
          </Link>
        </div>
      )}
    </div>
  );
}

/** Reasons a report can have. The server keeps them for whoever runs it. */
const WHY = ["Spam", "Abuse", "A scam"];

export function CallPost({ p, full, onAnswer }: { p: Post; /** On its own page: nothing leads to itself. */ full?: boolean; onAnswer?: () => void }) {
  const w = useWallet();
  const now = useNow();
  const act = useAct();
  const talk = useTalk();
  const [menu, setMenu] = useState(false);
  const [told, setTold] = useState(false);
  const [mark, setMark] = useState<{ liked: boolean; likes: number } | null>(null);
  const shown = mark ?? p;
  // What the stream says later is newer than this tap.
  useEffect(() => setMark(null), [p.likes, p.liked]);
  const mine = p.author.address === w.address;
  const like = act(async (who) => {
    const on = !shown.liked;
    setMark({ liked: on, likes: shown.likes + (on ? 1 : -1) });
    try {
      const { likes } = await talk(who, () => social.act("post.like", { id: p.id, on }));
      setMark({ liked: on, likes });
    } catch (e) {
      setMark(null);
      throw e;
    }
  });
  const share = () => {
    const url = `${location.origin}/calls/${p.id}`;
    if (navigator.share) void navigator.share({ url }).catch(() => undefined);
    else void navigator.clipboard.writeText(url).then(() => (setTold(true), setTimeout(() => setTold(false), 1_800)));
  };
  const away = (f: () => Promise<unknown>) => act(async (who) => (await talk(who, f), setMenu(false)));
  const name = p.author.name || `${p.author.address.slice(0, 4)}…${p.author.address.slice(-4)}`;
  return (
    <article className={`post ${p.parent ? "reply" : ""}`}>
      <Link to={`/u/${p.author.address}`} tabIndex={-1} aria-hidden="true">
        <Avatar address={p.author.address} size={p.parent ? 38 : 46} />
      </Link>
      <div className="post-in">
        <header>
          <Link to={`/u/${p.author.address}`} className="by">
            {name}
          </Link>
          <KindTag a={p.author.address} />
          {full || p.parent ? <time className="num">{since(p.at, now)}</time> : <Link to={`/calls/${p.id}`} className="num"><time>{since(p.at, now)}</time></Link>}
          <button className="post-more" aria-label="More" onClick={() => setMenu(true)}>
            <Icon d="M5 12h.01M12 12h.01M19 12h.01" w={3.4} />
          </button>
        </header>
        {p.text && <p className="post-text">{p.text}</p>}
        {p.call?.kind === "clash" && <ClashCall c={p.call} by={p.author.address} />}
        {p.call?.kind === "bet" && <BetCall b={p.call} by={p.author.address} />}
        <footer>
          <button aria-pressed={shown.liked} aria-label={`Like, ${shown.likes}`} onClick={like}>
            <Icon size={22} fill={shown.liked} d="M12 20.500S3.500 15.600 3.500 9.300A4.700 4.700 0 0 1 12 6.600a4.700 4.700 0 0 1 8.500 2.700c0 6.300-8.500 11.200-8.500 11.200z" />
            {shown.likes > 0 && <span className="num">{shown.likes}</span>}
          </button>
          {!p.parent &&
            (full ? (
              <button aria-label={`Answer, ${p.replies}`} onClick={onAnswer}>
                <Icon size={22} d="M4 5h16v11H9l-5 4z" />
                {p.replies > 0 && <span className="num">{p.replies}</span>}
              </button>
            ) : (
              <Link to={`/calls/${p.id}`} aria-label={`Answers, ${p.replies}`}>
                <Icon size={22} d="M4 5h16v11H9l-5 4z" />
                {p.replies > 0 && <span className="num">{p.replies}</span>}
              </Link>
            ))}
          {!p.parent && (
            <button aria-label="Share" onClick={share}>
              <Icon size={22} d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6" />
              {told && <span>Link copied</span>}
            </button>
          )}
        </footer>
      </div>
      <Sheet small open={menu} onClose={() => setMenu(false)} title={mine ? "Your call" : name}>
        {mine ? (
          <button className="btn lg block down-btn" disabled={!!w.busy} onClick={away(() => social.act("post.delete", { id: p.id }))}>
            Delete
          </button>
        ) : (
          <div className="post-menu">
            {WHY.map((why) => (
              <button key={why} className="btn ghost block" onClick={away(() => social.act("report", { who: p.author.address, why, post: p.id }))}>
                Report: {why.toLowerCase()}
              </button>
            ))}
            <button className="btn ghost block" onClick={away(async () => (await social.act("person.block", { who: p.author.address, on: true }), store.again()))}>
              Block {name}
            </button>
          </div>
        )}
      </Sheet>
    </article>
  );
}
