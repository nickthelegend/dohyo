/**
 * Chats: everybody you talk with, your squads under them, and the conversation. On a desk they stand side by side with
 * the other person's card; on a phone the conversation is the whole screen.
 */
import { ART } from "../art";
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { DM_NOTE, SOCIAL_LIMITS, type Dm } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { short, useMedia, useNow } from "../lib/hooks";
import { chatWith, useProfile } from "../lib/people";
import { presenceOf, social, store, useStore, useThread, useUnlock } from "../lib/social";
import { agon } from "../lib/arena";
import { usePoll } from "../lib/hooks";
import { Crest } from "../chat/crest";
import { Chat, Unlock } from "../chat/Chat";
import { WRITE } from "../chat/layout";
import { Icon } from "../chat/Message";
import { usePlus } from "../chat/Plus";
import { since } from "../components/CallCard";
import { KindTag, nameOf, useNames } from "../components/common";
import { houseName } from "../lib/demo";
import { FollowButton, Face, PersonMenu, canWrite } from "../components/person";
import { useJoin } from "../components/join";
import { Scene } from "../components/Scene";
import { Bar, YourFight } from "../components/shell";
import { Avatar, BackBtn, Empty, SkeletonRows } from "../components/ui";

const SEARCH = "M20 20l-4.200-4.200M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z";
const BELL = "M6 16v-5a6 6 0 1 1 12 0v5l1.500 2h-15zM10 21h4";

export default function Chats() {
  const { address } = useParams();
  const w = useWallet();
  const desk = useMedia("(min-width: 900px)");
  const wide = useMedia("(min-width: 1240px)");
  const s = useStore();
  if (address && (!/^[CG][A-Z2-7]{55}$/.test(address) || address === w.address)) return <Navigate to="/chats" replace />;
  // A desk opens the newest conversation by itself; a request waits until you choose it.
  const first = desk && !address ? s.me?.dms.find((d) => d.state !== "request")?.with.address : undefined;
  const who = address ?? first;
  if (!desk && address) return <Talk key={address} who={address} back />;
  // Without an account there is nothing to list: one picture and the way in.
  if (!address && s.standing === "none" && s.settled && !s.error) return <Out />;
  return (
    <div className="srv chats">
      <div className="srv-side">
        {!desk && <Bar title="Chats" />}
        <List on={who} desk={desk} />
      </div>
      {desk && (
        <section className="srv-main">
          {who ? (
            <Talk key={who} who={who} />
          ) : (
            <div className="gate">
              <img src={ART.wave} alt="" width={640} height={640} />
              <h3>Who are you up against?</h3>
              <Link className="btn lg" to="/search">
                Find a fighter
              </Link>
            </div>
          )}
        </section>
      )}
      {wide && who && (
        <aside className="srv-lobby">
          <Card who={who} />
        </aside>
      )}
    </div>
  );
}

function Out() {
  const join = useJoin();
  const { unlock, busy } = useUnlock();
  return (
    <div className="screen">
      <Bar title="Chats" />
      <Scene who="mimi" says="Good fight!" line="Talk to the fighters you meet">
        <div className="pair">
          <button className="btn lg" disabled={busy} onClick={() => void join().then((who) => who && unlock(who))}>
            {busy && <span className="spinner" />} Pick a name
          </button>
          <Link className="btn lg ghost" to="/search">
            Find a fighter
          </Link>
        </div>
      </Scene>
    </div>
  );
}

/* ------------------------------ the list ------------------------------ */

