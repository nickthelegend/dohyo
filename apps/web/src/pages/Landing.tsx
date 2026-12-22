/**
 * Agon's landing (v2, Dec 19). Its own structure, not Clashy's: a full-bleed stadium hero, a live Reflector
 * price band, the four steps of a clash on running lanes, the contracts read live, the four modes, the proof
 * (contracts and real transactions on stellar.expert) and the questions. Every number, player and transaction on
 * this page is read from Stellar testnet or taken from deployments/proof.json; art is labelled as illustration.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { DEPLOYMENT, TESTNET, contractUrl, priceToNumber, recentEvents, stroopsToXlm, txUrl } from "@agon/sdk";
import { usePoll, useNow, clock, short } from "../lib/hooks";
import { agon, clashEnd, phaseOf, useClashes } from "../lib/arena";
import { useNames, nameOf } from "../components/common";
import { VersusRow, ago } from "../components/clash-bits";
import { SCRIPTED, scriptedKind } from "../lib/demo";
import { pct, signCls, useRace } from "../lib/live";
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
          <h1 id="lx-h1" className="lx-h1">
            Call the price.
            <br />
            <span>Beat your rival.</span>
          </h1>
          <p className="lx-lede">
            Pick a coin, say up or down, and put in the same testnet XLM as your opponent. When time runs out, the contract reads Reflector's price itself and pays the better call both stakes. Agon keeps nothing and referees nothing.
          </p>
          <div className="lx-ctas">
            <Link className="lx-btn lx-btn-lg" to="/home">
              Fight now <span aria-hidden="true">→</span>
            </Link>
            <a className="lx-btn lx-btn-lg lx-ghost" href="#how">
              How a clash works
            </a>
          </div>
          <p className="lx-note">Testnet only, no real money. No rival around? Talos, our house bot, takes your fight within a minute.</p>
        </div>
        <HeroTicket />
      </div>
    </section>
  );
}

/** A corner's player, with what they are when they aren't a person. */
function Who({ names, who }: { names: Parameters<typeof nameOf>[0]; who: string }) {
  const kind = scriptedKind(who);
  return (
    <span className="lx-corner-who">
      {nameOf(names, who)}
      {kind && <i>{SCRIPTED[kind].tag}</i>}
    </span>
  );
}

