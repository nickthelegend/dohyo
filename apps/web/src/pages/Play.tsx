/**
 * Play: the ways in, then the lobby of each: /play/clash, /play/live, /play/rooms, /play/royale and /play/squads.
 * A lobby is one scene with one row of controls. Everything rarer is in its "More" sheet. Every list reads the
 * contracts.
 */
import { ART, CAST, RIVAL_BOT, pic } from "../art";
import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FIGHT_MARKETS, FRIEND_LEAD, RESOLUTION, canFight, closesAt, formatUsd, personUntil, hasLive, market, nextBoundary, openRound, statusOf, stroopsToXlm, xlmToStroops, resultOf, type Room } from "@dohyo/sdk";
import { api } from "../lib/server";
import { useWallet } from "../lib/wallet";
import { mayPlay } from "../lib/limits";
import { usePoll, useNow, hhmm, clock } from "../lib/hooks";
import { agon, phaseOf, useClashes, useRoyales } from "../lib/arena";
import { CoinPicker, ErrorBox, Move, SignNote, useHouse, useNames, nameOf } from "../components/common";
import { FightList, RoyaleRow } from "../components/clash-bits";
import { Choice, Chips, CoinToken, DirPick, Empty, LiveDot, OutOfXlm, Seg, SkeletonRows } from "../components/ui";
import { Bar } from "../components/shell";
import { CallPick, Desk } from "../components/Desk";
import { Crowd, Warmup, useLastFive } from "../components/Warmup";
import { HOUSE } from "../components/QuickFight";
import { useMyFighter } from "../bout/cast";
import { pairOf, wrestler } from "../fighters";
import { PriceChart } from "../components/PriceChart";
import { Sheet } from "../components/sheet";
import { useAct } from "../components/join";
import Squads from "./Squads";
import LiveLobby from "./LiveLobby";
import { hasPerson, houseName, peoplesSquads } from "../lib/demo";
import { LEAD, botsSit, insteadOf, leadFor, missed, oneAddress } from "../lib/corner";
import { BET_LEAD, sideOf, useOpenClash } from "../lib/fight";
import { LENGTHS, notToday, plainName } from "../lib/offer";
import { wholeStake } from "../lib/typed";
import { useNowPrices, useOffer } from "../lib/prices";
import { allSquads } from "../lib/squad";
import { MLink, reveal } from "../components/motion";

const TABS = ["clash", "live", "rooms", "royale", "squads"] as const;
type TabName = (typeof TABS)[number];

export default function Play() {
  const { tab } = useParams();
  if (!tab) return <Arena />;
  // Where the first quick bouts were.
  if (tab === "quick") return <Navigate to="/play/live" replace />;
  const t = (TABS as readonly string[]).includes(tab) ? (tab as TabName) : "clash";
  // Without its contract on testnet there is no Live bout, and nothing here speaks of one.
  if (t === "live" && hasLive()) return <LiveLobby />;
  if (t === "clash" || t === "live") return <ClashLobby />;
  if (t === "rooms") return <RoomsLobby />;
  if (t === "royale") return <RoyaleHost />;
  return <Squads />;
}

/* ------------------------------ the ways in ------------------------------ */

