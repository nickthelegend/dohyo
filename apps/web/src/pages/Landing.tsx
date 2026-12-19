/**
 * Agon's landing (v2, Dec 19). Its own structure, not Clashy's: a full-bleed stadium hero, a live Reflector
 * price band, the four steps of a clash on running lanes, the contracts read live, the four modes, the proof
 * (contracts and real transactions on stellar.expert) and the questions. Every number, player and transaction on
 * this page is read from Stellar testnet or taken from deployments/proof.json; art is labelled as illustration.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { DEPLOYMENT, TESTNET, contractUrl, priceToNumber, recentEvents, stroopsToXlm, txUrl } from "@agon/sdk";
import { usePoll, useNow, short } from "../lib/hooks";
import { agon, phaseOf, useClashes } from "../lib/arena";
import { useNames, nameOf } from "../components/common";
import { VersusRow, ago } from "../components/clash-bits";
import { Wordmark } from "../components/shell";
import { ART, CoinToken } from "../components/ui";
import { m, reveal } from "../components/motion";
import "../landing.css";

const LINKS: [string, string][] = [
  ["How a clash works", "#how"],
  ["Live", "#live"],
  ["Modes", "#modes"],
  ["Proof", "#proof"],
];

function TopNav() {
  return (
    <header className="lx-top">
      <div className="lx-wrap lx-top-in">
        <Wordmark size={24} />
        <nav className="lx-links" aria-label="Sections">
          {LINKS.map(([l, h]) => (
            <a key={l} href={h}>
              {l}
            </a>
          ))}
        </nav>
        <Link className="lx-btn lx-btn-sm" to="/home">
          Open the app
        </Link>
      </div>
    </header>
  );
}

/* ---------- hero ---------- */

function Hero() {
  return (
    <section className="lx-hero" id="top" aria-labelledby="lx-h1">
      <img className="lx-hero-art" src={ART.stadium} alt="" width={1536} height={1024} fetchPriority="high" />
      <div className="lx-hero-shade" aria-hidden="true" />
      <div className="lx-wrap lx-hero-in">
        <div className="lx-hero-copy">
          <p className="lx-eyebrow">PvP price game · Stellar testnet</p>
          <h1 id="lx-h1" className="lx-h1">
            Call the price.
            <br />
            <span>Beat your rival.</span>
          </h1>
          <p className="lx-lede">
            Pick a coin, say up or down, and put in the same testnet XLM as your opponent. When time runs out, the contract reads Reflector's price itself and pays the better call. No house takes the other side, and nobody referees.
          </p>
          <div className="lx-ctas">
            <Link className="lx-btn lx-btn-lg" to="/home">
              Open the app <span aria-hidden="true">→</span>
            </Link>
            <a className="lx-btn lx-btn-lg lx-ghost" href="#how">
              How a clash works
            </a>
          </div>
          <p className="lx-note">Testnet only, no real money. Sign in with a passkey: no seed phrase, no extension.</p>
        </div>
        <HeroTicket />
      </div>
    </section>
  );
}