function List({ on, desk }: { on?: string; desk: boolean }) {
  const s = useStore();
  const now = useNow();
  const me = s.me;
  const ask = me?.dms.filter((d) => d.state === "request") ?? [];
  const talk = me?.dms.filter((d) => d.state !== "request") ?? [];
  return (
    <>
      <header className="chats-top">
        <h2>Chats</h2>
        <Link className="round" to="/search" aria-label="Search">
          <Icon d={SEARCH} size={22} w={2.2} />
        </Link>
        <Link className="round bell-btn" to="/notices" aria-label={me?.unreadNotices ? `Notifications, ${me.unreadNotices} new` : "Notifications"}>
          <Icon d={BELL} size={22} />
          {!!me?.unreadNotices && <span className="badge num">{me.unreadNotices > 99 ? "99+" : me.unreadNotices}</span>}
        </Link>
      </header>
      {s.standing !== "ready" ? (
        <>
          {/* A desk has the picture, and an open conversation the way in, beside this list. */}
          {!desk && s.standing === "none" && <Empty art={ART.wave}>Talk to the fighters you meet</Empty>}
          {!(desk && on) && <Unlock />}
        </>
      ) : !me ? (
        <SkeletonRows n={4} h={64} />
      ) : (
        <nav className="chat-list" aria-label="Chats">
          {ask.length > 0 && <h3>Wants to write to you</h3>}
          {ask.map((d) => (
            <Row key={d.id} d={d} now={now} on={d.with.address === on} />
          ))}
          {ask.length > 0 && talk.length > 0 && <h3>Chats</h3>}
          {talk.map((d) => (
            <Row key={d.id} d={d} now={now} on={d.with.address === on} />
          ))}
          {/* On a desk the picture and the way to somebody are beside this list. */}
          {!me.dms.length && desk && <p className="chats-quiet">No chats yet</p>}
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
              <Crest s={q} size={48} />
              <b className="grow lines-1">{q.name}</b>
              {q.mentions > 0 ? <span className="badge num">{q.mentions}</span> : q.unread > 0 && <i className="new-dot" role="img" aria-label={`${q.unread} unread`} />}
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}

function Row({ d, now, on }: { d: Dm; now: number; on: boolean }) {
  const names = useNames();
  const s = useStore();
  const typing = (s.typing.get(d.id) ?? []).some((x) => x.who === d.with.address && x.until > Date.now());
  const mine = d.last?.author === s.account;
  return (
    <Link to={`/chats/${d.with.address}`} state={WRITE} className={`chat-row ${on ? "on" : ""} ${d.unread && !d.muted ? "unread" : ""} ${d.muted ? "muted" : ""}`} aria-current={on ? "page" : undefined}>
      <Face p={d.with} />
      <span className="grow">
        <b className="lines-1">
          {d.with.name || nameOf(names, d.with.address)} <KindTag a={d.with.address} />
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

/* ------------------------------ one conversation ------------------------------ */

const DOING = { fighting: "In a fight", watching: "Watching a fight", online: "Here now", offline: "" } as const;

function Talk({ who, back }: { who: string; back?: boolean }) {
  const w = useWallet();
  const s = useStore();
  const names = useNames();
  const { p, change } = useProfile(who);
  const [more, setMore] = useState(false);
  const channel = w.address ? chatWith(w.address, who) : "";
  const d = s.me?.dms.find((x) => x.id === channel);
  const name = p?.name || nameOf(names, who);
  const { plus, sheets } = usePlus(channel, who);
  const state = d ? presenceOf(s, d.with) : p ? presenceOf(s, p) : "offline";
  const clash = (s.presence.get(who) ?? p?.presence)?.clash;
  return (
    <div className="talk">
      <header className="chan-head">
        {back && <BackBtn to="/chats" />}
        <Link to={`/u/${who}`} className="talk-who">
          <Avatar address={who} size={40} />
          <span className="grow">
            <h2 className="lines-1">{name}</h2>
            <KindTag a={who} />
            {DOING[state] && <span className="lines-1">{DOING[state]}</span>}
          </span>
        </Link>
        <YourFight />
        {clash && state !== "offline" && (
          <Link className="btn sm" to={`/clash/${clash}`}>
            Watch
          </Link>
        )}
        {p && (
          <button className="round" aria-label="More" onClick={() => setMore(true)}>
            <Icon d="M5 12h.01M12 12h.01M19 12h.01" w={3.6} size={22} />
          </button>
        )}
      </header>
      {!canWrite(who) ? (
        <div className="gate">
          <img src={ART.think} alt="" width={640} height={640} />
          <h3>Bots can't read</h3>
          <Link className="btn lg" to={`/play/clash?against=${who}`}>
            Fight {name}{houseName(who) && " (bot)"} instead
          </Link>
        </div>
      ) : s.standing !== "ready" || !channel ? (
        <Locked />
      ) : (
        <Letters channel={channel} who={who} name={name} d={d} blocked={!!p?.blocked} onUnblock={() => void social.act("person.block", { who, on: false }).then(() => change({ blocked: false }), w.report)} plus={plus} />
      )}
      {sheets}
      {p && <PersonMenu p={p} open={more} onClose={() => setMore(false)} onChange={change} />}
    </div>
  );
}

function Locked() {
  const s = useStore();
  const { busy } = useUnlock();
  return (
    <div className="chat">
      <div className="gate">{s.settled || busy ? <img src={ART.wave} alt="" width={640} height={640} /> : <span className="spinner big" role="status" aria-label="Opening your chat" />}</div>
      <Unlock />
    </div>
  );
}

function Letters({ channel, who, name, d, blocked, onUnblock, plus }: { channel: string; who: string; name: string; d?: Dm; blocked: boolean; onUnblock: () => void; plus: ReturnType<typeof usePlus>["plus"] }) {
  const w = useWallet();
  const s = useStore();
  const t = useThread(channel);
  const [busy, setBusy] = useState(false);
  const mine = t.messages.filter((m) => m.author === s.account).length;
  const answer = (accept: boolean) => {
    setBusy(true);
    void social
      .act("dm.answer", { channel, accept })
      .then(() => store.again())
      .catch(w.report)
      .finally(() => setBusy(false));
  };
  const closed = blocked ? (
    <span className="ask-row">
      <b className="grow">You blocked {name}</b>
      <button className="btn sm ghost" onClick={onUnblock}>
        Unblock
      </button>
    </span>
  ) : d?.state === "request" ? (
    <span className="ask-row">
      <b className="grow">Talk to {name}?</b>
      <button className="btn sm ghost" disabled={busy} onClick={() => answer(false)}>
        Decline
      </button>
      <button className="btn sm" disabled={busy} onClick={() => answer(true)}>
        Accept
      </button>
    </span>
  ) : d?.state === "sent" && mine >= SOCIAL_LIMITS.requestMessages ? (
    <span className="ask-row">
      <b className="grow">Waiting for {name} to answer</b>
    </span>
  ) : undefined;
  return (
    <Chat
      channel={channel}
      dm
      label={`Message ${name}`}
      people={d ? [d.with] : [{ address: who, name, picture: "" }]}
      plus={plus}
      closed={closed}
      opening={
        <div className="chan-open talk-open">
          <Avatar address={who} size={120} />
          <h3 className="lines-2">{name}</h3>
          <p>{DM_NOTE}</p>
        </div>
      }
    />
  );
}

/** Who you are talking to, on a wide desk: what the chain says about them, and the two things to do. */
function Card({ who }: { who: string }) {
  const names = useNames();
  const { p, change } = useProfile(who);
  const rec = usePoll(() => agon.clash.stats(who), [who], 30_000);
  return (
    <div className="talk-card">
      <Link to={`/u/${who}`}>
        <Avatar address={who} size={112} />
        <h2 className="lines-2">{p?.name || nameOf(names, who)}</h2>
      </Link>
      <KindTag a={who} />
      {p?.bio && <p>{p.bio}</p>}
      {rec.data && (
        <p className="num">
          <b>{rec.data.wins}</b> won <b>{rec.data.losses}</b> lost
        </p>
      )}
      <Link className="btn block" to={`/play/clash?against=${who}`}>
        Fight them
      </Link>
      {p && canWrite(who) && <FollowButton p={p} onChange={change} className="btn block ghost" />}
      {!p && <span className="dim num">{short(who)}</span>}
    </div>
  );
}
