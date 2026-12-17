import { useState } from "react";
import { Link, NavLink, useNavigate, useParams } from "react-router-dom";
import {
  Agon,
  FIGHT_MARKETS,
  RESOLUTION,
  market,
  nextBoundary,
  statusOf,
  stroopsToXlm,
  xlmToStroops,
  type Clash,
  type Royale,
  type Room,
  resultOf,
} from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { usePoll, useNow, utc, clock } from "../lib/hooks";
import { AccountGate, Empty, ErrorBox, Loading, MarketSelect, SignNote, Who, Xlm } from "../components/common";
import Squads from "./Squads";
import { BellClock, Countdown, MarketCard, StripeMeter, TagChip } from "../components/hud";

const agon = new Agon();
const TABS = ["clash", "rooms", "royale", "squads"] as const;
type TabName = (typeof TABS)[number];

const BLURB: Record<TabName, string> = {
  clash: "1v1. Equal stakes in escrow. Each corner backs an asset and a direction; Reflector's boundary prices decide it.",
  rooms: "Parimutuel up/down rounds on one market. Pools split pro rata; every round is settled by the oracle.",
  royale: "Up to 16 fighters, one asset each. Worst performer is knocked out every 5-minute oracle round.",
  squads: "Three players, one 2-of-3 passkey vault. The squad enters a clash as one fighter.",
};

export default function Play() {
  const { tab = "clash" } = useParams();
  const t = (TABS as readonly string[]).includes(tab) ? (tab as TabName) : "clash";
  return (
    <div className="wrap">
      <div className="pagehead lobbyhead">
        <div>
          <div className="row wrap-row" style={{ gap: 8, marginBottom: 12 }}>
            <TagChip k="Lobby" v={t} tone="volt" />
            <TagChip k="Net" v="Stellar testnet" />
          </div>
          <h1>{t === "clash" ? "Clash" : t === "rooms" ? "Rooms" : t === "royale" ? "Royale" : "Squads"}</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: "62ch" }}>
            {BLURB[t]}
          </p>
        </div>
        <BellClock compact />
      </div>
      <nav className="tabs" aria-label="Lobby">
        {TABS.map((k) => (
          <NavLink key={k} to={`/play/${k}`} className={({ isActive }) => (isActive || (k === "clash" && tab === undefined) ? "active" : "")}>
            {k}
          </NavLink>
        ))}
      </nav>
      <div style={{ padding: "20px 0 48px" }}>
        {t === "clash" && <ClashLobby />}
        {t === "rooms" && <RoomsLobby />}
        {t === "royale" && <RoyaleLobby />}
        {t === "squads" && <Squads />}
      </div>
    </div>
  );
}

/* ------------------------------ Clash ------------------------------ */

export function sideLabel(s: { market: { symbol: string }; up: boolean }) {
  return (
    <span>
      <b style={{ fontFamily: "var(--display)", fontSize: 18, letterSpacing: "0.04em" }}>{s.market.symbol}</b>{" "}
      <span className={s.up ? "up" : "down"} style={{ whiteSpace: "nowrap" }}>
        {s.up ? "▲" : "▼"}
        <span className="hide-sm"> {s.up ? "up" : "down"}</span>
      </span>
    </span>
  );
}

function StatusTag({ c, now }: { c: Clash; now: number }) {
  const st = statusOf(c.status);
  const start = Number(c.start_ts);
  const end = start + c.rounds * RESOLUTION;
  if (st === "Open") return now < start ? <span className="tag amber">open · {clock(start - now)}</span> : <span className="tag">expired</span>;
  if (st === "Matched") return now < start ? <span className="tag amber">starts {clock(start - now)}</span> : now < end ? <span className="tag live">live · {clock(end - now)}</span> : <span className="tag amber">settling</span>;
  if (st === "Settled") return <span className="tag">KO</span>;
  if (st === "Refunded") return <span className="tag">{c.stale ? "void" : "draw"}</span>;
  return <span className="tag">cancelled</span>;
}

