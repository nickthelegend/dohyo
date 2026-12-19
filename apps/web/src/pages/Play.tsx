/**
 * Play: Clashy's Arena tab (app/src/app/(tabs)/arena.tsx) as Agon's hub, and Clashy's game screens as the
 * four lobbies: /play/clash (Clashy's Clash screen), /play/rooms (built in the same language), /play/royale
 * (Clashy's Royale host) and /play/squads (Clashy's Squads tab). Every list reads the contracts.
 */
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { FIGHT_MARKETS, RESOLUTION, market, nextBoundary, priceToNumber, statusOf, stroopsToXlm, xlmToStroops, resultOf, type Room, type Royale } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { usePoll, useNow, utc, clock } from "../lib/hooks";
import { agon, allClashes, phaseOf, rankPlayers, useClashes, useRoyales } from "../lib/arena";
import { AccountGate, CoinPicker, ErrorBox, SignNote, Who, useNames, nameOf } from "../components/common";
import { VersusRow } from "../components/clash-bits";
import { ART, Avatar, BackBtn, BalancePill, Chips, Choice, CoinToken, DirPick, LiveDot, Pending, SectionHead, Seg, SkeletonRows } from "../components/ui";
import Squads from "./Squads";
import { scriptedKind } from "../lib/demo";
import { MLink, m, reveal, usePress } from "../components/motion";

const TABS = ["clash", "rooms", "royale", "squads"] as const;
type TabName = (typeof TABS)[number];

export default function Play() {
  const { tab } = useParams();
  if (!tab) return <Arena />;
  const t = (TABS as readonly string[]).includes(tab) ? (tab as TabName) : "clash";
  if (t === "clash") return <ClashLobby />;
  if (t === "rooms") return <RoomsLobby />;
  if (t === "royale") return <RoyaleHost />;
  return <Squads />;
}

function Top({ back = "/play" }: { back?: string }) {
  const w = useWallet();
  return (
    <div className="title-row">
      <BackBtn to={back} />
      <BalancePill balance={w.balance} signedIn={!!w.address} />
    </div>
  );
}

/* ------------------------------ the Arena (Clashy's Play tab) ------------------------------ */

