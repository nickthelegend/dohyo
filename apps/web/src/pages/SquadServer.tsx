import { actions } from "../lib/action";
/**
 * A squad as a place: this one's header and channels in the frame's list, the talk, and who is around. On a phone the
 * strip of squads and the channels are one screen and the talk is the next. Who holds a key and what the vault has are
 * read from the Squads contract, so they stay on screen even when the social server is away.
 */
import { ART } from "../art";
import { useRef, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { squadChannel, squadLevel, type Channel, type SquadMate, type SquadServer as Server } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { social, store, presenceKnown, presenceOf, useSquadServer, useStore, useTalk, useUnlock } from "../lib/social";
import { timely, canFightAs, inviteFor, loadSquad, needsSecond, type Proposal, type Squad } from "../lib/squad";
import { useNow, useMedia, usePoll } from "../lib/hooks";
import { agon } from "../lib/arena";
import { houseName } from "../lib/demo";
import { api } from "../lib/server";
import { ErrorBox, KindTag, useNames } from "../components/common";
import { Avatar, Money, Seg } from "../components/ui";
import { Beside, DESK, InList, ListTop, useBeside } from "../components/frame";
import { Rail, useMySquads } from "../components/rail";
import { Bar, YourFight } from "../components/shell";
import { Sheet } from "../components/sheet";
import { CallOutButton } from "../components/war";
import { useAct } from "../components/join";
import { Chat } from "../chat/Chat";
import { usePlus } from "../chat/Plus";
import { Icon, Key } from "../chat/Message";
import { Banner, Crest } from "../chat/crest";
import { WRITE } from "../chat/layout";
import { LeaveSquad, SquadSettings, slow } from "./SquadSettings";
import SquadVault from "./SquadVault";
import Squads from "./Squads";

/** Every squad there is. */
export function SquadsHome() {
  return (
    <div className="srv discover">
      <div className="srv-main">
        <Squads />
      </div>
    </div>
  );
}

/* ------------------------------ one squad ------------------------------ */

/** How many of them have the app open right now, as far as anyone can tell. */
const hereIn = (s: ReturnType<typeof useStore>, list: SquadMate[]) => list.filter((p) => ["online", "watching"].includes(presenceOf(s, p))).length;

export default function SquadServer() {
  const { id: at = "", slug } = useParams();
  const w = useWallet();
  const desk = useMedia(DESK);
  const wide = useBeside();
  const own = useMySquads().find((x) => x.id === at);
  const [all, setAll] = useState(false);
  const poll = usePoll(async () => ({ at, squad: await loadSquad(at) }), [at, w.activity.length], 15_000);
  // The squad you come from stays in there until this one is read, and what you may do there says nothing about here.
  const chain = { ...poll, data: poll.data?.at === at ? poll.data.squad : undefined };
  // An old link names a squad by its first id.
  const id = chain.data?.id ?? at;
  const { squad, mates, error, reload } = useSquadServer(id);
  const s = useStore();
  const name = squad?.name ?? chain.data?.name ?? own?.name;
  const brief = { id, crest: squad?.crest ?? own?.crest ?? "", banner: squad?.banner ?? own?.banner ?? "" };
  const role = squad?.role ?? (chain.data?.members.some((m) => m.address === w.address) ? (chain.data.founder === w.address ? "captain" : "keyholder") : null);
  // The contract knows the keyholders by itself, and a new one sooner than the server does.
  const keys: SquadMate[] = (chain.data?.members ?? []).map((m) => ({ address: m.address, name: m.name, picture: "", key: true, role: m.address === chain.data!.founder ? ("captain" as const) : ("keyholder" as const), since: chain.data!.createdAt }));
  // Drawn again once it is known who is a bot: they go by today's names here too.
  useNames();
  const secondKey = chain.data ? chain.data.secondKey : squad?.secondKey;
  const list = [...(mates ?? []), ...keys.filter((k) => !mates?.some((p) => p.address === k.address))].map((p) => ({ ...p, name: p.address === secondKey ? "Second key" : houseName(p.address) ?? p.name }));
  const { hash } = useLocation();
  // What a desk opens first, and keeps while people come in: the talk, or the vault while seats are open.
  const first = useRef<{ id: string; main: string }>(undefined);

  if (chain.error && !chain.data)
    return (
      <div className="screen">
        <Bar back="/play/squads" title="Squad" />
        <div className="wrap">
          <ErrorBox error={/NoSuchSquad/.test(chain.error) ? `There is no squad #${at}.` : chain.error} onRetry={chain.reload} />
        </div>
      </div>
    );
  if (chain.data && !w.restoring && first.current?.id !== id) first.current = { id, main: role && chain.data.vault ? "general" : "vault" };
  const main = slug ?? (desk ? (first.current?.id === id ? first.current.main : squad?.role && squad.vault ? "general" : "vault") : undefined);
  // Who you are here is open while your chat opens, so nobody is shown out of a channel in that moment.
  const known = !!chain.data && !w.restoring && s.settled && s.standing !== "loading" && (s.standing !== "ready" || !!squad || !!error);
  const channel = squad?.channels.find((c) => c.id === squadChannel(id, main));
  // Talk is for the squad only. The same goes for a channel that was removed or never was. A friend whose passkey hasn't
  // opened the chat here yet can't be told from a stranger, so the channel asks for it first.
  if (slug && slug !== "vault" && ((known && !role && s.standing !== "locked") || (squad?.role && !channel))) return <Navigate to={`/squads/${id}${hash}`} replace />;
  const lobby = <Lobby second={secondKey} list={list} squad={squad} captain={role === "captain"} />;
  const around = wide && (
    <Beside title="People" label="Who is in it" className="srv-lobby">
      {lobby}
    </Beside>
  );
  // Somebody who isn't in it came to look, or to fight: one page with the three, their pot and one button.
  if (!role && !w.restoring && s.standing !== "locked" && (known || !w.address))
    return (
      <div className={desk ? "srv in" : undefined}>
        <section className={desk ? "srv-main" : undefined}>
          <SquadVault
            key={at}
            back="/play/squads"
            visit={{ crest: <Crest s={brief} size={56} />, level: squad ? squadLevel(squad.facts).level : undefined, acts: <Actions big s={squad} chain={chain.data} role={role} onInvite={() => undefined} />, onPeople: wide ? undefined : () => setAll(true) }}
          />
        </section>
        {around}
        <Sheet open={all} onClose={() => setAll(false)} title={name ?? "Squad"}>
          {lobby}
        </Sheet>
      </div>
    );
  const members = list.filter((p) => p.address !== secondKey);
  // Where they have no column beside the page.
  const people = !wide && (
    <button className="pill people-pill" onClick={() => setAll(true)} aria-label={`${members.length} members, ${hereIn(s, list)} here`}>
      <Icon size={20} d="M16 19v-1.500a3.5 3.5 0 0 0-3.5-3.500h-5A3.5 3.5 0 0 0 4 17.500V19M10 11a3.2 3.2 0 1 0 0-6.400A3.2 3.2 0 0 0 10 11zM20 19v-1.500a3.5 3.5 0 0 0-2.6-3.400M15.5 4.800a3.2 3.2 0 0 1 0 6.1" />
      <span className="num">{members.length}</span>
    </button>
  );
  const inside = (
    <>
      <Head s={squad} chain={chain.data} brief={brief} name={name} role={role} list={list} desk={desk} />
      <Channels id={id} squad={squad} on={main} chain={chain.data} member={!!role} />
      {error && !role && (
        <button className="srv-off" onClick={reload}>
          {error} <u>Retry</u>
        </button>
      )}
    </>
  );
  return (
    <div className={`srv ${main ? "in" : "home"}`}>
      {/* Until it is known whether you are in it, the list of squads stays. */}
      {desk && (role || own || s.standing === "locked") && <InList>{inside}</InList>}
      {!desk && !main && (
        <>
          <Rail on={id} />
          <aside className="srv-side" aria-label={name ?? "Squad"}>
            {inside}
            {lobby}
          </aside>
        </>
      )}
      {main && (
        <section className="srv-main">
          {main === "vault" ? (
            <SquadVault key={at} back={desk ? undefined : `/squads/${id}`} top={desk && people} />
          ) : s.standing !== "ready" ? (
            <Gate id={id} slug={main} back={!desk} />
          ) : error && !squad ? (
            <Gate id={id} slug={main} back={!desk} error={error} onRetry={reload} />
          ) : (
            <ChannelView id={id} slug={main} name={name} channel={channel} list={members} captain={role === "captain"} back={!desk} people={people} />
          )}
        </section>
      )}
      {around}
      <Sheet open={all} onClose={() => setAll(false)} title={name ?? "Squad"}>
        {lobby}
      </Sheet>
    </div>
  );
}

function Head({ s, chain, brief, name, role, list, desk }: { /** In the frame's list, under its top row; on a phone this head is the top itself. */ desk: boolean; s?: Server; chain?: Squad; brief: { id: string; crest: string; banner: string }; name?: string; role: Server["role"]; list: SquadMate[] }) {
  const st = useStore();
  const w = useWallet();
  const [invite, setInvite] = useState(false);
  const [more, setMore] = useState(false);
  const rec = usePoll(() => (chain?.vault ? agon.squads.record(BigInt(chain.id)) : Promise.resolve(null)), [chain?.vault, w.activity.length], 20_000);
  // A fight goes on with the fighter's page closed, so being in one doesn't count as being here.
  const on = hereIn(st, list);
  const fighting = list.filter((p) => presenceOf(st, p) === "fighting").length;
  const lv = s && squadLevel(s.facts);
  const from = lv ? 10 * lv.level * (lv.level - 1) : 0;
  const dots = s && (role === "captain" || role === "friend") && (
    <button className="srv-more" aria-label={role === "captain" ? "Squad settings" : "More"} onClick={() => setMore(true)}>
      <Icon d="M5 12h.01M12 12h.01M19 12h.01" w={3.6} size={24} />
    </button>
  );
  const called = name ?? <span className="skel" style={{ display: "block", height: 24, width: 130 }} />;
  return (
    <>
      {desk && <ListTop title={called}>{dots}</ListTop>}
      <header className="srv-head">
        <Banner s={brief} />
        {!desk && <YourFight />}
        {!desk && dots}
        <div className="srv-id">
          <Crest s={brief} size={desk ? 56 : 68} />
        </div>
        {!desk && <h1 className="lines-2">{called}</h1>}
        {lv && (
          <span className="lv" role="img" aria-label={`Level ${lv.level}, ${lv.points} of ${lv.next} points`}>
            <b className="num">Level {lv.level}</b>
            <i aria-hidden="true">
              <i style={{ width: `${Math.max(4, ((lv.points - from) / (lv.next - from)) * 100)}%` }} />
            </i>
          </span>
        )}
        <div className="srv-facts">
          <span className="srv-money">{rec.data ? <Money stroops={rec.data.balance} size={30} /> : chain && !chain.vault ? <b>{chain.members.length === 2 ? "One seat" : "Two seats"} open</b> : <span className="skel" style={{ display: "inline-block", width: 110, height: 30 }} />}</span>
          {(on > 0 || fighting > 0) && (
            <span className="num srv-on">
              <i className={`pres ${on > 0 ? "online" : "fighting"}`} aria-hidden="true" /> {[on > 0 && `${on} here`, fighting > 0 && `${fighting} fighting`].filter(Boolean).join(", ")}
            </span>
          )}
        </div>
        <Actions s={s} chain={chain} role={role} onInvite={() => setInvite(true)} />
        <Sheet small open={invite} onClose={() => setInvite(false)} title="Invite a friend">
          <InviteLink squad={brief.id} />
        </Sheet>
        {s && (
          <Sheet small={role === "friend"} open={more} onClose={() => setMore(false)} title={s.name}>
            {role === "captain" ? <SquadSettings s={s} /> : <LeaveSquad s={s} onDone={() => setMore(false)} />}
          </Sheet>
        )}
      </header>
    </>
  );
}

/** The one thing to do here, by who you are. */
function Actions({ s, chain, role, onInvite, big }: { /** On the page itself, not beside the talk. */ big?: boolean; s?: Server; chain?: Squad; role: Server["role"]; onInvite: () => void }) {
  const w = useWallet();
  const act = useAct();
  const talk = useTalk();
  const st = useStore();
  const nav = useNavigate();
  const { hash } = useLocation();
  const code = /[#&]i=([\w-]+)/.exec(hash)?.[1];
  if (!chain || w.restoring) return <div className="srv-acts" />;
  const join = act(async (who) => {
    await talk(who, async () => {
      if (!store.me?.squads.some((x) => x.id === chain.id)) await social.act("squad.join", { squad: chain.id, code });
    });
    // The page as a member sees it, before it opens on the talk.
    await Promise.all([store.again(), store.loadSquad(chain.id)]);
    nav(`/squads/${chain.id}/general`);
  });
  if (role)
    return (
      <div className="srv-acts">
        {chain.vault && !canFightAs(chain) ? (
          <Link className="btn sm grow" to={`/squads/${chain.id}/vault`}>View vault</Link>
        ) : chain.vault ? (
          <Link className="btn sm grow" to={role === "friend" ? "/play/clash" : `/squads/${chain.id}/vault#fight`}>
            Fight
          </Link>
        ) : (
          <Link className="btn sm grow" to={`/squads/${chain.id}/vault`}>
            Fill the seats
          </Link>
        )}
        {role === "captain" && s && (
          <button className="btn sm ghost grow" onClick={onInvite}>
            Invite
          </button>
        )}
      </div>
    );
  // The captain's link to a key, not only to the talk.
  if (!chain.vault && inviteFor(chain.id))
    return (
      <div className="srv-acts">
        <Link className="btn sm grow" to={`/squads/${chain.id}/vault`}>
          Take your key
        </Link>
      </div>
    );
  // A friend whose chat key ran out looks like a stranger until the passkey says otherwise.
  const locked = st.standing === "locked";
  const cls = big ? "btn lg" : "btn sm grow";
  const may = s && st.settled && st.standing !== "loading" && (s.joining === "open" || code || locked);
  return (
    <div className="srv-acts">
      {may && (
        <button className={`${cls} ${big && chain.vault ? "ghost" : ""}`} disabled={!!w.busy} onClick={join}>
          {locked ? "Open your chat" : "Join the talk"}
        </button>
      )}
      {chain.vault && <CallOutButton rival={chain} className={`${cls} ${may && !big ? "ghost" : ""}`} />}
    </div>
  );
}

function InviteLink({ squad }: { squad: string }) {
  const w = useWallet();
  const [hours, setHours] = useState(24);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const make = async () => {
    const i = await social.act("invite.make", { squad, hours });
    const url = `${location.origin}/squads/${squad}#i=${i.code}`;
    setLink(url);
    await navigator.clipboard.writeText(url).then(() => setCopied(true), () => setCopied(false));
  };
  return (
    <>
      <Seg label="How long the link works" value={hours} onChange={(h) => (setHours(h), setLink(null))} items={[{ key: 1, label: "1 hour" }, { key: 24, label: "1 day" }, { key: 168, label: "1 week" }]} />
      {link && <input className="input" readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />}
      <button className="btn lg block" onClick={() => void make().catch(w.report)}>
        {copied ? "Copied" : "Copy an invite link"}
      </button>
      <p className="hint">Friends can talk here. They never get a key to the vault.</p>
    </>
  );
}

/** Every squad has these three. Before your chat is open they lead to the one button that opens it. */
const FIRST = ["general", "calls", "wars"];

function Channels({ id, squad, on, chain, member }: { id: string; squad?: Server; on?: string; chain?: Squad; member: boolean }) {
  const w = useWallet();
  const me = chain?.members.find((m) => m.address === w.address);
  const votes = usePoll(() => (me && chain?.vault ? api.get<Proposal[]>(`/squads/${id}/proposals`) : Promise.resolve([])), [id, chain?.vault, me?.address], 10_000);
  const now = useNow();
  const mine = me && chain && canFightAs(chain) ? (votes.data ?? []).filter((v) => timely(v, now).status === "collecting" && (!v.signers.includes(me.address) || needsSecond(chain, v, me.address))).length : 0;
  return (
    <nav className="srv-chans" aria-label="Channels">
      <Link to={`/squads/${id}/vault`} className={`chan ${on === "vault" ? "on" : ""} ${mine ? "unread" : ""}`} aria-current={on === "vault" ? "page" : undefined}>
        <img src={ART.escrow} alt="" width={24} height={24} />
        <span className="grow">Vault</span>
        {mine > 0 && <span className="badge num">{mine} to sign</span>}
      </Link>
      {!squad?.role &&
        member &&
        FIRST.map((c) => (
          <Link key={c} to={`/squads/${id}/${c}`} state={WRITE} className={`chan ${on === c ? "on" : ""}`} aria-current={on === c ? "page" : undefined}>
            <i aria-hidden="true">#</i>
            <span className="grow">{c}</span>
          </Link>
        ))}
      {squad?.channels.map((c) => <Chan key={c.id} id={id} c={c} on={c.id === squadChannel(id, on)} />)}
    </nav>
  );
}
function Chan({ id, c, on }: { id: string; c: Channel; on: boolean }) {
  return (
    <Link to={`/squads/${id}/${c.id.split(":")[2]}`} state={WRITE} className={`chan ${on ? "on" : ""} ${c.unread && !c.muted ? "unread" : ""} ${c.muted ? "muted" : ""}`} aria-current={on ? "page" : undefined}>
      <i aria-hidden="true">#</i>
      <span className="grow lines-1">{c.name}</span>
      {c.mentions > 0 ? <span className="badge num">{c.mentions}</span> : null}
      {c.unread > 0 && <span className="sr-only">{c.unread} unread</span>}
    </Link>
  );
}

const TALK: Record<string, { art: string; line: string }> = {
  general: { art: ART.wave, line: "Say hi" },
  calls: { art: ART.think, line: "Who goes up?" },
  wars: { art: ART.cheer, line: "Who do we fight?" },
};

/** The talk behind one passkey prompt, or the reason it isn't there. */
function Gate({ id, slug, back, error, onRetry }: { id: string; slug: string; back: boolean; error?: string; onRetry?: () => void }) {
  const s = useStore();
  const { unlock, busy, error: refused } = useUnlock();
  const off = error ?? s.error;
  return (
    <>
      <Bar
        back={back ? `/squads/${id}` : undefined}
        lead={
          <>
            <i aria-hidden="true">#</i>
            <h2 className="grow">{slug}</h2>
          </>
        }
      />
      {(s.standing === "loading" || !s.settled) && !off ? (
        <div className="gate" role="status" aria-label="Opening your chat">
          <span className="spinner big" />
        </div>
      ) : (
        <div className="gate">
          <img src={off ? ART.think : ART.wave} alt="" width={640} height={640} />
          <h3>{off ? "No chat right now" : "Open your chat"}</h3>
          <p>{off ?? refused ?? "Your passkey opens it for 7 days. It can only talk, never pay."}</p>
          <button className={`btn lg ${off ? "ghost" : ""}`} disabled={busy} onClick={() => (off ? (onRetry ?? (() => void store.load()))() : void actions.run(() => unlock()))}>
            {busy && <span className="spinner" />} {off ? "Try again" : "Use passkey"}
          </button>
        </div>
      )}
    </>
  );
}

function ChannelView({ id, slug, name, channel, list, captain, back, people }: { id: string; slug: string; name?: string; channel?: Channel; list: SquadMate[]; captain: boolean; back: boolean; people: ReactNode }) {
  const cid = squadChannel(id, slug);
  const { plus, sheets } = usePlus(cid);
  const talk = TALK[slug] ?? { art: ART.scroll, line: "Start it off" };
  const me = useWallet().address;
  const holds = list.some((m) => m.key && m.address === me);
  return (
    <>
      <Bar
        back={back ? `/squads/${id}` : undefined}
        lead={
          <>
            <i aria-hidden="true">#</i>
            <span className="grow">
              <h2 className="lines-1">{channel?.name ?? slug}</h2>
              {(back || channel?.topic) && <span className="lines-1">{back ? name : channel?.topic}</span>}
            </span>
          </>
        }
      >
        {!!channel?.slowMode && <span className="chip-tag num">Slow {slow(channel.slowMode)}</span>}
        {people}
      </Bar>
      <Chat
        channel={cid}
        label={`Message #${channel?.name ?? slug}`}
        people={list}
        captain={captain}
        plus={plus}
        opening={
          <div className="chan-open">
            <img src={talk.art} alt="" width={640} height={640} />
            <h3>{talk.line}</h3>
            {slug === "wars" && holds && (
              <Link className="btn" to="/play/squads">
                Find a rival
              </Link>
            )}
          </div>
        }
      />
      {sheets}
    </>
  );
}

/* ------------------------------ the lobby ------------------------------ */

const ORDER = { fighting: 0, watching: 1, online: 2, offline: 3 } as const;
const DOING = { fighting: "In a fight", watching: "Watching a fight", online: "", offline: "" } as const;

/** Who holds a key, and who is a friend. The first is on chain; the second lives on this server only. */
function Lobby({ list, squad, captain, second }: { second?: string; list: SquadMate[]; squad?: Server; captain: boolean }) {
  const s = useStore();
  const [who, setWho] = useState<SquadMate | null>(null);
  const w = useWallet();
  const sorted = [...list].sort((a, b) => ORDER[presenceOf(s, a)] - ORDER[presenceOf(s, b)] || Number(b.role === "captain") - Number(a.role === "captain") || a.name.localeCompare(b.name));
  const row = (p: SquadMate): ReactNode => {
    if (p.address === second) return (
      <li key={p.address}>
        <button disabled><Key captain={false} /> {captain ? "Your second key" : "Founder’s second key"}</button>
      </li>
    );
    const state = presenceOf(s, p);
    const clash = (s.presence.get(p.address) ?? p.presence)?.clash;
    return (
      <li key={p.address} className={presenceKnown(s, p) ? state : ""}>
        <button onClick={() => setWho(p)}>
          <span className="face">
            <Avatar address={p.address} size={40} />
            {presenceKnown(s, p) && <i className={`pres ${state}`} aria-label={state} role="img" />}
          </span>
          <span className="grow">
            <b className="lines-1">
              {p.name || "Fighter"}
              {p.key && <Key captain={p.role === "captain"} />}
              {p.address === w.address && <span className="chip-tag you">you</span>}
              <KindTag a={p.address} />
            </b>
            {DOING[state] && (
              <span className="num">
                {DOING[state]}
                {clash ? ` #${clash}` : ""}
              </span>
            )}
          </span>
        </button>
      </li>
    );
  };
  const keys = sorted.filter((p) => p.key);
  const friends = sorted.filter((p) => !p.key);
  return (
    <div className="lobby">
      <h2>
        Vault keys <span className="num">{keys.length}</span> <small>on chain</small>
      </h2>
      <ul>{keys.map(row)}</ul>
      {squad && (
        <>
          <h2>
            Friends <span className="num">{Math.max(friends.length, squad.counts.friends)}</span> <small>chat only</small>
          </h2>
          {friends.length > 0 ? <ul>{friends.map(row)}</ul> : squad.counts.friends === 0 && <p className="lobby-none">{captain ? "Invite the first one" : "Nobody yet"}</p>}
        </>
      )}
      <Sheet small open={!!who} onClose={() => setWho(null)} title={who?.name || "Fighter"}>
        {who && <Mate p={who} squad={squad} captain={captain} onDone={() => setWho(null)} />}
      </Sheet>
    </div>
  );
}

function Mate({ p, squad, captain, onDone }: { p: SquadMate; squad?: Server; captain: boolean; onDone: () => void }) {
  const w = useWallet();
  const s = useStore();
  const clash = (s.presence.get(p.address) ?? p.presence)?.clash;
  const [sure, setSure] = useState(false);
  return (
    <div className="mate">
      <Avatar address={p.address} size={112} ring={p.key ? "gold" : undefined} />
      <p>{p.role === "captain" ? "Captain. Holds a key, on chain" : p.key ? "Holds a key, on chain" : "Friend. Talks here, holds no key"}</p>
      {clash && (
        <Link className="btn lg block" to={`/clash/${clash}`}>
          Watch their fight
        </Link>
      )}
      <Link className={`btn lg block ${clash ? "ghost" : ""}`} to={`/u/${p.address}`}>
        Profile
      </Link>
      {p.address !== w.address && (
        <Link className="btn lg block ghost" to={`/play/clash?against=${p.address}`}>
          Challenge
        </Link>
      )}
      {captain && squad && p.role === "friend" && (
        <button className="btn text block" onClick={() => (sure ? void social.act("friend.remove", { squad: squad.id, who: p.address }).then(onDone, w.report) : setSure(true))}>
          {sure ? `Yes, remove ${p.name || "them"}` : "Remove from the squad"}
        </button>
      )}
    </div>
  );
}
