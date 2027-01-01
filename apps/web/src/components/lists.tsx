/** What stands in the list of each section: the ways to play with the fights that are on, your chats, your pages. */
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { hasQuick, type Clash, type Dm, type Me } from "@dohyo/sdk";
import { ART } from "../art";
import { Unlock } from "../chat/Chat";
import { Crest } from "../chat/crest";
import { WRITE } from "../chat/layout";
import { Icon } from "../chat/Message";
import { clashEnd, phaseOf, useClashes } from "../lib/arena";
import { kindOfAll, peoplesSquads } from "../lib/demo";
import { clock, useNow, usePoll } from "../lib/hooks";
import { useStore } from "../lib/social";
import { allSquads } from "../lib/squad";
import { useWallet } from "../lib/wallet";
import { since } from "./CallCard";
import { KindTag, bare, nameOf, useNames } from "./common";
import { ListTop } from "./frame";
import { Face } from "./person";
import { useMySquads } from "./rail";
import { Avatar, CoinToken, Empty, SkeletonRows } from "./ui";

const PIC = {
  fight: "M14.5 17.5 3.5 6.500v-3h3l11 11M13 19l6-6M16 16l4.500 4.500M14.500 6.500l3-3h3v3l-3 3M5 14l4 4M7 17l-3.500 3.500",
  quick: "M13 3 5 13.500h6L10 21l9-11h-6.500z",
  rooms: "M8 20V5M4 9l4-4 4 4M16 4v15M12 15l4 4 4-4",
  royale: "M4.500 19h15M4.500 15.500 3 6.500l5 4 4-6 4 6 5-4-1.500 9z",
  practice: "M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17zM12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z",
  ranks: "M3.500 20h17M4 20v-7h5M15 20V9.500M9 20V5h6v15M15 11h5v9",
  home: "M4 11.200 12 4.600l8 6.600M6.200 9.600v9.600h11.600V9.600M10 19.200v-5h4v5",
  calls: "M4 10v4h3.500l8 4.500v-13L7.500 10zM19 9.500v5M8 14.500 9.500 20h2.500",
  search: "M20 20l-4.200-4.200M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z",
  plus: "M12 5v14M5 12h14",
  bell: "M6 16v-5a6 6 0 1 1 12 0v5l1.500 2h-15zM10 21h4",
  you: "M12 11.800a3.700 3.700 0 1 0 0-7.400 3.700 3.700 0 0 0 0 7.400ZM4.800 19.600c.5-3.500 3.400-5.400 7.200-5.400s6.700 1.900 7.200 5.400",
  wallet: "M4 7.500h14.500A1.500 1.500 0 0 1 20 9v9a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18zM4 7.500 15 4.500v3M15.500 13.500h.01",
  key: "M8 16.500a4.500 4.500 0 1 1 4.200-6H20.500v4h-3v-2h-5.300A4.500 4.500 0 0 1 8 16.500zM8 12h.01",
  tx: "M4 8.500h15M15.500 5l3.500 3.500L15.500 12M20 15.500H5M8.500 12 5 15.500 8.500 19",
  settings: "M4 7.500h9M17.500 7.500H20M15.300 9.700a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400zM4 16.500h2.500M11 16.500h9M8.700 18.700a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400z",
  help: "M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17zM9.700 9.700a2.400 2.400 0 1 1 3.400 2.200c-.8.400-1.100.9-1.100 1.700M12 16.500h.01",
};
/** One line of a list, as high as a squad's channel is. */
function Line({ to, pic, on, end, children }: { to: string; pic: keyof typeof PIC; on?: boolean; end?: ReactNode; children: ReactNode }) {
  return (
    <Link to={to} className={`chan ${on ? "on" : ""}`} aria-current={on ? "page" : undefined}>
      <span className="chan-ic">
        <Icon d={PIC[pic]} size={22} />
      </span>
      <span className="grow lines-1">{children}</span>
      {end}
    </Link>
  );
}
const List = ({ title, children }: { title: string; children: ReactNode }) => (
  <nav className="srv-chans" aria-label={title}>
    {children}
  </nav>
);

/* ------------------------------ play and home ------------------------------ */