function Arena() {
  const w = useWallet();
  const now = useNow();
  const list = useClashes(w.activity.length);
  const board = usePoll(async () => rankPlayers(await allClashes(), await agon.royale.list(0n, 20)), [], 60_000);
  const rooms = usePoll(() => agon.rooms.rooms(0, 25), [], 60_000);
  const royales = useRoyales();
  const all = list.data ?? [];
  const waiting = all.filter((c) => phaseOf(c, now) === "open").length;
  const live = all.filter((c) => phaseOf(c, now) === "live");
  const settled = all.filter((c) => ["won", "draw", "void"].includes(phaseOf(c, now))).slice(0, 6);
  const openRoyales = (royales.data ?? []).filter((r) => statusOf(r.status) === "Open" && now < Number(r.start_ts)).length;
  const top = (board.data ?? []).filter((p) => p.wins + p.royales > 0).slice(0, 3);
  return (
    <div className="page">
      <div className="title-row rise">
        <h1 className="t-title">Play</h1>
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>

      <Link to="/play/clash" className="hero-card rise" style={{ marginTop: 16, ["--i" as string]: 1 }}>
        <img className="hc-art float" src={ART.clash} alt="" width={118} height={118} />
        <div className="hc-body">
          <div className="t-small row" style={{ gap: 6, fontWeight: 700, letterSpacing: 0.6 }}>
            {waiting ? (
              <>
                <LiveDot /> <span className="down">{waiting} WAITING</span>
              </>
            ) : (
              "1 V 1"
            )}
          </div>
          <div className="hc-title">Clash</div>
          <p className="hc-sub">Back a coin, call it up or down. Reflector's price at the bell decides who takes the pot.</p>
        </div>
        <div className="hc-actions">
          <span className="btn opp">Find a rival · from 1 XLM</span>
        </div>
      </Link>

      <Link to="/play/rooms" className="hero-card war rise" style={{ marginTop: 10, ["--i" as string]: 2 }}>
        <img className="hc-art float" src={ART.rooms} alt="" width={118} height={118} />
        <div className="hc-body">
          <div className="t-small" style={{ fontWeight: 700, letterSpacing: 0.6, color: "var(--gold-ink)" }}>
            TRADING ROOMS{rooms.data ? ` · ${rooms.data.length} OPEN` : ""}
          </div>
          <div className="hc-title">Rooms</div>
          <p className="hc-sub">Up or down every 5, 15 or 60 minutes. Winners split the pool; a session key plays every round without a prompt.</p>
        </div>
        <div className="hc-actions">
          <span className="btn">Bet the next round</span>
        </div>
      </Link>

      <div className="grid2 rise" style={{ marginTop: 10, ["--i" as string]: 3 }}>
        <Link to="/play/royale" className="tile">
          <div className="tile-art">
            <img src={ART.royale} alt="" width={96} height={96} />
          </div>
          <div className="tile-title gold">Royale</div>
          <div className="tile-line">Up to 16 players</div>
          <div className="tile-sub">{openRoyales ? `${openRoyales} open · ` : ""}last one standing</div>
        </Link>
        <Link to="/play/squads" className="tile">
          <div className="tile-art">
            <img src={ART.squads} alt="" width={96} height={96} />
          </div>
          <div className="tile-title brand-soft">Squads</div>
          <div className="tile-line">2-of-3 passkey vault</div>
          <div className="tile-sub">Fight as one corner</div>
        </Link>
      </div>

      <Link to="/leaderboard" className="strip gold rise" style={{ marginTop: 10, ["--i" as string]: 4 }}>
        <img className="art" src={ART.trophy} alt="" width={64} height={64} />
        <span className="grow">
          <span className="s-title" style={{ display: "block" }}>Leaderboard</span>
          <span className="t-small" style={{ color: "#cdbb8a" }}>All-time · points from settled results</span>
        </span>
        <span className="chev">›</span>
      </Link>

      <SectionHead title="Live now" />
      {list.loading && !list.data ? (
        <SkeletonRows n={2} />
      ) : list.error && !list.data ? (
        <ErrorBox error={list.error} onRetry={list.reload} />
      ) : live.length ? (
        live.slice(0, 4).map((c, i) => <VersusRow key={String(c.id)} c={c} now={now} i={i} />)
      ) : (
        <div className="card flat">
          <div className="row" style={{ gap: 12 }}>
            <img src={ART.radar} alt="" width={44} height={44} />
            <p className="t-small grow">No clash is live right now. Open one and send the link to a friend, or bet the next round in a room.</p>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 12 }}>
            <Link to="/play/clash" className="btn white grow" style={{ height: 44, borderRadius: 22 }}>
              Open a clash
            </Link>
            <Link to="/play/rooms" className="btn ghost grow" style={{ height: 44, borderRadius: 22 }}>
              Join a room
            </Link>
          </div>
        </div>
      )}

      <SectionHead title="Top players" more="Leaderboard" to="/leaderboard" />
      {board.loading && !board.data ? (
        <SkeletonRows n={1} h={150} />
      ) : board.error && !board.data ? (
        <ErrorBox error={board.error} onRetry={board.reload} />
      ) : top.length ? (
        <div className="grid3">
          {top.map((p, i) => (
            <Link key={p.player} to={`/u/${p.player}`} className="card" style={{ textAlign: "center", padding: "14px 8px", background: i === 0 ? "var(--t-gold)" : undefined, border: i === 0 ? "1px solid var(--t-gold-line)" : "1px solid transparent" }}>
              <div className={i === 0 ? "gold" : "muted"} style={{ fontWeight: 600 }}>#{i + 1}</div>
              <div style={{ margin: "6px auto 0", width: 52 }}>
                <Avatar address={p.player} size={52} />
              </div>
              <div className="t-label lines-1" style={{ marginTop: 8 }}>
                <TopName a={p.player} />
              </div>
              <div className="t-small">
                {p.wins}W · {p.losses}L{p.royales ? ` · ${p.royales} royale` : ""}
              </div>
              {scriptedKind(p.player) && <span className="chip-tag demo" style={{ marginTop: 4, display: "inline-block" }}>{scriptedKind(p.player) === "demo" ? "demo player" : "probe"}</span>}
            </Link>
          ))}
        </div>
      ) : (
        <p className="t-small">Win a clash to rank.</p>
      )}

      <SectionHead title="Recent results" />
      {settled.length ? settled.map((c, i) => <VersusRow key={String(c.id)} c={c} now={now} i={i} />) : list.data ? <p className="t-small">No settled clashes yet.</p> : null}
    </div>
  );
}