/** The fight worth watching on the Clash contract: a live one, else the last one that was decided. */
function HeroTicket() {
  const now = useNow();
  const names = useNames();
  const list = useClashes(0, 30_000);
  const pick = (...want: string[]) => (list.data ?? []).find((x) => want.includes(phaseOf(x, now)));
  const c = pick("live") ?? pick("waiting", "settling") ?? pick("won") ?? list.data?.[0];
  const race = useRace(c, now);
  const ph = c ? phaseOf(c, now) : null;
  const label = !c || !ph ? "" : ph === "won" ? "settled" : ph === "live" ? `${clock(clashEnd(c) - now)} left` : ph === "waiting" ? `starts in ${clock(Number(c.start_ts) - now)}` : ph === "settling" ? "Reflector is deciding" : ph;
  const bOpen = c && c.b_open && !c.joiner;
  const lead = c && ph === "won" ? (c.winner === c.creator ? "a" : "b") : race.aNow === null || race.bNow === null ? "" : race.aNow >= race.bNow ? "a" : "b";
  return (
    <aside className="lx-ticket" aria-label="Newest clash on the Clash contract">
      <div className="lx-ticket-top">
        <b>{c ? `${ph === "won" ? "Last fight" : ph === "live" ? "Live now" : "Next fight"}, clash #${c.id}` : "Clash"}</b>
        {c && <span className={`lx-status num ${ph === "live" ? "on" : ""}`}>{label}</span>}
      </div>
      {list.error && !list.data ? (
        <p className="lx-ticket-empty">Couldn't read Stellar testnet right now: {list.error}</p>
      ) : !c ? (
        <p className="lx-ticket-empty">{list.data ? "No clashes on the contract yet. Open the first one." : "Reading the Clash contract…"}</p>
      ) : (
        <>
          <div className="lx-corners">
            <div className={`lx-corner a ${lead === "a" ? "lead" : ""}`}>
              <span className="lx-corner-pick">
                <CoinToken sym={c.a.market.symbol} size={26} /> {c.a.market.symbol} <b className={c.a.up ? "up" : "down"}>{c.a.up ? "▲" : "▼"}</b>
              </span>
              <span className={`lx-corner-pct num ${signCls(race.aNow)}`}>{pct(race.aNow)}</span>
              <Who names={names} who={c.creator} />
            </div>
            <span className="lx-vs" aria-hidden="true">
              vs
            </span>
            <div className={`lx-corner b ${lead === "b" ? "lead" : ""}`}>
              {bOpen ? (
                <span className="lx-corner-pick dim">Open seat</span>
              ) : (
                <span className="lx-corner-pick">
                  <CoinToken sym={c.b.market.symbol} size={26} /> {c.b.market.symbol} <b className={c.b.up ? "up" : "down"}>{c.b.up ? "▲" : "▼"}</b>
                </span>
              )}
              <span className={`lx-corner-pct num ${signCls(race.bNow)}`}>{pct(race.bNow)}</span>
              {c.joiner ? <Who names={names} who={c.joiner} /> : <span className="lx-corner-who">anyone can join</span>}
            </div>
          </div>
          <div className="lx-ticket-foot">
            <span>
              <b className="lx-gold">{stroopsToXlm(c.stake * 2n, 0)} XLM</b> pot
            </span>
            <span>{c.rounds * 5} min fight</span>
            <Link to={`/clash/${c.id}`} className="lx-link">
              {ph === "won" ? "See how" : "Watch"} <span aria-hidden="true">→</span>
            </Link>
          </div>
        </>
      )}
      <span className="lx-src">{ph === "won" ? "Decided by Reflector's prices, paid by the contract" : "Moves are a live preview. Reflector's price at the bell decides."}</span>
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
      const [clashes, rooms, royales, season] = await Promise.all([
        agon.clash.count(),
        agon.rooms.rooms(0, 50),
        agon.royale.list(0n, 20),
        agon.season.season().then((n) => agon.season.summary(n)),
      ]);
      const royaleMax = royales.reduce((mx, r) => (Number(r.id) > mx ? Number(r.id) : mx), 0);
      return { clashes: Number(clashes), rooms: rooms.length, royales: royaleMax, pot: `${stroopsToXlm(season.pot, 0)} XLM` };
    },
    [],
    60_000,
  );
  const list = useClashes(0, 20_000);
  const ev = usePoll(() => recentEvents(8), [], 60_000);
  const rows = (list.data ?? []).slice(0, 4);
  const stats: [string, number | string | undefined, string][] = [
    ["Clashes opened", counts.data?.clashes, "Clash contract"],
    ["Rooms", counts.data?.rooms, "Rooms contract"],
    ["Royales", counts.data?.royales, "Royale contract"],
    ["This week's prize pot", counts.data?.pot, "Season contract"],
  ];
  return (
    <section className="lx-sec lx-live" id="live" aria-labelledby="live-h">
      <div className="lx-wrap">
        <div className="lx-head">
          <h2 id="live-h">Real fights, read straight from testnet.</h2>
          <p>Nothing here is a sample. Talos, Milon and Atalanta are house bots playing with their own testnet XLM. Ada, Bo and Cy are demo players from our browser script. The app labels both wherever they appear.</p>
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
  { to: "/play/clash", art: ART.faceoff, at: "50% 20%", name: "Clash", line: "Two corners, equal stakes, 5 to 60 minutes. The better call takes the pot." },
  { to: "/play/rooms", art: ART.arena, at: "50% 60%", name: "Rooms", line: "Up or down, every round. A two-hour session key bets without asking you each time." },
  { to: "/play/royale", art: ART.ring, at: "50% 40%", name: "Royale", line: "Up to 16 fighters, each dealt a coin by drand. The worst mover goes out at every bell." },
  { to: "/play/squads", art: ART.vault, at: "82% 40%", name: "Squads", line: "Three friends share a vault. Two passkeys open a fight, and the vault wins or loses as one." },
];

