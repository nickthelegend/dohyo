/**
 * Dohyo's landing. The first screen is the game playing itself, over one real recorded hour of prices (bout/Show.tsx).
 * Below it, the fight that is on right now with its clock and scores, the prices, the four modes, the live counts, one
 * settled fight drawn from its two bell prices, the proof (contracts and real transactions on stellar.expert) and the
 * questions. Every number, player and transaction here is read from Stellar testnet or taken from deployments/proof.json.
 */
import { ART, CAST, pic } from "../art";
import { useState } from "react";
import { Link } from "react-router-dom";
import { DEPLOYMENT, PRODUCT, TESTNET, contractUrl, formatUsd, recentEvents, stroopsToXlm, txUrl, type Clash } from "@dohyo/sdk";
import { usePoll, useNow, useWidth, clock, short } from "../lib/hooks";
import { agon, clashEnd, phaseOf, useClashes } from "../lib/arena";
import { useNowPrices } from "../lib/prices";
import { api } from "../lib/server";
import { KindTag, bare, useNames, nameOf } from "../components/common";
import { FightList, SideText, ago } from "../components/clash-bits";
import { hasPerson, kindOfAll } from "../lib/demo";
import { isLate } from "../lib/late";
import { pct, useRace } from "../lib/live";
import { Race } from "../components/Race";
import { Show } from "../bout/Show";
import { Name } from "../components/Fit";
import { Wordmark } from "../components/shell";
import { Avatar, CoinToken, LiveDot } from "../components/ui";
import { AnimatePresence, m } from "../components/motion";
import "../landing.css";

const LINKS: [string, string][] = [
  ["Live", "#live"],
  ["Modes", "#modes"],
  ["Proof", "#proof"],
  ["Questions", "#faq"],
];

function TopNav() {
  return (
    <header className="lx-top">
      <div className="lx-wrap lx-top-in">
        <Wordmark />
        <nav className="lx-links" aria-label="Sections">
          {LINKS.map(([l, h]) => (
            <a key={l} href={h}>
              {l}
            </a>
          ))}
        </nav>
        <Link className="lx-btn lx-btn-sm" to="/home">
          Open app
        </Link>
      </div>
    </header>
  );
}

/* ---------- hero: the game, playing itself ---------- */

function Hero() {
  return (
    <section className="lx-hero" id="top" aria-labelledby="lx-h1">
      <Show>
        <h1 id="lx-h1" className="lx-h1">
          Sumo on live prices. <br className="lx-br" />
          Winner takes the pot.
        </h1>
      </Show>
      <div className="lx-go">
        <Link className="lx-btn lx-btn-lg" to="/practice/bout">
          Fight now
        </Link>
      </div>
    </section>
  );
}

/* ---------- the fight that is on ---------- */