/** The next fight to watch: the newest clash still open or not yet settled. */
function FeaturedFight({ list, now }: { list: Clash[]; now: number }) {
  const c = list.find((x) => {
    const st = statusOf(x.status);
    return (st === "Open" && now < Number(x.start_ts)) || st === "Matched";
  });
  if (!c) return null;
  const st = statusOf(c.status);
  const start = Number(c.start_ts);
  const end = start + c.rounds * RESOLUTION;
  const label = st === "Open" ? "Joins close in" : now < start ? "Bell in" : now < end ? "Final bell in" : "Settling";
  const sec = st === "Open" || now < start ? start - now : end - now;
  return (
    <Link to={`/clash/${c.id}`} className="featured" aria-label={`Featured fight: clash #${c.id}`}>
      <div className="featured-side a">
        <img src="/art/kit/fighter-angry.png" alt="" />
        <div>
          <div className="label">Corner A</div>
          <div className="featured-asset">{sideLabel(c.a)}</div>
          <Who a={c.creator} />
        </div>
      </div>
      <div className="featured-mid">
        <TagChip k="Featured" v={`#${String(c.id)}`} tone="volt" />
        {sec > 0 ? <Countdown label={label} sec={sec} /> : <span className="tag amber">settling</span>}
        <span className="mono dim" style={{ fontSize: 12 }}>
          {stroopsToXlm(c.stake)} XLM each · {c.rounds * 5} min
        </span>
      </div>
      <div className="featured-side b">
        <div style={{ textAlign: "right" }}>
          <div className="label">Corner B</div>
          <div className="featured-asset">{c.b_open && !c.joiner ? <span className="dim">open seat</span> : sideLabel(c.b)}</div>
          <Who a={c.joiner} />
        </div>
        <img src={`/art/kit/fighter-${c.joiner ? "angry" : "salute"}.png`} alt="" className={c.joiner ? "" : "ghost"} />
      </div>
    </Link>
  );
}