/** Fights that are on or about to start: yours, then everybody's. The one you look at is marked. */
function useRunning() {
  const w = useWallet();
  const now = useNow();
  const { pathname } = useLocation();
  const list = useClashes(w.activity.length);
  const rank = (c: Clash) => ["live", "waiting", "open"].indexOf(phaseOf(c, now));
  const on = (list.data ?? []).filter((c) => rank(c) >= 0).sort((a, b) => rank(a) - rank(b) || Number(a.start_ts - b.start_ts));
  const own = (c: Clash) => !!w.address && [c.creator, c.joiner].includes(w.address);
  const at = /^\/clash\/(\d+)$/.exec(pathname)?.[1];
  return { now, at, mine: on.filter(own), rest: on.filter((c) => !own(c)).slice(0, 6), listed: on.some((c) => String(c.id) === at) };
}
function Running({ of: { now, at, mine, rest } }: { of: ReturnType<typeof useRunning> }) {
  return (
    <>
      {mine.length > 0 && <h2>Your fights</h2>}
      {mine.map((c) => (
        <FightLine key={String(c.id)} c={c} now={now} on={String(c.id) === at} />
      ))}
      {rest.length > 0 && <h2>In the ring</h2>}
      {rest.map((c) => (
        <FightLine key={String(c.id)} c={c} now={now} on={String(c.id) === at} />
      ))}
    </>
  );
}
function FightLine({ c, now, on }: { c: Clash; now: number; on: boolean }) {
  const names = useNames();
  const me = useWallet().address;
  const ph = phaseOf(c, now);
  const who = (a?: string | null) => (a && a === me ? "You" : bare(nameOf(names, a)));
  const kind = kindOfAll([c.creator, c.joiner]);
  return (
    <Link to={`/clash/${c.id}`} className={`chan two ${on ? "on" : ""}`} aria-current={on ? "page" : undefined}>
      <span className="chan-ic">
        <Avatar address={c.creator} size={32} />
      </span>
      <span className="grow">
        <b className="lines-1">
          {who(c.creator)} vs {c.joiner ? who(c.joiner) : "anyone"}
        </b>
        <span className="chan-sub">
          <CoinToken sym={c.a.market.symbol} size={16} />
          {!c.b_open && c.b.market.symbol !== c.a.market.symbol && <CoinToken sym={c.b.market.symbol} size={16} />}
          {kind ? <span className="chip-tag">{kind}</span> : <KindTag a={[c.creator, c.joiner].find((a) => a && kindOfAll([a]))} />}
        </span>
      </span>
      <span className={`chan-clock num ${ph}`}>{clock((ph === "live" ? clashEnd(c) : Number(c.start_ts)) - now)}</span>
    </Link>
  );
}