function Arena() {
  const w = useWallet();
  const now = useNow();
  const list = useClashes(w.activity.length);
  const royales = useRoyales();
  const squads = usePoll(allSquads, [], 60_000);
  const pot = usePoll(async () => (await agon.season.summary(await agon.season.season())).pot, [], 60_000);
  const all = list.data ?? [];
  // Only what people play is counted here: our own tests and bots would look like a crowd that isn't there.
  const live = all.filter((c) => phaseOf(c, now) === "live" && hasPerson([c.creator, c.joiner])).length;
  const waiting = all.filter((c) => phaseOf(c, now) === "open" && hasPerson([c.creator])).length;
  const openRoyales = (royales.data ?? []).filter((r) => statusOf(r.status) === "Open" && now < closesAt(r.start_ts) && hasPerson(r.entries.map((e) => e.player))).length;
  const teams = peoplesSquads(squads.data ?? []).length;
  const mine = useLastFive({ sym: "XLM", up: true });
  // The two on the painting call XLM up and down. Whoever would be ahead right now has the ring around their tag.
  const ahead = !mine ? null : mine > 0 ? "a" : "b";
  const modes: { to: string; art: string; at: string; t: string; s: string; on?: string; over?: ReactNode }[] = [
    {
      to: "/play/clash",
      art: ART.clashScene,
      at: "50% 50%",
      t: "Fight",
      s: "1 against 1",
      on: live ? `${live} live` : waiting ? `${waiting} waiting` : undefined,
      over: (["a", "b"] as const).map((k) => (
        <span key={k} className={`wu-tag ${k}`} data-lead={ahead === k || undefined}>
          <CoinToken sym="XLM" size={40} />
          <b className={k === "a" ? "up" : "down"}>{k === "a" ? "▲ up" : "▼ down"}</b>
        </span>
      )),
    },
    ...(hasLive() ? [{ to: "/play/live", art: ART.faceoff, at: "71% 50%", t: "Live", s: "60 seconds, live prices" }] : []),
    {
      to: "/play/rooms",
      art: ART.arena,
      at: "50% 40%",
      t: "Rooms",
      s: "Bet with the crowd",
      over: (
        <span className="hub-bet">
          <i className="up">▲</i>
          <CoinToken sym="BTC" size={72} />
          <i className="down">▼</i>
        </span>
      ),
    },
    { to: "/play/royale", art: ART.ring, at: "84% 50%", t: "Royale", s: "Last one standing wins", on: openRoyales ? `${openRoyales} filling up` : undefined },
    { to: "/play/squads", art: ART.vault, at: "97% 50%", t: "Squads", s: "Three keys, one pot", on: teams > 1 ? `${teams} squads` : undefined },
  ];
  return (
    <div className="screen hub">
      <Bar title="Play" />
      <nav className={`slants of-${modes.length}`} aria-label="Games">
        {modes.map((x, i) => (
          <MLink key={x.to} to={x.to} data-tour={x.to.slice(6)} className="slant" {...reveal(i)}>
            <span className="slant-in">
              <img src={x.art} alt="" style={{ objectPosition: x.at }} />
              {x.over}
              <span className="slant-t">
                <b>{x.t}</b>
                <span>{x.s}</span>
              </span>
              {x.on && (
                <span className="slant-on num">
                  <LiveDot /> {x.on}
                </span>
              )}
              {!i && (
                <span className="btn slant-go">
                  <span className="two">
                    Fight now
                    <i className="pays num">Winner gets 4 XLM</i>
                  </span>
                </span>
              )}
            </span>
          </MLink>
        ))}
      </nav>
      <div className="hub-foot">
        <Link to="/leaderboard" data-tour="pot" className="pot-line">
          <img src={ART.trophy} alt="" width={52} height={52} />
          <b className="num gold">{pot.data !== undefined ? `${stroopsToXlm(pot.data, 0)} XLM` : pot.error ? "—" : "…"}</b>
          <span>Weekly prize · We chip in</span>
        </Link>
        <Link to="/practice" data-tour="practice" className="pot-line">
          <img src={ART.mascot} alt="" width={52} height={52} />
          <b>Practice</b>
          <span>Free, no XLM</span>
        </Link>
      </div>
    </div>
  );
}

/* ------------------------------ Clash: the desk, with every choice ------------------------------ */

const STAKES = [1, 2, 5, 10];
type Rival = "house" | "friend" | "player";

