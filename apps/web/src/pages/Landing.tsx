/**
 * The landing page: Clashy's landing (projects/clashy/landing: top nav, floating pill nav, the inline-art
 * headline over a product card, "Get matched. Make the call. Win at the bell.", the coloured feature rail,
 * the arena, the mode marquee, the join band and the art-grid footer) with Agon's own art. Every number
 * and player on it is read from the contracts on Stellar testnet; illustrations are labelled.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { DEPLOYMENT, TESTNET, contractUrl, priceToNumber, statusOf, stroopsToXlm } from "@agon/sdk";
import { usePoll, useNow, short } from "../lib/hooks";
import { agon, phaseOf, rankPlayers, useClashes, useRoyales } from "../lib/arena";
import { useNames, nameOf } from "../components/common";
import { scriptedKind } from "../lib/demo";
import { VersusRow } from "../components/clash-bits";
import { Wordmark } from "../components/shell";
import { ART, Avatar, AVATARS, CoinToken, RANKS } from "../components/ui";
import "../landing.css";

const LINKS: [string, string][] = [
  ["How it works", "#how"],
  ["Features", "#features-rail"],
  ["Arena", "#arena"],
  ["Contracts", "#contracts"],
];

function TopNav() {
  return (
    <header className="topnav">
      <div className="wrap topnav-in">
        <span className="brand">
          <Wordmark size={26} />
        </span>
        <nav className="topnav-links" aria-label="Sections">
          {LINKS.map(([l, h]) => (
            <a key={l} href={h}>
              {l}
            </a>
          ))}
        </nav>
        <Link className="btn btn-white btn-sm" to="/home">
          Open the app
        </Link>
      </div>
    </header>
  );
}

/** Clashy's floating pill nav: shows once the hero is passed, and only while scrolling up. */
function FloatNav() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const on = () => {
      const y = window.scrollY;
      if (y <= 640) setShow(false);
      else if (y < last - 4) setShow(true);
      else if (y > last + 4) setShow(false);
      last = y;
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <nav className="floatnav" aria-label="Quick navigation" aria-hidden={!show} style={{ transform: `translateY(${show ? 0 : -90}px)`, opacity: show ? 1 : 0, transition: "transform .35s cubic-bezier(.22,1,.36,1), opacity .25s", pointerEvents: show ? "auto" : "none" }}>
      <a href="#top" className="floatnav-brand" aria-label="Back to top" tabIndex={show ? 0 : -1}>
        <img src={ART.mark} alt="" width={22} height={22} />
      </a>
      <span className="floatnav-sep" />
      {LINKS.slice(0, 3).map(([l, h]) => (
        <a key={l} href={h} className="floatnav-link" tabIndex={show ? 0 : -1}>
          {l}
        </a>
      ))}
      <Link to="/play/clash" className="floatnav-cta" tabIndex={show ? 0 : -1}>
        Clash now
      </Link>
    </nav>
  );
}

function Tile({ src, bg, i }: { src: string; bg: string; i: number }) {
  return (
    <span className="htile rise" style={{ background: bg, ["--i" as string]: i }} aria-hidden="true">
      <img src={src} alt="" width={96} height={96} />
    </span>
  );
}

function Hero() {
  return (
    <section className="hero" id="top">
      <div className="wrap hero-in">
        <h1 className="hero-h">
          Clash <Tile src={ART.clash} bg="#AB9FF2" i={1} /> 1v1.
          <br />
          Squad <Tile src={ART.mascot} bg="#F0468C" i={2} /> up.
          <br />
          Win <Tile src={ART.trophy} bg="#FFC94A" i={3} /> on chain.
        </h1>
        <p className="hero-sub">
          <b style={{ color: "var(--ink)" }}>Every move is a real trade call.</b> Agon is a PvP price game on Stellar: back a coin, call it up or down, and fight a friend, a room or a sixteen-player royale. Reflector's prices settle it inside the contract.
        </p>
        <div className="hero-ctas">
          <Link className="btn btn-primary" to="/play/clash">
            Find a rival
            <span className="arrow" aria-hidden="true">
              →
            </span>
          </Link>
          <a className="btn btn-ghost" href="#how">
            <span className="play" aria-hidden="true">
              ▶
            </span>
            See how it works
          </a>
        </div>
        <p className="hero-note">Stellar testnet only: testnet XLM, a passkey account, no seed phrase, no extension.</p>
        <HeroCard />
      </div>
    </section>
  );
}

