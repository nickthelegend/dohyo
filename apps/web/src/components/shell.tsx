/**
 * Clashy's app shell (projects/clashy/app/src/app/(tabs)/_layout.tsx and ui/desk.tsx), for the DOM:
 * phone = flat black tab bar with the raised Play square in the middle; desktop (900+) = collapsible
 * sidebar with the Battle button; wide (1240+) = the right rail of live clashes and squads.
 */
import { useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { stroopsToXlm, type Clash } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { useNow, usePoll } from "../lib/hooks";
import { agon, phaseOf, useClashes } from "../lib/arena";
import { useNames, nameOf } from "./common";
import { scriptedKind } from "../lib/demo";
import { ART, Avatar, LiveDot } from "./ui";
import { Dot, MLink, Pill, useGlide } from "./motion";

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
    <Link to="/" className="wordmark" style={{ fontSize: size }} aria-label="Agon home page">
      <img src="/art/mark.webp" alt="" width={size + 2} height={size + 2} />
      agon
    </Link>
  );
}

export function Sidebar() {
  const { pathname } = useLocation();
  const nav = useNavigate();
  // Royale and Leaderboard have their own rows here, so Play isn't lit as well.
  const royale = /^\/(play\/)?royale/.test(pathname);
  const on = royale || pathname.startsWith("/leaderboard") ? "" : tabOf(pathname);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("agon:sidebar") === "collapsed";
    } catch {
      return false;
    }
  });
  const toggle = () =>
    setCollapsed((c) => {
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
        <button className="side-collapse" onClick={toggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
            <path d="M9 4.5v15" />
            <path d={collapsed ? "M13 10l2 2-2 2" : "M15 10l-2 2 2 2"} strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <nav className="stack" style={{ gap: 4 }} aria-label="Main">
        {TABS.map((t) => (
          <Link key={t.to} to={t.to} className={`nav-item ${on === t.to ? "on" : ""}`} aria-current={on === t.to ? "page" : undefined} title={collapsed ? t.label : undefined}>
            {on === t.to && <Pill id="side-pill" />}
            <img src={`/art/tab-${t.icon}.webp`} alt="" width={26} height={26} />
            <span className="nav-label">{t.label}</span>
          </Link>
        ))}
        <div className="nav-gap" />
        <NavLink to="/leaderboard" className={({ isActive }) => `nav-item ${isActive ? "on" : ""}`} title={collapsed ? "Leaderboard" : undefined}>
          {({ isActive }) => (
            <>
              {isActive && <Pill id="side-pill" />}
              <img src={ART.trophy} alt="" width={26} height={26} />
              <span className="nav-label">Leaderboard</span>
            </>
          )}
        </NavLink>
        <Link to="/play/royale" className={`nav-item ${royale ? "on" : ""}`} aria-current={royale ? "page" : undefined} title={collapsed ? "Royale" : undefined}>
          {royale && <Pill id="side-pill" />}
          <img src={ART.royale} alt="" width={26} height={26} />
          <span className="nav-label">Royale</span>
        </Link>
      </nav>
      <div style={{ flex: 1 }} />
      {collapsed ? (
        <button className="btn" style={{ height: 52, padding: 0 }} onClick={() => nav("/play/clash")} aria-label="Battle: open a clash">
          <img src="/art/tab-play.webp" alt="" width={30} height={30} />
        </button>
      ) : (
        <button className="btn" style={{ height: 52 }} onClick={() => nav("/play/clash")}>
          <img src="/art/tab-play.webp" alt="" width={22} height={22} /> Battle
        </button>
      )}
    </aside>
  );
}

const TAG = { house: " (bot)", demo: " (demo)", probe: " (script)", person: "" };
/** Right rail: what is live on chain right now, and squads. Read from the contracts and the squad registry. */
export function RightRail() {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const list = useClashes(w.activity.length, 20_000);
  const squads = usePoll(() => agon.squads.list(0n, 25), [], 60_000);
  const all = list.data ?? [];
  const live = all.filter((c) => phaseOf(c, now) === "live");
  const rows: { c: Clash; tag: "live" | "open" | "done" }[] = [
    ...live.map((c) => ({ c, tag: "live" as const })),
    ...all.filter((c) => phaseOf(c, now) === "open" || phaseOf(c, now) === "waiting").map((c) => ({ c, tag: "open" as const })),
    ...all.filter((c) => phaseOf(c, now) === "won").map((c) => ({ c, tag: "done" as const })),
  ].slice(0, 7);
  const deployed = (squads.data ?? []).filter((s) => s.vault);
  const glide = useGlide();
  // Scripted accounts keep their label here too.
  const label = (a?: string | null) => `${nameOf(names, a)}${TAG[scriptedKind(a) ?? "person"]}`;
  return (
    <aside className="rail" aria-label="Live on chain">
      <div className="row between">
        <h2 className="t-h2">{live.length || !list.data ? "Live clashes" : "Latest clashes"}</h2>
        {live.length ? (
          <span className="row t-small" style={{ gap: 6 }}>
            <LiveDot /> {live.length} live
          </span>
        ) : (
          <span className="t-small">{list.data ? "" : "…"}</span>
        )}
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        {list.error && !list.data ? (
          <p className="t-small down">{list.error}</p>
        ) : !list.data ? (
          <div className="skel" style={{ height: 120 }} />
        ) : rows.length ? (
          <div className="stack" style={{ gap: 2 }}>
            {rows.map(({ c, tag }, i) => {
              const who = tag === "done" && c.winner ? c.winner : c.creator;
              return (
                <MLink key={String(c.id)} layout={glide} to={`/clash/${c.id}`} className="row" style={{ padding: "6px 0", minHeight: 44 }}>
                  <Avatar address={who} size={30} />
                  <span className="grow">
                    <span className="t-small lines-1" style={{ display: "block", color: "var(--ink)", fontWeight: 600 }}>
                      {tag === "done" ? `${label(c.winner)} beat ${label(c.winner === c.creator ? c.joiner : c.creator)}` : `${label(c.creator)} · ${c.a.market.symbol} ${c.a.up ? "▲" : "▼"}`}
                    </span>
                    <span className="t-small lines-1" style={{ display: "block", fontSize: 13.5 }}>
                      Clash #{String(c.id)} · {stroopsToXlm(c.stake * 2n, 0)} XLM pot
                    </span>
                  </span>
                  {tag === "live" ? (
                    <span className="row t-small" style={{ gap: 5 }}>
                      <LiveDot /> live
                    </span>
                  ) : tag === "open" ? (
                    <span className="t-small brand-soft">{phaseOf(c, now) === "open" ? "join" : "soon"}</span>
                  ) : (
                    <span className="t-small up" style={{ fontWeight: 600 }}>
                      +{stroopsToXlm(c.stake, 0)}
                    </span>
                  )}
                </MLink>
              );
            })}
          </div>
        ) : (
          <div className="stack" style={{ alignItems: "center", textAlign: "center" }}>
            <img src={ART.radar} alt="" width={64} height={64} />
            <p className="t-small">No clashes on the contract yet. Open the first one.</p>
          </div>
        )}
        <Link to="/play/clash" className="btn ghost sm block" style={{ marginTop: 10 }}>
          Clash for 2 XLM
        </Link>
      </div>
      <div className="row between" style={{ marginTop: 18 }}>
        <h2 className="t-h2">Squads</h2>
        <Link to="/play/squads" className="t-small" style={{ minHeight: 36, display: "inline-flex", alignItems: "center" }}>
          All squads
        </Link>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <div className="row" style={{ gap: 10 }}>
          <img src={ART.squads} alt="" width={44} height={44} style={{ objectFit: "contain" }} />
          <div className="grow">
            <div className="t-label">{squads.data ? `${deployed.length} squad vault${deployed.length === 1 ? "" : "s"} on chain` : squads.error ? "Can't read the squads contract" : "…"}</div>
            <div className="t-small" style={{ fontSize: 14 }}>
              {squads.error ? squads.error : "Three keys, two to move it. They fight as one corner."}
            </div>
          </div>
        </div>
        <Link to="/play/squads" className="btn ghost sm block" style={{ marginTop: 10 }}>
          Your squad
        </Link>
      </div>
    </aside>
  );
}