export function PlayList() {
  const { pathname: p } = useLocation();
  const run = useRunning();
  return (
    <>
      <ListTop title="Play" />
      <List title="Ways to play">
        <Line to="/play/clash" pic="fight" on={p === "/play/clash" || (/^\/clash\//.test(p) && !run.listed)}>
          Fight
        </Line>
        {hasQuick() && (
          <Line to="/play/quick" pic="quick" on={/^\/(play\/quick|quick\/)/.test(p)}>
            Quick
          </Line>
        )}
        <Line to="/play/rooms" pic="rooms" on={/^\/(play\/rooms|rooms\/)/.test(p)}>
          Rooms
        </Line>
        <Line to="/play/royale" pic="royale" on={/^\/(play\/royale|royale\/)/.test(p)}>
          Royale
        </Line>
        <Line to="/practice" pic="practice" on={p.startsWith("/practice")}>
          Practice
        </Line>
        <Line to="/leaderboard" pic="ranks" on={p === "/leaderboard"}>
          Ranks
        </Line>
        <Running of={run} />
      </List>
    </>
  );
}

export function HomeList() {
  const { pathname: p } = useLocation();
  const run = useRunning();
  return (
    <>
      <ListTop title="Home" />
      <List title="Home">
        <Line to="/home" pic="home" on={p === "/home"}>
          Ring
        </Line>
        <Line to="/calls" pic="calls" on={p.startsWith("/calls")}>
          Calls
        </Line>
        <Running of={run} />
      </List>
    </>
  );
}

/* ------------------------------ squads ------------------------------ */

/** Every page about squads that isn't the inside of one of yours. */
export function SquadsList() {
  const { pathname: p, hash } = useLocation();
  const mine = useMySquads();
  const all = usePoll(allSquads, [], 60_000);
  // Looks again once it is known who is a bot or a test of ours.
  useNames();
  const rest = peoplesSquads(all.data ?? []).filter((s) => !mine.some((m) => m.id === s.id)).slice(-8).reverse();
  const row = (s: { id: string; name: string; crest?: string }) => (
    <Link key={s.id} to={`/squads/${s.id}`} state={WRITE} className={`chan ${p.startsWith(`/squads/${s.id}`) && /^(\/|$)/.test(p.slice(`/squads/${s.id}`.length)) ? "on" : ""}`}>
      <span className="chan-ic">
        <Crest s={{ id: s.id, crest: s.crest ?? "" }} size={32} />
      </span>
      <span className="grow lines-1">{s.name}</span>
    </Link>
  );
  return (
    <>
      <ListTop title="Squads" />
      <List title="Squads">
        <Line to="/play/squads" pic="search" on={p === "/play/squads" && hash !== "#start"}>
          All squads
        </Line>
        <Line to="/play/squads#start" pic="plus" on={hash === "#start"}>
          Start a squad
        </Line>
        {mine.length > 0 && <h2>Yours</h2>}
        {mine.map(row)}
        {rest.length > 0 && <h2>New</h2>}
        {rest.map(row)}
      </List>
    </>
  );
}

/* ------------------------------ you ------------------------------ */

export function YouList() {
  const { pathname: p } = useLocation();
  const { address } = useWallet();
  return (
    <>
      <ListTop title="You" />
      <List title="You">
        <Line to="/me" pic="you" on={p === "/me"}>
          Profile
        </Line>
        {address && (
          <>
            <Line to="/me#wallet" pic="wallet">
              Room wallet
            </Line>
            <Line to="/me#session" pic="key">
              Session key
            </Line>
            <Line to="/me#tx" pic="tx">
              Transactions
            </Line>
          </>
        )}
        <Line to="/settings" pic="settings" on={p === "/settings"}>
          Settings
        </Line>
        <Line to="/help" pic="help" on={p === "/help"}>
          Help
        </Line>
      </List>
    </>
  );
}

/* ------------------------------ chats ------------------------------ */

/** What a desk opens by itself. A request waits until you choose it. */
export const newestChat = (me: Me | null) => me?.dms.find((d) => d.state !== "request")?.with.address;

/** Everybody you talk with and your squads under them. On a phone it is a page of its own, with bigger rows. */
export function ChatsList({ desk = false }: { desk?: boolean }) {
  const s = useStore();
  const now = useNow();
  const { pathname: p } = useLocation();
  const me = s.me;
  const on = desk ? (/^\/chats\/(\w+)/.exec(p)?.[1] ?? (p === "/chats" ? newestChat(me) : undefined)) : undefined;
  const ask = me?.dms.filter((d) => d.state === "request") ?? [];
  const talk = me?.dms.filter((d) => d.state !== "request") ?? [];
  const news = me?.unreadNotices ? me.unreadNotices > 99 ? "99+" : String(me.unreadNotices) : null;
  return (
    <>
      {desk ? (
        <>
          <ListTop title="Chats" />
          <List title="Find people">
            <Line to="/search" pic="search" on={p === "/search"}>
              Search
            </Line>
            <Line to="/notices" pic="bell" on={p === "/notices"} end={news && <span className="badge num">{news}</span>}>
              Notifications
            </Line>
          </List>
        </>
      ) : (
        <header className="chats-top">
          <h2>Chats</h2>
          <Link className="round" to="/search" aria-label="Search">
            <Icon d={PIC.search} size={22} w={2.2} />
          </Link>
          <Link className="round bell-btn" to="/notices" aria-label={news ? `Notifications, ${me!.unreadNotices} new` : "Notifications"}>
            <Icon d={PIC.bell} size={22} />
            {news && <span className="badge num">{news}</span>}
          </Link>
        </header>
      )}
      {s.standing !== "ready" ? (
        <>
          {!desk && s.standing === "none" && <Empty art={ART.wave}>Talk to the fighters you meet</Empty>}
          {/* On a desk the page beside this list has the way in. */}
          {!desk && <Unlock />}
        </>
      ) : !me ? (
        <SkeletonRows n={4} h={desk ? 44 : 64} />
      ) : (
        <nav className="chat-list" aria-label="Chats">
          {ask.length > 0 && <h3>Wants to write to you</h3>}
          {ask.map((d) => (
            <ChatLine key={d.id} d={d} now={now} on={d.with.address === on} desk={desk} />
          ))}
          {talk.length > 0 && (desk || ask.length > 0) && <h3>{desk ? "People" : "Chats"}</h3>}
          {talk.map((d) => (
            <ChatLine key={d.id} d={d} now={now} on={d.with.address === on} desk={desk} />
          ))}
          {!me.dms.length && !desk && (
            <div className="chats-none">
              <Empty art={ART.wave}>No chats yet</Empty>
              <Link className="btn" to="/search">
                Find a fighter
              </Link>
            </div>
          )}
          {me.squads.length > 0 && <h3>Squads</h3>}
          {me.squads.map((q) => (
            <Link key={q.id} to={`/squads/${q.id}`} state={WRITE} className={`chat-row ${q.unread ? "unread" : ""}`}>
              <Crest s={q} size={desk ? 32 : 48} />
              <b className="grow lines-1">{q.name}</b>
              {q.mentions > 0 ? <span className="badge num">{q.mentions}</span> : q.unread > 0 && <i className="new-dot" role="img" aria-label={`${q.unread} unread`} />}
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}

function ChatLine({ d, now, on, desk }: { d: Dm; now: number; on: boolean; desk: boolean }) {
  const names = useNames();
  const s = useStore();
  const typing = (s.typing.get(d.id) ?? []).some((x) => x.who === d.with.address && x.until > Date.now());
  const mine = d.last?.author === s.account;
  return (
    <Link to={`/chats/${d.with.address}`} state={WRITE} className={`chat-row ${on ? "on" : ""} ${d.unread && !d.muted ? "unread" : ""} ${d.muted ? "muted" : ""}`} aria-current={on ? "page" : undefined}>
      <Face p={d.with} size={desk ? 32 : 48} />
      <span className="grow">
        <b>
          <span className="lines-1">{d.with.name || nameOf(names, d.with.address)}</span> <KindTag a={d.with.address} />
        </b>
        <span className={`lines-1 ${typing ? "typing-now" : ""}`}>{typing ? "typing" : d.last ? `${mine ? "You: " : ""}${d.last.preview}` : ""}</span>
      </span>
      <span className="chat-when num">
        {d.last && since(d.last.at, now)}
        {d.unread > 0 && !d.muted && <span className="badge">{d.unread}</span>}
      </span>
    </Link>
  );
}