function OnNow() {
  const now = useNow();
  const names = useNames();
  const list = useClashes(0, 30_000);
  const pick = (...want: string[]) => (list.data ?? []).find((x) => want.includes(phaseOf(x, now)) && !(phaseOf(x, now) === "settling" && isLate(clashEnd(x), now)));
  const c = pick("live") ?? pick("waiting", "settling") ?? pick("won");
  const race = useRace(c, now);
  const ph = c ? phaseOf(c, now) : null;
  const left = !c ? 0 : ph === "live" ? clashEnd(c) - now : ph === "waiting" ? Number(c.start_ts) - now : 0;
  const share = race.aNow !== null && race.bNow !== null ? 50 + Math.max(-1, Math.min(1, (race.aNow - race.bNow) * 4)) * 44 : 50;
  const lead = !c ? null : ph === "won" ? (c.winner === c.creator ? "a" : "b") : race.aNow === null || race.bNow === null || race.aNow === race.bNow ? null : race.aNow > race.bNow ? "a" : "b";
  const kind = c ? kindOfAll([c.creator, c.joiner]) : null;
  const corner = (k: "a" | "b") => {
    if (!c) return null;
    const who = k === "a" ? c.creator : c.joiner;
    return (
      <div className={`lx-corner ${k} ${lead === k ? "lead" : ""}`}>
        {ph !== "waiting" && <span className="lx-score num">{pct(k === "a" ? race.aNow : race.bNow)}</span>}
        <span className="lx-who">
          <Avatar address={who} size={40} ring={k === "a" ? "you" : "opp"} />
          <Name name={bare(nameOf(names, who))} />{!kind && <KindTag a={who} />}
          <SideText s={k === "a" ? c.a : c.b} />
        </span>
      </div>
    );
  };
  return (
    <section className="lx-now" id="now" aria-label="The fight that is on">
      {list.error && !list.data ? (
        <p className="lx-hero-err">Testnet isn't answering right now.</p>
      ) : (
        c && (
          <Link className="lx-bout" to={`/clash/${c.id}${ph === "won" ? "?again" : ""}`} aria-label={`Watch fight ${c.id}`}>
            <span className="lx-state">
              {left > 0 ? (
                <>
                  {ph === "live" ? <LiveDot /> : "Next bell"} <b className="num">{clock(left)}</b>
                </>
              ) : (
                <b>{ph === "won" ? `${bare(nameOf(names, c.winner))} won` : "Bell!"}</b>
              )}
              <span className="lx-gold num">{stroopsToXlm(c.stake * 2n, 0)} XLM pot</span>
              {kind && <span className="chip-tag">{kind}</span>}
            </span>
            {corner("a")}
            {corner("b")}
            <span className="lx-tug" aria-hidden="true">
              <i style={{ transform: `scaleX(${share / 100})` }} />
            </span>
          </Link>
        )
      )}
    </section>
  );
}

/* ---------- the prices, as everywhere in the app ---------- */

const BOARD = ["BTC", "ETH", "XLM", "SOL", "XAU", "EUR"] as const;

function PriceBand() {
  const prices = useNowPrices(BOARD);
  return (
    <section className="lx-band" aria-label="Prices now">
      <div className="lx-wrap lx-band-in">
        {BOARD.map((sym) => {
          const at = prices[sym];
          const chg = at?.move ?? null;
          return (
            <span key={sym} className="lx-tick">
              <CoinToken sym={sym} size={28} />
              <span>
                <b className="num">{at ? `$${formatUsd(at.price)}` : "…"}</b>
                <i className={chg === null ? "dim" : chg >= 0 ? "up" : "down"}>{chg === null ? sym : `${chg >= 0 ? "▲" : "▼"} ${Math.abs(chg).toFixed(2)}%`}{chg !== null && <small> 24 h</small>}</i>
              </span>
            </span>
          );
        })}
        <a className="lx-band-src" href="https://reflector.network" target="_blank" rel="noreferrer">
          Reflector decides ↗
        </a>
      </div>
    </section>
  );
}

/* ---------- one real fight ---------- */

/** A fight of two players of ours with names (`pnpm demo`, Dec 18), and the transaction that paid the winner. */
const REAL = { id: 6n, tx: "e216aa968859ab1d1d60cdea79383ce5a10bbaebf205125e60d4e147e9626334" };

