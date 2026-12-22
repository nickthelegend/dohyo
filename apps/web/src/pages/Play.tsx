/**
 * Play: the four ways in, then the lobby of each: /play/clash, /play/rooms, /play/royale and /play/squads.
 * A lobby is one scene with one row of controls. Everything rarer is in its "More" sheet. Every list reads the
 * contracts.
 */
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FIGHT_MARKETS, RESOLUTION, market, nextBoundary, priceToNumber, statusOf, stroopsToXlm, xlmToStroops, resultOf, type Room } from "@agon/sdk";
import { api } from "../lib/server";
import { useWallet } from "../lib/wallet";
import { usePoll, useNow, useWidth, utc, clock } from "../lib/hooks";
import { agon, phaseOf, useClashes, useRoyales } from "../lib/arena";
import { CoinPicker, ErrorBox, SignNote, useHouse, useNames, nameOf } from "../components/common";
import { FightList, RoyaleRow } from "../components/clash-bits";
import { ART, Choice, Chips, CoinToken, DirPick, Empty, LiveDot, Seg, SkeletonRows } from "../components/ui";
import { Bar } from "../components/shell";
import { Sheet } from "../components/sheet";
import { useAct } from "../components/join";
import Squads from "./Squads";
import { houseName } from "../lib/demo";
import { LEAD, sideOf, useOpenClash } from "../lib/fight";
import { useTick } from "../lib/live";
import { allSquads } from "../lib/squad";
import { MLink, reveal } from "../components/motion";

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

/* ------------------------------ the four ways in ------------------------------ */

function Arena() {
  const w = useWallet();
  const now = useNow();
  const list = useClashes(w.activity.length);
  const rooms = usePoll(() => agon.rooms.rooms(0, 25), [], 60_000);
  const royales = useRoyales();
  const squads = usePoll(allSquads, [], 60_000);
  const pot = usePoll(async () => (await agon.season.summary(await agon.season.season())).pot, [], 60_000);
  const all = list.data ?? [];
  const live = all.filter((c) => phaseOf(c, now) === "live").length;
  const waiting = all.filter((c) => phaseOf(c, now) === "open").length;
  const openRoyales = (royales.data ?? []).filter((r) => statusOf(r.status) === "Open" && now < Number(r.start_ts)).length;
  const modes = [
    { to: "/play/clash", art: ART.clashScene, at: "50% 50%", t: "Clash", s: live ? `${live} live` : waiting ? `${waiting} waiting` : `Bell in ${clock(300 - (now % 300))}`, on: live > 0 },
    { to: "/play/rooms", art: ART.arena, at: "12% 60%", t: "Rooms", s: rooms.data ? `${rooms.data.length} open` : "Up or down" },
    { to: "/play/royale", art: ART.ring, at: "62% 60%", t: "Royale", s: openRoyales ? `${openRoyales} filling up` : "Up to 16" },
    { to: "/play/squads", art: ART.vault, at: "86% 50%", t: "Squads", s: squads.data ? `${squads.data.length} on chain` : "Three keys" },
  ];
  return (
    <div className="screen hub">
      <Bar title="Play" />
      <nav className="slants" aria-label="Games">
        {modes.map((x, i) => (
          <MLink key={x.to} to={x.to} className="slant" {...reveal(i)}>
            <span className="slant-in">
              <img src={x.art} alt="" style={{ objectPosition: x.at }} />
              <span className="slant-t">
                <b>{x.t}</b>
                <span className="num">
                  {x.on && <LiveDot />} {x.s}
                </span>
              </span>
            </span>
          </MLink>
        ))}
      </nav>
      <Link to="/leaderboard" className="pot-line">
        <img src={ART.trophy} alt="" width={36} height={36} />
        <b className="num gold">{pot.data !== undefined ? `${stroopsToXlm(pot.data, 0)} XLM` : pot.error ? "—" : "…"}</b>
        <span>this week's pot</span>
      </Link>
    </div>
  );
}

