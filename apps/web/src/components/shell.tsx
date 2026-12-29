/**
 * The app shell: the same five places everywhere. A flat black tab bar with the raised Play square on a phone,
 * a plain sidebar on a desk. Every screen draws its own scene up to the edges and lays one `Bar` over it.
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
import { clashEnd, phaseOf, useClashes } from "../lib/arena";
import { clock, useMedia, useNow } from "../lib/hooks";
import { Dot, Pill } from "./motion";
import { GoalStar } from "../bout/GoalStar";

const TABS = [
  { to: "/home", label: "Home", d: "M4 11.2 12 4.6l8 6.6M6.2 9.6v9.6h11.6V9.6M10 19.2v-5h4v5" },
  { to: "/play/squads", label: "Squads", d: "M9.2 11.4a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6ZM3.4 19.2c0-3.2 2.5-5.2 5.8-5.2s5.8 2 5.8 5.2M15.6 5a3.3 3.3 0 0 1 0 6.2M17.4 14.3c2 .7 3.2 2.4 3.2 4.9" },
  { to: "/play", label: "Play", d: "M8 7.4h8a5 5 0 0 1 0 10c-1.4 0-2-1.6-3.2-1.6h-1.6C10 15.8 9.4 17.4 8 17.4a5 5 0 0 1 0-10ZM8.2 10.7v3.2M6.6 12.3h3.2M15.6 10.9h.01M17 13.3h.01" },
  { to: "/chats", label: "Chats", d: "M6.5 4.8h11A2.5 2.5 0 0 1 20 7.3v6.4a2.5 2.5 0 0 1-2.5 2.5h-5.3L7.8 19.8v-3.6H6.5A2.5 2.5 0 0 1 4 13.7V7.3a2.5 2.5 0 0 1 2.5-2.5Z" },
  { to: "/me", label: "You", d: "M12 11.8a3.7 3.7 0 1 0 0-7.4 3.7 3.7 0 0 0 0 7.4ZM4.8 19.6c.5-3.5 3.4-5.4 7.2-5.4s6.7 1.9 7.2 5.4" },
] as const;

/** One set of five, drawn with one line. It takes the colour of its row. */
const Icon = ({ d }: { d: string }) => (
  <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

/** Sumo's name for a thing with the plain word beside it, wherever somebody meets it first: the menu, a page's title. */
export const Sumo = ({ name, plain }: { name: string; plain: string }) => (
  <>
    {name} <small className="plain">{plain}</small>
  </>
);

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
  if (/^\/(home|calls)/.test(path)) return "/home";
  if (/^\/(chats|notices|search)/.test(path)) return "/chats";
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
        t.to === "/play" ? (
          <Link key={t.to} to={t.to} data-tour={`tab-${t.to}`} className="tab-play" aria-label="Play a game" aria-current={on === t.to ? "page" : undefined}>
            <Icon d={t.d} />
          </Link>
        ) : (
          <Link key={t.to} to={t.to} data-tour={`tab-${t.to}`} className={`tab ${on === t.to ? "on" : ""}`} aria-label={waiting[t.to] ? `${t.label}, ${waiting[t.to]} new` : t.label} aria-current={on === t.to ? "page" : undefined}>
            {on === t.to && <Dot id="tab-dot" />}
            <Icon d={t.d} />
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
  const on = tabOf(pathname);
  const waiting = useWaiting();
  // Squads and chats bring their own columns, and a small laptop has no room: the names go under the icons there.
  const small = useMedia("(max-width: 1179px)");
  const rail = small || /^\/((play\/)?squads|chats)/.test(pathname);
  return (
    <aside className={`sidebar ${rail ? "rail" : ""}`} aria-label="Sidebar">
      <Wordmark height={rail ? 14 : 28} />
      <nav className="side-nav" aria-label="Main">
        {TABS.map((t) => (
          <Link key={t.to} to={t.to} data-tour={`tab-${t.to}`} className={`nav-item ${on === t.to ? "on" : ""}`} aria-current={on === t.to ? "page" : undefined}>
            {on === t.to && <Pill id="side-pill" tab={t.to} />}
            <Icon d={t.d} />
            <span className="nav-label">{t.label}</span>
            <Badge n={waiting[t.to]} />
            {t.to === "/me" && <GoalStar />}
          </Link>
        ))}
      </nav>
    </aside>
  );
}