/** Clashy's hero product card, showing the newest clash on the Clash contract. */
function HeroCard() {
  const now = useNow();
  const names = useNames();
  const list = useClashes(0, 30_000);
  const c = (list.data ?? []).find((x) => ["live", "open", "waiting"].includes(phaseOf(x, now))) ?? list.data?.[0];
  const last = usePoll(() => (c ? agon.oracle.last(c.a.market) : Promise.resolve(null)), [c?.a.market.symbol], 60_000);
  const ph = c ? phaseOf(c, now) : null;
  const bOpen = c && c.b_open && !c.joiner;
  return (
    <div className="hcard-stage rise" style={{ ["--i" as string]: 4 }}>
      <div className="hcard-back" aria-hidden="true">
        <img className="hcard-duo cover" src={ART.hero} alt="" width={1300} height={1237} />
      </div>
      <div className="hcard">
        <div className="hcard-top">
          <span className="chip">
            <img src={ART.clash} alt="" width={20} height={20} /> {c ? `clash #${c.id} · ${ph === "won" ? "settled" : ph}` : "clash"}
          </span>
          <span className="sample">Read from the Clash contract</span>
        </div>
        {list.error && !list.data ? (
          <h3 className="hcard-title">Couldn't read testnet right now.</h3>
        ) : !c ? (
          <h3 className="hcard-title">{list.data ? "No clashes yet. Open the first one." : "Reading testnet…"}</h3>
        ) : (
          <>
            <h3 className="hcard-title">
              {c.a.market.symbol} {c.a.up ? "up" : "down"} vs {bOpen ? "an open corner" : `${c.b.market.symbol} ${c.b.up ? "up" : "down"}`}.
            </h3>
            <div className="hcard-who">
              <Avatar address={c.creator} size={26} />
              {c.joiner && <Avatar address={c.joiner} size={26} />}
              <span>
                <b>{nameOf(names, c.creator)}</b> vs <b>{c.joiner ? nameOf(names, c.joiner) : "open seat"}</b> · {c.rounds * 5} min
              </span>
            </div>
            <div className="hcard-picks">
              <div className="pick on">
                <span>
                  <CoinToken sym={c.a.market.symbol} size={18} /> {c.a.up ? "▲ Up" : "▼ Down"}
                </span>
                <span className="num">{last.data ? `$${priceToNumber(last.data.price).toPrecision(6)}` : <span className="cents">…</span>}</span>
              </div>
              <div className="pick">
                <span>
                  {bOpen ? <img src={ART.radar} alt="" width={18} height={18} /> : <CoinToken sym={c.b.market.symbol} size={18} />} {bOpen ? "Any coin" : c.b.up ? "▲ Up" : "▼ Down"}
                </span>
                <span className="cents">{bOpen ? "challenger picks" : c.b.market.symbol === c.a.market.symbol ? "same coin" : c.b.market.symbol}</span>
              </div>
              <div className="hcard-pot">
                <b>
                  {stroopsToXlm(c.stake * 2n, 0)} <small>XLM</small>
                </b>
                <span>pot · Reflector settles it</span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const STEPS = [
  { k: "Match", t: "Get matched.", d: "Open a clash and send the link, or take an open one. Both corners lock the same testnet XLM in the Clash contract.", art: ART.radar, bg: "#AB9FF2" },
  { k: "Call", t: "Make the call.", d: "Back a coin and call it up or down: the same coin as your rival, or a different one. Joining closes before the start price exists.", art: ART.clash, bg: "#F0468C" },
  { k: "Bell", t: "Win at the bell.", d: "Fights run on Reflector's 5-minute boundaries. The contract reads both prices itself; the better signed % move takes the pot.", art: ART.trophy, bg: "#FFC94A" },
];

function How() {
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setStep((s) => (s + 1) % 3), 5000);
    return () => clearInterval(t);
  }, [auto]);
  const s = STEPS[step];
  return (
    <section id="how" className="how">
      <div className="wrap how-head">
        <h2>
          Get matched. Make the call.
          <br />
          Win at the bell.
        </h2>
        <p>Lock, call, the bell, the payout. Every step is a Soroban call you can open on stellar.expert.</p>
      </div>
      <div className="wrap">
        <div style={{ display: "flex", justifyContent: "center", marginTop: 30 }}>
          <div className="seg3" role="tablist" aria-label="Steps">
            {STEPS.map((x, i) => (
              <button
                key={x.k}
                role="tab"
                aria-selected={i === step}
                aria-controls="how-panel"
                onClick={() => {
                  setAuto(false);
                  setStep(i);
                }}
              >
                {x.k}
              </button>
            ))}
          </div>
        </div>
        <div className="how-stage2" id="how-panel" role="tabpanel">
          <div className="how-callout" style={{ background: s.bg }} key={step}>
            <img className="rise" src={s.art} alt="" width={120} height={120} />
            <span className="label">
              0{step + 1} · {s.k}
            </span>
            <h3>{s.t}</h3>
            <p>{s.d}</p>
          </div>
          <div className="how-screen">{step === 0 ? <ScreenMatch /> : step === 1 ? <ScreenCall /> : <ScreenBell />}</div>
        </div>
      </div>
    </section>
  );
}

function ScreenMatch() {
  const now = useNow();
  const list = useClashes(0, 30_000);
  const open = (list.data ?? []).filter((c) => phaseOf(c, now) === "open").slice(0, 3);
  const recent = (list.data ?? []).slice(0, 3);
  const rows = open.length ? open : recent;
  return (
    <>
      <div className="label" style={{ color: "var(--muted)" }}>{open.length ? "Open challenges · testnet" : "Newest clashes · testnet"}</div>
      {list.error && !list.data ? <p style={{ color: "var(--muted)" }}>Couldn't read the Clash contract.</p> : rows.map((c) => <VersusRow key={String(c.id)} c={c} now={now} />)}
      {list.data && !rows.length && <p style={{ color: "var(--muted)" }}>No clashes on the contract yet.</p>}
    </>
  );
}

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

function ScreenCall() {
  const p = usePoll(() => agon.oracle.history({ feed: 0, symbol: "XLM" }, 2), [], 60_000);
  const [a, b] = p.data ?? [];
  const chg = a && b ? ((Number(a.price) - Number(b.price)) / Number(b.price)) * 100 : null;
  return (
    <>
      <div className="label" style={{ color: "var(--muted)" }}>Your coin · Reflector testnet</div>
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 8 }}>
        <CoinToken sym="XLM" size={56} />
        <div>
          <div style={{ fontFamily: "var(--display)", fontSize: 40, lineHeight: 1.05 }} className="num">
            {a ? `$${priceToNumber(a.price).toPrecision(5)}` : p.error ? "—" : "…"}
          </div>
          <div className={chg === null ? "" : chg >= 0 ? "up" : "down"} style={{ fontSize: 14 }}>
            {chg === null ? (p.error ? "Reflector read failed" : " ") : `${chg >= 0 ? "+" : "−"}${Math.abs(chg).toFixed(3)}% in the last 5 min`}
          </div>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: "auto" }}>
        <Link to="/play/clash" className="btn" style={{ background: "var(--up)", color: "#04170a", padding: "0 18px" }}>
          ▲ Up
        </Link>
        <Link to="/play/clash" className="btn" style={{ background: "#d92b22", color: "#fff", padding: "0 18px" }}>
          ▼ Down
        </Link>
      </div>
      <span className="sample">Buttons open the clash lobby; nothing is signed here.</span>
    </>
  );
}