function TopName({ a }: { a: string }) {
  const names = useNames();
  return <>{nameOf(names, a)}</>;
}

/* ------------------------------ Clash lobby (Clashy's Clash screen) ------------------------------ */

const STAKES = [1, 2, 5, 10];
const LENGTHS = [1, 2, 3, 6, 12];

function ClashLobby() {
  const w = useWallet();
  const nav = useNavigate();
  const now = useNow();
  const list = useClashes(w.activity.length);
  const [sym, setSym] = useState("XLM");
  const [up, setUp] = useState(true);
  const [mode, setMode] = useState<"open" | "mirror" | "pick">("mirror");
  const [oSym, setOSym] = useState("BTC");
  const [oUp, setOUp] = useState(false);
  const [stake, setStake] = useState(2);
  const [rounds, setRounds] = useState(1);
  const [invite, setInvite] = useState("");
  const start = nextBoundary(90, now);
  const pot = xlmToStroops(stake) * 2n;
  const all = list.data ?? [];
  const open = all.filter((c) => phaseOf(c, now) === "open");

  const submit = async () => {
    const a = { market: { feed: market(sym).feed, symbol: sym }, up };
    const b = mode === "open" ? undefined : mode === "mirror" ? { market: a.market, up: !up } : { market: { feed: market(oSym).feed, symbol: oSym }, up: oUp };
    const tx = await agon.clash.open({ creator: w.address!, a, b, stake: xlmToStroops(stake), startTs: start, rounds, invited: invite.trim() || undefined });
    const id = BigInt(resultOf<bigint>(tx));
    await w.send(tx, `Opened clash #${id}: ${sym} ${up ? "up" : "down"}, ${stake} XLM`);
    nav(`/clash/${id}`);
  };

  return (
    <div className="page narrow">
      <Top />
      <div className="row between top" style={{ marginTop: 10 }}>
        <div className="grow">
          <h1 className="t-title">Clash</h1>
          <p className="t-small" style={{ marginTop: 4 }}>
            Back a coin and call it. Your rival takes a corner; Reflector's prices at the bell decide.
          </p>
        </div>
        <span style={{ width: 92, height: 92, borderRadius: 22, background: "var(--s3)", display: "grid", placeItems: "center", flexShrink: 0 }}>
          <img src={ART.clash} alt="" width={78} height={78} />
        </span>
      </div>

      <div className="field-label">Your coin</div>
      <CoinPicker value={sym} onChange={setSym} label="Your coin" />
      <div className="field-label">Your call</div>
      <DirPick up={up} onChange={setUp} />

      <div className="field-label">Pick a game</div>
      <div role="radiogroup" aria-label="Your rival's corner">
        <Choice
          on={mode === "mirror"}
          onClick={() => setMode("mirror")}
          icon={<CoinToken sym={sym} size={34} />}
          title="Same coin"
          sub={`${sym} for both. They take ${up ? "down" : "up"}; the better call wins.`}
        />
        <Choice
          on={mode === "pick"}
          onClick={() => setMode("pick")}
          icon={
            <span className="coin-stack">
              <CoinToken sym={sym} size={30} />
              <CoinToken sym={oSym} size={30} />
            </span>
          }
          title="Coin clash"
          tag={<span className="chip-tag opp">you set theirs</span>}
          sub="Two coins. Best signed % move wins."
        />
        <Choice on={mode === "open"} onClick={() => setMode("open")} icon={<img src={ART.radar} alt="" width={40} height={40} />} title="Open corner" sub="The challenger picks any coin and call when they join." />
      </div>
      {mode === "pick" && (
        <div className="card" style={{ marginTop: 4 }}>
          <div className="t-label" style={{ marginBottom: 8 }}>
            Their coin and call
          </div>
          <CoinPicker value={oSym} onChange={setOSym} label="Their coin" />
          <div style={{ height: 10 }} />
          <DirPick up={oUp} onChange={setOUp} sm />
        </div>
      )}

      <div className="field-label">Length</div>
      <Seg sm label="Fight length" value={rounds} onChange={setRounds} items={LENGTHS.map((r) => ({ key: r, label: `${r * 5} min` }))} />

      <div className="field-label">
        Stake <span className="r">{w.address ? (w.balance === null ? "…" : `${stroopsToXlm(w.balance)} XLM in your account`) : "testnet XLM"}</span>
      </div>
      <Seg label="Stake" value={stake} onChange={setStake} items={STAKES.map((s) => ({ key: s, label: `${s} XLM` }))} />

      <details style={{ marginTop: 12 }}>
        <summary className="t-small" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>
          Invite one player only (optional)
        </summary>
        <input className="input" style={{ marginTop: 8 }} placeholder="C… or G… address" value={invite} onChange={(e) => setInvite(e.target.value)} aria-label="Invited address" />
      </details>

      <dl className="sum">
        <div>
          <dt>You put in</dt>
          <dd>{stake.toFixed(2)} XLM</dd>
        </div>
        <div>
          <dt>Winner takes</dt>
          <dd className="up">{stroopsToXlm(pot)} XLM</dd>
        </div>
        <div>
          <dt>Dead heat, no rival or no price</dt>
          <dd>Your stake comes back</dd>
        </div>
      </dl>

      <div style={{ marginTop: 14 }}>
        <AccountGate why="You need an account to open a challenge.">
          <button className="btn opp lg block" disabled={!!w.busy} onClick={() => submit().catch(w.report)}>
            {w.busy ? <span className="spinner" /> : null} Find a rival · {stake} XLM
          </button>
          <SignNote />
        </AccountGate>
      </div>
      <p className="note">
        Starts {utc(start)}, ends {utc(start + rounds * RESOLUTION)}: the Reflector boundaries. Each corner scores its coin's % move between them, flipped for a down call. The contract reads both prices itself.
      </p>

      <SectionHead title="Open clashes" more={open.length ? `${open.length} waiting` : undefined} />
      {list.loading && !list.data ? (
        <SkeletonRows n={2} />
      ) : list.error && !list.data ? (
        <ErrorBox error={list.error} onRetry={list.reload} />
      ) : open.length ? (
        open.map((c, i) => <VersusRow key={String(c.id)} c={c} now={now} i={i} />)
      ) : (
        <div className="card flat">
          <Pending art={ART.search} title="No open challenges" body="Yours will be the first one on the board. Share its link so a friend can take the other corner." />
        </div>
      )}
      <SectionHead title="All clashes" />
      {all.map((c) => (
        <VersusRow key={String(c.id)} c={c} now={now} />
      ))}
      {list.data && all.length === 0 && <p className="t-small">The contract has no clashes yet.</p>}
    </div>
  );
}

