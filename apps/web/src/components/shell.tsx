/**
 * The app shell: a flat black tab bar with the raised Play square on a phone, a collapsible sidebar with
 * the Fight button on a desk. Every screen draws its own scene up to the edges and lays one `Bar` over it.
 */
import { ART } from "../art";
import { useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { PRODUCT, stroopsToXlm } from "@dohyo/sdk";
import { useStore } from "../lib/social";
import { useWallet } from "../lib/wallet";
import { Name } from "./name";
import { BackBtn } from "./ui";
import { useJoin } from "./join";
import { clashEnd, phaseOf, useClashes } from "../lib/arena";
import { clock, useNow } from "../lib/hooks";
import { Dot, Pill } from "./motion";
import { GoalStar } from "../bout/GoalStar";

const TABS = [
  { to: "/home", label: "Home", icon: "tabHome" },
  { to: "/play/squads", label: "Stables", plain: "squads", icon: "tabSquads" },
  { to: "/play", label: "Play", icon: "tabPlay" },
  { to: "/chats", label: "Chats", icon: "scroll" },
  { to: "/me", label: "You", icon: "tabYou" },
] as const;
/** Under them on a desk. On a phone Play and Home lead to these. */
const MORE = [
  { to: "/calls", label: "Calls", icon: "cheer", on: /^\/calls/ },
  { to: "/leaderboard", label: "Banzuke", plain: "ranks", icon: "trophy", on: /^\/leaderboard/ },
  { to: "/play/rooms", label: "Rooms", icon: "tabRooms", on: /^\/(play\/)?rooms/ },
  { to: "/play/royale", label: "Royale", icon: "royale", on: /^\/(play\/)?royale/ },
] as const;

/** Sumo's name for a thing with the plain word beside it, wherever somebody meets it first: the menu, a page's title. */
export const Sumo = ({ name, plain }: { name: string; plain: string }) => (
  <>
    {name} <small className="plain">{plain}</small>
  </>
);
const said = (t: { label: string; plain?: string }) => (t.plain ? `${t.label} (${t.plain})` : t.label);

/** What waits for you behind a tab: letters, requests and notifications under Chats, mentions under Squads. */
function useWaiting(): Partial<Record<string, number>> {
  const { me } = useStore();
  if (!me) return {};
  return {
    "/chats": me.unreadNotices + me.dms.reduce((n, d) => n + (d.muted || d.state === "request" ? 0 : d.unread), 0),
    "/play/squads": me.squads.reduce((n, s) => n + s.mentions, 0),
  };
}
const Badge = ({ n }: { n?: number }) => (n ? <span className="badge num">{n > 99 ? "99+" : n}</span> : null);

/** Which tab a path belongs to (Play owns the arena and every game screen). */
function tabOf(path: string) {
  if (path.startsWith("/home")) return "/home";
  if (/^\/(chats|notices|search|calls)/.test(path)) return "/chats";
  if (path.startsWith("/play/squads") || path.startsWith("/squads")) return "/play/squads";
  if (path.startsWith("/me") || path.startsWith("/settings") || path.startsWith("/help")) return "/me";
  if (path.startsWith("/u/")) return "";
  if (path.startsWith("/play") || path.startsWith("/clash") || path.startsWith("/quick") || path.startsWith("/royale") || path.startsWith("/rooms") || path.startsWith("/practice") || path.startsWith("/party") || path.startsWith("/leaderboard")) return "/play";
  return "";
}

export function TabBar() {
  const { pathname } = useLocation();
  const on = tabOf(pathname);
  const waiting = useWaiting();
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map((t) =>
        t.icon === "tabPlay" ? (
          <Link key={t.to} to={t.to} data-tour={`tab-${t.to}`} className="tab-play" aria-label="Play a game" aria-current={on === t.to ? "page" : undefined}>
            <img src={ART.tabPlay} alt="" width={34} height={34} />
          </Link>
        ) : (
          <Link key={t.to} to={t.to} data-tour={`tab-${t.to}`} className={`tab ${on === t.to ? "on" : ""}`} aria-label={waiting[t.to] ? `${said(t)}, ${waiting[t.to]} new` : said(t)} aria-current={on === t.to ? "page" : undefined}>
            {on === t.to && <Dot id="tab-dot" />}
            <img src={ART[t.icon]} alt="" width={31} height={31} />
            <Badge n={waiting[t.to]} />
            {t.to === "/me" && <GoalStar />}
          </Link>
        ),
      )}
    </nav>
  );
}

/** The name is the logo. The rope ring stands alone where there is no room for a word: the browser tab, the bot's face in chat. */
export function Wordmark({ height = 28 }: { height?: number }) {
  return (
    <Link to="/" className="wordmark" aria-label={`${PRODUCT} home page`}>
      <Name height={height} />
    </Link>
  );
}

