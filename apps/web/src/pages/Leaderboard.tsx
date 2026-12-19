/**
 * Leaderboard: Clashy's leaderboard screen (app/src/app/leaderboard.tsx): the 2-1-3 podium with the crown,
 * your own row, the list, and "The ladder" of ranks. Points come only from settled results on the Clash and
 * Royale contracts (a clash win +25, a loss −15, a royale win +40).
 */
import { Link } from "react-router-dom";
import { stroopsToXlm } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { usePoll } from "../lib/hooks";
import { agon, allClashes, rankPlayers, type Ranked } from "../lib/arena";
import { ErrorBox, Who, useNames, nameOf } from "../components/common";
import { ART, Avatar, BackBtn, BalancePill, Pending, RANKS, RankBadge, SkeletonRows, tierOf } from "../components/ui";
import { CountUp, MLink, reveal } from "../components/motion";

export default function Leaderboard() {
  const w = useWallet();
  const names = useNames();
  const board = usePoll(async () => rankPlayers(await allClashes(), await agon.royale.list(0n, 20)), [], 60_000);
  const rows = (board.data ?? []).filter((p) => p.wins + p.losses + p.royales > 0);
  const meIdx = w.address ? rows.findIndex((r) => r.player === w.address) : -1;
  const myWins = meIdx >= 0 ? rows[meIdx].wins + rows[meIdx].royales : 0;
  return (
    <div className="page narrow">
      <div className="title-row">
        <BackBtn to="/play" />
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      <div className="row between" style={{ marginTop: 6 }}>
        <div>
          <h1 className="t-title">Leaderboard</h1>
          <p className="t-small">All-time · settled clashes and royales on testnet</p>
        </div>
        <img src={ART.trophy} alt="" width={72} height={72} />
      </div>

      {board.loading && !board.data ? (
        <SkeletonRows n={1} h={220} />
      ) : board.error ? (
        <ErrorBox error={board.error} onRetry={board.reload} />
      ) : rows.length === 0 ? (
        <div className="card flat" style={{ marginTop: 14 }}>
          <Pending art={ART.trophy} title="Nobody on the board yet" body="Settle a clash to put the first name here." action={<Link className="btn sm" to="/play/clash">Open a clash</Link>} />
        </div>
      ) : (
        <>
          <div className="card" style={{ marginTop: 14, paddingBottom: 0, overflow: "hidden" }}>
            <div className="podium">
              {[1, 0, 2].map((i) => {
                const p = rows[i];
                const cls = `pod p${i + 1}`;
                if (!p)
                  return (
                    <div key={i} className={`${cls} empty`}>
                      <span className="av" style={{ width: 48, height: 48, border: "2px dashed var(--s4)", background: "transparent" }} />
                      <div className="who dim">open</div>
                      <div className="step">{i + 1}</div>
                    </div>
                  );
                return (
                  <Link key={p.player} to={`/u/${p.player}`} className={cls}>
                    {i === 0 && <img className="crown" src={ART.royale} alt="" />}
                    <Avatar address={p.player} size={i === 0 ? 72 : 56} ring={i === 0 ? "gold" : p.player === w.address ? "you" : undefined} />
                    <div className="who lines-1">{nameOf(names, p.player)}</div>
                    <div className="pts">{p.points} pts</div>
                    <div className="step">{i + 1}</div>
                  </Link>
                );
              })}
            </div>
          </div>

          {w.address && (
            <div className="card row" style={{ marginTop: 12, gap: 12, border: "1.5px solid var(--brand)", background: "var(--t-brand)" }}>
              <span className="t-label num" style={{ width: 34 }}>{meIdx >= 0 ? `#${meIdx + 1}` : "—"}</span>
              <Avatar address={w.address} size={40} ring="you" />
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="t-label lines-1" style={{ display: "block" }}>You</span>
                <span className="t-small">{meIdx >= 0 ? `${rows[meIdx].points} pts · ${rows[meIdx].wins}W ${rows[meIdx].losses}L` : "Settle a clash to rank"}</span>
              </span>
              <RankBadge wins={myWins} size={34} />
            </div>
          )}

          <div className="list" style={{ marginTop: 10 }}>
            {rows.map((p, i) => (
              <Row key={p.player} p={p} i={i} you={p.player === w.address} />
            ))}
          </div>
        </>
      )}

      <div className="row between" style={{ marginTop: 26, gap: 12 }}>
        <div>
          <h2 className="t-h2">The ladder</h2>
          <p className="t-small">Ranks by on-chain wins (clashes plus royales).</p>
        </div>
        <img className="float" src={ART.rankUp} alt="" width={72} height={72} loading="lazy" />
      </div>
      <div className="ladder" role="list" style={{ marginTop: 10 }}>
        {RANKS.map((r) => (
          <div key={r.t} role="listitem" className={`rung ${w.address && tierOf(myWins) === r.t ? "on" : ""}`}>
            <img src={`/art/rank-${r.t}.webp`} alt="" />
            <div className="n">{r.label}</div>
            <div className="t-small" style={{ fontSize: 11.5 }}>{r.at}+ wins</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Row({ p, i, you }: { p: Ranked; i: number; you: boolean }) {
  return (
    <MLink {...reveal(i)} to={`/u/${p.player}`} className="lrow">
      <span className="t-label num" style={{ width: 26, color: i < 3 ? "var(--gold)" : undefined }}>{i + 1}</span>
      <Avatar address={p.player} size={38} ring={you ? "you" : undefined} />
      <span className="grow" style={{ minWidth: 0 }}>
        <Who a={p.player} you={you ? p.player : null} />
        <span className="t-small" style={{ display: "block" }}>
          {p.wins}W · {p.losses}L{p.royales ? ` · ${p.royales} royale${p.royales > 1 ? "s" : ""}` : ""} · {p.net >= 0n ? "+" : ""}
          {stroopsToXlm(p.net, 1)} XLM
        </span>
      </span>
      <span style={{ textAlign: "right" }}>
        <span className="t-num" style={{ display: "block" }}><CountUp value={p.points} format={(n) => String(Math.round(n))} /></span>
        <span className="t-small">pts</span>
      </span>
    </MLink>
  );
}
