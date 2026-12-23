/** What happened to you: follows, answers, challenges, fights that ended and votes that wait for your key. */
import { ART } from "../art";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { statusOf, stroopsToXlm, type Clash, type Notice } from "@dohyo/sdk";
import { useNow, usePoll } from "../lib/hooks";
import { agon } from "../lib/arena";
import { useWallet } from "../lib/wallet";
import { noticeOf } from "../lib/people";
import { social, store, useStore } from "../lib/social";
import { Unlock } from "../chat/Chat";
import { dayLabel } from "../chat/layout";
import { since } from "../components/CallCard";
import { ErrorBox, KindTag, nameOf, useNames } from "../components/common";
import { FollowAnswer } from "../components/person";
import { Bar } from "../components/shell";
import { Avatar, Empty, SkeletonRows } from "../components/ui";

export default function Notices() {
  const s = useStore();
  return (
    <div className="screen notices">
      <Bar back="/chats" title="Notifications" />
      <div className="col">
        {s.standing === "ready" ? (
          <All />
        ) : s.error || (s.standing !== "loading" && s.settled) ? (
          <>
            {!s.error && <Empty art={ART.bell}>Fights, answers and follows land here</Empty>}
            <Unlock />
          </>
        ) : (
          <SkeletonRows n={5} h={64} />
        )}
      </div>
    </div>
  );
}

function All() {
  const now = useNow();
  const [list, set] = useState<Notice[]>();
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [n, again] = useState(0);
  useEffect(() => {
    let off = false;
    const load = () =>
      social.notices().then(
        (p) => {
          if (off) return;
          set(p.notices);
          setMore(p.more);
          setError(null);
          // Seen means seen: the badge goes, but what was new keeps its mark until you leave.
          if (p.notices[0] && store.me?.unreadNotices) void store.noticed(p.notices[0].id).catch(() => undefined);
        },
        (e: Error) => !off && setError(e.message),
      );
    void load();
    const stop = store.onNews((e) => {
      if (e.type !== "notice") return;
      set((was) => (was && !was.some((x) => x.id === e.notice.id) ? [e.notice, ...was] : was));
      void store.noticed(e.notice.id).catch(() => undefined);
    });
    return () => {
      off = true;
      stop();
    };
  }, [n]);
  const older = () =>
    void social.notices(list!.at(-1)!.id).then(
      (p) => (set([...list!, ...p.notices]), setMore(p.more)),
      (e: Error) => setError(e.message),
    );
  if (error && !list) return <ErrorBox error={error} onRetry={() => again((x) => x + 1)} />;
  if (!list) return <SkeletonRows n={5} h={64} />;
  if (!list.length) return <Empty art={ART.wait}>All quiet</Empty>;
  return (
    <>
      <ul className="n-list">
        {list.map((x, i) => (
          <Item key={x.id} n={x} now={now} day={i === 0 || dayLabel(list[i - 1].at) !== dayLabel(x.at) ? dayLabel(x.at) : undefined} />
        ))}
      </ul>
      {error && <ErrorBox error={error} onRetry={older} />}
      {more && (
        <button className="btn ghost block" onClick={older}>
          Older
        </button>
      )}
    </>
  );
}

const PICTURE = { fight_ended: ART.bell, vote: ART.escrow } as const;

// A finished fight never changes again, so each is read once.
const read = new Map<string, Promise<Clash>>();
function fightOf(id: string) {
  const known = read.get(id) ?? agon.clash.get(BigInt(id));
  read.set(id, known);
  known.catch(() => read.delete(id));
  return known;
}

/** How your own fight ended, by the contract: against whom, and what it brought. Null for a vault's fight, which has the server's line. */
function useOutcome(n: Notice) {
  const w = useWallet();
  const c = usePoll(async () => (n.kind === "fight_ended" && n.clash ? fightOf(n.clash) : null), [n.kind, n.clash], 0).data;
  if (!c || !w.address || (statusOf(c.status) !== "Settled" && statusOf(c.status) !== "Refunded")) return null;
  const rival = c.creator === w.address ? c.joiner : c.joiner === w.address ? c.creator : null;
  if (!rival) return null;
  const end = !c.winner ? "even" : c.winner === w.address ? "won" : "lost";
  return { rival, end, xlm: stroopsToXlm(c.stake) } as const;
}

function Item({ n, now, day }: { n: Notice; now: number; day?: string }) {
  const names = useNames();
  const o = useOutcome(n);
  const s = useStore();
  const [done, setDone] = useState<string | null>(null);
  const w = noticeOf(n);
  // Asked, and not answered yet: the request itself, not only the news of it.
  const waits = n.kind === "follow_request" && !done && !!s.me?.requests.follows;
  return (
    <>
      {day && <li className="n-day">{day}</li>}
      <li className={`n-row ${n.read ? "" : "fresh"}`}>
        <Link to={w.to}>
          {o ? <Avatar address={o.rival} size={48} /> : n.kind === "fight_ended" || n.kind === "vote" || !n.who ? <img className="n-art" src={PICTURE[n.kind as "vote"] ?? ART.bell} alt="" width={640} height={640} /> : <Avatar address={n.who.address} size={48} />}
          <span className="grow">
            <b>
              {n.who && (
                <>
                  {n.who.name || nameOf(names, n.who.address)} <KindTag a={n.who.address} />{" "}
                </>
              )}
              {o ? (
                <span>
                  {o.end === "won" ? "You beat " : o.end === "even" ? "Dead heat with " : ""}
                  {nameOf(names, o.rival)} <KindTag a={o.rival} />
                  {o.end === "lost" && " beat you"}
                </span>
              ) : (
                <span>{done ?? w.says}</span>
              )}
            </b>
            {o && <span className={`num ${o.end === "won" ? "up" : o.end === "lost" ? "down" : ""}`}>{o.end === "even" ? `${o.xlm} XLM back` : `${o.end === "won" ? "+" : "−"}${o.xlm} XLM`}</span>}
            {w.quote && <span className="lines-2">{w.quote}</span>}
          </span>
          <time className="num">{since(n.at, now)}</time>
        </Link>
        {waits && <FollowAnswer who={n.who!.address} onDone={(yes) => (setDone(yes ? "follows you" : "asked to follow you"), void store.again())} />}
      </li>
    </>
  );
}