function Modes() {
  return (
    <section className="lx-sec lx-modes" id="modes" aria-labelledby="modes-h">
      <div className="lx-wrap lx-modes-in">
        <div className="lx-head left">
          <h2 id="modes-h">
            Fight a friend.
            <br />
            <span>Or fight Talos.</span>
          </h2>
          <p>Most price games put you against a pool that keeps your loss. On Agon somebody puts up the same stake as you, and it goes to whoever called it better.</p>
          <p>When no friend is around, a house bot takes the other corner with its own testnet XLM. It locks its call before the bell like you do, and it can't win the season's prize.</p>
          <figure className="lx-modes-art">
            <img src={ART.podium} alt="" width={640} height={640} loading="lazy" />
            <img className="lx-modes-glaux float" src={ART.win} alt="" width={640} height={640} loading="lazy" />
          </figure>
        </div>
        <div className="lx-scenes">
          {MODES.map((x, i) => (
            <m.div key={x.name} {...reveal(i)}>
              <Link to={x.to} className="mode">
                <img src={x.art} alt="" loading="lazy" style={{ objectPosition: x.at }} />
                <b>{x.name}</b>
                <span>{x.line}</span>
              </Link>
            </m.div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------- proof ---------- */

const PROOF_TX: [string, string, string][] = [
  ["Clash #4 settled", "A Reflector-priced knockout, paid in one transaction", "a315ca8cba33e5f6105c995662e7066945f28edcb801bbe0a179216bb0d1bece"],
  ["Room #1 bet by session key", "Ada bets without a passkey prompt", "3112ebdb25b8cde0c2ee6bed716f756510f182e2c07ef5b1976e821b16adb444"],
  ["Talos takes a player's clash", "The house bot joins 48 seconds before the bell", "b1313122269a756ca883fd38c507ddd150fc92d5ea7098d51ad66e3c399a5f5a"],
  ["Squad vault opens a clash", "Two of three keys sign", "9a1a049475d02fcf5a78a4bd1a8d62a83057c233ee6d908cdf1ca42aff871f65"],
  ["Season pot sponsored", "25 XLM for the week's top three", "4949d7c986342c595dad0b34f5f18775388e55974d88b1d8945cf198431111d3"],
  ["Royale #2 dealt", "drand round verified on chain before dealing", "9fa821ebef897571a2302ba31ac1ecb2721d842e4d2c45e6e1b1a6c8577ca96b"],
];

function Proof() {
  const contracts: [string, string | undefined, boolean][] = [
    ["Clash", DEPLOYMENT.clash, true],
    ["Rooms", DEPLOYMENT.rooms, true],
    ["Royale", DEPLOYMENT.royale, true],
    ["Season", DEPLOYMENT.season, true],
    ["Squads", DEPLOYMENT.squads, true],
    ["Reflector crypto feed", TESTNET.feeds.crypto, false],
    ["Reflector FX + gold feed", TESTNET.feeds.fx, false],
    ["drand beacon (Lathra)", TESTNET.beacon, false],
    ["OZ WebAuthn verifier", TESTNET.oz.webauthnVerifier, false],
  ];
  return (
    <section className="lx-sec lx-proof" id="proof" aria-labelledby="proof-h">
      <div className="lx-wrap">
        <div className="lx-head">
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
  ["Who are Talos and Milon?", "House bots, run by Agon's server and declared as bots on the Season contract. They play with their own testnet XLM so there is always someone to fight. They see no price before you do, pay the same stake, and earn no season points."],
  ["Who decides who won?", "The contract does. At settlement it calls Reflector's price(asset, timestamp) for the exact start and end boundaries. Nobody submits a price, and anyone can call settle."],
  ["What if the oracle misses a boundary?", "Then there is no fair result, so both corners are refunded. The fight shows as void."],
  ["How does Royale stay fair?", "Fighters are dealt their coins from a drand quicknet round published after entries close, checked on chain through Lathra's BLS beacon contract."],
  ["What can a session key do?", "Only place Rooms bets from your account, until the expiry you chose. It cannot withdraw, transfer, or touch Clash, Royale or squad vaults. Your smart account enforces that rule, not Agon."],
  ["Who pays the fees?", "Agon's relay pays testnet fees for calls to Agon's five contracts, XLM transfers, OpenZeppelin account deploys, and your account's own admin calls such as adding a session key. Your passkey still signs every authorisation."],
];

function Questions() {
  return (
    <section className="lx-sec" id="faq" aria-labelledby="faq-h">
      <div className="lx-wrap lx-faq-in">
        <div className="lx-head left">
          <h2 id="faq-h">Fair questions.</h2>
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
        <span>Prices: Reflector. Randomness: drand quicknet via Lathra's beacon. App layout ported from Clashy; art generated with ChatGPT.</span>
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