/* ------------------------------ Rooms lobby ------------------------------ */

const PERIODS = [0, 300, 900, 3600] as const;

function RoomsLobby() {
  const w = useWallet();
  const list = usePoll(() => agon.rooms.rooms(0, 25), [w.activity.length], 30_000);
  const [period, setPeriod] = useState<number>(0);
  const [sym, setSym] = useState<string>("");
  const all = list.data ?? [];
  const symbols = [...new Set(all.map((r) => r.market.symbol))].sort();
  const shown = all.filter((r) => (!period || Number(r.period) === period) && (!sym || r.market.symbol === sym));
  return (
    <div className="page">
      <Top />
      <div className="row between top" style={{ marginTop: 10 }}>
        <div className="grow">
          <h1 className="t-title">Rooms</h1>
          <p className="t-small" style={{ marginTop: 4 }}>
            Up or down on one market, a round every 5, 15 or 60 minutes. Winners split the whole pool pro rata.
          </p>
        </div>
        <span style={{ width: 92, height: 92, borderRadius: 22, background: "var(--s3)", display: "grid", placeItems: "center", flexShrink: 0 }}>
          <img src={ART.rooms} alt="" width={78} height={78} />
        </span>
      </div>
      <div className="cols" style={{ marginTop: 16 }}>
        <div>
          <Chips label="Round length" value={period} onChange={setPeriod} items={PERIODS.map((p) => ({ key: p, label: p ? `${p / 60} min` : `All · ${all.length}` }))} light />
          {symbols.length > 1 && (
            <div style={{ marginTop: 6 }}>
              <Chips label="Market" value={sym} onChange={setSym} items={[{ key: "", label: "All markets" }, ...symbols.map((m) => ({ key: m, label: <><CoinToken sym={m} size={18} /> {m}</> }))]} />
            </div>
          )}
          <div style={{ marginTop: 12 }}>
            {list.loading && !list.data ? (
              <SkeletonRows n={2} h={190} />
            ) : list.error ? (
              <ErrorBox error={list.error} onRetry={list.reload} />
            ) : all.length === 0 ? (
              <div className="card flat">
                <Pending art={ART.emptyRing} title="No rooms yet" body="Create the first room: one market, a round every 5, 15 or 60 minutes." />
              </div>
            ) : shown.length === 0 ? (
              <div className="card flat">
                <Pending art={ART.rooms} title="No rooms match" body="Nothing on chain with that length and market yet." action={<button className="btn sm ghost" onClick={() => { setPeriod(0); setSym(""); }}>Clear filters</button>} />
              </div>
            ) : (
              <div className="grid2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))" }}>
                {shown.map((r, i) => (
                  <RoomCard key={r.id} room={r} i={i} />
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="side">
          <AccountGate why="You need an account to create a room.">
            <CreateRoom />
          </AccountGate>
        </div>
      </div>
    </div>
  );
}

function RoomCard({ room, i = 0 }: { room: Room; i?: number }) {
  const now = useNow();
  const period = Number(room.period);
  const lock = Math.ceil((now + 1) / period) * period;
  const round = usePoll(() => agon.rooms.round(room.id, lock), [room.id, lock], 20_000);
  const hist = usePoll(() => agon.oracle.history(room.market, 2), [room.market.symbol], 60_000);
  const [p0, p1] = hist.data ?? [];
  const change = p0 && p1 ? ((Number(p0.price) - Number(p1.price)) / Number(p1.price)) * 100 : undefined;
  const up = round.data ? Number(round.data.up_pool) / 1e7 : 0;
  const dn = round.data ? Number(round.data.down_pool) / 1e7 : 0;
  const tot = up + dn;
  const upPct = tot > 0 ? Math.round((up / tot) * 100) : 50;
  return (
    <m.article {...reveal(i)} className="card" style={{ padding: 16 }}>
      <Link to={`/rooms/${room.id}`} className="row" style={{ gap: 12 }}>
        <CoinToken sym={room.market.symbol} size={44} />
        <span className="grow">
          <span className="t-label lines-1" style={{ display: "block" }}>{room.name}</span>
          <span className="t-small">
            {period / 60} min rounds · locks in {clock(lock - now)}
          </span>
        </span>
        <span style={{ textAlign: "right" }}>
          <span className="t-num" style={{ display: "block" }}>{p0 ? `$${priceToNumber(p0.price).toPrecision(5)}` : hist.error ? "—" : "…"}</span>
          {change !== undefined && <span className={`chip-tag ${change >= 0 ? "up" : "down"}`}>{change >= 0 ? "+" : "−"}{Math.abs(change).toFixed(2)}%</span>}
        </span>
      </Link>
      <div className="grid2" style={{ marginTop: 14 }}>
        <Link className="btn long" to={`/rooms/${room.id}?side=up`}>
          ▲ Up
        </Link>
        <Link className="btn short" to={`/rooms/${room.id}?side=down`}>
          ▼ Down
        </Link>
      </div>
      <div className="splitbar" style={{ marginTop: 12 }} aria-label={tot > 0 ? `${upPct}% of the pool on Up` : "No bets in this round yet"}>
        <i className="u" style={{ width: `${upPct}%`, opacity: tot ? 1 : 0.25 }} />
        <i className="d" style={{ width: `${100 - upPct}%`, opacity: tot ? 1 : 0.25 }} />
      </div>
      <div className="row between t-small" style={{ marginTop: 6 }}>
        <span className="up">{tot > 0 ? `${upPct}% Up` : "no bets yet"}</span>
        <span className="num">pool {tot.toFixed(2)} XLM</span>
        <span className="down">{tot > 0 ? `${100 - upPct}% Down` : ""}</span>
      </div>
    </m.article>
  );
}

function CreateRoom() {
  const w = useWallet();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [sym, setSym] = useState("BTC");
  const [period, setPeriod] = useState(300);
  const submit = async () => {
    const tx = await agon.rooms.createRoom(w.address!, name.trim() || `${sym} · ${period / 60} min`, { feed: market(sym).feed, symbol: sym }, period);
    const id = Number(resultOf<number>(tx));
    await w.send(tx, `Created room #${id}`);
    nav(`/rooms/${id}`);
  };
  return (
    <section className="card pad">
      <h2 className="t-h2">Create a room</h2>
      <div className="field-label">Name</div>
      <input className="input" maxLength={40} placeholder={`${sym} · ${period / 60} min`} value={name} onChange={(e) => setName(e.target.value)} aria-label="Room name" />
      <div className="field-label">Market</div>
      <CoinPicker value={sym} onChange={setSym} label="Room market" />
      <div className="field-label">Round length</div>
      <Seg sm label="Round length" value={period} onChange={setPeriod} items={[300, 900, 3600].map((p) => ({ key: p, label: `${p / 60} min` }))} />
      <button className="btn block" style={{ marginTop: 16 }} disabled={!!w.busy} onClick={() => submit().catch(w.report)}>
        Create room
      </button>
      <SignNote />
    </section>
  );
}

/* ------------------------------ Royale (Clashy's Royale host screen) ------------------------------ */

const DEFAULT_POOL = ["BTC", "ETH", "XLM", "SOL", "XRP", "ADA", "AVAX", "LINK"];

function RoyaleHost() {
  const w = useWallet();
  const nav = useNavigate();
  const now = useNow();
  const list = useRoyales(w.activity.length, 15_000);
  const [stake, setStake] = useState(1);
  const [max, setMax] = useState(8);
  const [lead, setLead] = useState(1);
  const [pool, setPool] = useState<string[]>(DEFAULT_POOL);
  const [pick, setPick] = useState<string>("");
  const start = nextBoundary(60, now) + (lead - 1) * RESOLUTION;
  const seats = Math.min(max, pool.length);
  const toggle = (s: string) => setPool((p) => (p.includes(s) ? p.filter((x) => x !== s) : p.length >= 16 ? p : [...p, s]));
  const submit = async () => {
    const markets = pool.map((s) => ({ feed: market(s).feed, symbol: s }));
    const idx = pick ? pool.indexOf(pick) : -1;
    const tx = await agon.royale.create({ creator: w.address!, stake: xlmToStroops(stake), startTs: start, maxPlayers: seats, pool: markets, pick: idx >= 0 ? idx : undefined });
    const id = BigInt(resultOf<bigint>(tx));
    await w.send(tx, `Started royale #${id} (${stake} XLM entry)`);
    nav(`/royale/${id}`);
  };
  return (
    <div className="page narrow">
      <Top />
      <div style={{ textAlign: "center" }}>
        <span style={{ display: "inline-grid", placeItems: "center", width: 132, height: 132, borderRadius: 30, background: "var(--s3)" }}>
          <img className="float" src={ART.royale} alt="" width={116} height={116} />
        </span>
        <h1 className="t-title" style={{ fontSize: 36, marginTop: 10 }}>Royale</h1>
        <p className="t-small">{stake} XLM in. Last one standing takes the pot.</p>
      </div>
      <div className="grid3" style={{ marginTop: 18 }}>
        {[
          [<CoinToken key="c" sym="BTC" size={30} />, "drand deals each fighter a coin"],
          [<span key="a" style={{ fontWeight: 700, fontSize: 20 }}><span className="up">▲</span><span className="down">▼</span></span>, "Worst move is out every 5 min"],
          [<img key="t" src={ART.trophy} alt="" width={34} height={34} />, "Last one standing takes the pot"],
        ].map(([icon, text], i) => (
          <div key={i} className="card" style={{ textAlign: "center", padding: "14px 8px" }}>
            <div style={{ height: 36, display: "grid", placeItems: "center" }}>{icon}</div>
            <div style={{ fontWeight: 600, fontSize: 12.5, marginTop: 6 }}>{text}</div>
          </div>
        ))}
      </div>

      <div className="field-label">Seats</div>
      <Seg label="Seats" value={max} onChange={setMax} items={[3, 4, 6, 8, 12, 16].map((n) => ({ key: n, label: n }))} />
      <div className="field-label">Entry</div>
      <Seg label="Entry" value={stake} onChange={setStake} items={[1, 2, 5].map((n) => ({ key: n, label: `${n} XLM` }))} />
      <div className="field-label">
        Joining closes <span className="r">{utc(start)}</span>
      </div>
      <Seg sm label="Joining closes" value={lead} onChange={setLead} items={[1, 2, 3, 6].map((n) => ({ key: n, label: n === 1 ? "Next bell" : `~${n * 5} min` }))} />
      <div className="field-label">
        Coin pool <span className="r">{pool.length} coins</span>
      </div>
      <div className="coin-grid" role="group" aria-label="Coin pool">
        {FIGHT_MARKETS.map((m) => (
          <button key={m.symbol} aria-pressed={pool.includes(m.symbol)} onClick={() => toggle(m.symbol)}>
            <CoinToken sym={m.symbol} size={28} />
            {m.symbol}
          </button>
        ))}
      </div>
      <div className="field-label">Your coin</div>
      <select className="select" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Your coin">
        <option value="">Let drand deal it</option>
        {pool.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <p className="note">
        A full table of {seats} pays <b className="gold">{stroopsToXlm(xlmToStroops(stake) * BigInt(seats))} XLM</b> to whoever is left.
      </p>
      <div style={{ marginTop: 12 }}>
        <AccountGate why="You need an account to host a royale.">
          <button className="btn gold lg block" disabled={!!w.busy || pool.length < 2} onClick={() => submit().catch(w.report)}>
            {w.busy ? <span className="spinner" /> : null} Host · {stake} XLM
          </button>
          <SignNote />
        </AccountGate>
      </div>
      <p className="note">Unpicked fighters are dealt coins by a drand quicknet round committed now and published after joining closes, verified on chain by Lathra's BLS beacon. Ties break on the same seed.</p>

      <SectionHead title="Royales" more={list.data ? `${list.data.filter((r) => statusOf(r.status) === "Open").length} open` : undefined} />
      {list.loading && !list.data ? (
        <SkeletonRows n={2} />
      ) : list.error ? (
        <ErrorBox error={list.error} onRetry={list.reload} />
      ) : !list.data!.length ? (
        <div className="card flat">
          <Pending art={ART.emptyBracket} title="No royales yet" body="Host the first table." />
        </div>
      ) : (
        list.data!.map((r, i) => <RoyaleRow key={String(r.id)} r={r} now={now} i={i} />)
      )}
    </div>
  );
}

function RoyaleRow({ r, now, i = 0 }: { r: Royale; now: number; i?: number }) {
  const press = usePress();
  const st = statusOf(r.status);
  const start = Number(r.start_ts);
  const tag =
    st === "Open" ? (now < start ? <span className="brand-soft">joining · {clock(start - now)}</span> : <span>dealing</span>) : st === "Live" ? (
      <span className="row" style={{ gap: 6, display: "inline-flex" }}>
        <LiveDot /> round {r.round + 1}
      </span>
    ) : st === "Finished" ? (
      <span>
        won by <Who a={r.winner} strong={false} />
      </span>
    ) : (
      <span>{st.toLowerCase()}</span>
    );
  return (
    <MLink {...reveal(i)} {...press} to={`/royale/${r.id}`} className="vs-row">
      <span style={{ display: "flex" }} aria-hidden="true">
        {r.entries.slice(0, 4).map((e, i) => (
          <span key={e.player} style={{ marginLeft: i ? -14 : 0 }}>
            <Avatar address={e.player} size={36} />
          </span>
        ))}
        {!r.entries.length && <img src={ART.royale} alt="" width={36} height={36} />}
      </span>
      <span className="grow">
        <span className="t-label" style={{ display: "block" }}>
          Royale #{String(r.id)} · {r.entries.length}/{r.max_players}
        </span>
        <span className="t-small lines-1" style={{ display: "block" }}>{tag}</span>
      </span>
      <span style={{ textAlign: "right" }}>
        <span className="t-num gold" style={{ display: "block" }}>{stroopsToXlm(r.stake * BigInt(r.entries.length), 1)} XLM</span>
        <span className="t-small">pot</span>
      </span>
    </MLink>
  );
}