/* ------------------------------ Clash: one line, two ways it can go ------------------------------ */

const STAKES = [1, 2, 5, 10];
const LENGTHS = [1, 2, 3, 6, 12];
type Rival = "house" | "friend" | "player";

/** The coin's last hour from Reflector, run up to now, and your call as the two ways it can go next. */
function Fork({ sym, up, onUp }: { sym: string; up: boolean; onUp: (up: boolean) => void }) {
  const hist = usePoll(() => agon.oracle.history(sideOf(sym, true).market, 13), [sym], 60_000);
  const tick = useTick(sym);
  const [ref, W] = useWidth(1100);
  const phone = W < 700;
  const H = phone ? 300 : 430;
  const vals = (hist.data ?? []).map((p) => priceToNumber(p.price)).reverse();
  const price = tick?.price ?? vals[vals.length - 1];
  if (tick && vals.length) vals.push(tick.price);
  const end = W * (phone ? 0.46 : 0.6);
  const mid = H / 2;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const last = vals[vals.length - 1];
  // The line always arrives at the coin in the middle, so both ways out are the same length.
  const reach = Math.max(hi - last, last - lo) || 1;
  const pts = vals.map((v, i) => [(i / Math.max(1, vals.length - 1)) * end, mid - ((v - last) / reach) * H * 0.3] as const);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const arm = (to: number) => `M${end} ${mid}C${end + W * 0.09} ${mid} ${end + W * 0.08} ${to} ${W * (phone ? 0.62 : 0.74)} ${to}`;
  return (
    <div className="fork" ref={ref} style={{ height: H }}>
      <svg width={W} height={H} aria-hidden="true">
        <defs>
          <linearGradient id="fork-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--brand)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {vals.length > 1 && (
          <>
            <path d={`${d}L${end} ${H}L0 ${H}Z`} fill="url(#fork-fill)" />
            <path d={d} fill="none" stroke="var(--brand)" strokeWidth="3" strokeLinejoin="round" />
          </>
        )}
        <path className={up ? "arm on" : "arm"} d={arm(H * 0.25)} stroke="var(--up)" />
        <path className={up ? "arm" : "arm on"} d={arm(H * 0.75)} stroke="var(--down)" />
      </svg>
      <span className="fork-coin" style={{ left: end, top: mid }}>
        <CoinToken sym={sym} size={phone ? 72 : 112} />
      </span>
      <p className="fork-price">
        <b className="num">{price ? `$${price.toPrecision(5)}` : hist.error ? "No price" : "…"}</b>
        <span>{sym}</span>
      </p>
      <DirPick up={up} onChange={onUp} />
    </div>
  );
}