function ScreenBell() {
  const now = useNow();
  const list = useClashes(0, 30_000);
  const done = (list.data ?? []).filter((c) => ["won", "draw", "void"].includes(phaseOf(c, now))).slice(0, 3);
  return (
    <>
      <div className="label" style={{ color: "var(--muted)" }}>Settled at the bell · testnet</div>
      {done.map((c) => (
        <VersusRow key={String(c.id)} c={c} now={now} />
      ))}
      {list.data && !done.length && <p style={{ color: "var(--muted)" }}>No settled clashes yet.</p>}
      {list.error && !list.data && <p style={{ color: "var(--muted)" }}>Couldn't read the Clash contract.</p>}
    </>
  );
}

/** Live totals and prices (where Clashy has its waitlist). */
function Stats() {
  const s = usePoll(
    async () => {
      const [clashes, rooms, royales] = await Promise.all([agon.clash.count(), agon.rooms.rooms(0, 50), agon.royale.list(0n, 20)]);
      const royaleMax = royales.reduce((m, r) => (Number(r.id) > m ? Number(r.id) : m), 0);
      return { clashes: Number(clashes), rooms: rooms.length, royales: royaleMax };
    },
    [],
    60_000,
  );
  const prices = usePrices();
  const cells: [string, number | undefined, string, string][] = [
    ["clashes opened", s.data?.clashes, "1v1 escrows on the Clash contract", ART.clash],
    ["rooms", s.data?.rooms, "parimutuel markets on Rooms", ART.rooms],
    ["royales", s.data?.royales, "drand-dealt brackets on Royale", ART.royale],
  ];
  return (
    <section className="stats-sec" aria-labelledby="stats-h">
      <div className="wrap">
        <div className="sec-head">
          <span className="label you">Live on Stellar testnet</span>
          <h2 id="stats-h">Read from the chain, right now.</h2>
          <p>Counts come from the three contracts; prices are Reflector's latest 5-minute records.</p>
        </div>
        <div className="stat-grid">
          {cells.map(([k, v, sub, art]) => (
            <div key={k} className="stat-cell">
              <img src={art} alt="" width={64} height={64} />
              <div>
                <b>{v === undefined ? (s.error ? "—" : "…") : v}</b>
                <span>{s.error && v === undefined ? "couldn't read the contract" : `${k} · ${sub}`}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="price-grid" aria-label="Reflector prices on testnet">
          {BOARD.map((sym) => {
            const p = prices.data?.find((x) => x.s === sym);
            const chg = p?.now && p?.prev ? ((Number(p.now.price) - Number(p.prev.price)) / Number(p.prev.price)) * 100 : null;
            return (
              <div key={sym} className="price-cell">
                <div className="top">
                  <CoinToken sym={sym} size={22} /> {sym}
                </div>
                <div className="p">{p?.now ? `$${priceToNumber(p.now.price).toPrecision(5)}` : prices.error ? "—" : "…"}</div>
                <div className={chg === null ? "" : chg >= 0 ? "up" : "down"} style={{ fontSize: 12.5, color: chg === null ? "var(--dim)" : undefined }}>
                  {chg === null ? (prices.error ? "read failed" : "5-min change") : `${chg >= 0 ? "+" : "−"}${Math.abs(chg).toFixed(3)}%`}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/** Clashy's coloured feature rail; pinned and scrolled sideways on wide screens. */
function Rail() {
  const now = useNow();
  const names = useNames();
  const clashes = useClashes(0, 60_000);
  const royales = useRoyales(0, 60_000);
  const top = rankPlayers(clashes.data ?? [], royales.data ?? []).filter((p) => p.wins + p.royales > 0).slice(0, 3);
  const openRoyale = (royales.data ?? []).find((r) => statusOf(r.status) === "Open" && now < Number(r.start_ts));
  const cards: { n: string; label: string; title: string; body: string; bg: string; ink: string; ui: React.ReactNode }[] = [
    {
      n: "01",
      label: "Squads",
      title: "Three passkeys. One vault.",
      body: "A squad shares an OpenZeppelin smart account that needs two of its three passkeys to move. It opens and joins clashes as one corner.",
      bg: "#F0468C",
      ink: "#160F33",
      ui: (
        <div style={{ display: "grid", gap: 10 }}>
          <img src={ART.crest} alt="" width={150} height={150} style={{ margin: "0 auto" }} />
          <div className="ui-tugn" style={{ justifyContent: "center", gap: 10, display: "flex" }}>
            <span>2 of 3 signatures move the stake</span>
          </div>
        </div>
      ),
    },
    {
      n: "02",
      label: "The arena",
      title: "Four ways to fight.",
      body: "1v1 clashes, trading rooms every 5, 15 or 60 minutes, sixteen-player royales and squad fights. All settled by Reflector.",
      bg: "#AB9FF2",
      ink: "#160f33",
      ui: (
        <div className="ui-modes">
          {[
            [ART.clash, "Clash"],
            [ART.rooms, "Rooms"],
            [ART.royale, "Royale"],
            [ART.squads, "Squads"],
          ].map(([a, n]) => (
            <div key={n} className="ui-mode">
              <img src={a} alt="" width={72} height={72} />
              <span>{n}</span>
            </div>
          ))}
        </div>
      ),
    },
    {
      n: "03",
      label: "Royale",
      title: "Last one standing.",
      body: "drand deals each fighter a coin after joining closes; the worst move is knocked out at every 5-minute bell.",
      bg: "#FFC94A",
      ink: "#1a1405",
      ui: (
        <div className="ui-streak">
          <div className="ui-streak-top">
            <b>{openRoyale ? `${openRoyale.entries.length}/${openRoyale.max_players}` : "16"}</b>
            <span>{openRoyale ? `seats taken in royale #${openRoyale.id}` : "seats at most"}</span>
            <img src={ART.royale} alt="" width={84} height={84} />
          </div>
          <span className="ui-note">{openRoyale ? "Live from the Royale contract" : "No royale is open right now"}</span>
        </div>
      ),
    },
    {
      n: "04",
      label: "Your rank",
      title: "Climb six tiers.",
      body: "Bronze to Diamond, by on-chain wins. Nothing to grind off-chain: the contracts keep every record.",
      bg: "#C9C2FF",
      ink: "#16123a",
      ui: (
        <div className="ui-ranks six">
          {RANKS.map((r, i) => (
            <div key={r.t} className={`ui-rank${i === RANKS.length - 1 ? " top" : ""}`}>
              <img src={`/art/rank-${r.t}.webp`} alt="" width={64} height={64} />
              <span>{r.label}</span>
            </div>
          ))}
        </div>
      ),
    },
    {
      n: "05",
      label: "Session keys",
      title: "Bet every round. No prompts.",
      body: "A 2-hour key on your own smart account that can only bet in Rooms. It can't withdraw, transfer, or touch clashes and vaults.",
      bg: "#FFF3DF",
      ink: "#1b1a24",
      ui: (
        <div className="ui-chat">
          {["Bet Up or Down in any room", "Expires at its ledger", "Can't withdraw or transfer"].map((t, i) => (
            <div key={t} className="msg">
              <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: 15, display: "grid", placeItems: "center", background: i < 2 ? "#30d158" : "#ff453a", color: "#160F33", fontWeight: 700, flex: "none" }}>
                {i < 2 ? "✓" : "✕"}
              </span>
              <p>{t}</p>
            </div>
          ))}
        </div>
      ),
    },
    {
      n: "06",
      label: "Leaderboard",
      title: "Top the board.",
      body: "Points from settled clashes and royales only. These are the current leaders on testnet.",
      bg: "#16161a",
      ink: "#f5f5f7",
      ui: (
        <div className="ui-podium">
          {[1, 0, 2].map((i) => {
            const p = top[i];
            return (
              <div key={i} className="ui-pod">
                {p ? <Avatar address={p.player} size={56} /> : <img className="ui-pod-av" src={AVATARS[i]} alt="" width={56} height={56} style={{ opacity: 0.3 }} />}
                <span style={{ fontSize: 12, maxWidth: 86, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p ? `${nameOf(names, p.player)}${scriptedKind(p.player) ? " · demo" : ""}` : "open"}</span>
                <i style={{ height: [100, 70, 50][i] }} />
              </div>
            );
          })}
        </div>
      ),
    },
  ];
  // Clashy pins the rail on wide screens and slides the cards sideways as you scroll; phones and reduced
  // motion get a plain swipeable row.
  const sec = useRef<HTMLElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [dist, setDist] = useState(0);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    const measure = () => {
      const on = window.innerWidth > 900 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setPinned(on);
      if (row.current) setDist(Math.max(0, row.current.scrollWidth - (window.innerWidth - row.current.getBoundingClientRect().left) + 48));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  useEffect(() => {
    if (!pinned) {
      if (row.current) row.current.style.transform = "";
      if (head.current) head.current.style.opacity = "";
      return;
    }
    const on = () => {
      const el = sec.current;
      if (!el || !row.current) return;
      const r = el.getBoundingClientRect();
      const total = r.height - window.innerHeight;
      const v = total > 0 ? Math.min(1, Math.max(0, -r.top / total)) : 0;
      const x = Math.min(1, Math.max(0, (v - 0.05) / 0.9));
      row.current.style.transform = `translateX(${-x * dist}px)`;
      if (head.current) head.current.style.opacity = String(1 - Math.min(1, Math.max(0, (v - 0.12) / 0.2)));
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [pinned, dist]);
  return (
    <section id="features-rail" ref={sec} className={`frail${pinned ? " pinned" : ""}`} style={pinned ? { height: `calc(100vh + ${dist}px)` } : undefined}>
      <div className="rail-sticky">
        <div className="rail-head" ref={head}>
          <h2>
            Duels are better
            <br />
            with friends.
            <br />
            <span>Squads, royales and your rank.</span>
          </h2>
          <p>Everything around the clash that keeps you coming back.</p>
        </div>
        <div className="rail-row" ref={row} tabIndex={pinned ? undefined : 0} aria-label="Features">
          {cards.map((c) => (
            <article key={c.n} className="rcard" style={{ background: c.bg, color: c.ink }}>
              <span className="label rcard-l">
                {c.n} <b>{c.label}</b>
              </span>
              <h3>{c.title}</h3>
              <p>{c.body}</p>
              <div className="rcard-ui">{c.ui}</div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function Arena() {
  const now = useNow();
  const list = useClashes(0, 20_000);
  const live = (list.data ?? []).filter((c) => ["live", "waiting", "open"].includes(phaseOf(c, now)));
  const rows = (live.length ? live : list.data ?? []).slice(0, 5);
  return (
    <section id="arena" className="arena-sec">
      <div className="wrap">
        <div className="sec-head">
          <span className="label you">The arena · live on testnet</span>
          <h2>Watch a clash. Then take one.</h2>
          <p>The newest fights on the Clash contract. Ada, Bo and Cy are demo players driven by Agon's browser script; everyone else is a real passkey account.</p>
        </div>
        <div className="arena-card">
          {list.error && !list.data ? <p style={{ color: "var(--muted)", padding: 12 }}>Couldn't read the Clash contract: {list.error}</p> : null}
          {!list.data && !list.error && <div className="skel" style={{ height: 240, borderRadius: 20 }} />}
          {rows.map((c) => (
            <VersusRow key={String(c.id)} c={c} now={now} />
          ))}
          {list.data && !rows.length && <p style={{ color: "var(--muted)", padding: 12 }}>No clashes yet.</p>}
          <div style={{ display: "flex", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
            <Link to="/play/clash" className="btn btn-primary" style={{ flex: 1 }}>
              Open a clash
              <span className="arrow" aria-hidden="true">
                →
              </span>
            </Link>
            <Link to="/play/rooms" className="btn btn-dark" style={{ flex: 1 }}>
              Bet a room round
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

const MODES: { art: string; name: string; line: string; tint: string; tag: string }[] = [
  { art: ART.clash, name: "Clash", line: "Two corners, equal stakes, one Reflector start and end price each.", tint: "#1b1630", tag: "Live on testnet" },
  { art: ART.rooms, name: "Rooms", line: "Up or down every 5, 15 or 60 minutes. Winners split the pool.", tint: "#3a1230", tag: "Live on testnet" },
  { art: ART.royale, name: "Royale", line: "Up to 16 fighters, coins dealt by drand, one knockout per bell.", tint: "#3a2a0c", tag: "Live on testnet" },
  { art: ART.squads, name: "Squads", line: "A 2-of-3 passkey vault that fights as one corner.", tint: "#10284a", tag: "Live on testnet" },
  { art: ART.trophy, name: "Leaderboard", line: "Points from settled results only.", tint: "#1b1630", tag: "Live on testnet" },
  { art: ART.radar, name: "Session keys", line: "Bet every round without a passkey prompt; the key can't withdraw.", tint: "#3a1230", tag: "Live on testnet" },
];

function Break() {
  const [still, setStill] = useState(false);
  useEffect(() => setStill(window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  return (
    <section className="break" id="modes">
      <div className="wrap break-in">
        <h2>
          Stop fighting the house.
          <br />
          <span>Fight your friends.</span>
        </h2>
        <p>Price games usually put you against a house pool that keeps your loss. On Agon a person sits on the other side, the contracts hold the stakes, and Reflector's prices decide. Agon only keeps score. Testnet XLM only: nothing here is real money.</p>
      </div>
      <div className={`modes${still ? " still" : ""}`}>
        <div className="modes-track">
          {(still ? MODES : [...MODES, ...MODES]).map((m, i) => (
            <article key={i} className="mode" style={{ background: m.tint }} aria-hidden={i >= MODES.length ? true : undefined}>
              <img className="mode-art" src={m.art} alt="" width={640} height={360} loading="lazy" />
              <div className="mode-tx">
                <div className="mode-top">
                  <h3>{m.name}</h3>
                  <span className="mode-tag live">{m.tag}</span>
                </div>
                <p>{m.line}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

const FAQ: [string, string][] = [
  ["Is this real money?", "No. Agon runs on Stellar testnet only. Stakes are testnet XLM from Friendbot, and every action is still a real Soroban transaction you can open on stellar.expert."],
  ["Who decides who won?", "The contract does. At settlement it calls Reflector's price(asset, timestamp) for the exact start and end boundaries. Nobody submits a price, and anyone can call settle."],
  ["What if the oracle misses a boundary?", "Then there is no fair result, so both corners are refunded. The fight shows as void."],
  ["How does Royale stay fair?", "Fighters are dealt their coins from a drand quicknet round published after entries close, checked on chain through Lathra's BLS beacon contract."],
  ["What can a session key do?", "Only place Rooms bets from your account, until the expiry you chose. It cannot withdraw, transfer, or touch Clash, Royale or squad vaults. Your smart account enforces that rule, not Agon."],
  ["Who pays the fees?", "Agon's relay pays testnet fees for calls to the Clash, Rooms and Royale contracts, XLM transfers, OpenZeppelin account deploys, and your account's own admin calls such as adding a session key. Your passkey still signs every authorisation."],
  ["Who are Ada, Bo and Cy?", "Demo players. Agon's browser script (pnpm demo) drives them through real transactions so the arena isn't empty; the app labels them as demo players everywhere they appear."],
];

function Questions() {
  return (
    <section className="arena-sec" id="contracts">
      <div className="wrap">
        <div className="sec-head">
          <span className="label you">Questions</span>
          <h2>No house. No trusted server.</h2>
        </div>
        <div className="faq-grid">
          <div className="faq">
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
          <div className="contracts" aria-label="Contracts on testnet">
            <div className="label" style={{ color: "var(--muted)", borderBottom: "1px solid var(--line)" }}>
              Live on testnet
            </div>
            {[
              ["Clash", DEPLOYMENT.clash],
              ["Rooms", DEPLOYMENT.rooms],
              ["Royale", DEPLOYMENT.royale],
              ["Demo squad vault (2-of-3)", "CB4GWBDOCXPRJPFVBALBRFVDLVV7UEBXBJ2V6RDE2WAMVVHICPKQJSZE"],
              ["Reflector crypto", TESTNET.feeds.crypto],
              ["Reflector FX + gold", TESTNET.feeds.fx],
              ["drand beacon (Lathra)", TESTNET.beacon],
              ["OZ WebAuthn verifier", TESTNET.oz.webauthnVerifier],
            ]
              .filter(([, id]) => !!id)
              .map(([n, id]) => (
                <div key={n}>
                  <span>{n}</span>
                  <a href={contractUrl(id!)} target="_blank" rel="noreferrer">
                    {short(id!, 6)} ↗
                  </a>
                </div>
              ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Join() {
  return (
    <section className="join" id="join">
      <div className="wrap join-in">
        <h2>
          Find your rival.
          <br />
          Make the first move.
        </h2>
        <div className="join-side">
          <p>Agon is live in your browser on Stellar testnet. Create a passkey account in one tap, get testnet XLM from Friendbot through the relay, and open your first clash.</p>
          <Link className="btn btn-primary" to="/play/clash">
            Find a rival
            <span className="arrow" aria-hidden="true">
              →
            </span>
          </Link>
          <span className="sample">Testnet XLM only. No deposits of real money.</span>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  const art: [number, number, string][] = [
    [4, 1, ART.clash],
    [12, 1, ART.royale],
    [5, 2, ART.crest],
    [1, 3, ART.trophy],
    [8, 3, ART.rooms],
    [11, 4, ART.mascot],
    [9, 4, ART.wave],
  ];
  return (
    <footer className="foot">
      <div className="foot-grid">
        {art.map(([c, r, n]) => (
          <img key={n} className="foot-art" src={n} alt="" width={96} height={96} loading="lazy" style={{ gridColumn: c, gridRow: r }} />
        ))}
        <div className="foot-brand">
          <Wordmark size={46} />
        </div>
        <div className="foot-links">
          <div>
            <span className="label">Play</span>
            <Link to="/play/clash">Clash</Link>
            <Link to="/play/rooms">Rooms</Link>
            <Link to="/play/royale">Royale</Link>
            <Link to="/play/squads">Squads</Link>
          </div>
          <div>
            <span className="label">Learn</span>
            <a href="#how">How it works</a>
            <a href="#features-rail">Features</a>
            <a href="#contracts">Contracts</a>
          </div>
          <div>
            <span className="label">You</span>
            <Link to="/me">Profile</Link>
            <Link to="/leaderboard">Leaderboard</Link>
            <Link to="/home">Open the app</Link>
          </div>
          <div>
            <span className="label">Built on</span>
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
        </div>
        <div className="foot-q">
          <p>Clash 1v1. Squad up. Win on chain.</p>
        </div>
      </div>
      <div className="wrap foot-fine">
        <span>Agon · Stellar Hacks: Full Orbit · Stellar testnet only, no real money · MIT</span>
        <span>Prices: Reflector. Randomness: drand quicknet via Lathra's beacon. UI ported from Clashy; art generated with ChatGPT.</span>
      </div>
    </footer>
  );
}

export default function Landing() {
  return (
    <div className="lp">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <TopNav />
      <FloatNav />
      <main id="main">
        <Hero />
        <How />
        <Stats />
        <Rail />
        <Arena />
        <Break />
        <Questions />
        <Join />
      </main>
      <Footer />
    </div>
  );
}
