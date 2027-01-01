import { OFFLINE, useOffline } from "./lib/connection";
import { pic } from "./art";
import { hasLive, hasQuick } from "@dohyo/sdk";
import { BrowserRouter, Link, Navigate, Route, Routes, useParams, useLocation, useOutlet } from "react-router-dom";
import { Component, Fragment, useEffect, type ReactNode } from "react";
import { validNumber, type NumberedPage } from "./lib/routes";
import { WalletProvider, useWallet } from "./lib/wallet";
import { NamesProvider } from "./components/common";
import { Bar, Sidebar, TabBar, tabOf } from "./components/shell";
import { DESK, ListColumn, closeOver, useMember } from "./components/frame";
import { ChatsList, HomeList, PlayList, SquadsList, YouList } from "./components/lists";
import { Rail } from "./components/rail";
import { useMedia } from "./lib/hooks";
import { Tips } from "./components/tip";
import { JoinProvider } from "./components/join";
import { ErrorLine, FeeLine, MoreLine } from "./components/ui";
import Landing from "./pages/Landing";
import Home from "./pages/Home";
import Play from "./pages/Play";
import ClashPage from "./pages/ClashPage";
import LivePage from "./pages/LivePage";
import OldBout from "./pages/OldBout";
import RoomPage from "./pages/RoomPage";
import RoyalePage from "./pages/RoyalePage";
import SquadServer, { SquadsHome } from "./pages/SquadServer";
import { MOVED } from "./lib/moved";
import { SocialProvider } from "./lib/social";
import Calls, { CallPage } from "./pages/Calls";
import Me, { PlayerPage } from "./pages/Me";
import Leaderboard from "./pages/Leaderboard";
import PartyPage from "./pages/PartyPage";
import Practice from "./pages/Practice";
import Chats from "./pages/Chats";
import Notices from "./pages/Notices";
import Search from "./pages/Search";
import { News } from "./components/News";
import Settings from "./pages/Settings";
import Help from "./pages/Help";
import { Tour } from "./components/Tour";
import { AnimatePresence, m, MotionRoot, RouteFade, SPRING } from "./components/motion";
import { useReducedMotion } from "motion/react";

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** The one line that floats over a page: what a call costs while it is signed, or what went wrong. */
function Notice() {
  const w = useWallet();
  const still = useReducedMotion();
  const offline = useOffline();
  // It comes in from the edge it stands at: the top one on a phone, where it covers no price and no button.
  const from = still ? 0 : matchMedia("(min-width: 900px)").matches ? 16 : -16;
  return (
    <AnimatePresence>
      {(offline || w.retrying || w.error || w.fee || w.more) && (
        <m.div
          key="toast"
          className="toast"
          // .toast centres itself with translateX(-50%); motion owns the transform now, so it keeps that x.
          initial={{ opacity: 0, x: "-50%", y: from }}
          animate={{ opacity: 1, x: "-50%", y: 0, transition: SPRING }}
          exit={{ opacity: 0, x: "-50%", y: from, transition: { duration: 0.16 } }}
        >
          {offline || w.retrying ? <div className="err" role="status">{offline ? OFFLINE : "Stellar isn’t answering. Retrying…"}</div> : w.error ? <ErrorLine msg={w.error} onRetry={w.clearError} retry="Dismiss" /> : w.more ? <MoreLine /> : w.fee && <FeeLine xlm={w.fee} />}
        </m.div>
      )}
    </AnimatePresence>
  );
}

function Numbered({ page, children }: { page: NumberedPage; children: ReactNode }) {
  const { id, n } = useParams();
  return validNumber(page, id ?? n ?? "") ? <Fragment key={id ?? n}>{children}</Fragment> : <NotFound />;
}

class Recovery extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? (
      <div className="screen nowhere">
        <div>
          <h1>Something went wrong.</h1>
          <a className="btn lg" href="/home">Back to the ring</a>
        </div>
      </div>
    ) : this.props.children;
  }
}

function NotFound() {
  return (
    <div className="screen nowhere">
      <img {...pic("tunnel")} />
      <Bar />
      <div>
        <h1>Wrong tunnel</h1>
        <Link className="btn lg" to="/home">
          Back to the ring
        </Link>
      </div>
    </div>
  );
}

