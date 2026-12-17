import { Link } from "react-router-dom";
import { Agon, DEPLOYMENT, RESOLUTION, TESTNET, priceToNumber, contractUrl } from "@agon/sdk";
import { usePoll, useNow, clock, utc, short } from "../lib/hooks";

const agon = new Agon();
const TICKER = ["BTC", "ETH", "XLM", "SOL", "XAU", "EUR"] as const;

function Ticker() {
  const prices = usePoll(
    () =>
      Promise.all(
        TICKER.map(async (s) => {
          const feed = s === "XAU" || s === "EUR" ? 1 : 0;
          const h = await agon.oracle.history({ feed, symbol: s }, 2);
          return { s, now: h[0], prev: h[1] };
        }),
      ),
    [],
    60_000,
  );
  return (
    <div className="row wrap-row" style={{ gap: 0, borderTop: "1px solid var(--line)", borderBottom: "1px solid var(--line)" }}>
      {TICKER.map((s) => {
        const p = prices.data?.find((x) => x.s === s);
        const chg = p?.now && p?.prev ? ((Number(p.now.price) - Number(p.prev.price)) / Number(p.prev.price)) * 100 : null;
        return (
          <div key={s} className="grow" style={{ padding: "14px 16px", minWidth: 150, borderRight: "1px solid var(--line)" }}>
            <div className="label">{s}/USD</div>
            <div className="mono" style={{ fontSize: 16 }}>
              {p?.now ? `$${priceToNumber(p.now.price).toPrecision(6)}` : prices.error ? "unavailable" : "…"}
            </div>
            <div className={`mono ${chg === null ? "dim" : chg >= 0 ? "up" : "down"}`} style={{ fontSize: 12 }}>
              {chg === null ? "5-min change" : `${chg >= 0 ? "+" : ""}${chg.toFixed(3)}% / 5 min`}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Landing() {
  const now = useNow();
  const next = Math.ceil((now + 1) / RESOLUTION) * RESOLUTION;
  return (
    <>
      <section className="hero">
        <div className="hero-art" style={{ backgroundImage: "url(/art/hero.webp)" }} role="img" aria-label="Agon's armoured fighter under arena lights" />
        <div className="wrap">
          <div className="row wrap-row" style={{ marginBottom: 18 }}>
            <span className="tag live">
              <span className="dot" /> Stellar testnet
            </span>
            <span className="tag">next oracle bell {utc(next)} · {clock(next - now)}</span>
          </div>
          <h1>Price fights. Settled by the oracle.</h1>
          <p>Back an asset, call its direction and fight another player for five minutes. The contract reads Reflector's prices at the round boundaries itself, so nobody can time the result. Winner takes both stakes in one transaction.</p>
          <div className="row wrap-row">
            <Link to="/play/clash" className="btn primary lg">
              Enter the arena
            </Link>
            <Link to="/play/rooms" className="btn lg ghost">
              Watch a room
            </Link>
          </div>
        </div>
      </section>
      <Ticker />

      <section className="section">
        <div className="wrap">
          <div className="label">Four ways to fight</div>
          <h2>Pick your format</h2>
          <div className="grid cols-2" style={{ marginTop: 24, gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}>
            {[
              ["clash", "/art/clash.png", "Clash", "1v1 escrow. Equal stakes, two corners, one Reflector start and end price each. Tie or missing price refunds both."],
              ["rooms", "/art/room.png", "Rooms", "Parimutuel up/down rounds every 5, 15 or 60 minutes. Session keys let you play every round without a passkey prompt."],
              ["royale", "/art/royale.png", "Royale", "Up to 16 fighters, a different asset each, dealt by drand. The worst performer is knocked out every boundary."],
              ["squads", "/art/squad.png", "Squads", "Three players share a 2-of-3 passkey vault and fight as one corner. Two members sign before anything moves."],
            ].map(([k, img, t, d]) => (
              <Link key={k} to={`/play/${k}`} className="card mode" style={{ textDecoration: "none" }}>
                <img src={img} alt="" loading="lazy" />
                <div className="card-body">
                  <h3>{t}</h3>
                  <p className="muted" style={{ margin: 0, fontSize: 14 }}>
                    {d}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap split" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)" }}>
          <div>
            <div className="label">Why nobody can time it</div>
            <h2>The bell is on chain</h2>
            <ol className="stack" style={{ paddingLeft: 18, gap: 14, marginTop: 20 }}>
              <li>
                <b>Rounds start and end on 5-minute boundaries.</b> <span className="muted">Joining closes at the start boundary, before any price for it exists.</span>
              </li>
              <li>
                <b>The contract reads the price itself.</b> <span className="muted">At settlement it calls Reflector's <span className="mono">price(asset, timestamp)</span> for the exact start and end boundaries. No one submits a price.</span>
              </li>
              <li>
                <b>Missing data refunds.</b> <span className="muted">If Reflector skipped a boundary, both sides get their stake back instead of a guess.</span>
              </li>
              <li>
                <b>Passkeys, no extension.</b> <span className="muted">Every player is an OpenZeppelin smart account unlocked by a passkey; Agon's relay pays the fees and only sponsors Agon's own contracts.</span>
              </li>
            </ol>
          </div>
          <div className="card">
            <div className="card-head">
              <span className="label">Live on testnet</span>
              <span className="tag live">verified</span>
            </div>
            <div className="scroll-x">
              <table className="table">
                <tbody>
                  {[
                    ["Clash", DEPLOYMENT.clash],
                    ["Rooms", DEPLOYMENT.rooms],
                    ["Royale", DEPLOYMENT.royale],
                    ["Reflector CEX/DEX", TESTNET.feeds.crypto],
                    ["Reflector FX + gold", TESTNET.feeds.fx],
                    ["drand beacon (Lathra)", TESTNET.beacon],
                    ["OZ WebAuthn verifier", TESTNET.oz.webauthnVerifier],
                  ].map(([n, id]) => (
                    <tr key={n}>
                      <td>{n}</td>
                      <td className="num">
                        <a href={contractUrl(id!)} target="_blank" rel="noreferrer">
                          {short(id!, 6)} ↗
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <footer className="footer">
        <div className="wrap row between wrap-row">
          <span>Agon · Stellar Hacks: Full Orbit · testnet only, no real money · MIT</span>
          <span>Prices: Reflector. Randomness: drand quicknet via Lathra's beacon. Accounts: OpenZeppelin smart accounts.</span>
        </div>
      </footer>
    </>
  );
}
