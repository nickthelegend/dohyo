/**
 * A conversation, the same everywhere: squad channels, DMs, a room, a live fight. It opens at the newest message, keeps
 * its place while you read older ones, and says how many arrived below.
 */
import { pic } from "../art";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { QUICK_REACTIONS, type Person, type SquadMate } from "@dohyo/sdk";
import { social, store, useStore, useThread, useUnlock, type Shown } from "../lib/social";
import { useWallet } from "../lib/wallet";
import { ErrorBox } from "../components/common";
import { useJoin } from "../components/join";
import { Avatar, SkeletonRows } from "../components/ui";
import { Sheet } from "../components/sheet";
import { Composer, type Plus } from "./Composer";
import { Message } from "./Message";
import { Picker } from "./Picker";
import { rows } from "./layout";

export interface ChatProps {
  channel: string;
  /** What the empty field says. */
  label: string;
  /** People here, for names after "@" and the colours of their names. */
  people?: (Person | SquadMate)[];
  /** The top of the channel, once there is nothing older. */
  opening?: ReactNode;
  plus?: Plus[];
  closed?: ReactNode;
  dm?: boolean;
  /** The captain may delete anybody's message. */
  captain?: boolean;
}

const heights = (b: HTMLElement) => `${b.clientHeight} ${b.scrollHeight}`;