function ClashLobby() {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const act = useAct();
  const { hash } = useLocation();
  const { house } = useHouse();
  const open = useOpenClash();
  const [q] = useSearchParams();
  const instead = q.get("instead");
  const again = instead ?? q.get("rematch");
  const against = q.get("against");
  const old = usePoll(() => (again && /^\d+$/.test(again) ? agon.clash.get(BigInt(again)) : Promise.resolve(null)), [again]);
  const list = useClashes(w.activity.length);
  // "Same call" on somebody's post brings their coin and their side along.
  const [sym, setSym] = useState(() => (canFight(q.get("coin") ?? "") ? q.get("coin")! : "XLM"));
  const [up, setUp] = useState(q.get("call") !== "down");
  const [mode, setMode] = useState<"open" | "mirror" | "pick">("mirror");
  const [oSym, setOSym] = useState("BTC");
  const [oUp, setOUp] = useState(false);
  // A line typed on Home may ask for a stake and a length of its own.
  const [stake, setStake] = useState(() => (wholeStake(Number(q.get("stake"))) ? Number(q.get("stake")) : 2));
  const [want, setRounds] = useState(() => LENGTHS.find((r) => r * 5 === Number(q.get("min"))) ?? 1);
  const [picked, setRival] = useState<Rival | null>(against ? "player" : null);
  const [invite, setInvite] = useState(against ?? "");
  const [more, setMore] = useState(false);
  const talos = house?.ready ? house.bots.find((b) => b.name === CAST.rival) : undefined;
  const rival: Rival = picked ?? (talos ? "house" : "friend");

  // A rematch opens with the old fight's coins, stake and length, and the same rival in the other corner.
  useEffect(() => {
    const c = old.data;
    if (!c) return;
    // Somebody came too late for this one: their corner and whoever sent the link. An old link opens the usual desk.
    const late = instead && missed(c, phaseOf(c, now), now, w.address) ? insteadOf(c) : null;
    const mine = late ? late.mine : c.joiner && c.joiner === w.address ? c.b : c.a;
    const theirs = late ? late.theirs : mine === c.a ? c.b : c.a;
    const foe = late ? late.rival : mine === c.a ? c.joiner : c.creator;
    setSym(mine.market.symbol);
    setUp(mine.up);
    if ((c.joiner || late) && theirs.market.symbol === mine.market.symbol && theirs.up !== mine.up) setMode("mirror");
    else if (c.b_open && !c.joiner && !late) setMode("open");
    else {
      setMode("pick");
      setOSym(theirs.market.symbol);
      setOUp(theirs.up);
    }
    const xlm = Number(c.stake) / 1e7;
    setStake(xlm);
    setRounds(c.rounds);
    const playing = !!late || w.address === c.creator || w.address === c.joiner;
    if (playing && foe && !houseName(foe)) {
      setRival("player");
      setInvite(foe);
    }
  }, [old.data, w.address, instead]);
  useEffect(() => {
    if (hash === "#all" && list.data) document.getElementById("all")?.scrollIntoView();
    // Only on arrival: the list keeps polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash, !!list.data]);

  const myself = useMyFighter();
  const all = list.data ?? [];
  const openOnes = all.filter((c) => phaseOf(c, now) === "open");
  const them = mode === "open" ? null : mode === "mirror" ? { sym, up: !up } : { sym: oSym, up: oUp };
  const only = rival === "player" ? oneAddress(invite, w.address) : undefined;
  const whose = rival === "player" && !only;
  const foe = rival === "house" ? CAST.rival : rival === "player" ? (only ? nameOf(names, only) : "one address") : "a friend";
  // What moves too little for the length asked for goes to the shortest one that is worth a fight.
  const offer = useOffer();
  const versus = mode === "pick" ? oSym : null;
  const fits = offer.fit(sym, versus, want);
  const rounds = fits ?? want;
  const stakes = STAKES.includes(stake) ? STAKES : [...STAKES, stake].sort((x, y) => x - y);
  const start = nextBoundary(leadFor(rival === "house" ? talos?.address : undefined), now);

  const submit = act(async (who) => {
    setMore(false);
    // Asked again of the account that opens it, which may have signed in only now.
    const invited = rival === "player" ? oneAddress(invite, who) : undefined;
    if (rival === "player" && !invited) throw new Error("Whose address? This one can't be invited.");
    await open(
      {
        a: sideOf(sym, up),
        b: them ? sideOf(them.sym, them.up) : undefined,
        stake,
        rounds,
        invited: rival === "house" ? talos?.address : invited,
        hold: rival === "friend",
      },
      who,
    );
  });

  return (
    <div className="screen setup">
      <Bar back="/play" title={again && !instead && old.data ? `Rematch of #${again}` : "Fight"} />
      {old.error && (
        <div className="wrap">
          <ErrorBox error={old.error} />
        </div>
      )}
      <Warmup
        me={wrestler(myself, "")}
        rival={rival === "house" ? HOUSE : only ? { ...pairOf(only).a, ...wrestler(pairOf(only).a.drawing, "-white") } : null}
        name={rival === "house" ? RIVAL_BOT : only ? foe : "Anyone"}
        a={{ sym, up }}
        b={them}
        pot={stake * 2}
      />
      <Desk symbol={sym} onSymbol={setSym} offered={(s) => offer.fit(s, versus, want) !== null} bet={{ up, start, end: start + rounds * RESOLUTION }} bell={{ word: "Starts in", at: start }} label="Your fight">
        <h2 className="desk-ask">
          {sym} in {rounds * 5} minutes: up or down?
        </h2>
        <DirPick up={up} onChange={setUp} />
        {house?.out ? (
          <OutOfXlm why={house.out} />
        ) : (
          <div className="desk-go">
            <Seg label="Stake" value={stake} onChange={setStake} unit="XLM each" items={stakes.map((s) => ({ key: s, label: s }))} />
            <button className="btn lg" disabled={!!w.busy || fits === null || whose} onClick={submit}>
              {w.busy ? <span className="spinner" /> : null}
              <span className="two">
                {fits === null ? plainName(sym) : rival === "house" ? `Fight ${RIVAL_BOT}` : rival === "player" ? "Send it" : "Challenge anyone"}
                <i className="pays num">{fits === null ? offer.why : whose ? "Whose address?" : `Winner gets ${stake * 2} XLM`}</i>
              </span>
            </button>
          </div>
        )}
        <button className="terms" onClick={() => setMore(true)}>
          <b>
            <span className="lines-1">vs {foe}</span> {rival === "house" && <span className="chip-tag">Bot</span>}
          </b>
          <span>
            {them ? "" : "They pick a coin, "}
            {rounds * 5} min
          </span>
          <em>Change</em>
        </button>
      </Desk>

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
            { key: "house" as const, label: RIVAL_BOT, disabled: !talos },
            { key: "friend" as const, label: "A friend" },
            { key: "player" as const, label: "One address" },
          ]}
        />
        <p className="hint">{rival === "house" ? "Our house bot. It answers in seconds." : rival === "friend" ? (talos ? `You get a link. ${CAST.rival} steps in if nobody comes.` : "You get a link to send.") : "Only this account can join."}</p>
        {rival === "player" && <input className="input" placeholder="C… or G… address" value={invite} onChange={(e) => setInvite(e.target.value)} aria-label="Invited address" />}

        <h3>Their coin</h3>
        <div role="group" aria-label="Their corner">
          <Choice on={mode === "mirror"} disabled={offer.fit(sym, null, want) === null} onClick={() => setMode("mirror")} icon={<CoinToken sym={sym} size={34} />} title={`${sym} ${up ? "down" : "up"}`} sub="Same coin, other side" />
          <Choice on={mode === "pick"} onClick={() => setMode("pick")} icon={<CoinToken sym={oSym} size={34} />} title="Coin against coin" sub="Bigger move wins" />
          <Choice on={mode === "open"} disabled={offer.fit(sym, null, want) === null} onClick={() => setMode("open")} icon={<img src={ART.radar} alt="" width={36} height={36} />} title="They choose" sub="When they join" />
        </div>
        {mode === "pick" && (
          <div ref={toView}>
            <CallPick symbol={oSym} onSymbol={setOSym} offered={(s) => offer.fit(sym, s, want) !== null} up={oUp} onUp={setOUp} label="Their coin" bet={{ start, end: start + rounds * RESOLUTION }} />
          </div>
        )}

        <h3>Length</h3>
        <Seg sm label="Fight length" value={rounds} onChange={setRounds} items={LENGTHS.map((r) => ({ key: r, label: `${r * 5} min`, disabled: !offer.ok(sym, versus, r) }))} />
        <details className="fold">
          <summary>Why not one minute?</summary>
          <p>Reflector publishes one price every five minutes, the average of those five minutes.</p>
          <p>That is also why corners close four minutes before the bell: later than that, the opening price starts to show.</p>
        </details>

        <dl className="kv big">
          <dt>Bells</dt>
          <dd>
            {hhmm(start)} and {hhmm(start + rounds * RESOLUTION)}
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
  const list = usePoll(() => agon.rooms.rooms(0, 25), [w.activity.length], 30_000);
  const [period, setPeriod] = useState<number>(0);
  const [sym, setSym] = useState<string>("");
  const [make, setMake] = useState(false);
  const [every, setEvery] = useState(false);
  const all = list.data ?? [];
  const symbols = [...new Set(all.map((r) => r.market.symbol))].sort();
  const offer = useOffer();
  const rests = (r: Room) => !offer.ok(r.market.symbol, null, Number(r.period) / RESOLUTION);
  const shown = all.filter((r) => (!period || Number(r.period) === period) && (!sym || r.market.symbol === sym)).sort((a, b) => Number(rests(a)) - Number(rests(b)));
  // A handful of rooms needs no filter.
  const many = all.length > 6;
  return (
    <div className="screen rooms">
      <Bar title="Rooms" />
      <Crowd />
      <div className="wrap">
        {many && (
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
          </div>
        )}
        {list.loading && !list.data ? (
          <SkeletonRows n={4} h={88} />
        ) : list.error ? (
          <ErrorBox error={list.error} onRetry={list.reload} />
        ) : !shown.length ? (
          <Empty art={ART.emptyRing}>
            <h2>No rooms yet</h2>
            <button className="btn" onClick={() => setMake(true)}>
              Create a room
            </button>
          </Empty>
        ) : (
          <>
            <div className="room-cards">
              {(every ? shown : shown.slice(0, 6)).map((r, i) => (
                <RoomCard key={r.id} room={r} rests={rests(r)} i={i} />
              ))}
            </div>
            <div className="rows-foot">
              <button className="btn ghost" onClick={() => setMake(true)}>
                Create a room
              </button>
              {shown.length > 6 && (
                <button className="more" aria-expanded={every} onClick={() => setEvery((x) => !x)}>
                  {every ? "Fewer" : "All"}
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

/** One room as what it asks: this coin, up or down. Either answer opens it with that side picked. */
function RoomCard({ room, rests, i = 0 }: { room: Room; /** Its coin hardly moves today, so it takes no bets. */ rests: boolean; i?: number }) {
  const now = useNow();
  const period = Number(room.period);
  const lock = openRound(period, now, BET_LEAD);
  const round = usePoll(() => agon.rooms.round(room.id, lock), [room.id, lock], 20_000);
  const at = useNowPrices([room.market.symbol])[room.market.symbol];
  const sym = room.market.symbol;
  const left = lock - BET_LEAD - now;
  const side = (up: boolean) => {
    const pool = round.data ? (up ? round.data.up_pool : round.data.down_pool) : 0n;
    return (
      <Link to={`/rooms/${room.id}${up ? "" : "?side=down"}`} className={up ? "u" : "d"} aria-label={`${sym} ${up ? "up" : "down"}`}>
        <b>
          <span aria-hidden="true">{up ? "▲" : "▼"}</span> {up ? "Up" : "Down"}
        </b>
        {pool > 0n && <i className="num">{stroopsToXlm(pool, 0)} XLM</i>}
      </Link>
    );
  };
  return (
    <article {...reveal(i)} className={`room-card ${rests ? "rests" : ""}`}>
      <Link to={`/rooms/${room.id}`} className="rc-top">
        <CoinToken sym={sym} size={52} />
        <span className="rc-name">
          <b className="lines-1">{room.name.startsWith(`${sym} ·`) ? sym : room.name}</b>
          <span>{period / 60} min</span>
        </span>
        <Spark values={at?.day ?? []} up={(at?.move ?? 0) >= 0} />
        <span className="rc-price">
          <b className="num">{at ? `$${formatUsd(at.price)}` : "…"}</b>
          {at && <Move of={{ move: at.move, over: "24 h" }} />}
        </span>
      </Link>
      {rests ? (
        <p className="rc-rests">Resting today</p>
      ) : (
        <div className="rc-act">
          {side(true)}
          {side(false)}
          <span className={`rc-left num ${left <= 10 ? "hot" : ""}`}>
            <i>Closes in</i>
            <b>{clock(left)}</b>
          </span>
        </div>
      )}
    </article>
  );
}

/** A coin's day without axes: a glance, not a chart. */
function Spark({ values, up }: { values: number[]; up: boolean }) {
  if (values.length < 2) return <span className="spark" />;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const y = (v: number) => 92 - ((v - lo) / (hi - lo || 1)) * 84;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  return (
    <span className={`spark ${up ? "up" : "down"}`} aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <polygon points={`0,100 ${pts} 100,100`} fill="currentColor" opacity="0.13" />
        <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <i style={{ top: `${y(values[values.length - 1])}%` }} />
    </span>
  );
}

/** What a choice opens further down a sheet comes into view by itself. */
const toView = (el: HTMLElement | null) => {
  const sheet = el?.closest(".sheet");
  if (!el || !sheet) return;
  const [a, b] = [el.getBoundingClientRect(), sheet.getBoundingClientRect()];
  // Only the sheet: scrollIntoView would push the page behind it as well.
  sheet.scrollBy({ top: a.top + a.height / 2 - (b.top + b.height / 2), behavior: "smooth" });
};

/** What the contract takes. */
const ROOM_ROUNDS = [1, 3, 12];
function CreateRoom() {
  const w = useWallet();
  const act = useAct();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [sym, setSym] = useState("BTC");
  const [asked, setPeriod] = useState(300);
  const offer = useOffer();
  const fits = offer.fit(sym, null, asked / RESOLUTION, ROOM_ROUNDS);
  const period = fits ? fits * RESOLUTION : asked;
  const submit = act(async (who) => {
    const tx = await agon.rooms.createRoom(who, name.trim() || `${sym} · ${period / 60} min`, { feed: market(sym).feed, symbol: sym }, period);
    nav(`/rooms/${await w.sendNew(tx, (id) => `Created room #${id}`)}`);
  });
  return (
    <>
      <h3>Market</h3>
      <CoinPicker value={sym} onChange={setSym} offered={(s) => offer.fit(s, null, 1, ROOM_ROUNDS) !== null} label="Room market" />
      <h3>Round length</h3>
      <Seg sm label="Round length" value={period} onChange={setPeriod} items={ROOM_ROUNDS.map((r) => ({ key: r * RESOLUTION, label: `${r * 5} min`, disabled: !offer.ok(sym, null, r) }))} />
      <h3>Name</h3>
      <input className="input" maxLength={40} placeholder={`${sym} · ${period / 60} min`} value={name} onChange={(e) => setName(e.target.value)} aria-label="Room name" />
      <button className="btn lg block" disabled={!!w.busy || !fits} onClick={submit}>
        {w.busy ? <span className="spinner" /> : null} {fits ? "Create room" : notToday(offer, sym)}
      </button>
      <SignNote />
    </>
  );
}

/* ------------------------------ Royale: the ring, one pot, one button ------------------------------ */

const DEFAULT_POOL = ["BTC", "ETH", "XLM", "SOL", "XRP", "ADA", "AVAX", "LINK"].filter(canFight);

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
  const start = nextBoundary((friends ? FRIEND_LEAD : LEAD) + 15, now) + (lead - 1) * RESOLUTION;
  const openTable = (list.data ?? []).find((r) => statusOf(r.status) === "Open" && personUntil(r.start_ts, botsSit(house, r)) > now + 15 && r.entries.length < r.max_players);
  const seats = Math.min(max, pool.length);
  const toggle = (s: string) => {
    setPool((p) => (p.includes(s) ? p.filter((x) => x !== s) : p.length >= 16 ? p : [...p, s]));
    if (s === pick) setPick("");
  };
  const submit = act(async (who) => {
    await mayPlay(xlmToStroops(stake));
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
        <img {...pic("ring")} />
        <Bar title="Royale" />
        <div className="ringside-in">
          <p className="ringside-k">Last one standing wins</p>
          <p className="big-pot num">
            {stroopsToXlm(xlmToStroops(stake) * BigInt(seats), 0)} <span>XLM</span>
          </p>
          <Seg label="Seats" value={max} onChange={setMax} unit="players" items={[3, 4, 6, 8, 12, 16].map((n) => ({ key: n, label: n }))} />
          <Seg label="Entry" value={stake} onChange={setStake} unit="XLM each" items={[1, 2, 5].map((n) => ({ key: n, label: n }))} />
          <div className="pair">
            <button className="btn lg" disabled={!!w.busy || pool.length < 2} onClick={submit}>
              {w.busy ? <span className="spinner" /> : null} Host for {stake} XLM
            </button>
            <button className="btn ghost" onClick={() => setMore(true)}>
              More
            </button>
          </div>
          {openTable && (
            <Link className="link join-table" to={`/royale/${openTable.id}`}>
              Or join #{String(openTable.id)} for {stroopsToXlm(openTable.stake, 0)} XLM, open for {clock(personUntil(openTable.start_ts, botsSit(house, openTable)) - now)}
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
            {friends && <p className="hint">Bots take what's left before it closes.</p>}
          </>
        )}
        <h3>Joining closes</h3>
        <Seg sm label="Joining closes" value={lead} onChange={setLead} items={[1, 2, 3, 6].map((n) => ({ key: n, label: n === 1 ? "Soonest" : `+${(n - 1) * 5} min` }))} />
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
        {pick && (
          <div ref={toView}>
            <PriceChart small symbol={pick} bet={{ up: true, start, end: start + RESOLUTION }} />
          </div>
        )}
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