function ClashLobby() {
  const now = useNow();
  const w = useWallet();
  const list = usePoll(() => agon.clash.list(0n, 25), [w.activity.length], 15_000);
  return (
    <div className="split">
      <div className="stack" style={{ gap: 16 }}>
      {list.data && <FeaturedFight list={list.data} now={now} />}
      <section className="card">
        <div className="card-head">
          <span className="label">Fight card</span>
          <span className="dim" style={{ fontSize: 13 }}>
            {list.data ? `${list.data.length} most recent` : ""}
          </span>
        </div>
        {list.loading && !list.data ? (
          <Loading />
        ) : list.error ? (
          <div className="card-body">
            <ErrorBox error={list.error} onRetry={list.reload} />
          </div>
        ) : list.data!.length === 0 ? (
          <Empty title="No fights yet" art="/art/clash.png">
            Open the first challenge: pick an asset, call its direction, set the stake.
          </Empty>
        ) : (
          <div className="scroll-x">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Corner A</th>
                  <th>Corner B</th>
                  <th className="num">Stake</th>
                  <th className="hide-sm">Start</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {list.data!.map((c) => (
                  <tr key={String(c.id)}>
                    <td>
                      <Link to={`/clash/${c.id}`} className="mono">
                        {String(c.id)}
                      </Link>
                    </td>
                    <td>
                      <div>{sideLabel(c.a)}</div>
                      <div style={{ fontSize: 13 }}>
                        <Who a={c.creator} you={w.address} />
                      </div>
                    </td>
                    <td>
                      <div>{c.b_open ? <span className="dim">challenger picks</span> : sideLabel(c.b)}</div>
                      <div style={{ fontSize: 13 }}>
                        <Who a={c.joiner} you={w.address} />
                      </div>
                    </td>
                    <td className="num">{stroopsToXlm(c.stake)}</td>
                    <td className="hide-sm mono">{utc(c.start_ts)}</td>
                    <td>
                      <Link to={`/clash/${c.id}`} style={{ textDecoration: "none" }}>
                        <StatusTag c={c} now={now} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </div>
      <aside className="sticky">
        <AccountGate why="You need an account to open a challenge.">
          <OpenClash />
        </AccountGate>
      </aside>
    </div>
  );
}

function OpenClash() {
  const w = useWallet();
  const nav = useNavigate();
  const now = useNow();
  const [sym, setSym] = useState("XLM");
  const [up, setUp] = useState(true);
  const [mode, setMode] = useState<"open" | "mirror" | "pick">("mirror");
  const [oSym, setOSym] = useState("BTC");
  const [oUp, setOUp] = useState(false);
  const [stake, setStake] = useState("2");
  const [rounds, setRounds] = useState(1);
  const [invite, setInvite] = useState("");
  const start = nextBoundary(90, now);

  const submit = async () => {
    const a = { market: { feed: market(sym).feed, symbol: sym }, up };
    const b = mode === "open" ? undefined : mode === "mirror" ? { market: a.market, up: !up } : { market: { feed: market(oSym).feed, symbol: oSym }, up: oUp };
    const tx = await agon.clash.open({ creator: w.address!, a, b, stake: xlmToStroops(stake), startTs: start, rounds, invited: invite.trim() || undefined });
    const id = BigInt(resultOf<bigint>(tx));
    await w.send(tx, `Opened clash #${id}: ${sym} ${up ? "up" : "down"}, ${stake} XLM`);
    nav(`/clash/${id}`);
  };

  return (
    <section className="card">
      <div className="card-head">
        <span className="label">Open a challenge</span>
        <span className="tag amber">starts {utc(start)}</span>
      </div>
      <div className="card-body stack" style={{ gap: 14 }}>
        <div className="field">
          <label className="label" htmlFor="my-asset">
            Your corner
          </label>
          <MarketSelect id="my-asset" value={sym} onChange={setSym} />
          <div className="seg" role="group" aria-label="Your direction">
            <button className="up" aria-pressed={up} onClick={() => setUp(true)}>
              ▲ Up
            </button>
            <button className="down" aria-pressed={!up} onClick={() => setUp(false)}>
              ▼ Down
            </button>
          </div>
        </div>
        <div className="field">
          <span className="label">Opponent's corner</span>
          <div className="seg" role="group" aria-label="Opponent corner">
            <button aria-pressed={mode === "mirror"} onClick={() => setMode("mirror")}>
              Same asset, other way
            </button>
            <button aria-pressed={mode === "pick"} onClick={() => setMode("pick")}>
              Set it
            </button>
            <button aria-pressed={mode === "open"} onClick={() => setMode("open")}>
              Their pick
            </button>
          </div>
          {mode === "pick" && (
            <>
              <MarketSelect value={oSym} onChange={setOSym} />
              <div className="seg" role="group" aria-label="Opponent direction">
                <button className="up" aria-pressed={oUp} onClick={() => setOUp(true)}>
                  ▲ Up
                </button>
                <button className="down" aria-pressed={!oUp} onClick={() => setOUp(false)}>
                  ▼ Down
                </button>
              </div>
            </>
          )}
        </div>
        <div className="row">
          <div className="field grow">
            <label className="label" htmlFor="stake">
              Stake (XLM each)
            </label>
            <input id="stake" className="input" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} />
          </div>
          <div className="field grow">
            <label className="label" htmlFor="rounds">
              Length
            </label>
            <select id="rounds" className="select" value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
              {[1, 2, 3, 6, 12].map((r) => (
                <option key={r} value={r}>
                  {r * 5} min
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label className="label" htmlFor="invite">
            Invite only (optional)
          </label>
          <input id="invite" className="input" placeholder="C… or G… address" value={invite} onChange={(e) => setInvite(e.target.value)} />
        </div>
        <p className="dim" style={{ margin: 0, fontSize: 13 }}>
          Start {utc(start)}, end {utc(start + rounds * RESOLUTION)}. Scores are each corner's % move between those two Reflector prices, signed by direction. Higher score takes {stroopsToXlm(xlmToStroops(stake || "0") * 2n)} XLM; a tie or a missing price refunds both.
        </p>
        <button className="btn primary lg block" disabled={!!w.busy} onClick={() => submit().catch(w.report)}>
          {w.busy ? <span className="spinner" /> : null} Lock {stake || 0} XLM and open
        </button>
        <SignNote />
      </div>
    </section>
  );
}

/* ------------------------------ Rooms ------------------------------ */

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
    <div className="rooms-layout">
      <nav className="rail" aria-label="Filter rooms">
        <div className="rail-group">
          <div className="label">Duration</div>
          {PERIODS.map((p) => (
            <button key={p} className="rail-item" aria-pressed={period === p} onClick={() => setPeriod(p)}>
              {p ? `${p / 60} min` : "All"}
              <span className="mono dim">{all.filter((r) => !p || Number(r.period) === p).length}</span>
            </button>
          ))}
        </div>
        <div className="rail-group">
          <div className="label">Market</div>
          <button className="rail-item" aria-pressed={!sym} onClick={() => setSym("")}>
            All markets
            <span className="mono dim">{all.length}</span>
          </button>
          {symbols.map((m) => (
            <button key={m} className="rail-item" aria-pressed={sym === m} onClick={() => setSym(m)}>
              {m}/USD
              <span className="mono dim">{all.filter((r) => r.market.symbol === m).length}</span>
            </button>
          ))}
        </div>
      </nav>
      <div>
        {list.loading && !list.data ? (
          <Loading />
        ) : list.error ? (
          <ErrorBox error={list.error} onRetry={list.reload} />
        ) : list.data!.length === 0 ? (
          <div className="card">
            <Empty title="No rooms yet" art="/art/room.png">
              Create the first room: one market, a round every 5, 15 or 60 minutes.
            </Empty>
          </div>
        ) : shown.length === 0 ? (
          <div className="card">
            <Empty title="No rooms match" art="/art/room.png" action={<button className="btn sm" onClick={() => { setPeriod(0); setSym(""); }}>Clear filters</button>}>
              Nothing on chain with that duration and market yet. Create it on the right.
            </Empty>
          </div>
        ) : (
          <div className="grid cols-2">
            {shown.map((r) => (
              <RoomCard key={r.id} room={r} />
            ))}
          </div>
        )}
      </div>
      <aside className="sticky">
        <AccountGate why="You need an account to create a room.">
          <CreateRoom />
        </AccountGate>
      </aside>
    </div>
  );
}

function RoomCard({ room }: { room: Room }) {
  const now = useNow();
  const period = Number(room.period);
  const lock = Math.ceil((now + 1) / period) * period;
  const round = usePoll(() => agon.rooms.round(room.id, lock), [room.id, lock], 20_000);
  const hist = usePoll(() => agon.oracle.history(room.market, 2), [room.market.symbol], 60_000);
  const [p0, p1] = hist.data ?? [];
  const change = p0 && p1 ? ((Number(p0.price) - Number(p1.price)) / Number(p1.price)) * 100 : undefined;
  return (
    <MarketCard
      to={`/rooms/${room.id}`}
      symbol={room.market.symbol}
      title={room.name}
      period={`${period / 60} min rounds`}
      upPool={round.data ? Number(round.data.up_pool) / 1e7 : 0}
      downPool={round.data ? Number(round.data.down_pool) / 1e7 : 0}
      price={p0 ? `$${(Number(p0.price) / 1e14).toPrecision(6)}` : hist.error ? "price unavailable" : "…"}
      change={change}
      lockIn={clock(lock - now)}
    />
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
    <section className="card">
      <div className="card-head">
        <span className="label">Create a room</span>
      </div>
      <div className="card-body stack" style={{ gap: 14 }}>
        <div className="field">
          <label className="label" htmlFor="room-name">
            Name
          </label>
          <input id="room-name" className="input" maxLength={40} placeholder={`${sym} · ${period / 60} min`} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label className="label" htmlFor="room-market">
            Market
          </label>
          <MarketSelect id="room-market" value={sym} onChange={setSym} />
        </div>
        <div className="seg" role="group" aria-label="Round length">
          {[300, 900, 3600].map((p) => (
            <button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}>
              {p / 60} min
            </button>
          ))}
        </div>
        <button className="btn primary block" disabled={!!w.busy} onClick={() => submit().catch(w.report)}>
          Create room
        </button>
        <SignNote />
      </div>
    </section>
  );
}

/* ------------------------------ Royale ------------------------------ */

function royaleTag(r: Royale, now: number) {
  const st = statusOf(r.status);
  const start = Number(r.start_ts);
  if (st === "Open") return now < start ? <span className="tag amber">joining · {clock(start - now)}</span> : <span className="tag amber">dealing</span>;
  if (st === "Live") return <span className="tag live">live · round {r.round}</span>;
  if (st === "Finished") return <span className="tag">finished</span>;
  return <span className="tag">{st.toLowerCase()}</span>;
}

function RoyaleLobby() {
  const now = useNow();
  const w = useWallet();
  const list = usePoll(() => agon.royale.list(0n, 20), [w.activity.length], 15_000);
  return (
    <div className="split">
      <div>
        {list.loading && !list.data ? (
          <Loading />
        ) : list.error ? (
          <ErrorBox error={list.error} onRetry={list.reload} />
        ) : list.data!.length === 0 ? (
          <div className="card">
            <Empty title="No royales yet" art="/art/royale.png">
              Start one: set the stake and the asset pool; up to 16 fighters, last one standing takes the pot.
            </Empty>
          </div>
        ) : (
          <div className="grid cols-2">
            {list.data!.map((r) => (
              <Link key={String(r.id)} to={`/royale/${r.id}`} className="card" style={{ textDecoration: "none" }}>
                <div className="card-body stack" style={{ gap: 10 }}>
                  <div className="row between">
                    <span className="mono">Royale #{String(r.id)}</span>
                    {royaleTag(r, now)}
                  </div>
                  <div className="row between">
                    <span style={{ fontFamily: "var(--display)", fontWeight: 800, fontSize: 30 }}>
                      {r.entries.length}/{r.max_players}
                    </span>
                    <span className="muted">fighters</span>
                  </div>
                  <StripeMeter total={r.max_players} filled={r.entries.length} label={`${r.entries.length} of ${r.max_players} fighters`} />
                  <div className="row between" style={{ fontSize: 14 }}>
                    <span className="muted">Pot</span>
                    <Xlm v={r.stake * BigInt(r.entries.length)} />
                  </div>
                  <div className="dim" style={{ fontSize: 13 }}>
                    Pool: {r.pool.map((m) => m.symbol).join(" · ")}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
      <aside className="sticky">
        <AccountGate why="You need an account to start a royale.">
          <CreateRoyale />
        </AccountGate>
      </aside>
    </div>
  );
}

const DEFAULT_POOL = ["BTC", "ETH", "XLM", "SOL", "XRP", "ADA", "AVAX", "LINK"];

function CreateRoyale() {
  const w = useWallet();
  const nav = useNavigate();
  const now = useNow();
  const [stake, setStake] = useState("1");
  const [max, setMax] = useState(8);
  const [lead, setLead] = useState(1);
  const [pool, setPool] = useState<string[]>(DEFAULT_POOL);
  const [pick, setPick] = useState<string>("");
  const start = nextBoundary(60, now) + (lead - 1) * RESOLUTION;
  const toggle = (s: string) => setPool((p) => (p.includes(s) ? p.filter((x) => x !== s) : p.length >= 16 ? p : [...p, s]));
  const submit = async () => {
    const markets = pool.map((s) => ({ feed: market(s).feed, symbol: s }));
    const idx = pick ? pool.indexOf(pick) : -1;
    const tx = await agon.royale.create({ creator: w.address!, stake: xlmToStroops(stake), startTs: start, maxPlayers: Math.min(max, pool.length), pool: markets, pick: idx >= 0 ? idx : undefined });
    const id = BigInt(resultOf<bigint>(tx));
    await w.send(tx, `Started royale #${id} (${stake} XLM entry)`);
    nav(`/royale/${id}`);
  };
  return (
    <section className="card">
      <div className="card-head">
        <span className="label">Start a royale</span>
        <span className="tag amber">starts {utc(start)}</span>
      </div>
      <div className="card-body stack" style={{ gap: 14 }}>
        <div className="row">
          <div className="field grow">
            <label className="label" htmlFor="r-stake">
              Entry (XLM)
            </label>
            <input id="r-stake" className="input" inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} />
          </div>
          <div className="field grow">
            <label className="label" htmlFor="r-max">
              Max fighters
            </label>
            <select id="r-max" className="select" value={max} onChange={(e) => setMax(Number(e.target.value))}>
              {[3, 4, 6, 8, 12, 16].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label className="label" htmlFor="r-lead">
            Joining closes in
          </label>
          <select id="r-lead" className="select" value={lead} onChange={(e) => setLead(Number(e.target.value))}>
            {[1, 2, 3, 6, 12].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "the next boundary" : `${n} boundaries (~${n * 5} min)`}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <span className="label">Asset pool ({pool.length})</span>
          <div className="row wrap-row" style={{ gap: 6 }}>
            {FIGHT_MARKETS.map((m) => (
              <button key={m.symbol} className="btn sm" aria-pressed={pool.includes(m.symbol)} style={pool.includes(m.symbol) ? { borderColor: "var(--volt)", color: "var(--volt)" } : undefined} onClick={() => toggle(m.symbol)}>
                {m.symbol}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label className="label" htmlFor="r-pick">
            Your asset
          </label>
          <select id="r-pick" className="select" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Let drand deal it</option>
            {pool.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <p className="dim" style={{ margin: 0, fontSize: 13 }}>
          Unpicked fighters are dealt assets by a drand quicknet round committed now and published after joining closes (Lathra's on-chain BLS beacon). Each 5-minute boundary knocks out the lowest score; ties are broken by the same drand seed.
        </p>
        <button className="btn primary lg block" disabled={!!w.busy || pool.length < 2} onClick={() => submit().catch(w.report)}>
          Enter for {stake || 0} XLM
        </button>
        <SignNote />
      </div>
    </section>
  );
}
