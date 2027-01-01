/**
 * Chats: the conversation, with the other person's card beside it on a wide desk. Everybody you talk with is the
 * frame's list there (components/lists.tsx); on a phone that list is the page and the conversation the whole screen.
 */
import { ART } from "../art";
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { DM_NOTE, SOCIAL_LIMITS, type Dm } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { short, useMedia } from "../lib/hooks";
import { chatWith, useProfile } from "../lib/people";
import { presenceOf, social, store, useStore, useThread, useUnlock } from "../lib/social";
import { agon } from "../lib/arena";
import { usePoll } from "../lib/hooks";
import { Chat, Unlock } from "../chat/Chat";
import { Icon } from "../chat/Message";
import { usePlus } from "../chat/Plus";
import { KindTag, nameOf, useNames } from "../components/common";
import { houseName } from "../lib/demo";
import { Beside, DESK, useBeside } from "../components/frame";
import { ChatsList, newestChat } from "../components/lists";
import { FollowButton, PersonMenu, canWrite } from "../components/person";
import { useAct } from "../components/join";
import { Scene } from "../components/Scene";
import { Bar } from "../components/shell";
import { Avatar } from "../components/ui";

export default function Chats() {
  const { address } = useParams();
  const w = useWallet();
  const desk = useMedia(DESK);
  const wide = useBeside();
  const s = useStore();
  if (address && (!/^[CG][A-Z2-7]{55}$/.test(address) || address === w.address)) return <Navigate to="/chats" replace />;
  // A desk opens the newest conversation by itself; a request waits until you choose it.
  const who = address ?? (desk ? newestChat(s.me) : undefined);
  if (!desk && address) return <Talk key={address} who={address} back />;
  // Without an account there is nothing to list: one picture and the way in.
  if (!address && s.standing === "none" && s.settled && !s.error) return <Out />;
  if (!desk)
    return (
      <div className="srv chats">
        <div className="srv-side">
          <Bar title="Chats" />
          <ChatsList />
        </div>
      </div>
    );
  return (
    <div className="srv chats">
      <section className="srv-main">
        {who ? (
          <Talk key={who} who={who} />
        ) : (
          <>
            <Bar title="Chats" />
            {s.standing !== "ready" ? (
              <Locked />
            ) : (
              <div className="gate">
                <img src={ART.wave} alt="" width={640} height={640} />
                <h3>Who are you up against?</h3>
                <Link className="btn lg" to="/search">
                  Find a fighter
                </Link>
              </div>
            )}
          </>
        )}
      </section>
      {wide && who && (
        <Beside title="Profile" label="Who you write to">
          <Card who={who} />
        </Beside>
      )}
    </div>
  );
}

function Out() {
  const act = useAct();
  const { unlock, busy } = useUnlock();
  return (
    <div className="screen">
      <Bar title="Chats" />
      <Scene who="mimi" says="Good fight!" line="Talk to the fighters you meet">
        <div className="pair">
          <button className="btn lg" disabled={busy} onClick={act((who) => unlock(who))}>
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
      <Bar
        back={back ? "/chats" : undefined}
        lead={
          <Link to={`/u/${who}`} className="talk-who">
            <Avatar address={who} size={40} />
            <span className="grow">
              <h2 className="lines-1">{name}</h2>
              <KindTag a={who} />
              {DOING[state] && <span className="lines-1">{DOING[state]}</span>}
            </span>
          </Link>
        }
      >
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
      </Bar>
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