function OneFight() {
  const now = useNow();
  const c = usePoll(() => agon.clash.get(REAL.id), [], 0);
  return (
    <section className="lx-one" id="fight" aria-labelledby="one-h">
      {c.data ? <Replay c={c.data} now={now} /> : c.error ? <p className="lx-empty">Fight #{REAL.id} couldn't be read from testnet.</p> : <div className="skel" style={{ height: 480 }} />}
    </section>
  );
}

function Replay({ c, now }: { c: Clash; now: number }) {
  const names = useNames();
  const race = useRace(c, now);
  const [ref, W] = useWidth(1200);
  const usd = (v: bigint) => `$${formatUsd(v, 1)}`;
  const won = c.winner === c.creator;
  return (
    <>
      <div className="lx-wrap lx-one-h">
<h2 id="one-h">One real fight, checked.</h2>
        {/* Both corners were our own accounts, so it says so, with the transaction behind it. */}
        {kindOfAll([c.creator, c.joiner]) && (
          <a className="chip-tag" href={txUrl(REAL.tx)} target="_blank" rel="noreferrer">
            Our own test fight ↗
          </a>
        )}
        <span className="lx-one-sides">
          <Avatar address={c.winner} size={56} ring="gold" />
          <b>{nameOf(names, c.winner)}</b>
          <i>beat</i>
          <Avatar address={won ? c.joiner : c.creator} size={56} />
          <b>{nameOf(names, won ? c.joiner : c.creator)}</b>
          <span className="lx-gold">{`+${stroopsToXlm(c.stake * 2n, 0)}\u00a0XLM`}</span>
        </span>
      </div>
      <div className="lx-wrap">
        <div ref={ref} className="lx-one-c">
          <Race race={race} start={Number(c.start_ts)} live={false} a={{ who: c.creator, name: nameOf(names, c.creator) }} b={{ who: c.joiner, name: nameOf(names, c.joiner) }} h={W < 700 ? 300 : 440} />
        </div>
      </div>
      <div className="lx-wrap lx-one-f">
        <span>
          <b className="num">{usd(c.a_start)}</b> opening bell
        </span>
        <span>
          <b className="num">{usd(c.a_end)}</b> final bell
        </span>
        <span className="src ring">These lines decide</span>
        <a className="lx-link" href={txUrl(REAL.tx)} target="_blank" rel="noreferrer">
          Payout ↗
        </a>
        <Link className="btn ghost sm replay" to={`/clash/${REAL.id}?again`}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
          Watch again
        </Link>
      </div>
    </>
  );
}

/* ---------- live from the contracts ---------- */

function Live() {
  const now = useNow();
  const counts = usePoll(
    async () => {
      const [rooms, royales, howMany, season] = await Promise.all([
        agon.rooms.rooms(0, 50),
        agon.royale.list(0n, 20),
        agon.royale.count(),
        agon.season.season().then((n) => agon.season.summary(n)),
      ]);
      return { rooms: rooms.length, royales: howMany, tables: royales.map((r) => r.entries.map((e) => e.player)), pot: `${stroopsToXlm(season.pot, 0)} XLM` };
    },
    [],
    60_000,
  );
  // The bots fight each other around the clock, and that isn't use: only our server's copy tells the two apart.
  const fights = usePoll(() => api.fightCounts(), [], 60_000);
  const list = useClashes(0, 20_000);
  const ev = usePoll(() => recentEvents(8), [], 60_000);
  /** Most of the newest ones are our own tests and bots: then the number says so. */
  const ours = (who: (string | null | undefined)[][] = []) => who.filter((x) => !hasPerson(x)).length * 2 > who.length;
  const stats: [name: string, n: number | string | undefined, to: string, ours?: boolean][] = [
    ["fights", fights.data?.others ?? (fights.error ? "—" : undefined), "/play/clash", ours(fights.data?.newest)],
    ["rooms", counts.data?.rooms, "/play/rooms"],
    ["royales", counts.data?.royales, "/play/royale", ours(counts.data?.tables)],
    ["this week's tournament pot", counts.data?.pot, "/leaderboard"],
  ];
  return (
    <section className="lx-sec" id="live" aria-label="Live on testnet">
      <div className="lx-wrap">
        <div className="lx-stats">
          {stats.map(([k, v, to, tests], i) => (
            <Link key={k} to={to} className="lx-stat">
              <b className={`num ${i === 3 ? "lx-gold" : ""}`}>{v === undefined ? (counts.error ? "—" : "…") : v}</b>
              <span>
                {k} {tests && <i className="chip-tag">{i ? "Mostly tests and bots" : "Mostly our tests"}</i>}
                {!i && !!fights.data?.bots && <small className="num">+ {fights.data.bots} between bots</small>}
              </span>
            </Link>
          ))}
        </div>
        <div className="lx-live-grid">
          <div>
            {list.error && !list.data && <p className="lx-empty">Couldn't read the fights.</p>}
            {list.data ? <FightList list={list.data} now={now} title="Newest fights" max={4} more="/play/clash#all" /> : !list.error && <div className="skel" style={{ height: 300 }} />}
          </div>
          <div>
            <div className="fights-h">
              <h2>On chain</h2>
            </div>
            {ev.error && !ev.data && <p className="lx-empty">Couldn't read contract events.</p>}
            {!ev.data && !ev.error && <div className="skel" style={{ height: 300 }} />}
            {ev.data && !ev.data.length && (
              <p className="lx-empty">
                Quiet today. <a href="#proof">Older transactions</a>
              </p>
            )}
            <ul className="feed">
              {(ev.data ?? []).slice(0, 4).map((e) => (
                <li key={`${e.txHash}-${e.text}`}>
                  <a href={txUrl(e.txHash)} target="_blank" rel="noreferrer">
                    <span className="grow">{e.text}</span>
                    <time>{ago(Math.floor(Date.parse(e.at) / 1000), now)}</time>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- modes: four words, one scene ---------- */

const MODES = [
  { to: "/play/clash", art: ART.clashScene, at: "50% 50%", name: "Fight", line: "One rival, one pot." },
  { to: "/play/rooms", art: ART.arena, at: "50% 60%", name: "Rooms", line: "The right side splits the pool." },
  { to: "/play/royale", art: ART.ring, at: "50% 50%", name: "Royale", line: "Worst coin out, every bell." },
  { to: "/play/squads", art: ART.vault, at: "82% 50%", name: "Squads", line: "Three keys, one vault." },
];

function Modes() {
  const [on, setOn] = useState(0);
  return (
    <section className="lx-modes" id="modes" aria-label="Ways to play">
      <div className="lx-modes-art" aria-hidden="true">
        <AnimatePresence initial={false}>
          <m.img key={MODES[on].name} src={MODES[on].art} alt="" style={{ objectPosition: MODES[on].at }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }} />
        </AnimatePresence>
      </div>
      <div className="lx-wrap">
        <ul className="lx-words">
          {MODES.map((x, i) => (
            <li key={x.name} className={i === on ? "on" : ""}>
              <Link to={x.to} onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)}>
                <img src={x.art} alt="" loading="lazy" style={{ objectPosition: x.at }} />
                <b>{x.name}</b>
                <span>{x.line}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ---------- proof ---------- */

const PROOF_TX: [string, string, string][] = [
  ["Fight #4 settled", "A Reflector-priced bout, paid in one transaction", "a315ca8cba33e5f6105c995662e7066945f28edcb801bbe0a179216bb0d1bece"],
  ["Room #1 bet by session key", "Demo player Ada, no passkey prompt", "3112ebdb25b8cde0c2ee6bed716f756510f182e2c07ef5b1976e821b16adb444"],
  [`${CAST.rival} takes our test fight`, "The house bot locks the same stake", "b1313122269a756ca883fd38c507ddd150fc92d5ea7098d51ad66e3c399a5f5a"],
  ["Squad vault opens a fight", "Two of three keys sign", "9a1a049475d02fcf5a78a4bd1a8d62a83057c233ee6d908cdf1ca42aff871f65"],
  ["Tournament pot sponsored", "25 XLM for the week's top three", "4949d7c986342c595dad0b34f5f18775388e55974d88b1d8945cf198431111d3"],
  ["Royale #2 dealt", "drand round verified on chain before dealing", "9fa821ebef897571a2302ba31ac1ecb2721d842e4d2c45e6e1b1a6c8577ca96b"],
];

function Proof() {
  const contracts: [string, string | undefined, boolean][] = [
    ["Fight", DEPLOYMENT.clash, true],
    ["Rooms", DEPLOYMENT.rooms, true],
    ["Royale", DEPLOYMENT.royale, true],
    ["Season", DEPLOYMENT.season, true],
    ["Squads", DEPLOYMENT.squads, true],
    ["Reflector, crypto", TESTNET.feeds.crypto, false],
    ["Reflector, FX and gold", TESTNET.feeds.fx, false],
    ["drand beacon", TESTNET.beacon, false],
    ["OZ WebAuthn verifier", TESTNET.oz.webauthnVerifier, false],
  ];
  return (
    <section className="lx-sec lx-proof" id="proof" aria-labelledby="proof-h">
      <div className="lx-wrap">
        <h2 id="proof-h">Don't trust us. Read the chain.</h2>
        <div className="lx-proof-grid">
          <ul className="lx-txs">
            {PROOF_TX.map(([t, d, h]) => (
              <li key={h}>
                <a href={txUrl(h)} target="_blank" rel="noreferrer">
                  <b>{t}</b>
                  <span>{d}</span>
                  <i className="lx-mono">{h.slice(0, 8)} ↗</i>
                </a>
              </li>
            ))}
          </ul>
          <dl className="lx-facts">
            {contracts
              .filter(([, id]) => !!id)
              .map(([n, id, ours]) => (
                <div key={n} className={ours ? "" : "theirs"}>
                  <dt>{n}</dt>
                  <dd>
                    <a className="lx-link lx-mono" href={contractUrl(id!)} target="_blank" rel="noreferrer">
                      {short(id!, 6)} ↗
                    </a>
                  </dd>
                </div>
              ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

/* ---------- questions ---------- */

const FAQ: [string, string][] = [
  ["Is this real money?", "No. Stellar testnet only, with free test XLM."],
  ["Who decides who won?", "The contract. It reads Reflector's price at both bells, each the average of the five minutes before, and anyone can call settle."],
  [`Who are ${CAST.rival}, ${CAST.seats[0]} and ${CAST.seats[1]}?`, "House bots with their own test XLM. They see no price before you do and can't win the tournament pot. Demo and Test tags mark our own accounts."],
  ["What if a price is missing?", "Both stakes go back."],
  ["How does Royale stay fair?", "A drand round published after entries close deals the coins. Lathra's beacon contract checks it on chain."],
  ["What can a session key do?", `Only bet in Rooms, until it expires. Your smart account enforces that, not ${PRODUCT}.`],
  ["Who pays the fees?", `${PRODUCT}'s relay. Your key still signs every action.`],
  ["Who made the art?", "ChatGPT drew it, for this game only."],
];

function Questions() {
  return (
    <section className="lx-sec" id="faq" aria-labelledby="faq-h">
      <div className="lx-wrap lx-faq-in">
        <h2 id="faq-h">Fair questions.</h2>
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

/* ---------- last screen ---------- */

function Final() {
  return (
    <section className="lx-final" aria-labelledby="final-h">
      <img {...pic("stadium")} loading="lazy" />
      <div className="lx-wrap">
        <h2 id="final-h">
          Your corner
          <br />
          is open.
        </h2>
        <Link className="lx-btn lx-btn-lg" to="/play/clash">
          Take it
        </Link>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="lx-foot">
      <div className="lx-wrap lx-foot-in">
        <Wordmark />
        <nav aria-label="Footer">
          <Link to="/play/clash">Fight</Link>
          <Link to="/play/rooms">Rooms</Link>
          <Link to="/play/royale">Royale</Link>
          <Link to="/play/squads">
            Squads
          </Link>
          <Link to="/leaderboard">
            Ranks
          </Link>
          <a href="https://drand.love" target="_blank" rel="noreferrer">
            drand ↗
          </a>
          <a href="https://stellar.expert/explorer/testnet" target="_blank" rel="noreferrer">
            stellar.expert ↗
          </a>
        </nav>
        <span>Testnet only · MIT · <a className="lx-link" href="https://github.com/nickthelegend/dohyo" target="_blank" rel="noreferrer">GitHub ↗</a></span>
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
        <OnNow />
        <PriceBand />
        <Modes />
        <Live />
        <OneFight />
        <Proof />
        <Questions />
        <Final />
      </main>
      <Footer />
    </div>
  );
}