/** The newest clash on the Clash contract, as a fight ticket. */
function HeroTicket() {
  const now = useNow();
  const names = useNames();
  const list = useClashes(0, 30_000);
  const c = (list.data ?? []).find((x) => ["live", "open", "waiting"].includes(phaseOf(x, now))) ?? list.data?.[0];
  const ph = c ? phaseOf(c, now) : null;
  const label = ph === "won" ? "settled" : ph === "live" ? "live now" : ph;
  const bOpen = c && c.b_open && !c.joiner;
  return (
    <aside className="lx-ticket" aria-label="Newest clash on the Clash contract">
      <div className="lx-ticket-top">
        <span className="lx-mono">{c ? `CLASH #${c.id}` : "CLASH"}</span>
        {c && <span className={`lx-status ${ph === "live" || ph === "open" ? "on" : ""}`}>{label}</span>}
      </div>
      {list.error && !list.data ? (
        <p className="lx-ticket-empty">Couldn't read Stellar testnet right now: {list.error}</p>
      ) : !c ? (
        <p className="lx-ticket-empty">{list.data ? "No clashes on the contract yet. Open the first one." : "Reading the Clash contract…"}</p>
      ) : (
        <>
          <div className="lx-corners">
            <div className="lx-corner a">
              <span className="lx-corner-k">Corner A</span>
              <span className="lx-corner-pick">
                <CoinToken sym={c.a.market.symbol} size={26} /> {c.a.market.symbol} <b className={c.a.up ? "up" : "down"}>{c.a.up ? "▲" : "▼"}</b>
              </span>
              <span className="lx-corner-who">{nameOf(names, c.creator)}</span>
            </div>
            <span className="lx-vs" aria-hidden="true">
              vs
            </span>
            <div className="lx-corner b">
              <span className="lx-corner-k">Corner B</span>
              {bOpen ? (
                <span className="lx-corner-pick dim">Open seat</span>
              ) : (
                <span className="lx-corner-pick">
                  <CoinToken sym={c.b.market.symbol} size={26} /> {c.b.market.symbol} <b className={c.b.up ? "up" : "down"}>{c.b.up ? "▲" : "▼"}</b>
                </span>
              )}
              <span className="lx-corner-who">{c.joiner ? nameOf(names, c.joiner) : "anyone can join"}</span>
            </div>
          </div>
          <div className="lx-ticket-foot">
            <span>
              <b className="lx-gold">{stroopsToXlm(c.stake * 2n, 0)} XLM</b> pot
            </span>
            <span>{c.rounds * 5} min fight</span>
            <Link to={`/clash/${c.id}`} className="lx-link">
              Watch <span aria-hidden="true">→</span>
            </Link>
          </div>
        </>
      )}
      <span className="lx-src">Read from the Clash contract on testnet</span>
    </aside>
  );
}

/* ---------- price band ---------- */

const BOARD = ["BTC", "ETH", "XLM", "SOL", "XAU", "EUR"] as const;
function usePrices() {
  return usePoll(
    () =>
      Promise.all(
        BOARD.map(async (s) => {
          const feed = s === "XAU" || s === "EUR" ? 1 : 0;
          const h = await agon.oracle.history({ feed, symbol: s }, 2);
          return { s, now: h[0], prev: h[1] };
        }),
      ),
    [],
    60_000,
  );
}