/** What stands beside the page on a desk: your squads, once you have an account, and the list of where you are. */
function Columns() {
  const { pathname } = useLocation();
  const w = useWallet();
  const at = tabOf(pathname);
  const squad = /^\/squads\/(\d+)/.exec(pathname)?.[1];
  const member = useMember(!!(w.address || w.remembered), w.restoring);
  useEffect(() => closeOver(), [pathname]);
  return (
    <>
      {member && <Rail on={squad ?? (pathname === "/play/squads" ? "all" : undefined)} />}
      {at === "/play" ? (
        <ListColumn label="Play"><PlayList /></ListColumn>
      ) : at === "/play/squads" ? (
        <ListColumn label="Squads" paged><SquadsList /></ListColumn>
      ) : at === "/chats" ? (
        <ListColumn label="Chats"><ChatsList desk /></ListColumn>
      ) : at === "/me" ? (
        <ListColumn label="You"><YouList /></ListColumn>
      ) : (
        <ListColumn label="Home"><HomeList /></ListColumn>
      )}
    </>
  );
}

/** The tabs' layout: the menu, your squads, a list and the page on a desk; the page and the tab bar on a phone. */
function Shell() {
  const { pathname } = useLocation();
  const desk = useMedia(DESK);
  // The exiting page keeps the outlet it was rendered with while it fades out.
  const outlet = useOutlet();
  // A channel on a phone fills the screen, keyboard and all.
  const chat = /^\/(squads\/[^/]+\/(?!vault$)[^/]+|chats\/[^/]+)$/.test(pathname);
  return (
    <div className={`shell ${chat ? "chatting" : ""}`}>
      <Sidebar />
      {desk && <Columns />}
      <main className="main">
        <RouteFade id={pathname.split("/")[1]}>{outlet}</RouteFade>
      </main>
      <TabBar />
      <Tips />
    </div>
  );
}

export default function App() {
  return (
    <Recovery>
    <MotionRoot>
    <BrowserRouter>
      <WalletProvider>
        <NamesProvider>
          <SocialProvider>
          <JoinProvider>
          <ScrollTop />
          <Routes>
            <Route path="/" element={<Landing />} />
            {Object.entries(MOVED).map(([from, to]) => (
              <Route key={from} path={from} element={<Navigate to={to} replace />} />
            ))}
            <Route element={<Shell />}>
              <Route path="/home" element={<Home />} />
              <Route path="/play" element={<Play />} />
              <Route path="/play/squads" element={<SquadsHome />} />
              <Route path="/play/:tab" element={<Play />} />
              <Route path="/clash/:id" element={<Numbered page="clash"><ClashPage /></Numbered>} />
              <Route path="/live" element={<Navigate to="/play/live" replace />} />
              {hasLive() && <Route path="/live/:opener/:n" element={<Numbered page="live"><LivePage /></Numbered>} />}
              {hasQuick() && <Route path="/quick/:opener/:n" element={<Numbered page="quick"><OldBout /></Numbered>} />}
              <Route path="/rooms/:id" element={<Numbered page="rooms"><RoomPage /></Numbered>} />
              <Route path="/royale/:id" element={<Numbered page="royale"><RoyalePage /></Numbered>} />
              <Route path="/squads/:id" element={<Numbered page="squads"><SquadServer /></Numbered>} />
              <Route path="/squads/:id/:slug" element={<Numbered page="squads"><SquadServer /></Numbered>} />
              <Route path="/calls" element={<Calls />} />
              <Route path="/practice" element={<Practice />} />
              <Route path="/practice/:game" element={<Practice />} />
              <Route path="/calls/:id" element={<Numbered page="calls"><CallPage /></Numbered>} />
              <Route path="/party/:id" element={<Numbered page="party"><PartyPage /></Numbered>} />
              <Route path="/chats" element={<Chats />} />
              <Route path="/chats/:address" element={<Chats />} />
              <Route path="/notices" element={<Notices />} />
              <Route path="/search" element={<Search />} />
              <Route path="/me" element={<Me />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/help" element={<Help />} />
              <Route path="/u/:address" element={<PlayerPage />} />
              <Route path="/leaderboard" element={<Leaderboard />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
          <Notice />
          <News />
          <Tour />
          </JoinProvider>
          </SocialProvider>
        </NamesProvider>
      </WalletProvider>
    </BrowserRouter>
    </MotionRoot>
    </Recovery>
  );
}
