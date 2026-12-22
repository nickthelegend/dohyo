/**
 * Play: Clashy's Arena tab (app/src/app/(tabs)/arena.tsx) as Agon's hub, and Clashy's game screens as the
 * four lobbies: /play/clash (Clashy's Clash screen), /play/rooms (built in the same language), /play/royale
 * (Clashy's Royale host) and /play/squads (Clashy's Squads tab). Every list reads the contracts.
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FIGHT_MARKETS, RESOLUTION, market, nextBoundary, priceToNumber, statusOf, stroopsToXlm, xlmToStroops, resultOf, type Room, type Royale } from "@agon/sdk";
import { api } from "../lib/server";
import { useWallet } from "../lib/wallet";
import { usePoll, useNow, utc, clock } from "../lib/hooks";
import { agon, allClashes, phaseOf, rankPlayers, useClashes, useRoyales } from "../lib/arena";
import { AccountGate, CoinPicker, ErrorBox, KindTag, SignNote, Who, useHouse, useNames, nameOf } from "../components/common";
import { VersusRow } from "../components/clash-bits";
import { ART, Avatar, BackBtn, BalancePill, Chips, Choice, CoinToken, DirPick, LiveDot, Money, Pending, SectionHead, Seg, SkeletonRows } from "../components/ui";
import Squads from "./Squads";
import { houseName } from "../lib/demo";
import { LEAD, sideOf, useOpenClash } from "../lib/fight";
import { useTick } from "../lib/live";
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
  const pot = usePoll(async () => (await agon.season.summary(await agon.season.season())).pot, [], 60_000);
  const press = usePress(0.985);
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

      <MLink to="/play/clash" className="mode lead" {...press} {...reveal(0)} style={{ marginTop: 14 }}>
        <img src={ART.faceoff} alt="" style={{ objectPosition: "50% 40%" }} />
        {(live.length > 0 || waiting > 0) && <em>{live.length ? `${live.length} live` : `${waiting} waiting for a rival`}</em>}
        <b>Clash</b>
        <span>One rival, one pot. Back a coin, call it up or down, and Reflector's price at the bell decides who takes both stakes.</span>
        <i className="btn lg">Find a rival · from 1 XLM</i>
      </MLink>
      <div className="modes" style={{ marginTop: 12 }}>
        {[
          { to: "/play/rooms", art: ART.arena, t: "Rooms", s: "Up or down, a round every 5, 15 or 60 minutes. Winners split the pool.", n: rooms.data ? `${rooms.data.length} open` : "", at: "50% 60%" },
          { to: "/play/royale", art: ART.ring, t: "Royale", s: "Up to 16 fighters. The worst coin is out at every bell.", n: openRoyales ? `${openRoyales} filling up` : "", at: "50% 60%" },
          { to: "/play/squads", art: ART.vault, t: "Squads", s: "Three friends, one vault. Two passkeys open a fight.", n: "", at: "82% 50%" },
          { to: "/leaderboard", art: ART.pot, t: "Season pot", s: "The week's top three split it. Anyone can add to it.", n: pot.data !== undefined ? `${stroopsToXlm(pot.data, 0)} XLM` : "", at: "84% 40%" },
        ].map((x, i) => (
          <MLink key={x.to} to={x.to} className="mode" {...reveal(i + 1)} {...press}>
            <img src={x.art} alt="" loading="lazy" style={{ objectPosition: x.at }} />
            {x.n && <em>{x.n}</em>}
            <b>{x.t}</b>
            <span>{x.s}</span>
          </MLink>
        ))}
      </div>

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
            <p className="grow" style={{ color: "var(--muted)" }}>The ring is free. Take it: a clash starts at the next five-minute bell.</p>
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
              <div style={{ margin: "8px auto 0", width: 76 }}>
                <Avatar address={p.player} size={76} />
              </div>
              <div className="t-label lines-1" style={{ marginTop: 8 }}>
                <TopName a={p.player} />
              </div>
              <div className="t-small">
                {p.wins}W · {p.losses}L{p.royales ? ` · ${p.royales} royale` : ""}
              </div>
              <KindTag a={p.player} />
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
type Rival = "house" | "friend" | "player";

function ClashLobby() {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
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
  const talos = house?.ready ? house.bots.find((b) => b.name === "Talos") : undefined;
  const rival: Rival = picked ?? (talos ? "house" : "friend");
  const tick = useTick(sym);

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
    else {
      setMode("pick");
      setOSym(theirs.market.symbol);
      setOUp(theirs.up);
    }
    const xlm = Number(stroopsToXlm(c.stake, 7));
    setStake(xlm);
    setRounds(c.rounds);
    const playing = w.address === c.creator || w.address === c.joiner;
    if (playing && foe && !houseName(foe)) {
      setRival("player");
      setInvite(foe);
    }
  }, [old.data, w.address]);

  const start = nextBoundary(LEAD, now);
  const pot = xlmToStroops(stake) * 2n;
  const all = list.data ?? [];
  const openOnes = all.filter((c) => phaseOf(c, now) === "open");
  const them = mode === "open" ? null : mode === "mirror" ? { sym, up: !up } : { sym: oSym, up: oUp };
  const foe = rival === "house" ? "Talos" : rival === "player" && invite.trim() ? nameOf(names, invite.trim()) : rival === "friend" ? "Your friend" : "Your rival";
  const stakes = STAKES.includes(stake) ? STAKES : [...STAKES, stake].sort((x, y) => x - y);

  const submit = () =>
    open({
      a: sideOf(sym, up),
      b: them ? sideOf(them.sym, them.up) : undefined,
      stake,
      rounds,
      invited: rival === "house" ? talos?.address : rival === "player" ? invite.trim() || undefined : undefined,
      hold: rival === "friend",
    });

  return (
    <div className="page">
      <Top />
      <div className="cols lobby">
        <div>
          <h1 className="big-title">{again && old.data ? `Rematch of clash #${again}` : "Clash"}</h1>
          <p className="lead-text">Back a coin and call it. Reflector's prices at two bells decide, and the winner takes both stakes.</p>
          {old.error && <ErrorBox error={old.error} />}

          <div className="field-label">Your coin</div>
          <CoinPicker value={sym} onChange={setSym} label="Your coin" />
          <div className="field-label">
            Your call {tick && <span className="r num">now ${tick.price.toPrecision(5)}</span>}
          </div>
          <DirPick up={up} onChange={setUp} />

          <div className="field-label">Who takes the other corner</div>
          <Seg
            label="Your rival"
            value={rival}
            onChange={setRival}
            items={[
              { key: "house" as const, label: "Talos, now", disabled: !talos },
              { key: "friend" as const, label: "A friend" },
              { key: "player" as const, label: "One address" },
            ]}
          />
          <p className="hint">
            {rival === "house"
              ? "Talos is Agon's house bot. He puts up his own testnet XLM and answers in about five seconds."
              : rival === "friend"
                ? `You get a link to send. The corner is kept for them${talos ? ", and if nobody comes Talos steps in 40 seconds before the bell" : ""}.`
                : "Only this account can join."}
          </p>
          {rival === "player" && <input className="input" style={{ marginTop: 8 }} placeholder="C… or G… address" value={invite} onChange={(e) => setInvite(e.target.value)} aria-label="Invited address" />}

          <div className="field-label">Their coin</div>
          <div role="radiogroup" aria-label="Your rival's corner">
            <Choice on={mode === "mirror"} onClick={() => setMode("mirror")} icon={<CoinToken sym={sym} size={34} />} title="Same coin" sub={`${sym} for both. They take ${up ? "down" : "up"}, so one of you is right.`} />
            <Choice
              on={mode === "pick"}
              onClick={() => setMode("pick")}
              icon={
                <span className="coin-stack">
                  <CoinToken sym={sym} size={30} />
                  <CoinToken sym={oSym} size={30} />
                </span>
              }
              title="Coin against coin"
              sub="You set both corners. The bigger move in the called direction wins."
            />
            <Choice on={mode === "open"} onClick={() => setMode("open")} icon={<img src={ART.radar} alt="" width={40} height={40} />} title="They choose" sub="Your rival picks any coin and call when they join." />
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

          <div className="grid2 lobby-terms">
            <div>
              <div className="field-label">Length</div>
              <Seg sm label="Fight length" value={rounds} onChange={setRounds} items={LENGTHS.map((r) => ({ key: r, label: `${r * 5} min` }))} />
            </div>
            <div>
              <div className="field-label">
                Stake <span className="r">{w.address ? (w.balance === null ? "…" : `${stroopsToXlm(w.balance)} XLM in your account`) : "testnet XLM"}</span>
              </div>
              <Seg sm label="Stake" value={stake} onChange={setStake} items={stakes.map((s) => ({ key: s, label: `${s} XLM` }))} />
            </div>
          </div>
        </div>

        <div className="side">
          <section className="bout">
            <div className="bout-art">
              <img src={ART.faceoff} alt="" width={1536} height={1024} />
              <b className="num">{clock(start - now)}</b>
              <span>to the next bell</span>
            </div>
            <div className="bout-sides">
              <div>
                <b>You</b>
                <span>
                  <CoinToken sym={sym} size={22} /> {sym} <i className={up ? "up" : "down"}>{up ? "▲ up" : "▼ down"}</i>
                </span>
              </div>
              <div>
                <b className="lines-1">{foe}</b>
                <span>
                  {them ? (
                    <>
                      <CoinToken sym={them.sym} size={22} /> {them.sym} <i className={them.up ? "up" : "down"}>{them.up ? "▲ up" : "▼ down"}</i>
                    </>
                  ) : (
                    "picks when joining"
                  )}
                </span>
              </div>
            </div>
            <dl className="sum">
              <div>
                <dt>You put in</dt>
                <dd>{stake.toFixed(2)} XLM</dd>
              </div>
              <div>
                <dt>Winner takes</dt>
                <dd className="gold">{stroopsToXlm(pot)} XLM</dd>
              </div>
              <div>
                <dt>Bells</dt>
                <dd>
                  {utc(start).slice(0, 5)} and {utc(start + rounds * RESOLUTION)}
                </dd>
              </div>
            </dl>
            <AccountGate why="You need an account to open a challenge.">
              <button className="btn opp lg block" disabled={!!w.busy} onClick={() => submit().catch(w.report)}>
                {w.busy ? <span className="spinner" /> : null} Find a rival · {stake} XLM
              </button>
              <SignNote />
            </AccountGate>
            <p className="note">A dead heat, no rival or a missing price sends every stake back.</p>
          </section>
          <details className="panel">
            <summary>Why not a one-minute fight?</summary>
            <p className="sub" style={{ marginTop: 8 }}>
              Reflector publishes one price every five minutes on testnet, on all three of its feeds. A fight has to start and end on a price nobody knew when they made their call, so five minutes between bells is the shortest honest one. The verdict lands about 30 seconds after the final bell.
            </p>
          </details>
        </div>
      </div>

      {openOnes.length > 0 && (
        <>
          <SectionHead title="Open corners" more={`${openOnes.length} waiting`} to="#open" />
          <div className="rows2" id="open">
            {openOnes.map((c, i) => (
              <VersusRow key={String(c.id)} c={c} now={now} i={i} />
            ))}
          </div>
        </>
      )}
      <SectionHead title="All clashes" />
      {list.loading && !list.data ? (
        <SkeletonRows n={3} />
      ) : list.error && !list.data ? (
        <ErrorBox error={list.error} onRetry={list.reload} />
      ) : all.length ? (
        <div className="rows2">
          {all.map((c) => (
            <VersusRow key={String(c.id)} c={c} now={now} />
          ))}
        </div>
      ) : (
        <p className="t-small">The contract has no clashes yet. Yours would be number 1.</p>
      )}
    </div>
  );
}

/* ------------------------------ Rooms lobby ------------------------------ */