function PriceBand() {
  const prices = usePrices();
  const [still, setStill] = useState(false);
  useEffect(() => setStill(window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  const cells = BOARD.map((sym) => {
    const p = prices.data?.find((x) => x.s === sym);
    const chg = p?.now && p?.prev ? ((Number(p.now.price) - Number(p.prev.price)) / Number(p.prev.price)) * 100 : null;
    return { sym, price: p?.now ? `$${priceToNumber(p.now.price).toPrecision(5)}` : prices.error ? "—" : "…", chg };
  });
  const row = (hidden: boolean) =>
    cells.map((c) => (
      <span key={`${c.sym}${hidden ? "-b" : ""}`} className="lx-tick" aria-hidden={hidden || undefined}>
        <CoinToken sym={c.sym} size={22} />
        <b>{c.sym}</b>
        <span className="lx-tick-p">{c.price}</span>
        <span className={c.chg === null ? "dim" : c.chg >= 0 ? "up" : "down"}>
          {c.chg === null ? (prices.error ? "read failed" : "") : `${c.chg >= 0 ? "▲" : "▼"} ${Math.abs(c.chg).toFixed(3)}%`}
        </span>
      </span>
    ));
  return (
    <section className="lx-band" aria-label="Reflector prices on testnet">
      <div className="lx-band-word" aria-hidden="true">
        <span>AGON · ΑΓΩΝ · CONTEST · AGON · ΑΓΩΝ · CONTEST ·</span>
      </div>
      <div className={`lx-ticker${still ? " still" : ""}`}>
        <div className="lx-ticker-track">
          {row(false)}
          {!still && row(true)}
        </div>
      </div>
      <p className="lx-band-src lx-wrap">Reflector's latest 5-minute records on testnet, and the change since the one before. These are the prices fights settle on.</p>
    </section>
  );
}

/* ---------- how a clash works ---------- */

const STEPS = [
  { n: "01", t: "Make your call", d: "Pick a coin, gold or a currency and say up or down. Your rival backs the same coin or a different one.", art: ART.clash },
  { n: "02", t: "Lock the same stake", d: "Both corners put the same testnet XLM into the Clash contract. Joining closes before the start price exists.", art: ART.scale },
  { n: "03", t: "Reflector rings the bell", d: "Fights last 5, 15 or 60 minutes on Reflector's 5-minute rounds. The contract reads the start and end prices itself.", art: ART.oracle },
  { n: "04", t: "The better call takes the pot", d: "The bigger move in the direction you called wins both stakes in one transaction. A tie or a missing price refunds both.", art: ART.trophy },
];

function How() {
  return (
    <section className="lx-sec" id="how" aria-labelledby="how-h">
      <div className="lx-wrap">
        <div className="lx-head">
          <p className="lx-eyebrow">How a clash works</p>
          <h2 id="how-h">Four steps. One winner. All on chain.</h2>
        </div>
        <ol className="lx-lanes">
          {STEPS.map((s, i) => (
            <m.li key={s.n} className="lx-lane" {...reveal(i)}>
              <span className="lx-lane-n" aria-hidden="true">
                {s.n}
              </span>
              <img src={s.art} alt="" width={160} height={160} loading="lazy" />
              <h3>{s.t}</h3>
              <p>{s.d}</p>
            </m.li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ---------- live from the contracts ---------- */

function Live() {
  const now = useNow();
  const counts = usePoll(
    async () => {
      const [clashes, rooms, royales] = await Promise.all([agon.clash.count(), agon.rooms.rooms(0, 50), agon.royale.list(0n, 20)]);
      const royaleMax = royales.reduce((mx, r) => (Number(r.id) > mx ? Number(r.id) : mx), 0);
      return { clashes: Number(clashes), rooms: rooms.length, royales: royaleMax };
    },
    [],
    60_000,
  );
  const list = useClashes(0, 20_000);
  const ev = usePoll(() => recentEvents(8), [], 60_000);
  const rows = (list.data ?? []).slice(0, 4);
  const stats: [string, number | undefined, string][] = [
    ["Clashes opened", counts.data?.clashes, "Clash contract"],
    ["Rooms", counts.data?.rooms, "Rooms contract"],
    ["Royales", counts.data?.royales, "Royale contract"],
  ];
  return (
    <section className="lx-sec lx-live" id="live" aria-labelledby="live-h">
      <div className="lx-wrap">
        <div className="lx-head">
          <p className="lx-eyebrow">
            <span className="lx-pulse" aria-hidden="true" /> Live from the contracts
          </p>
          <h2 id="live-h">Real fights, read straight from testnet.</h2>
          <p>Nothing here is a sample. Ada, Bo and Cy are demo players driven by Agon's browser script, and the app labels them so. Everyone else is a real passkey account.</p>
        </div>
        <div className="lx-stats">
          {stats.map(([k, v, src]) => (
            <div key={k} className="lx-stat">
              <b>{v === undefined ? (counts.error ? "—" : "…") : v}</b>
              <span>
                {counts.error && v === undefined ? (
                  "couldn't read the contract"
                ) : (
                  <>
                    {k}
                    <span className="lx-stat-src"> · {src}</span>
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
        <div className="lx-live-grid">
          <div className="lx-panel">
            <div className="lx-panel-h">
              <h3>Newest clashes</h3>
              <Link to="/play/clash" className="lx-link">
                All clashes <span aria-hidden="true">→</span>
              </Link>
            </div>
            {list.error && !list.data && <p className="lx-empty">Couldn't read the Clash contract: {list.error}</p>}
            {!list.data && !list.error && <div className="skel" style={{ height: 260, borderRadius: 16 }} />}
            {list.data && !rows.length && <p className="lx-empty">No clashes on the contract yet.</p>}
            {/* i={8} skips the reveal: these rows show the moment the contract read lands. */}
            {rows.map((c) => (
              <VersusRow key={String(c.id)} c={c} now={now} i={8} />
            ))}
          </div>
          <div className="lx-panel">
            <div className="lx-panel-h">
              <h3>Just happened on chain</h3>
              <span className="lx-mono dim">last 24 h</span>
            </div>
            {ev.error && !ev.data && <p className="lx-empty">Couldn't read contract events from Soroban RPC: {ev.error}</p>}
            {!ev.data && !ev.error && <div className="skel" style={{ height: 260, borderRadius: 16 }} />}
            {ev.data && !ev.data.length && (
              <p className="lx-empty">
                No Agon contract events in the last 24 hours. The <a href="#proof">proof list</a> below links every earlier transaction.
              </p>
            )}
            <ul className="lx-feed">
              {(ev.data ?? []).slice(0, 6).map((e) => (
                <li key={`${e.txHash}-${e.text}`}>
                  <span className={`lx-kind ${e.kind}`}>{e.kind}</span>
                  <span className="lx-feed-t">{e.text}</span>
                  <a className="lx-link lx-mono" href={txUrl(e.txHash)} target="_blank" rel="noreferrer" aria-label={`Open transaction ${e.txHash.slice(0, 8)} on stellar.expert`}>
                    {e.txHash.slice(0, 6)} ↗
                  </a>
                  <span className="lx-feed-at dim">{ago(Math.floor(Date.parse(e.at) / 1000), now)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- modes ---------- */

const MODES = [
  { to: "/play/clash", art: ART.clash, name: "Clash", line: "1v1. Two corners, equal stakes, 5 to 60 minutes. The better call takes the pot." },
  { to: "/play/rooms", art: ART.rooms, name: "Rooms", line: "Up or down on one market every round. Winners split the pool; a session key bets without a prompt." },
  { to: "/play/royale", art: ART.royale, name: "Royale", line: "Up to 16 fighters, each dealt a coin by drand. The worst mover is knocked out at every bell." },
  { to: "/play/squads", art: ART.squads, name: "Squads", line: "Three players share a 2-of-3 passkey vault and fight as one corner." },
];

function Modes() {
  return (
    <section className="lx-sec lx-modes" id="modes" aria-labelledby="modes-h">
      <div className="lx-wrap lx-modes-in">
        <div>
          <div className="lx-head left">
            <p className="lx-eyebrow">Four ways to fight</p>
            <h2 id="modes-h">
              Fight a friend.
              <br />
              <span>Not the house.</span>
            </h2>
            <p>Most price games put you against a pool that keeps your loss. On Agon a person sits on the other side, the contracts hold the stakes, and Reflector's prices decide.</p>
          </div>
          <div className="lx-mode-list">
            {MODES.map((x, i) => (
              <m.div key={x.name} {...reveal(i)}>
                <Link to={x.to} className="lx-mode">
                  <img src={x.art} alt="" width={64} height={64} loading="lazy" />
                  <span className="lx-mode-tx">
                    <b>{x.name}</b>
                    <span>{x.line}</span>
                  </span>
                  <span className="lx-mode-go" aria-hidden="true">
                    →
                  </span>
                </Link>
              </m.div>
            ))}
          </div>
        </div>
        <figure className="lx-modes-art">
          <img src={ART.podium} alt="" width={640} height={640} loading="lazy" />
          <img className="lx-modes-glaux float" src={ART.win} alt="" width={640} height={640} loading="lazy" />
          <figcaption>Illustration: Glaux, Agon's mascot, on the podium.</figcaption>
        </figure>
      </div>
    </section>
  );
}

/* ---------- proof ---------- */

const PROOF_TX: [string, string, string][] = [
  ["Clash #4 settled", "A Reflector-priced knockout, paid in one transaction", "a315ca8cba33e5f6105c995662e7066945f28edcb801bbe0a179216bb0d1bece"],
  ["Room #1 bet by session key", "Ada bets without a passkey prompt", "3112ebdb25b8cde0c2ee6bed716f756510f182e2c07ef5b1976e821b16adb444"],
  ["Squad vault opens a clash", "Two of three passkeys sign", "de6b34b42cc0ff6dd31aa7a25eb24de468218ff8572d7050eb33caf619e0d260"],
  ["Royale #2 dealt", "drand round verified on chain before dealing", "9fa821ebef897571a2302ba31ac1ecb2721d842e4d2c45e6e1b1a6c8577ca96b"],
];

function Proof() {
  const contracts: [string, string | undefined, boolean][] = [
    ["Clash", DEPLOYMENT.clash, true],
    ["Rooms", DEPLOYMENT.rooms, true],
    ["Royale", DEPLOYMENT.royale, true],
    ["Reflector crypto feed", TESTNET.feeds.crypto, false],
    ["Reflector FX + gold feed", TESTNET.feeds.fx, false],
    ["drand beacon (Lathra)", TESTNET.beacon, false],
    ["OZ WebAuthn verifier", TESTNET.oz.webauthnVerifier, false],
  ];
  return (
    <section className="lx-sec lx-proof" id="proof" aria-labelledby="proof-h">
      <div className="lx-wrap">
        <div className="lx-head">
          <p className="lx-eyebrow">Proof</p>
          <h2 id="proof-h">Don't trust us. Read the chain.</h2>
          <p>At settlement the Clash contract calls Reflector's <code>price(asset, timestamp)</code> for the exact start and end of the fight. Nobody submits a price, and anyone can call settle.</p>
        </div>
        <div className="lx-proof-grid">
          <div className="lx-panel">
            <div className="lx-panel-h">
              <h3>Contracts on testnet</h3>
              <img src={ART.oracle} alt="" width={44} height={44} loading="lazy" />
            </div>
            <dl className="lx-facts">
              {contracts
                .filter(([, id]) => !!id)
                .map(([n, id, ours]) => (
                  <div key={n}>
                    <dt>
                      {n} {!ours && <span className="dim">· not ours</span>}
                    </dt>
                    <dd>
                      <a className="lx-link lx-mono" href={contractUrl(id!)} target="_blank" rel="noreferrer">
                        {short(id!, 6)} ↗
                      </a>
                    </dd>
                  </div>
                ))}
            </dl>
          </div>
          <div className="lx-panel">
            <div className="lx-panel-h">
              <h3>Open these on stellar.expert</h3>
            </div>
            <ul className="lx-txs">
              {PROOF_TX.map(([t, d, h]) => (
                <li key={h}>
                  <a href={txUrl(h)} target="_blank" rel="noreferrer">
                    <span className="lx-txs-t">
                      <b>{t}</b>
                      <span>{d}</span>
                    </span>
                    <span className="lx-mono lx-cyan">{h.slice(0, 8)}… ↗</span>
                  </a>
                </li>
              ))}
            </ul>
            <p className="lx-small">
              <code>pnpm verify</code> re-checks every transaction recorded in <code>deployments/proof.json</code> on Horizon.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- questions ---------- */

const FAQ: [string, string][] = [
  ["Is this real money?", "No. Agon runs on Stellar testnet only. Stakes are testnet XLM from Friendbot, and every action is still a real Soroban transaction you can open on stellar.expert."],
  ["Who decides who won?", "The contract does. At settlement it calls Reflector's price(asset, timestamp) for the exact start and end boundaries. Nobody submits a price, and anyone can call settle."],
  ["What if the oracle misses a boundary?", "Then there is no fair result, so both corners are refunded. The fight shows as void."],
  ["How does Royale stay fair?", "Fighters are dealt their coins from a drand quicknet round published after entries close, checked on chain through Lathra's BLS beacon contract."],
  ["What can a session key do?", "Only place Rooms bets from your account, until the expiry you chose. It cannot withdraw, transfer, or touch Clash, Royale or squad vaults. Your smart account enforces that rule, not Agon."],
  ["Who pays the fees?", "Agon's relay pays testnet fees for calls to the Clash, Rooms and Royale contracts, XLM transfers, OpenZeppelin account deploys, and your account's own admin calls such as adding a session key. Your passkey still signs every authorisation."],
];

function Questions() {
  return (
    <section className="lx-sec" id="faq" aria-labelledby="faq-h">
      <div className="lx-wrap lx-faq-in">
        <div className="lx-head left">
          <p className="lx-eyebrow">Questions</p>
          <h2 id="faq-h">No house. No referee.</h2>
        </div>
        <div className="lx-faq">
          {FAQ.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------- final call + footer ---------- */

function Final() {
  return (
    <section className="lx-final" aria-labelledby="final-h">
      <div className="lx-shards" aria-hidden="true" />
      <div className="lx-wrap lx-final-in">
        <div>
          <h2 id="final-h">
            Your rival is
            <br />
            <span>one link away.</span>
          </h2>
          <p>Create a passkey account in one tap, get testnet XLM from Friendbot through the relay, and open your first clash.</p>
          <Link className="lx-btn lx-btn-lg" to="/home">
            Open the app <span aria-hidden="true">→</span>
          </Link>
        </div>
        <img className="lx-final-art float" src={ART.wave} alt="" width={640} height={640} loading="lazy" />
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="lx-foot">
      <div className="lx-wrap lx-foot-in">
        <div className="lx-foot-brand">
          <Wordmark size={30} />
          <p>Call the price. Beat your rival. Settled by Reflector on Stellar testnet.</p>
        </div>
        <nav className="lx-foot-cols" aria-label="Footer">
          <div>
            <span>Play</span>
            <Link to="/play/clash">Clash</Link>
            <Link to="/play/rooms">Rooms</Link>
            <Link to="/play/royale">Royale</Link>
            <Link to="/play/squads">Squads</Link>
          </div>
          <div>
            <span>You</span>
            <Link to="/home">Open the app</Link>
            <Link to="/me">Profile</Link>
            <Link to="/leaderboard">Leaderboard</Link>
          </div>
          <div>
            <span>Built on</span>
            <a href="https://reflector.network" target="_blank" rel="noreferrer">
              Reflector ↗
            </a>
            <a href="https://drand.love" target="_blank" rel="noreferrer">
              drand ↗
            </a>
            <a href="https://stellar.expert/explorer/testnet" target="_blank" rel="noreferrer">
              stellar.expert ↗
            </a>
          </div>
        </nav>
      </div>
      <div className="lx-wrap lx-fine">
        <span>Agon · Stellar Hacks: Full Orbit · Stellar testnet only, no real money · MIT</span>
        <span>Prices: Reflector. Randomness: drand quicknet via Lathra's beacon. App layout ported from Clashy; art generated with OpenAI's image model.</span>
      </div>
    </footer>
  );
}

export default function Landing() {
  return (
    <div className="lx">
      <a className="lx-skip" href="#main">
        Skip to content
      </a>
      <TopNav />
      <main id="main">
        <Hero />
        <PriceBand />
        <How />
        <Live />
        <Modes />
        <Proof />
        <Questions />
        <Final />
      </main>
      <Footer />
    </div>
  );
}
