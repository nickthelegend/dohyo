/**
 * "Closest", the game a squad plays together from its channel. Everybody sees the same coin and draws one line where
 * the price will be at the bell; the server reads that price from Coinbase and gives the points. Never any XLM.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { PARTY, formatUsd, type Party, type PartyMove, type PartyRound } from "@agon/sdk";
import { avatarOf, pic } from "../art";
import { Unlock } from "../chat/Chat";
import { ErrorBox, nameOf, useNames } from "../components/common";
import { MLink, reveal } from "../components/motion";
import { BackBtn, Avatar, CoinToken, SkeletonRows } from "../components/ui";
import { Board, useFrame, type Scale } from "../games/Board";
import { useTrail } from "../games/feed";
import { Goal, Left } from "../games/kit";
import { feel } from "../lib/feel";
import { usePicture } from "../lib/names";
import { pathOf } from "../lib/people";
import { store, useStore } from "../lib/social";
import { social } from "../lib/social-client";
import { useWallet } from "../lib/wallet";

export default function PartyPage() {
  const { id = "" } = useParams();
  const s = useStore();
  const p = s.tables.get(id);
  const [error, setError] = useState<string | null>(null);
  // The stream brings every change but keeps none, so each new connection reads the table again.
  const load = useCallback(() => social.party(id).then((x) => (store.seat(x), setError(null)), (e) => setError((e as Error).message)), [id]);
  useEffect(() => {
    if (s.settled) void load();
  }, [load, s.hellos, s.settled, s.standing]);
  const back = p ? pathOf(p.channel) : "/squads";
  const r = p?.rounds.at(-1);
  return (
    <div className="screen game party">
      <header className="bar">
        <BackBtn to={back} />
        <h1 className="bar-title lines-1">Closest</h1>
        <span className="bar-end">
          {p?.state === "on" && r && (
            <span className="g-best">
              Round <b className="num">{r.n}</b> of {p.of}
            </span>
          )}
          <span className="chip-tag">Points only</span>
        </span>
      </header>
      {p ? (
        p.state === "lobby" ? (
          <Lobby p={p} />
        ) : p.state === "on" ? (
          r ? <Round key={r.n} p={p} r={r} /> : <Opening p={p} />
        ) : (
          <Over p={p} back={back} />
        )
      ) : s.settled && s.standing !== "ready" ? (
        <section className="pt-wait">
          <img {...pic("squads")} />
          <Unlock />
        </section>
      ) : error ? (
        <ErrorBox error={error} onRetry={() => void load()} />
      ) : (
        <SkeletonRows n={3} />
      )}
    </div>
  );
}

/** One move at the table, and why it was refused. */
function useMove(id: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const move = useCallback(
    async (m: PartyMove) => {
      setBusy(true);
      setError(null);
      try {
        store.seat(await social.partyDo(id, m));
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [id],
  );
  return { move, busy, error };
}

/* ------------------------------ before it starts ------------------------------ */

function Lobby({ p }: { p: Party }) {
  const me = useWallet().address;
  const names = useNames();
  const nav = useNavigate();
  const { move, busy, error } = useMove(p.id);
  const now = useFrame(p.startsAt !== null);
  const mine = p.players.find((q) => q.address === me);
  const ready = p.players.filter((q) => q.ready).length;
  const soon = p.startsAt === null ? null : Math.max(0, Math.ceil((p.startsAt - store.skew) / 1000 - now));
  useEffect(() => {
    if (soon !== null && soon <= 3) feel("clap");
  }, [soon]);
  const seats = Array.from({ length: PARTY.most }, (_, i) => p.players[i]);
  return (
    <section className="pt-lobby">
      <div className="pt-table">
        <ol aria-label="At the table">
          {seats.map((q, i) => (
            <li key={q?.address ?? i} className={q ? (q.ready ? "ready" : "") : "free"} style={{ "--at": `${(i / PARTY.most) * 360 - 90}deg` } as CSSProperties}>
              {q ? (
                <>
                  <Avatar address={q.address} size={72} ring={q.ready ? "you" : undefined} className={q.here ? "" : "away"} />
                  <b className="lines-1">{q.address === me ? "You" : q.name || nameOf(names, q.address)}</b>
                </>
              ) : (
                <span className="seat" />
              )}
            </li>
          ))}
        </ol>
        <p>{soon !== null ? <b className="num pt-count">{soon}</b> : <b>{p.players.length < PARTY.least ? "Waiting for one more" : `${ready} of ${p.players.length} ready`}</b>}</p>
      </div>
      <div className="g-dock">
        {error && <ErrorBox error={error} />}
        {!mine ? (
          <button className="btn lg block" disabled={busy || soon !== null || p.players.length >= PARTY.most} onClick={() => void move({ join: true })}>
            {soon !== null ? "It is starting" : p.players.length >= PARTY.most ? "All seats are taken" : "Join"}
          </button>
        ) : !mine.ready ? (
          <button className="btn lg block" disabled={busy} onClick={() => void move({ ready: true })}>
            I'm ready
          </button>
        ) : p.host === me && ready >= PARTY.least && soon === null ? (
          <button className="btn lg block" disabled={busy} onClick={() => void move({ start: true })}>
            Start with {ready}
          </button>
        ) : (
          <button className="btn lg block ghost" disabled={busy || soon !== null} onClick={() => void move({ ready: false })}>
            Not ready
          </button>
        )}
        {mine && (
          <button className="more pt-leave" disabled={busy} onClick={() => void move({ leave: true }).then((ok) => ok && nav(pathOf(p.channel)))}>
            Leave the table
          </button>
        )}
      </div>
    </section>
  );
}

const Opening = ({ p }: { p: Party }) => (
  <section className="g-table">
    <div className="g-board">
      <span className="g-wait">
        <span className="spinner big" role="status" aria-label="Reading the first price" />
      </span>
    </div>
    <Seats p={p} />
  </section>
);

/* ------------------------------ a round ------------------------------ */

/** A price as the server reads it: plain digits, ten after the point at most. */
const said = (x: number) => x.toFixed(10).replace(/\.?0+$/, "");

function Round({ p, r }: { p: Party; r: PartyRound }) {
  const me = useWallet().address;
  const names = useNames();
  const feed = useTrail(r.symbol);
  const { move, error } = useMove(p.id);
  const from = Number(r.from);
  const band = Number(r.band);
  // The server's moments on this device's clock.
  const at = (ms: number) => (ms - store.skew) / 1000;
  const [opens, locks, ends] = [at(r.opensAt), at(r.locksAt), at(r.endsAt)];
  const now = useFrame(r.state === "pick" || r.state === "run");
  const playing = p.players.some((q) => q.address === me);
  const [line, setLine] = useState<number | null>(r.mine ? Number(r.mine) : null);
  const kept = useRef(r.mine ? Number(r.mine) : null);
  const picking = r.state === "pick" && playing && now < locks;
  const put = (v: number) => picking && setLine(Math.min(from + band, Math.max(from - band, v)));
  const send = useCallback(
    (v: number | null) => {
      if (v === null || kept.current === v) return;
      kept.current = v;
      void move({ price: said(v) });
    },
    [move],
  );
  // A finger still on the line at the bell: that is the line.
  const last = useRef(line);
  last.current = line;
  useEffect(() => {
    if (r.state !== "pick" || !playing) return;
    const t = setTimeout(() => send(last.current), Math.max(0, locks * 1000 - Date.now() - 150));
    return () => clearTimeout(t);
  }, [locks, playing, r.state, send]);
  const left = Math.ceil((r.state === "pick" ? locks : ends) - now);
  useEffect(() => {
    if (left > 0 && left <= 3 && r.state === "pick") feel("clap");
  }, [left, r.state]);
  const done = r.state === "done";
  const won = done && r.lines.some((l) => l.who === me && l.points === PARTY.points[0]);
  useEffect(() => {
    if (r.state === "run") feel("bell");
    else if (done) feel(won ? "win" : "pop");
  }, [r.state, done, won]);
  const shown = r.state === "pick" ? (line === null || !me ? [] : [{ who: me, price: String(line) }]) : r.lines;
  const best = done ? r.lines[0]?.off : undefined;
  return (
    <section className="g-table" aria-label={`Round ${r.n}, ${r.symbol}`}>
      <div className="pt-coin">
        <CoinToken sym={r.symbol} size={36} />
        <b>{r.symbol}</b>
        <span className="num">${formatUsd(done && r.price ? Number(r.price) : (feed.pts.at(-1)?.p ?? from))}</span>
        <i>Coinbase</i>
      </div>
      <div className="g-board">
        <Board
          feed={feed}
          back={10}
          ahead={(PARTY.pick + PARTY.run) / 1000 + 3}
          from={opens}
          hold={{ mid: from, reach: band / from }}
          onDown={picking ? (s, _x, y) => put(s.p(y)) : undefined}
          onMove={picking ? (s, _x, y) => put(s.p(y)) : undefined}
          onUp={picking ? () => send(last.current) : undefined}
          label={`${r.symbol}'s live price, and ${shown.length} lines`}
          under={(s) => (
            <>
              <rect x={s.x(opens)} y="0" width={s.x(ends) - s.x(opens)} height={s.H} className="g-next" />
              <line x1={s.x(ends)} x2={s.x(ends)} y1="0" y2={s.H} className="g-bell" />
            </>
          )}
          over={(s) => (
            <>
              {shown.map((l) => (
                <Line key={l.who} s={s} who={l.who} price={Number(l.price)} from={opens} to={ends} you={l.who === me} first={best !== undefined && "off" in l && l.off === best} />
              ))}
              {done && r.price && <circle cx={s.x(ends)} cy={s.y(Number(r.price))} r="9" className="pt-end" />}
            </>
          )}
        />
        {r.state === "pick" && picking && line === null && feed.ready && <Goal>Drag your line to the closing price</Goal>}
        {(r.state === "pick" || r.state === "run") && left >= 0 && !(picking && line === null) && <Left s={left} />}
        {(done || r.state === "void") && <Goal>{done ? closest(r, me, (a) => p.players.find((q) => q.address === a)?.name || nameOf(names, a)) : r.why}</Goal>}
      </div>
      {error && <ErrorBox error={error} />}
      {picking && (
        <input
          className="sr-only"
          type="range"
          aria-label="Your line"
          min={-100}
          max={100}
          value={line === null ? 0 : Math.round(((line - from) / band) * 100)}
          onChange={(e) => {
            const v = from + (Number(e.target.value) / 100) * band;
            put(v);
            send(v);
          }}
        />
      )}
      <Seats p={p} r={r} />
    </section>
  );
}

function closest(r: PartyRound, me: string | null, name: (a: string) => string): string {
  const best = r.lines.filter((l) => l.points === PARTY.points[0]);
  if (!best.length) return "Nobody drew a line";
  return `${best.map((l) => (l.who === me ? "You" : name(l.who))).join(" and ")} ${best.length === 1 && best[0].who !== me ? "was" : "were"} closest`;
}

/** Somebody's line, with their face where it meets the bell. */
function Line({ s, who, price, from, to, you, first }: { s: Scale; who: string; price: number; from: number; to: number; you: boolean; first: boolean }) {
  const chosen = usePicture(who);
  const y = s.y(price);
  const x = s.x(to);
  const id = `pt-${who.slice(-8)}`;
  return (
    <g className={`pt-line ${you ? "you" : ""} ${first ? "first" : ""}`}>
      <line x1={s.x(from)} x2={x} y1={y} y2={y} />
      <clipPath id={id}>
        <circle cx={x} cy={y} r="16" />
      </clipPath>
      <image href={avatarOf(who, chosen)} x={x - 16} y={y - 16} width="32" height="32" clipPath={`url(#${id})`} />
      <circle cx={x} cy={y} r="17" />
    </g>
  );
}

/** Everybody at the table: who has drawn, what the round gave, and the points so far. */
function Seats({ p, r }: { p: Party; r?: PartyRound }) {
  const me = useWallet().address;
  const names = useNames();
  return (
    <ul className="pt-seats">
      {p.players.map((q) => {
        const got = r?.state === "done" ? r.lines.find((l) => l.who === q.address)?.points : undefined;
        const drew = r?.state === "pick" && r.locked.includes(q.address);
        return (
          <li key={q.address} className={`${q.address === me ? "you" : ""} ${q.here ? "" : "away"}`}>
            <span className="pt-face">
              <Avatar address={q.address} size={44} ring={drew ? "you" : got === PARTY.points[0] ? "gold" : undefined} />
              {!!got && <i className="num">+{got}</i>}
            </span>
            <span>
              <b className="lines-1">{q.address === me ? "You" : q.name || nameOf(names, q.address)}</b>
              <span className="num">{q.points}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------ after it ------------------------------ */

function Over({ p, back }: { p: Party; back: string }) {
  const w = useWallet();
  const names = useNames();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const table = [...p.players].sort((a, b) => b.points - a.points);
  const again = async () => {
    setBusy(true);
    try {
      const next = await social.act("party.open", { channel: p.channel });
      store.seat(next);
      nav(`/party/${next.id}`, { replace: true });
    } catch (e) {
      w.report(e);
    } finally {
      setBusy(false);
    }
  };
  // Level players share a place, and the place after them stays empty, as in the rounds.
  const place = (q: Party["players"][number]) => table.filter((o) => o.points > q.points).length + 1;
  return (
    <section className="pt-over">
      {p.state === "off" || !table.some((q) => q.points) ? (
        <div className="podium-0">
          <img {...pic("podium")} />
          <h2>{p.why ?? "Nobody scored"}</h2>
        </div>
      ) : (
        <>
          <div className="podium">
            {[1, 0, 2].map((i) => {
              const q = table[i];
              return (
                <div key={i} className={`pod p${i + 1}`}>
                  {q ? (
                    <MLink {...reveal(i)} to={`/u/${q.address}`} className="pod-who">
                      <Avatar address={q.address} size={i === 0 ? 148 : 116} ring={place(q) === 1 ? "gold" : undefined} />
                      <b className="lines-1">{q.address === w.address ? "You" : q.name || nameOf(names, q.address)}</b>
                    </MLink>
                  ) : (
                    <span className="pod-who">
                      <span className="seat" />
                    </span>
                  )}
                  <div className="step">
                    {q && <b className="num">{place(q)}</b>}
                    {q && <span className="num">{q.points === 1 ? "1 point" : `${q.points} points`}</span>}
                  </div>
                </div>
              );
            })}
          </div>
          {table.length > 3 && <Seats p={{ ...p, players: table.slice(3) }} />}
          {p.why && <p className="pt-why">{p.why}</p>}
        </>
      )}
      <div className="g-dock">
        <button className="btn lg block" disabled={busy} onClick={() => void again()}>
          {busy && <span className="spinner" />} Play again
        </button>
        <MLink to={back} className="btn lg block ghost">
          Back to the channel
        </MLink>
      </div>
    </section>
  );
}
