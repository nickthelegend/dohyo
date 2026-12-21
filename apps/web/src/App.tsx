import { BrowserRouter, Link, Route, Routes, useLocation, useOutlet } from "react-router-dom";
import { useEffect } from "react";
import { WalletProvider, useWallet } from "./lib/wallet";
import { NamesProvider, ErrorBox } from "./components/common";
import { RightRail, Sidebar, TabBar } from "./components/shell";
import { ART } from "./components/ui";
import Landing from "./pages/Landing";
import Home from "./pages/Home";
import Play from "./pages/Play";
import ClashPage from "./pages/ClashPage";
import RoomPage from "./pages/RoomPage";
import RoyalePage from "./pages/RoyalePage";
import SquadPage from "./pages/SquadPage";
import Me, { PlayerPage } from "./pages/Me";
import Leaderboard from "./pages/Leaderboard";
import { AnimatePresence, m, MotionRoot, RouteFade, SPRING } from "./components/motion";
import { useReducedMotion } from "motion/react";

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function GlobalError() {
  const w = useWallet();
  const still = useReducedMotion();
  return (
    <AnimatePresence>
      {w.error && (
        <m.div
          key="toast"
          className="toast"
          // .toast centres itself with translateX(-50%); motion owns the transform now, so it keeps that x.
          initial={{ opacity: 0, x: "-50%", y: still ? 0 : 16 }}
          animate={{ opacity: 1, x: "-50%", y: 0, transition: SPRING }}
          exit={{ opacity: 0, x: "-50%", y: still ? 0 : 16, transition: { duration: 0.16 } }}
        >
          <ErrorBox error={w.error} onRetry={w.clearError} />
        </m.div>
      )}
    </AnimatePresence>
  );
}

function NotFound() {
  return (
    <div className="lost">
      <img src={ART.tunnel} alt="Glaux holding a lantern in a dark tunnel under the arena" width={1536} height={1024} />
      <div>
        <h1>Wrong tunnel</h1>
        <p>There is no page at this address. The arena is back the way you came.</p>
        <div className="row wrap">
          <Link className="btn lg" to="/home">
            Back to the arena
          </Link>
          <Link className="btn lg ghost" to="/play">
            Pick a game
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Screens with their own side column take the rail's space; the feed screens keep it. */
const isWide = (path: string) => !/^\/(home|play|play\/rooms|rooms\/\d+)\/?$/.test(path);

/** Clashy's tabs layout: sidebar + column + rail on desktop, column + tab bar on phones. */
function Shell() {
  const { pathname } = useLocation();
  // The exiting page keeps the outlet it was rendered with while it fades out.
  const outlet = useOutlet();
  return (
    <div className={`shell ${isWide(pathname) ? "wide" : ""}`}>
      <Sidebar />
      <main className="main">
        <RouteFade id={pathname.split("/")[1]}>{outlet}</RouteFade>
      </main>
      <RightRail />
      <TabBar />
    </div>
  );
}

export default function App() {
  return (
    <MotionRoot>
    <BrowserRouter>
      <WalletProvider>
        <NamesProvider>
          <ScrollTop />
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route element={<Shell />}>
              <Route path="/home" element={<Home />} />
              <Route path="/play" element={<Play />} />
              <Route path="/play/:tab" element={<Play />} />
              <Route path="/clash/:id" element={<ClashPage />} />
              <Route path="/rooms/:id" element={<RoomPage />} />
              <Route path="/royale/:id" element={<RoyalePage />} />
              <Route path="/squads/:id" element={<SquadPage />} />
              <Route path="/me" element={<Me />} />
              <Route path="/u/:address" element={<PlayerPage />} />
              <Route path="/leaderboard" element={<Leaderboard />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
          <GlobalError />
        </NamesProvider>
      </WalletProvider>
    </BrowserRouter>
    </MotionRoot>
  );
}