/** Top right, everywhere: your balance and the way to your account, or the way to make one. */
export function BalancePill() {
  const w = useWallet();
  const join = useJoin();
  // Until the saved account is back, "Sign in" would be wrong for somebody who has one.
  if (!w.address && w.restoring) return <span className="pill skel" aria-hidden="true" style={{ width: 84 }} />;
  if (!w.address)
    return (
      <button className="pill" onClick={() => void join()}>
        Sign in
      </button>
    );
  return (
    <Link to="/me" className="pill" aria-label="Your account balance">
      {w.balance === null ? (
        "…"
      ) : (
        <span>
          {stroopsToXlm(w.balance, 2).split(".")[0]}
          {/* A phone leaves the cents out, unless they are most of what is there. */}
          <span className={w.balance < 100_000_000n ? "" : "pill-c"}>.{stroopsToXlm(w.balance, 2).split(".")[1] ?? "00"}</span> XLM
        </span>
      )}
    </Link>
  );
}

/** Your next fight, on every page but its own: the clock, and one tap back. */
export function YourFight() {
  const w = useWallet();
  const { pathname } = useLocation();
  return w.address && !pathname.startsWith("/clash/") ? <Ticking me={w.address} /> : null;
}
function Ticking({ me }: { me: string }) {
  const w = useWallet();
  const now = useNow();
  const list = useClashes(w.activity.length);
  const mine = (list.data ?? []).filter((c) => (c.creator === me || c.joiner === me) && ["open", "waiting", "live"].includes(phaseOf(c, now))).sort((a, b) => Number(a.start_ts - b.start_ts))[0];
  if (!mine) return null;
  const live = phaseOf(mine, now) === "live";
  return (
    <Link to={`/clash/${mine.id}`} className={`pill your-fight ${live ? "live" : ""}`} aria-label={live ? "Your fight is on" : "Back to your fight"}>
      <img src={ART.tabPlay} alt="" width={24} height={24} />
      <span className="num">{clock((live ? clashEnd(mine) : Number(mine.start_ts)) - now)}</span>
    </Link>
  );
}

/** The one row over every scene: where you are, the network, your balance. */
export function Bar({ back, title, children }: { back?: string; title?: ReactNode; children?: ReactNode }) {
  return (
    <header className="bar">
      {back ? (
        <BackBtn to={back} />
      ) : (
        <span className="bar-logo">
          <Wordmark height={26} />
        </span>
      )}
      {title && <h1 className="bar-title lines-1">{title}</h1>}
      <span className="bar-end">
        {children}
        <YourFight />
        <span className="net">Testnet</span>
        <BalancePill />
      </span>
    </header>
  );
}

export function Sidebar() {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const more = MORE.find((x) => x.on.test(pathname));
  // Whatever has a row of its own here doesn't light a tab as well.
  const on = more ? "" : tabOf(pathname);
  const waiting = useWaiting();
  // Squads and chats bring their own columns, so the menu keeps to its pictures there.
  const tight = /^\/((play\/)?squads|chats)/.test(pathname);
  const [slim, setSlim] = useState(() => {
    try {
      return localStorage.getItem("agon:sidebar") === "collapsed";
    } catch {
      return false;
    }
  });
  const collapsed = tight || slim;
  const toggle = () =>
    setSlim((c) => {
      try {
        localStorage.setItem("agon:sidebar", c ? "open" : "collapsed");
      } catch {
        /* storage blocked */
      }
      return !c;
    });
  return (
    <aside className={`sidebar ${collapsed ? "collapsed" : ""}`} aria-label="Sidebar">
      <div className="side-head">
        <Wordmark />
        {!tight && <button className="side-collapse" onClick={toggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
            <path d="M9 4.5v15" />
            <path d={collapsed ? "M13 10l2 2-2 2" : "M15 10l-2 2 2 2"} strokeLinecap="round" />
          </svg>
        </button>}
      </div>
      <nav className="stack" style={{ gap: 4 }} aria-label="Main">
        {TABS.map((t) => (
          <Link key={t.to} to={t.to} data-tour={`tab-${t.to}`} className={`nav-item ${on === t.to ? "on" : ""}`} aria-current={on === t.to ? "page" : undefined} aria-label={collapsed ? said(t) : undefined} data-tip={collapsed ? said(t) : undefined}>
            {on === t.to && <Pill id="side-pill" tab={t.to} />}
            <img src={ART[t.icon]} alt="" width={26} height={26} />
            <span className="nav-label">{"plain" in t ? <Sumo name={t.label} plain={t.plain} /> : t.label}</span>
            <Badge n={waiting[t.to]} />
            {t.to === "/me" && <GoalStar />}
          </Link>
        ))}
        <div className="nav-gap" />
        {MORE.map((x) => (
          <Link key={x.to} to={x.to} className={`nav-item ${more === x ? "on" : ""}`} aria-current={more === x ? "page" : undefined} aria-label={collapsed ? said(x) : undefined} data-tip={collapsed ? said(x) : undefined}>
            {more === x && <Pill id="side-pill" tab={x.to} />}
            <img src={ART[x.icon]} alt="" width={26} height={26} />
            <span className="nav-label">{"plain" in x ? <Sumo name={x.label} plain={x.plain} /> : x.label}</span>
          </Link>
        ))}
      </nav>
      <div style={{ flex: 1 }} />
      <button className="btn side-go" onClick={() => nav("/play/clash")} aria-label="Fight" data-tip={collapsed ? "Fight" : undefined}>
        <img src={ART.tabPlay} alt="" width={collapsed ? 32 : 28} height={collapsed ? 32 : 28} />
        {!collapsed && " Fight"}
      </button>
    </aside>
  );
}
