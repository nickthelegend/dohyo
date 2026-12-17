import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useEffect, type ReactNode } from "react";
import { WalletProvider, useWallet } from "./lib/wallet";
import { NamesProvider, ErrorBox } from "./components/common";
import { short } from "./lib/hooks";
import { stroopsToXlm } from "@agon/sdk";
import Landing from "./pages/Landing";
import Play from "./pages/Play";
import ClashPage from "./pages/ClashPage";
import RoomPage from "./pages/RoomPage";
import RoyalePage from "./pages/RoyalePage";
import SquadPage from "./pages/SquadPage";
import Me from "./pages/Me";

const icons: Record<string, ReactNode> = {
  clash: <path d="M4 20 20 4M14 4h6v6M10 20H4v-6" />,
  rooms: <path d="M4 18 9 12l4 4 7-9M14 7h6v6" />,
  royale: <path d="M4 8l4 4 4-7 4 7 4-4-2 11H6Z" />,
  squads: <path d="M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 20c0-3 3-5 6-5s6 2 6 5m0-5c3 0 8 1 8 5" />,
  me: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9c0-4 4-6 8-6s8 2 8 6" />,
};
const Icon = ({ k }: { k: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {icons[k]}
  </svg>
);

function TopBar() {
  const w = useWallet();
  return (
    <header className="topbar">
      <div className="wrap">
        <Link to="/" className="brand" aria-label="Agon home">
          <img src="/art/mark-512.png" alt="" />
          AGON
        </Link>
        <nav className="nav" aria-label="Modes">
          <NavLink to="/play/clash">Clash</NavLink>
          <NavLink to="/play/rooms">Rooms</NavLink>
          <NavLink to="/play/royale">Royale</NavLink>
          <NavLink to="/play/squads">Squads</NavLink>
        </nav>
        <div className="acct">
          {w.address ? (
            <NavLink to="/me" className="pill" aria-label="Your account">
              <span className="dot" />
              <span className="hide-sm" style={{ fontWeight: 600 }}>{w.name || short(w.address)}</span>
              <span className="mono">{w.balance === null ? "…" : stroopsToXlm(w.balance, 1)} XLM</span>
            </NavLink>
          ) : (
            <NavLink to="/me" className="btn sm primary">
              {w.restoring ? "…" : "Sign in"}
            </NavLink>
          )}
        </div>
      </div>
    </header>
  );
}

function BottomNav() {
  return (
    <nav className="bottomnav" aria-label="Modes">
      {(["clash", "rooms", "royale", "squads"] as const).map((k) => (
        <NavLink key={k} to={`/play/${k}`}>
          <Icon k={k} />
          {k}
        </NavLink>
      ))}
      <NavLink to="/me">
        <Icon k="me" />
        Me
      </NavLink>
    </nav>
  );
}

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function GlobalError() {
  const w = useWallet();
  if (!w.error) return null;
  return (
    <div className="toast">
      <ErrorBox error={w.error} onRetry={w.clearError} />
    </div>
  );
}

function NotFound() {
  return (
    <div className="wrap state" style={{ minHeight: "50vh" }}>
      <img src="/art/mascot-ko.png" alt="" />
      <h3>Knocked out: no such page</h3>
      <Link className="btn" to="/play/clash">
        Back to the lobby
      </Link>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <WalletProvider>
        <NamesProvider>
          <ScrollTop />
          <TopBar />
          <main>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/play" element={<Play />} />
              <Route path="/play/:tab" element={<Play />} />
              <Route path="/clash/:id" element={<ClashPage />} />
              <Route path="/rooms/:id" element={<RoomPage />} />
              <Route path="/royale/:id" element={<RoyalePage />} />
              <Route path="/squads/:id" element={<SquadPage />} />
              <Route path="/me" element={<Me />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </main>
          <BottomNav />
          <GlobalError />
        </NamesProvider>
      </WalletProvider>
    </BrowserRouter>
  );
}