const PERIODS = [0, 300, 900, 3600] as const;

function RoomsLobby() {
  const w = useWallet();
  const now = useNow();
  const list = usePoll(() => agon.rooms.rooms(0, 25), [w.activity.length], 30_000);
  const [period, setPeriod] = useState<number>(0);
  const [sym, setSym] = useState<string>("");
  const all = list.data ?? [];
  const symbols = [...new Set(all.map((r) => r.market.symbol))].sort();
  const shown = all.filter((r) => (!period || Number(r.period) === period) && (!sym || r.market.symbol === sym));
  return (
    <div className="page">
      <Top />
      <section className="scene-head short">
        <img src={ART.arena} alt="" width={1536} height={1024} />
        <div className="sh-body">
          <h1>Up or down?</h1>
          <p className="lead-text">Pick a side before the round locks. When it ends, the side that called it splits the whole pool.</p>
          <p className="sh-line">
            <b className="num sh-clock">{clock(300 - (now % 300))}</b> until the next five-minute lock
          </p>
        </div>
      </section>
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
              <div className="grid2" style={{ gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))" }}>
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
  const hist = usePoll(() => agon.oracle.history(room.market, 20), [room.market.symbol], 60_000);
  const tick = useTick(room.market.symbol);
  const { house } = useHouse();
  const line = (hist.data ?? []).map((p) => priceToNumber(p.price)).reverse();
  const [p0, p1] = hist.data ?? [];
  const change = p0 && p1 ? ((Number(p0.price) - Number(p1.price)) / Number(p1.price)) * 100 : undefined;
  const up = round.data ? Number(round.data.up_pool) / 1e7 : 0;
  const dn = round.data ? Number(round.data.down_pool) / 1e7 : 0;
  const tot = up + dn;
  const upPct = tot > 0 ? Math.round((up / tot) * 100) : 50;
  return (
    <m.article {...reveal(i)} className="card room-card">
      <Link to={`/rooms/${room.id}`} className="row" style={{ gap: 12 }}>
        <CoinToken sym={room.market.symbol} size={44} />
        <span className="grow">
          <span className="t-label lines-1" style={{ display: "block" }}>{room.name}</span>
          <span className="t-small">
            {period / 60} min · locks in {clock(lock - now)}
          </span>
        </span>
        <span style={{ textAlign: "right" }}>
          <span className="t-num" style={{ display: "block", fontSize: 19 }}>{tick ? `$${tick.price.toPrecision(5)}` : p0 ? `$${priceToNumber(p0.price).toPrecision(5)}` : hist.error ? "–" : "…"}</span>
          {change !== undefined && <span className={`chip-tag ${change >= 0 ? "up" : "down"}`}>{change >= 0 ? "+" : "−"}{Math.abs(change).toFixed(2)}%</span>}
        </span>
      </Link>
      <Spark values={line} up={(change ?? 0) >= 0} />
      <div className="grid2" style={{ marginTop: 12 }}>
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
        {tot > 0 ? (
          <>
            <span className="up">{upPct}% Up</span>
            <span className="num">pool {tot.toFixed(2)} XLM</span>
            <span className="down">{100 - upPct}% Down</span>
          </>
        ) : (
          <span>{house?.ready ? "Talos, the house bot, bets against you" : "No bets in this round yet"}</span>
        )}
      </div>
    </m.article>
  );
}

/** The last hour and a half of Reflector's own records, without axes: a glance, not a chart. */
function Spark({ values, up }: { values: number[]; up: boolean }) {
  if (values.length < 2) return <div className="spark" />;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${(34 - ((v - lo) / (hi - lo || 1)) * 28).toFixed(2)}`).join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,40 ${pts} 100,40`} fill={up ? "var(--up)" : "var(--down)"} opacity="0.12" />
      <polyline points={pts} fill="none" stroke={up ? "var(--up)" : "var(--down)"} strokeWidth="2.2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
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
    nav(`/rooms/${await w.sendNew(tx, (id) => `Created room #${id}`)}`);
  };
  return (
    <section className="panel">
      <h2>Create a room</h2>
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
  const friends = fill === "friends";
  const start = nextBoundary(60, now) + (lead - 1) * RESOLUTION;
  const openTable = (list.data ?? []).find((r) => statusOf(r.status) === "Open" && Number(r.start_ts) > now + 15 && r.entries.length < r.max_players);
  const seats = Math.min(max, pool.length);
  const toggle = (s: string) => setPool((p) => (p.includes(s) ? p.filter((x) => x !== s) : p.length >= 16 ? p : [...p, s]));
  const submit = async () => {
    const markets = pool.map((s) => ({ feed: market(s).feed, symbol: s }));
    const idx = pick ? pool.indexOf(pick) : -1;
    const tx = await agon.royale.create({ creator: w.address!, stake: xlmToStroops(stake), startTs: start, maxPlayers: seats, pool: markets, pick: idx >= 0 ? idx : undefined });
    // Told before it opens, or the house bots would fill the friends' seats within seconds.
    const expected = BigInt(resultOf<bigint>(tx));
    if (friends) await api.hold("royale", expected).catch(() => undefined);
    const id = BigInt(await w.sendNew(tx, (n) => `Started royale #${n} (${stake} XLM entry)`));
    if (friends && id !== expected) await api.hold("royale", id).catch(() => undefined);
    nav(`/royale/${id}`);
  };
  return (
    <div className="page">
      <Top />
      <section className="scene-head">
        <img src={ART.ring} alt="" width={1536} height={1024} />
        <div className="sh-body">
          <h1>Last one standing</h1>
          <p className="lead-text">Everyone gets a coin. At every five-minute bell the worst mover is knocked out, and whoever is left takes the pot.</p>
          {openTable ? (
            <Link className="btn gold lg" style={{ marginTop: 20 }} to={`/royale/${openTable.id}`}>
              Join royale #{String(openTable.id)} · {stroopsToXlm(openTable.stake, 0)} XLM
            </Link>
          ) : (
            <button className="btn gold lg" style={{ marginTop: 20 }} onClick={() => document.getElementById("host")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
              Host a royale
            </button>
          )}
          <p className="sh-line">{openTable ? `Closes in ${clock(Number(openTable.start_ts) - now)}, ${openTable.entries.length} of ${openTable.max_players} seats taken` : house?.ready ? "House bots take empty seats, so your table always starts" : "Send your table's link and wait for two more"}</p>
        </div>
      </section>
      <div className="cols lobby" id="host" style={{ scrollMarginTop: 16, marginTop: 18 }}>
        <div>
      <div className="field-label">Seats</div>
      <Seg label="Seats" value={max} onChange={setMax} items={[3, 4, 6, 8, 12, 16].map((n) => ({ key: n, label: n }))} />
      {house?.ready && (
        <>
          <div className="field-label">Empty seats</div>
          <Seg sm label="Empty seats" value={fill} onChange={setFill} items={[{ key: "house" as const, label: "House bots, now" }, { key: "friends" as const, label: "Friends first" }]} />
          <p className="t-small" style={{ marginTop: 8 }}>
            {friends ? "Seats stay open for your link. House bots take what's left 40 seconds before the bell." : "Up to three house bots sit down as soon as you do."}
          </p>
        </>
      )}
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
        </div>
        <div className="side">
          <section className="panel gold-panel">
            <h2>If all {seats} seats fill</h2>
            <div style={{ marginTop: 6 }}>
              <Money stroops={xlmToStroops(stake) * BigInt(seats)} size={58} className="gold" />
            </div>
            <p className="sub">goes to whoever is left. Too few fighters and every entry is refunded.</p>
            <div style={{ marginTop: 16 }}>
              <AccountGate why="You need an account to host a royale.">
                <button className="btn gold lg block" disabled={!!w.busy || pool.length < 2} onClick={() => submit().catch(w.report)}>
                  {w.busy ? <span className="spinner" /> : null} Host · {stake} XLM
                </button>
                <SignNote />
              </AccountGate>
            </div>
          </section>
          <details className="panel" style={{ marginTop: 12 }}>
            <summary>Who deals the coins?</summary>
            <p className="sub" style={{ marginTop: 8 }}>
              Fighters who don't pick are dealt a coin by drand, a public randomness network. The royale commits to a drand round that hasn't happened yet, and Lathra's beacon checks its signature on chain before the deal. The same seed breaks ties.
            </p>
          </details>
        </div>
      </div>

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
        <div className="rows2">
          {list.data!.map((r, i) => (
            <RoyaleRow key={String(r.id)} r={r} now={now} i={i} />
          ))}
        </div>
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
            <Avatar address={e.player} size={46} />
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
