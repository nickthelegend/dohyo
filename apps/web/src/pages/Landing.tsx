import { Link } from "react-router-dom";
import { Agon, DEPLOYMENT, TESTNET, priceToNumber, contractUrl } from "@agon/sdk";
import { usePoll, short } from "../lib/hooks";
import { BellClock, Icon, Permissions, Plate, StepTiles, TagChip, Ticker, TxMarquee, useReveal, type IconName } from "../components/hud";

const agon = new Agon();
const TICKER = ["BTC", "ETH", "XLM", "SOL", "XAU", "EUR"] as const;

/** Reflector's last two 5-minute prices per market, read from the oracle contract. */
function PriceBoard() {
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
    <div className="priceboard" aria-label="Reflector prices on testnet">
      {TICKER.map((s) => {
        const p = prices.data?.find((x) => x.s === s);
        const chg = p?.now && p?.prev ? ((Number(p.now.price) - Number(p.prev.price)) / Number(p.prev.price)) * 100 : null;
        return (
          <div key={s} className="pb-cell">
            <div className="row between">
              <span className="label">{s}/USD</span>
              <span className={chg === null ? "dim" : chg >= 0 ? "up" : "down"} aria-hidden="true">
                {chg === null ? "·" : chg >= 0 ? "▲" : "▼"}
              </span>
            </div>
            <div className="pb-price mono">{p?.now ? `$${priceToNumber(p.now.price).toPrecision(6)}` : prices.error ? "unavailable" : "…"}</div>
            <div className={`mono ${chg === null ? "dim" : chg >= 0 ? "up" : "down"}`} style={{ fontSize: 12 }}>
              {chg === null ? (prices.error ? "Reflector read failed" : "5-min change") : `${chg >= 0 ? "+" : ""}${chg.toFixed(3)}% / 5 min`}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Totals read from the three contracts. */
function ArenaStats() {
  const s = usePoll(
    async () => {
      const [clashes, rooms, royales] = await Promise.all([agon.clash.count(), agon.rooms.rooms(0, 50), agon.royale.list(0n, 20)]);
      const royaleMax = royales.reduce((m, r) => (Number(r.id) > m ? Number(r.id) : m), 0);
      return { clashes: Number(clashes), rooms: rooms.length, royales: royaleMax };
    },
    [],
    60_000,
  );
  const cells: [string, number | undefined, string, IconName][] = [
    ["Clashes opened", s.data?.clashes, "1v1 escrows on the Clash contract", "swords"],
    ["Rooms", s.data?.rooms, "parimutuel markets on Rooms", "up"],
    ["Royales", s.data?.royales, "drand-dealt brackets on Royale", "crown"],
  ];
  return (
    <div className="arena-stats">
      {cells.map(([k, v, sub, icon]) => (
        <div key={k} className="as-cell">
          <div className="row" style={{ gap: 8 }}>
            <Icon name={icon} size={18} />
            <span className="label">{k}</span>
          </div>
          <div className="as-num">{v === undefined ? (s.error ? "—" : "…") : <Ticker value={v} />}</div>
          <div className="dim" style={{ fontSize: 13 }}>{s.error && v === undefined ? "couldn't read the contract" : sub}</div>
        </div>
      ))}
    </div>
  );
}

const MODES: { k: string; art: string; t: string; icon: IconName; d: string; meta: string }[] = [
  { k: "clash", art: "/art/clash.png", t: "Clash", icon: "swords", d: "1v1 escrow. Equal stakes, two corners, one Reflector start and end price each. A tie or a missing price refunds both.", meta: "2 fighters · 5–60 min" },
  { k: "rooms", art: "/art/room.png", t: "Rooms", icon: "up", d: "Parimutuel Up/Down rounds every 5, 15 or 60 minutes. A session key plays every round without a passkey prompt.", meta: "open pool · leaderboard" },
  { k: "royale", art: "/art/royale.png", t: "Royale", icon: "crown", d: "Up to 16 fighters with an asset each, dealt by drand. The worst performer is knocked out at every boundary.", meta: "2–16 fighters · drand" },
  { k: "squads", art: "/art/squad.png", t: "Squads", icon: "team", d: "Three players share a 2-of-3 passkey vault and fight as one corner. Two members sign before anything moves.", meta: "3 members · 2-of-3" },
];

const FAQ: [string, string][] = [
  ["Is this real money?", "No. Agon runs on Stellar testnet only. Stakes are testnet XLM from Friendbot, and every action is still a real Soroban transaction you can open on stellar.expert."],
  ["Who decides who won?", "The contract does. At settlement it calls Reflector's price(asset, timestamp) for the exact start and end boundaries. Nobody submits a price, and anyone can call settle."],
  ["What if the oracle misses a boundary?", "Then there is no fair result, so both corners are refunded. The fight shows as void on the fight card."],
  ["How does Royale stay fair?", "Fighters are dealt their assets from a drand quicknet round published after entries close, checked on chain through Lathra's BLS beacon contract."],
  ["What can a session key do?", "Only place Rooms bets from your account, until the expiry you chose. It cannot withdraw, transfer, or touch Clash, Royale or squad vaults. Your smart account enforces that rule, not Agon."],
  ["Who pays the fees?", "Agon's relay pays testnet fees for four things only: calls to the Clash, Rooms and Royale contracts, XLM transfers, OpenZeppelin account deploys, and your account's own admin calls such as adding a session key. Your passkey still signs every authorisation."],
];

export default function Landing() {
  useReveal();
  return (
    <>
      <section className="hero">
        <div className="hero-art" style={{ backgroundImage: "url(/art/hero.webp)" }} role="img" aria-label="Agon's armoured fighter under arena lights" />
        <div className="wrap">
          <div className="row wrap-row" style={{ marginBottom: 20, gap: 10 }}>
            <TagChip k="Network" v={<><span className="dot live" /> Stellar testnet</>} tone="volt" />
            <TagChip k="Oracle" v="Reflector" />
          </div>
          <h1>
            Price fights.
            <br />
            <span className="volt-text">Settled by the oracle.</span>
          </h1>
          <p>Back an asset, call its direction and fight another player for five minutes. The contract reads Reflector's prices at the round boundaries itself, so nobody can time the result. The winner takes both stakes in one transaction.</p>
          <div className="hero-row">
            <div className="row wrap-row" style={{ gap: 10 }}>
              <Link to="/play/clash" className="btn primary lg brk">
                Enter the arena
              </Link>
              <Link to="/play/rooms" className="btn lg ghost">
                Watch a room
              </Link>
            </div>
            <BellClock />
          </div>
        </div>
      </section>
      <TxMarquee />

      <section className="section">
        <div className="wrap stack" style={{ gap: 16 }}>
          <ArenaStats />
          <PriceBoard />
        </div>
      </section>

      <section className="section hudgrid">
        <div className="wrap">
          <div className="bigword reveal">
            <span className="n">01</span>
            <h2>Pick your format</h2>
          </div>
          <div className="modes">
            {MODES.map((m, i) => (
              <Link key={m.k} to={`/play/${m.k}`} className="mode-card reveal" style={{ ["--i" as string]: i }}>
                <Plate tab={<>0{i + 1} · {m.t}</>} as="div">
                  <img className="mode-art" src={m.art} alt="" loading="lazy" />
                  <div className="card-body">
                    <h3>
                      <Icon name={m.icon} size={20} /> {m.t}
                    </h3>
                    <p className="muted" style={{ margin: "0 0 10px", fontSize: 14 }}>
                      {m.d}
                    </p>
                    <span className="mono dim" style={{ fontSize: 12 }}>
                      {m.meta} →
                    </span>
                  </div>
                </Plate>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="section hudgrid">
        <div className="wrap">
          <div className="bigword reveal">
            <span className="n">02</span>
            <h2>The bell is on chain</h2>
          </div>
          <p className="muted lead reveal">Every clash runs the same four steps. None of them trusts Agon's server.</p>
          <StepTiles
            steps={[
              { art: "/art/ui/step-open.png", title: "Lock stakes", body: "Both corners put equal XLM into the Clash contract's escrow. Joining closes at the start boundary, before its price exists." },
              { art: "/art/ui/step-bell.png", title: "Bell rings", body: "Rounds start and end on 5-minute boundaries, the same ones Reflector prices on." },
              { art: "/art/ui/step-oracle.png", title: "Oracle reads", body: <>The contract calls <span className="mono">price(asset, ts)</span> for both boundaries itself. A missing price refunds both.</> },
              { art: "/art/ui/step-paid.png", title: "Winner paid", body: "The higher signed % move takes both stakes in the settle transaction. Anyone can call settle." },
            ]}
          />
        </div>
      </section>

      <section className="section hudgrid">
        <div className="wrap feature-split">
          <div className="reveal">
            <div className="bigword">
              <span className="n">03</span>
              <h2>Passkeys, not extensions</h2>
            </div>
            <p className="muted lead">Every player is an OpenZeppelin smart account unlocked by a passkey. For Rooms you can add a session key: a context rule on your own account that lets this browser bet for a while without a prompt.</p>
            <Plate tone="volt" className="pad">
              <Permissions
                title="Rooms session key"
                can={["Bet Up or Down in any room", "Run until its expiry ledger", "Be forgotten by this browser at any time"]}
                cant={["Withdraw or transfer XLM", "Touch Clash, Royale or squad vaults", "Outlive its expiry ledger"]}
              />
            </Plate>
          </div>
          <div className="feature-art reveal" style={{ ["--i" as string]: 1 }}>
            <img className="float" src="/art/ui/session-key.png" alt="" loading="lazy" />
          </div>
        </div>
      </section>

      <section className="section hudgrid">
        <div className="wrap feature-split flip">
          <div className="feature-art reveal">
            <img className="float" src="/art/ui/squad-seal.png" alt="" loading="lazy" />
          </div>
          <div className="reveal" style={{ ["--i" as string]: 1 }}>
            <div className="bigword">
              <span className="n">04</span>
              <h2>Squads sign 2 of 3</h2>
            </div>
            <p className="muted lead">A squad is three passkey players and one smart-account vault. Any member proposes a move, any two sign it with their own passkeys, and only then does the relay submit it. No member can empty the vault alone.</p>
            <Link to="/play/squads" className="btn lg brk">
              Form a squad
            </Link>
          </div>
        </div>
      </section>

      <section className="section hudgrid">
        <div className="wrap feature-split top">
          <div>
            <div className="bigword reveal">
              <span className="n">05</span>
              <h2>Questions</h2>
            </div>
            <div className="faq">
              {FAQ.map(([q, a]) => (
                <details key={q}>
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </div>
          <Plate tab="Live on testnet" tone="volt">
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
          </Plate>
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
