/**
 * The app shell, Clashy's: a flat black tab bar with the raised Play square on a phone, a collapsible sidebar with
 * the Battle button on a desk. Every screen draws its own scene up to the edges and lays one `Bar` over it.
 */
import { useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { PRODUCT, stroopsToXlm } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { ART, BackBtn } from "./ui";
import { useJoin } from "./join";
import { clashEnd, phaseOf, useClashes } from "../lib/arena";
import { clock, useNow } from "../lib/hooks";
import { Dot, Pill } from "./motion";

const TABS = [
  { to: "/home", label: "Home", icon: "home" },
  { to: "/play/rooms", label: "Rooms", icon: "rooms" },
  { to: "/play", label: "Play", icon: "play" },
  { to: "/play/squads", label: "Squads", icon: "squads" },
  { to: "/me", label: "Profile", icon: "you" },
] as const;

/** Which tab a path belongs to (Play owns the arena and every game screen). */
function tabOf(path: string) {
  if (path.startsWith("/home")) return "/home";
  if (path.startsWith("/play/rooms") || path.startsWith("/rooms")) return "/play/rooms";
  if (path.startsWith("/play/squads") || path.startsWith("/squads")) return "/play/squads";
  if (path.startsWith("/me") || path.startsWith("/u/")) return "/me";
  if (path.startsWith("/play") || path.startsWith("/clash") || path.startsWith("/royale") || path.startsWith("/leaderboard")) return "/play";
  return "";
}

export function TabBar() {
  const { pathname } = useLocation();
  const on = tabOf(pathname);
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map((t) =>
        t.icon === "play" ? (
          <Link key={t.to} to={t.to} className="tab-play" aria-label="Play a game" aria-current={on === t.to ? "page" : undefined}>
            <img src="/art/tab-play.webp" alt="" width={34} height={34} />
          </Link>
        ) : (
          <Link key={t.to} to={t.to} className={`tab ${on === t.to ? "on" : ""}`} aria-label={t.label} aria-current={on === t.to ? "page" : undefined}>
            {on === t.to && <Dot id="tab-dot" />}
            <img src={`/art/tab-${t.icon}.webp`} alt="" width={31} height={31} />
          </Link>
        ),
      )}
    </nav>
  );
}

export function Wordmark({ size = 26 }: { size?: number }) {
  return (
    <Link to="/" className="wordmark" style={{ fontSize: size }} aria-label={`${PRODUCT} home page`}>
      <img src="/art/mark.webp" alt="" width={size + 2} height={size + 2} />
      {PRODUCT.toLowerCase()}
    </Link>
  );
}

/** Top right, everywhere: your balance and the way to your account, or the way to make one. */
export function BalancePill() {
  const w = useWallet();
  const join = useJoin();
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
          <span className="pill-c">.{stroopsToXlm(w.balance, 2).split(".")[1] ?? "00"}</span> XLM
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
      <img src="/art/tab-play.webp" alt="" width={24} height={24} />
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
          <Wordmark size={24} />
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
  // Royale and Leaderboard have their own rows here, so Play isn't lit as well.
  const royale = /^\/(play\/)?royale/.test(pathname);
  const on = royale || pathname.startsWith("/leaderboard") ? "" : tabOf(pathname);
  // A squad brings its own columns, so the menu keeps to its pictures there.
  const tight = /^\/(play\/)?squads/.test(pathname);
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
        <Wordmark size={24} />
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
          <Link key={t.to} to={t.to} className={`nav-item ${on === t.to ? "on" : ""}`} aria-current={on === t.to ? "page" : undefined} aria-label={collapsed ? t.label : undefined} data-tip={collapsed ? t.label : undefined}>
            {on === t.to && <Pill id="side-pill" />}
            <img src={`/art/tab-${t.icon}.webp`} alt="" width={26} height={26} />
            <span className="nav-label">{t.label}</span>
          </Link>
        ))}
        <div className="nav-gap" />
        <NavLink to="/calls" className={({ isActive }) => `nav-item ${isActive ? "on" : ""}`} aria-label={collapsed ? "Calls" : undefined} data-tip={collapsed ? "Calls" : undefined}>
          {({ isActive }) => (
            <>
              {isActive && <Pill id="side-pill" />}
              <img src={ART.scroll} alt="" width={26} height={26} />
              <span className="nav-label">Calls</span>
            </>
          )}
        </NavLink>
        <NavLink to="/leaderboard" className={({ isActive }) => `nav-item ${isActive ? "on" : ""}`} aria-label={collapsed ? "Leaderboard" : undefined} data-tip={collapsed ? "Leaderboard" : undefined}>
          {({ isActive }) => (
            <>
              {isActive && <Pill id="side-pill" />}
              <img src={ART.trophy} alt="" width={26} height={26} />
              <span className="nav-label">Leaderboard</span>
            </>
          )}
        </NavLink>
        <Link to="/play/royale" className={`nav-item ${royale ? "on" : ""}`} aria-current={royale ? "page" : undefined} aria-label={collapsed ? "Royale" : undefined} data-tip={collapsed ? "Royale" : undefined}>
          {royale && <Pill id="side-pill" />}
          <img src={ART.royale} alt="" width={26} height={26} />
          <span className="nav-label">Royale</span>
        </Link>
      </nav>
      <div style={{ flex: 1 }} />
      <button className="btn side-go" onClick={() => nav("/play/clash")} aria-label="Battle: open a clash" data-tip={collapsed ? "Battle" : undefined}>
        <img src="/art/tab-play.webp" alt="" width={collapsed ? 30 : 22} height={collapsed ? 30 : 22} />
        {!collapsed && " Battle"}
      </button>
    </aside>
  );
}