function ClashLobby() {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const act = useAct();
  const { hash } = useLocation();
  const { house } = useHouse();
  const open = useOpenClash();
  const [q] = useSearchParams();
  const again = q.get("rematch");
  const against = q.get("against");
  const old = usePoll(() => (again && /^\d+$/.test(again) ? agon.clash.get(BigInt(again)) : Promise.resolve(null)), [again]);
  const list = useClashes(w.activity.length);
  const [sym, setSym] = useState("XLM");
  const [up, setUp] = useState(true);
  const [mode, setMode] = useState<"open" | "mirror" | "pick">("mirror");
  const [oSym, setOSym] = useState("BTC");
  const [oUp, setOUp] = useState(false);
  const [stake, setStake] = useState(2);
  const [rounds, setRounds] = useState(1);
  const [picked, setRival] = useState<Rival | null>(against ? "player" : null);
  const [invite, setInvite] = useState(against ?? "");
  const [more, setMore] = useState(false);
  const talos = house?.ready ? house.bots.find((b) => b.name === "Talos") : undefined;
  const rival: Rival = picked ?? (talos ? "house" : "friend");

  // A rematch opens with the old fight's coins, stake and length, and the same rival in the other corner.
  useEffect(() => {
    const c = old.data;
    if (!c) return;
    const mine = c.joiner && c.joiner === w.address ? c.b : c.a;
    const theirs = mine === c.a ? c.b : c.a;
    const foe = mine === c.a ? c.joiner : c.creator;
    setSym(mine.market.symbol);
    setUp(mine.up);
    if (c.joiner && theirs.market.symbol === mine.market.symbol && theirs.up !== mine.up) setMode("mirror");
    else if (c.b_open && !c.joiner) setMode("open");
    else {
      setMode("pick");
      setOSym(theirs.market.symbol);
      setOUp(theirs.up);
    }
    const xlm = Number(c.stake) / 1e7;
    setStake(xlm);
    setRounds(c.rounds);
    const playing = w.address === c.creator || w.address === c.joiner;
    if (playing && foe && !houseName(foe)) {
      setRival("player");
      setInvite(foe);
    }
  }, [old.data, w.address]);
  useEffect(() => {
    if (hash === "#all" && list.data) document.getElementById("all")?.scrollIntoView();
    // Only on arrival: the list keeps polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash, !!list.data]);

  const all = list.data ?? [];
  const openOnes = all.filter((c) => phaseOf(c, now) === "open");
  const them = mode === "open" ? null : mode === "mirror" ? { sym, up: !up } : { sym: oSym, up: oUp };
  const foe = rival === "house" ? "Talos" : rival === "player" ? (invite.trim() ? nameOf(names, invite.trim()) : "one address") : "a friend";
  const stakes = STAKES.includes(stake) ? STAKES : [...STAKES, stake].sort((x, y) => x - y);
  const start = nextBoundary(LEAD, now);

  const submit = act(async (who) => {
    setMore(false);
    await open(
      {
        a: sideOf(sym, up),
        b: them ? sideOf(them.sym, them.up) : undefined,
        stake,
        rounds,
        invited: rival === "house" ? talos?.address : rival === "player" ? invite.trim() || undefined : undefined,
        hold: rival === "friend",
      },
      who,
    );
  });

  return (
    <div className="screen setup">
      <Bar back="/play" title={again && old.data ? `Rematch of #${again}` : "Clash"} />
      {old.error && (
        <div className="wrap">
          <ErrorBox error={old.error} />
        </div>
      )}
      <Fork key={sym} sym={sym} up={up} onUp={setUp} />
      <div className="wrap">
        <CoinPicker value={sym} onChange={setSym} label="Your coin" few={7} />
      </div>
      <section className="dock" aria-label="Your fight">
        <Seg label="Stake" value={stake} onChange={setStake} unit="XLM" items={stakes.map((s) => ({ key: s, label: s }))} />
        <button className="terms" onClick={() => setMore(true)}>
          <b>
            <span className="lines-1">vs {foe}</span> {rival === "house" && <span className="chip-tag">Bot</span>}
          </b>
          <span>
            {rounds * 5} min · bell in <i className="num">{clock(start - now)}</i>
          </span>
          <em>More</em>
        </button>
        <button className="btn lg" disabled={!!w.busy} onClick={submit}>
          {w.busy ? <span className="spinner" /> : null} {rival === "house" ? "Fight Talos" : "Find a rival"} · {stake} XLM
        </button>
      </section>

      <div className="wrap">
        <FightList list={openOnes} now={now} title="Open corners" max={3} wide />
        <div id="all">
          {list.error && !list.data ? <ErrorBox error={list.error} onRetry={list.reload} /> : !list.data ? <SkeletonRows n={2} /> : <FightList list={all.filter((c) => !openOnes.includes(c))} now={now} title="Fights" max={3} wide open={hash === "#all"} />}
        </div>
      </div>

      <Sheet open={more} onClose={() => setMore(false)} title="Set the fight">
        <h3>Your rival</h3>
        <Seg
          label="Your rival"
          value={rival}
          onChange={setRival}
          items={[
            { key: "house" as const, label: "Talos", disabled: !talos },
            { key: "friend" as const, label: "A friend" },
            { key: "player" as const, label: "One address" },
          ]}
        />
        <p className="hint">{rival === "house" ? "Our house bot. He answers in seconds." : rival === "friend" ? (talos ? "You get a link. Talos steps in if nobody comes." : "You get a link to send.") : "Only this account can join."}</p>
        {rival === "player" && <input className="input" placeholder="C… or G… address" value={invite} onChange={(e) => setInvite(e.target.value)} aria-label="Invited address" />}

        <h3>Their coin</h3>
        <div role="group" aria-label="Their corner">
          <Choice on={mode === "mirror"} onClick={() => setMode("mirror")} icon={<CoinToken sym={sym} size={34} />} title={`${sym} ${up ? "down" : "up"}`} sub="Same coin, other side" />
          <Choice on={mode === "pick"} onClick={() => setMode("pick")} icon={<CoinToken sym={oSym} size={34} />} title="Coin against coin" sub="Bigger move wins" />
          <Choice on={mode === "open"} onClick={() => setMode("open")} icon={<img src={ART.radar} alt="" width={36} height={36} />} title="They choose" sub="When they join" />
        </div>
        {mode === "pick" && (
          <>
            <CoinPicker value={oSym} onChange={setOSym} label="Their coin" />
            <DirPick up={oUp} onChange={setOUp} sm />
          </>
        )}

        <h3>Length</h3>
        <Seg sm label="Fight length" value={rounds} onChange={setRounds} items={LENGTHS.map((r) => ({ key: r, label: `${r * 5} min` }))} />
        <details className="fold">
          <summary>Why not one minute?</summary>
          <p>Reflector publishes a price every five minutes. A fair fight starts and ends on prices nobody knew.</p>
        </details>

        <dl className="kv big">
          <dt>Bells</dt>
          <dd>
            {utc(start).slice(0, 5)} and {utc(start + rounds * RESOLUTION)}
          </dd>
          <dt>Winner takes</dt>
          <dd className="gold">{stroopsToXlm(xlmToStroops(stake) * 2n)} XLM</dd>
          <dt>Tie, or no rival</dt>
          <dd>Stakes go back</dd>
        </dl>
        <button className="btn lg block" onClick={() => setMore(false)}>
          Done
        </button>
      </Sheet>
    </div>
  );
}

/* ------------------------------ Rooms ------------------------------ */

const PERIODS = [0, 300, 900, 3600] as const;

function RoomsLobby() {
  const w = useWallet();
  const now = useNow();
  const { house } = useHouse();
  const list = usePoll(() => agon.rooms.rooms(0, 25), [w.activity.length], 30_000);
  const [period, setPeriod] = useState<number>(0);
  const [sym, setSym] = useState<string>("");
  const [make, setMake] = useState(false);
  const [every, setEvery] = useState(false);
  const all = list.data ?? [];
  const symbols = [...new Set(all.map((r) => r.market.symbol))].sort();
  const shown = all.filter((r) => (!period || Number(r.period) === period) && (!sym || r.market.symbol === sym));
  return (
    <div className="screen rooms">
      <section className="sky">
        <img src={ART.arena} alt="" width={1280} height={853} />
        <Bar title="Rooms" />
        <div className="sky-in">
          <p className="sky-clock num" role="timer">
            {clock(300 - (now % 300))}
          </p>
          <p>to the next lock</p>
        </div>
      </section>
      <div className="wrap">
        <div className="filters">
          <Chips label="Round length" value={period} onChange={setPeriod} items={PERIODS.map((p) => ({ key: p, label: p ? `${p / 60} min` : "All" }))} />
          {symbols.length > 1 && (
            <select className="select pill-select" value={sym} onChange={(e) => setSym(e.target.value)} aria-label="Market">
              <option value="">Any coin</option>
              {symbols.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
          <button className="btn ghost" onClick={() => setMake(true)}>
            Create a room
          </button>
        </div>
        {list.loading && !list.data ? (
          <SkeletonRows n={4} h={88} />
        ) : list.error ? (
          <ErrorBox error={list.error} onRetry={list.reload} />
        ) : !shown.length ? (
          <Empty art={ART.emptyRing}>
            No room like that yet.{" "}
            <button className="link" onClick={() => setMake(true)}>
              Create it
            </button>
          </Empty>
        ) : (
          <>
            <div className="room-rows">
              {(every ? shown : shown.slice(0, 6)).map((r, i) => (
                <RoomRow key={r.id} room={r} i={i} />
              ))}
            </div>
            <div className="rows-foot">
              {house?.ready && <span>Talos (Bot) bets against you in empty rooms.</span>}
              {shown.length > 6 && (
                <button className="more" aria-expanded={every} onClick={() => setEvery((x) => !x)}>
                  {every ? "Fewer" : `All ${shown.length}`}
                </button>
              )}
            </div>
          </>
        )}
      </div>
      <Sheet open={make} onClose={() => setMake(false)} title="Create a room">
        <CreateRoom />
      </Sheet>
    </div>
  );
}

function RoomRow({ room, i = 0 }: { room: Room; i?: number }) {
  const now = useNow();
  const period = Number(room.period);
  const lock = Math.ceil((now + 1) / period) * period;
  const round = usePoll(() => agon.rooms.round(room.id, lock), [room.id, lock], 20_000);
  const hist = usePoll(() => agon.oracle.history(room.market, 20), [room.market.symbol], 60_000);
  const tick = useTick(room.market.symbol);
  const line = (hist.data ?? []).map((p) => priceToNumber(p.price)).reverse();
  const [p0, p1] = hist.data ?? [];
  const change = p0 && p1 ? ((Number(p0.price) - Number(p1.price)) / Number(p1.price)) * 100 : undefined;
  const up = round.data ? Number(round.data.up_pool) / 1e7 : 0;
  const dn = round.data ? Number(round.data.down_pool) / 1e7 : 0;
  const tot = up + dn;
  const upPct = tot > 0 ? Math.round((up / tot) * 100) : 50;
  return (
    <article {...reveal(i)} className="room-row">
      <Link to={`/rooms/${room.id}`} className="rr-main">
        <CoinToken sym={room.market.symbol} size={48} />
        <span className="rr-name">
          <b className="lines-1">{room.name}</b>
          <span className="num">{clock(lock - now)}</span>
        </span>
        <Spark values={line} up={(change ?? 0) >= 0} />
        <span className="rr-price">
          <b className="num">{tick ? `$${tick.price.toPrecision(5)}` : p0 ? `$${priceToNumber(p0.price).toPrecision(5)}` : hist.error ? "–" : "…"}</b>
          {change !== undefined && (
            <span className={`num ${change >= 0 ? "up" : "down"}`}>
              {change >= 0 ? "+" : "−"}
              {Math.abs(change).toFixed(2)}%
            </span>
          )}
        </span>
      </Link>
      <div className="rr-bet">
        <span className="rr-pool num">{tot > 0 ? `${tot.toFixed(0)} XLM` : "Empty"}</span>
        <Link className="up" to={`/rooms/${room.id}?side=up`} aria-label={`Up on ${room.name}, ${tot ? upPct : 0}% of the pool`}>
          ▲ Up
        </Link>
        <Link className="down" to={`/rooms/${room.id}?side=down`} aria-label={`Down on ${room.name}, ${tot ? 100 - upPct : 0}% of the pool`}>
          ▼ Down
        </Link>
        <span className="splitbar" aria-hidden="true">
          {/* Plain grey until there is money on a side. */}
          {tot > 0 && (
            <>
              <i className="u" style={{ width: `${upPct}%` }} />
              <i className="d" style={{ width: `${100 - upPct}%` }} />
            </>
          )}
        </span>
      </div>
    </article>
  );
}

/** The last hour and a half of Reflector's own records, without axes: a glance, not a chart. */
function Spark({ values, up }: { values: number[]; up: boolean }) {
  if (values.length < 2) return <span className="spark" />;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${(36 - ((v - lo) / (hi - lo || 1)) * 32).toFixed(2)}`).join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} fill="none" stroke={up ? "var(--up)" : "var(--down)"} strokeWidth="2.2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

function CreateRoom() {
  const w = useWallet();
  const act = useAct();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [sym, setSym] = useState("BTC");
  const [period, setPeriod] = useState(300);
  const submit = act(async (who) => {
    const tx = await agon.rooms.createRoom(who, name.trim() || `${sym} · ${period / 60} min`, { feed: market(sym).feed, symbol: sym }, period);
    nav(`/rooms/${await w.sendNew(tx, (id) => `Created room #${id}`)}`);
  });
  return (
    <>
      <h3>Market</h3>
      <CoinPicker value={sym} onChange={setSym} label="Room market" />
      <h3>Round length</h3>
      <Seg sm label="Round length" value={period} onChange={setPeriod} items={[300, 900, 3600].map((p) => ({ key: p, label: `${p / 60} min` }))} />
      <h3>Name</h3>
      <input className="input" maxLength={40} placeholder={`${sym} · ${period / 60} min`} value={name} onChange={(e) => setName(e.target.value)} aria-label="Room name" />
      <button className="btn lg block" disabled={!!w.busy} onClick={submit}>
        {w.busy ? <span className="spinner" /> : null} Create room
      </button>
      <SignNote />
    </>
  );
}

/* ------------------------------ Royale: the ring, one pot, one button ------------------------------ */

const DEFAULT_POOL = ["BTC", "ETH", "XLM", "SOL", "XRP", "ADA", "AVAX", "LINK"];

function RoyaleHost() {
  const w = useWallet();
  const act = useAct();
  const { house } = useHouse();
  const nav = useNavigate();
  const now = useNow();
  const list = useRoyales(w.activity.length, 15_000);
  const [stake, setStake] = useState(1);
  const [max, setMax] = useState(8);
  const [lead, setLead] = useState(1);
  const [pool, setPool] = useState<string[]>(DEFAULT_POOL);
  const [pick, setPick] = useState<string>("");
  const [fill, setFill] = useState<"house" | "friends">("house");
  const [more, setMore] = useState(false);
  const [every, setEvery] = useState(false);
  const friends = fill === "friends";
  const start = nextBoundary(60, now) + (lead - 1) * RESOLUTION;
  const openTable = (list.data ?? []).find((r) => statusOf(r.status) === "Open" && Number(r.start_ts) > now + 15 && r.entries.length < r.max_players);
  const seats = Math.min(max, pool.length);
  const toggle = (s: string) => {
    setPool((p) => (p.includes(s) ? p.filter((x) => x !== s) : p.length >= 16 ? p : [...p, s]));
    if (s === pick) setPick("");
  };
  const submit = act(async (who) => {
    const markets = pool.map((s) => ({ feed: market(s).feed, symbol: s }));
    const idx = pick ? pool.indexOf(pick) : -1;
    const tx = await agon.royale.create({ creator: who, stake: xlmToStroops(stake), startTs: start, maxPlayers: seats, pool: markets, pick: idx >= 0 ? idx : undefined });
    // Told before it opens, or the house bots would fill the friends' seats within seconds.
    const expected = BigInt(resultOf<bigint>(tx));
    if (friends) await api.hold("royale", expected).catch(() => undefined);
    const id = BigInt(await w.sendNew(tx, (n) => `Started royale #${n} (${stake} XLM entry)`));
    if (friends && id !== expected) await api.hold("royale", id).catch(() => undefined);
    nav(`/royale/${id}`);
  });
  const rows = list.data ?? [];
  return (
    <div className="screen host">
      <section className="ringside">
        <img src={ART.ring} alt="" width={1536} height={1024} />
        <Bar title="Royale" />
        <div className="ringside-in">
          <p className="big-pot num">
            {stroopsToXlm(xlmToStroops(stake) * BigInt(seats), 0)} <span>XLM</span>
          </p>
          <p className="ringside-k">Last one standing</p>
          <Seg label="Seats" value={max} onChange={setMax} items={[3, 4, 6, 8, 12, 16].map((n) => ({ key: n, label: n }))} />
          <Seg label="Entry" value={stake} onChange={setStake} unit="XLM" items={[1, 2, 5].map((n) => ({ key: n, label: n }))} />
          <div className="pair">
            <button className="btn lg" disabled={!!w.busy || pool.length < 2} onClick={submit}>
              {w.busy ? <span className="spinner" /> : null} Host · {stake} XLM
            </button>
            <button className="btn ghost" onClick={() => setMore(true)}>
              More
            </button>
          </div>
          {openTable && (
            <Link className="link join-table" to={`/royale/${openTable.id}`}>
              Or join #{String(openTable.id)} · {stroopsToXlm(openTable.stake, 0)} XLM · {clock(Number(openTable.start_ts) - now)}
            </Link>
          )}
        </div>
      </section>

      <div className="wrap">
        {list.loading && !list.data ? (
          <SkeletonRows n={2} />
        ) : list.error ? (
          <ErrorBox error={list.error} onRetry={list.reload} />
        ) : rows.length ? (
          <section className="fights">
            <div className="fights-h">
              <h2>Royales</h2>
              {rows.length > 3 && (
                <button className="more" aria-expanded={every} onClick={() => setEvery((x) => !x)}>
                  {every ? "Fewer" : "All"}
                </button>
              )}
            </div>
            <div className="fights-in wide">
              {(every ? rows : rows.slice(0, 3)).map((r, i) => (
                <RoyaleRow key={String(r.id)} r={r} now={now} i={i} />
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <Sheet open={more} onClose={() => setMore(false)} title="Set the table">
        {house?.ready && (
          <>
            <h3>Empty seats</h3>
            <Seg sm label="Empty seats" value={fill} onChange={setFill} items={[{ key: "house" as const, label: "House bots, now" }, { key: "friends" as const, label: "Friends first" }]} />
            {friends && <p className="hint">Bots take what's left before the bell.</p>}
          </>
        )}
        <h3>Joining closes</h3>
        <Seg sm label="Joining closes" value={lead} onChange={setLead} items={[1, 2, 3, 6].map((n) => ({ key: n, label: n === 1 ? "Next bell" : `~${n * 5} min` }))} />
        <h3>
          Coin pool <span className="r num">{pool.length}</span>
        </h3>
        <div className="coin-grid" role="group" aria-label="Coin pool">
          {FIGHT_MARKETS.map((m) => (
            <button key={m.symbol} aria-pressed={pool.includes(m.symbol)} onClick={() => toggle(m.symbol)}>
              <CoinToken sym={m.symbol} size={28} />
              {m.symbol}
            </button>
          ))}
        </div>
        <h3>Your coin</h3>
        <select className="select" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Your coin">
          <option value="">Let drand deal it</option>
          {pool.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <details className="fold">
          <summary>Who deals the coins?</summary>
          <p>drand, a public randomness network. The royale commits to a round that hasn't happened yet, and Lathra's beacon checks its signature on chain. The same seed breaks ties.</p>
          <p>Too few fighters, and every entry goes back.</p>
        </details>
        <button className="btn lg block" onClick={() => setMore(false)}>
          Done
        </button>
      </Sheet>
    </div>
  );
}
