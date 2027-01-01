/**
 * The app shell: the same five places everywhere. A flat black tab bar with the raised Play square on a phone,
 * one narrow menu on a desk. Both are pictures only; on a desk the name comes beside the pointer. Every screen draws its
 * own scene up to the edges and lays one `Bar` over it.
 */
import { ART } from "../art";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { PRODUCT, stroopsToXlm } from "@dohyo/sdk";
import { useStore } from "../lib/social";
import { useWallet } from "../lib/wallet";
import { Name } from "./name";
import { BackBtn } from "./ui";
import { useJoin } from "./join";
import { ListSwitch } from "./frame";
import { clashEnd, phaseOf, useClashes } from "../lib/arena";
import { clock, useNow } from "../lib/hooks";
import { Dot, Pill } from "./motion";
import { GoalStar } from "../bout/GoalStar";

const TABS = [
  { to: "/home", label: "Home", icon: "tabHome" },
  { to: "/play/squads", label: "Squads", icon: "tabSquads" },
  { to: "/play", label: "Play", icon: "tabPlay" },
  { to: "/chats", label: "Chats", icon: "tabChats" },
  { to: "/me", label: "You", icon: "tabYou" },
] as const;

/** One set of five, drawn by one hand. They keep their own colours: what is chosen shows around them. */
const Icon = ({ of }: { of: (typeof TABS)[number]["icon"] | "tabPlayWhite" }) => <img className="ico" src={ART[of]} alt="" width={160} height={160} draggable={false} />;

/** What waits for you behind a tab: letters, requests and notifications under Chats, mentions under Squads. */
function useWaiting(): Partial<Record<string, number>> {
  const { me } = useStore();
  if (!me) return {};
  return {
    "/chats": me.unreadNotices + me.dms.reduce((n, d) => n + (d.muted || d.state === "request" ? 0 : d.unread), 0),
    "/play/squads": me.squads.reduce((n, s) => n + s.mentions, 0),
  };
}
/** A tab is a picture without its name, so the name and what waits are said here. */
const said = (label: string, n?: number) => (n ? `${label}, ${n} new` : label);
const Badge = ({ n }: { n?: number }) => (n ? <span className="badge num">{n > 99 ? "99+" : n}</span> : null);

/** Which tab a path belongs to (Play owns the arena and every game screen). */
export function tabOf(path: string) {
  if (/^\/(home|calls)/.test(path)) return "/home";
  if (/^\/(chats|notices|search|u)(\/|$)/.test(path)) return "/chats";
  if (path.startsWith("/play/squads") || path.startsWith("/squads")) return "/play/squads";
  if (path.startsWith("/me") || path.startsWith("/settings") || path.startsWith("/help")) return "/me";
  if (path.startsWith("/play") || path.startsWith("/clash") || path.startsWith("/live") || path.startsWith("/quick") || path.startsWith("/royale") || path.startsWith("/rooms") || path.startsWith("/practice") || path.startsWith("/party") || path.startsWith("/leaderboard")) return "/play";
  return "";
}

export function TabBar() {
  const { pathname } = useLocation();
  const on = tabOf(pathname);
  const waiting = useWaiting();
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map((t) =>
        t.to === "/play" ? (
          <Link key={t.to} to={t.to} data-tour={`tab-${t.to}`} className="tab-play" aria-label="Play a game" aria-current={on === t.to ? "page" : undefined}>
            <Icon of="tabPlayWhite" />
          </Link>
        ) : (
          <Link key={t.to} to={t.to} data-tour={`tab-${t.to}`} className={`tab ${on === t.to ? "on" : ""}`} aria-label={said(t.label, waiting[t.to])} aria-current={on === t.to ? "page" : undefined}>
            {on === t.to && <Dot id="tab-dot" />}
            <Icon of={t.icon} />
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
  if (w.remembered) return <span className="pill num" aria-label="Reconnecting your account">{w.remembered.slice(0, 4)}…{w.remembered.slice(-4)}</span>;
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

/** The one row over every scene and every talk: where you are, the network, your balance. `lead` stands for the title. */
export function Bar({ back, title, lead, children }: { back?: string; title?: ReactNode; lead?: ReactNode; children?: ReactNode }) {
  return (
    <header className={`bar ${lead ? "chan-head" : ""}`}>
      <ListSwitch />
      {back ? (
        <BackBtn to={back} />
      ) : (
        <span className="bar-logo">
          <Wordmark height={26} />
        </span>
      )}
      {lead}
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
  const on = tabOf(pathname);
  const waiting = useWaiting();
  return (
    <aside className="sidebar" aria-label="Sidebar">
      <Wordmark height={14} />
      <nav className="side-nav" aria-label="Main">
        {TABS.map((t) => (
          <Link key={t.to} to={t.to} data-tour={`tab-${t.to}`} className={`nav-item ${on === t.to ? "on" : ""}`} aria-label={said(t.label, waiting[t.to])} data-tip={t.label} aria-current={on === t.to ? "page" : undefined}>
            {on === t.to && <Pill id="side-pill" tab={t.to} />}
            <Icon of={t.icon} />
            <Badge n={waiting[t.to]} />
            {t.to === "/me" && <GoalStar />}
          </Link>
        ))}
      </nav>
    </aside>
  );
}