export function Chat({ channel, label, people: given, opening, plus, closed, dm, captain }: ChatProps) {
  const s = useStore();
  const w = useWallet();
  const t = useThread(channel);
  const me = s.me?.profile.address;
  const box = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(true);
  const atEnd = useRef(true);
  /** How tall the list and the talk in it were, when somebody last read. */
  const tall = useRef("");
  const [reply, setReply] = useState<Shown | null>(null);
  const [menu, setMenu] = useState<Shown | null>(null);
  const [any, setAny] = useState(false);
  const [lit, setLit] = useState<number | null>(null);
  // Where nobody is a member, whoever talked here can be named.
  const people = useMemo<(Person | SquadMate)[]>(
    () => given ?? [...new Map(t.messages.filter((m) => m.by === "player" && m.name).map((m) => [m.author, { address: m.author, name: m.name, picture: m.picture }])).values()],
    [given, t.messages],
  );
  const list = useMemo(() => rows(t.messages, t.mark, me), [t.messages, t.mark, me]);
  const roles = useMemo(() => new Map(people.map((p) => [p.address, "role" in p ? p.role : undefined])), [people]);
  const newest = t.messages.at(-1)?.id;
  const oldest = t.messages[0]?.id;
  const { report } = w;
  const onError = useCallback((e: unknown) => report(e), [report]);

  const down = useCallback((smooth?: boolean) => {
    const b = box.current;
    if (b) b.scrollTo({ top: b.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);
  // A new channel starts at its newest message, or at the "New" line if that is further up.
  useLayoutEffect(() => {
    atEnd.current = true;
    setStuck(true);
    setReply(null);
  }, [channel]);
  useLayoutEffect(() => {
    if (atEnd.current) down();
  }, [newest, list.length, down]);
  // Older messages go in above without moving what is being read.
  const before = useRef({ oldest, height: 0 });
  useLayoutEffect(() => {
    const b = box.current;
    if (!b) return;
    if (before.current.oldest !== undefined && oldest !== before.current.oldest && !atEnd.current) b.scrollTop += b.scrollHeight - before.current.height;
    before.current = { oldest, height: b.scrollHeight };
  }, [oldest, list.length]);
  // Pictures and cards change the height after they load.
  useEffect(() => {
    const inner = box.current?.firstElementChild;
    if (!inner) return;
    const o = new ResizeObserver(() => {
      tall.current = heights(box.current!);
      if (atEnd.current) down();
    });
    o.observe(inner);
    // The list itself gets shorter when the sticker keyboard or a phone's own opens.
    o.observe(box.current!);
    return () => o.disconnect();
  }, [down]);
  const onScroll = () => {
    const b = box.current!;
    // Moved because the list or a card in it changed its height, not because somebody scrolled up: the end stays in sight.
    if (atEnd.current && tall.current && tall.current !== heights(b)) return;
    atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80;
    setStuck(atEnd.current);
    if (b.scrollTop < 240) void store.older(channel);
    if (atEnd.current && document.hasFocus()) store.read(channel);
  };
  useEffect(() => {
    const seen = () => atEnd.current && document.visibilityState === "visible" && store.read(channel);
    seen();
    window.addEventListener("focus", seen);
    return () => window.removeEventListener("focus", seen);
  }, [channel, newest]);

  const jump = useCallback(
    (id: number) =>
      void store.around(channel, id).then(() => {
        atEnd.current = false;
        requestAnimationFrame(() => document.getElementById(`m${id}`)?.scrollIntoView({ block: "center" }));
        setLit(id);
        setTimeout(() => setLit(null), 1_600);
      }, onError),
    [channel, onError],
  );
  // A link to one message, from a notification: once per link, as soon as the talk is there.
  const { hash } = useLocation();
  const asked = useRef("");
  const ready = !t.loading && !t.error && t.messages.length > 0;
  useEffect(() => {
    const id = /^#m(\d{1,15})$/.exec(hash)?.[1];
    if (!id || !ready || asked.current === `${channel}${hash}`) return;
    asked.current = `${channel}${hash}`;
    jump(Number(id));
  }, [hash, channel, ready, jump]);
  const below = stuck ? 0 : t.messages.filter((m) => m.id > (s.channel(channel)?.lastRead ?? t.mark) && m.author !== me).length;
  const typing = (s.typing.get(channel) ?? []).filter((x) => x.until > Date.now() && x.who !== me);
  const seen = dm ? (s.channel(channel) as { seenUpTo?: number } | undefined)?.seenUpTo ?? 0 : 0;
  const mineLast = dm ? t.messages.filter((m) => m.author === me && m.id > 0).at(-1)?.id : undefined;
  const act = (f: () => Promise<unknown>) => {
    setMenu(null);
    setAny(false);
    void f().catch(onError);
  };
  const signedIn = s.standing === "ready";
  // Slow mode holds for everybody but the captain.
  const here = s.channel(channel);
  const slow = !captain && here && "slowMode" in here ? here.slowMode : 0;
  return (
    <div className="chat">
      <div className="chat-scroll" ref={box} onScroll={onScroll} role="log" aria-label="Messages" tabIndex={0}>
        <div className="chat-in">
          {t.before ? <div className="chat-older" role="status" aria-label="Loading older messages" /> : !t.loading && !t.error && (opening ?? (!list.length && <Quiet />))}
          {t.error && !t.messages.length && <ErrorBox error={t.error} onRetry={() => void store.open(channel)} />}
          {t.loading && !list.length && (
            <div className="chat-wait">
              {s.starting && (
                <div className="day" role="status">
                  <span>Reading testnet. This happens once.</span>
                </div>
              )}
              <SkeletonRows n={4} h={56} />
            </div>
          )}
          {list.map((r) =>
            r.kind === "day" ? (
              <div key={r.key} className="day">
                <span>{r.label}</span>
              </div>
            ) : r.kind === "new" ? (
              <div key={r.key} className="day new">
                <span>New</span>
              </div>
            ) : (
              <Message
                key={r.key}
                m={r.m}
                head={r.head}
                last={r.last}
                me={signedIn ? me : undefined}
                role={roles.get(r.m.author)}
                dm={dm}
                lit={lit === r.m.id}
                ticks={r.m.id === mineLast ? (seen >= r.m.id ? "seen" : "sent") : undefined}
                onReply={closed ? undefined : setReply}
                onMenu={setMenu}
                onJump={jump}
                onError={onError}
              />
            ),
          )}
        </div>
      </div>
      {!stuck && (
        <button className="chat-down" onClick={() => (t.after ? void store.open(channel).then(() => down()) : down(true))}>
          {below ? `${below} new` : "Newest"} ↓
        </button>
      )}
      {signedIn || closed ? (
        <Composer
          key={channel}
          channel={channel}
          label={label}
          people={people}
          reply={reply}
          onUnreply={() => setReply(null)}
          plus={plus}
          closed={closed}
          slow={slow}
          onError={onError}
          onSent={() => {
            atEnd.current = true;
            requestAnimationFrame(() => down());
          }}
        />
      ) : (
        <Unlock />
      )}
      <p className="typing" role="status">
        {typing.length > 0 && (
          <>
            <i aria-hidden="true" /> {typing.length > 2 ? "Several people are typing" : `${typing.map((x) => x.name || "Fighter").join(" and ")} ${typing.length > 1 ? "are" : "is"} typing`}
          </>
        )}
      </p>

      <Sheet small open={!!menu} onClose={() => (setMenu(null), setAny(false))} title={any ? "React" : "Message"}>
        {menu && any ? (
          <Picker onEmoji={(e) => act(() => social.react(menu.id, e, true))} />
        ) : (
          menu && (
            <>
              <div className="react-row">
                {QUICK_REACTIONS.map((e) => (
                  <button key={e} aria-label={`React ${e}`} onClick={() => act(() => social.react(menu.id, e, true))}>
                    {e}
                  </button>
                ))}
                <button aria-label="Another emoji" onClick={() => setAny(true)}>
                  +
                </button>
              </div>
              <div className="menu">
                {!closed && <button onClick={() => (setReply(menu), setMenu(null))}>Reply</button>}
                {menu.text && <button onClick={() => act(() => navigator.clipboard.writeText(menu.text))}>Copy text</button>}
                {menu.author !== me && menu.by === "player" && <button onClick={() => act(() => social.act("report", { who: menu.author, why: "message", message: menu.id }))}>Report</button>}
                {(menu.author === me || captain) && (
                  <button className="down" onClick={() => act(() => social.act("message.delete", { id: menu.id }))}>
                    Delete
                  </button>
                )}
              </div>
            </>
          )
        )}
      </Sheet>
    </div>
  );
}

/** Nobody has said anything here yet. */
const Quiet = () => (
  <div className="chat-quiet">
    <img {...pic("wave")} />
    <h3>Say hi</h3>
  </div>
);

/** Reading is open where the server lets it be. To write, a passkey approves a chat key once. */
export function Unlock() {
  const s = useStore();
  const w = useWallet();
  const join = useJoin();
  const { unlock, busy, error } = useUnlock();
  if (s.error)
    return (
      <div className="writer closed">
        <ErrorBox error={s.error} onRetry={() => void store.load()} />
      </div>
    );
  if (s.standing === "loading" || !s.settled) return <div className="writer closed" role="status" aria-label="Opening your chat" />;
  return (
    <div className="writer closed">
      <span className="unlock">
        {s.standing !== "none" && <Avatar address={w.address} size={44} ring="you" />}
        <span className="grow">
          <b>{s.standing === "none" ? "Join the talk" : "Open your chat"}</b>
          {(error || s.standing !== "none") && <span>{error ?? "Lasts 7 days. It can only talk, never pay."}</span>}
        </span>
        <button className="btn sm" disabled={busy} onClick={() => void join().then((who) => who && unlock(who))}>
          {busy ? <span className="spinner" /> : null} {s.standing === "none" ? "Pick a name" : "Use passkey"}
        </button>
      </span>
    </div>
  );
}
