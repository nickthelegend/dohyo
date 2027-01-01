import { actions } from "../lib/action";
/**
 * A bout of the first quick contract (contracts/quick). Nobody can start one here any more: the Live bout took its place.
 * Old links still show who met, how the two coins went, who won and the payment, all from that contract.
 */
import { useMemo, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { DEPLOYMENT, RESOLUTION, statusOf, txUrl, type QuickBout } from "@dohyo/sdk";
import { large } from "../art";
import type { RingHandle } from "../bout/Ring";
import { pairOf } from "../fighters";
import { agon } from "../lib/arena";
import { usePoll } from "../lib/hooks";
import { candles, product } from "../lib/live";
import { usePicture } from "../lib/names";
import { foughtAt, quickRace } from "../lib/quick";
import { usePayment } from "../lib/useLive";
import { useWallet } from "../lib/wallet";
import { BoutStage, xlmOf } from "../components/BoutStage";
import { ContractLink, ErrorBox, bare, nameOf, useNames } from "../components/common";
import { useAct } from "../components/join";
import { Loading } from "../components/Loading";
import { Race } from "../components/Race";
import { Bar } from "../components/shell";

const TITLE = "Past bout";

export default function OldBout() {
  const { opener = "", n = "" } = useParams();
  const named = /^[CG][A-Z2-7]{55}$/.test(opener) && /^\d{1,9}$/.test(n) && Number(n) > 0;
  return named ? <Loads key={`${opener}:${n}`} opener={opener} n={Number(n)} /> : <Nobody error="There is no such bout." />;
}
const Nobody = ({ error, onRetry }: { error: string; onRetry?: () => void }) => (
  <div className="screen">
    <Bar back="/play" title={TITLE} />
    <div className="wrap">
      <ErrorBox error={error} onRetry={onRetry} />
    </div>
  </div>
);
function Loads({ opener, n }: { opener: string; n: number }) {
  const b = usePoll(() => agon.quick.get(opener, n), [opener, n], 10_000);
  if (b.data) return <Shown b={b.data} reload={b.reload} />;
  if (b.error) return /NoSuchBout/.test(b.error) ? <Nobody error="There is no such bout." /> : <Nobody error={b.error} onRetry={b.reload} />;
  return <Loading label="Loading the bout" />;
}

function Shown({ b, reload }: { b: QuickBout; reload: () => void }) {
  const w = useWallet();
  const act = useAct();
  const names = useNames();
  const st = statusOf(b.status);
  const over = st === "Won" || st === "Even";
  const start = Number(b.start_ts);
  // Rows of both coins from an exchange, for the way between the contract's prices at both ends.
  const rows = usePoll(async () => (over && b.b_coin ? Promise.all([b.a_coin, b.b_coin].map((c) => candles(product(c)!, start - 600, start + RESOLUTION, 60))) : null), [b.a, b.n, over]);
  const race = useMemo(() => quickRace(b, rows.data?.[0] ?? [], rows.data?.[1] ?? []), [b, rows.data]);
  const paid = usePayment("quick", b);
  const [pa, pb] = [usePicture(b.a), usePicture(b.b)];
  const pair = useMemo(() => pairOf(b.a, b.b, { a: pa, b: pb }), [b.a, b.b, pa, pb]);
  const ring = useRef<RingHandle>(null);
  const you = w.guest === b.a ? b.a : w.address;
  const label = (who?: string) => (who && who === you ? "You" : bare(nameOf(names, who)));
  const links = (
    <p className="links">
      {paid && (
        <a className="link" href={txUrl(paid)} target="_blank" rel="noreferrer">
          Payout transaction ↗
        </a>
      )}
      <span>
        Contract <ContractLink id={DEPLOYMENT.quick!} />
      </span>
    </p>
  );
  const fight = (
    <Link className="btn lg" to="/play/live">
      Fight live
    </Link>
  );
  if (!over || !race) {
    const mine = st === "Open" && you === b.a;
    const back = b.a === w.guest ? () => void actions.run(() => w.reclaimGuest(true).then(reload, w.report)) : act(async (who) => {
      await w.send(await agon.quick.takeBack(who), `Took back ${xlmOf(b.stake)} XLM`);
      reload();
    });
    return (
      <div className="screen">
        <Bar back="/play" title={TITLE} />
        <section className="off" aria-label={TITLE}>
          <img {...large("refund")} />
          <div>
            <h2>{st === "Open" ? "Nobody joined" : st === "Matched" ? "Being paid out" : b.b ? "Both stakes returned" : "Stake returned"}</h2>
            <p className="off-sum num">
              {xlmOf(b.b ? b.stake * 2n : b.stake)} <span>XLM</span>
            </p>
            <div className="dock">
              {mine ? (
                <button className="btn lg" disabled={!!w.busy} onClick={back}>
                  {w.busy ? <span className="spinner" /> : null} Take it back
                </button>
              ) : fight}
            </div>
            {links}
          </div>
        </section>
      </div>
    );
  }
  return (
    <div className="screen clash bout-page">
      <div className="room-cols">
        <div className="clash-main">
          <Bar back="/play" title={TITLE} />
          <div className="fight-pic">
            <BoutStage a={b.a} b={b.b} coins={[b.a_coin, b.b_coin]} stake={b.stake} winner={b.winner} scene={st === "Won" ? "won" : "even"} race={race} you={you} pair={pair} paid={paid} ring={ring} label={TITLE} />
            <section className="track" aria-label="The race">
              <div className="track-coin over">
                <span className="track-says num">{foughtAt(b).date}</span>
              </div>
              <Race race={race} start={start} live={false} head falls={!b.rise} mark a={{ who: b.a, name: label(b.a), face: pair.a.face }} b={{ who: b.b, name: label(b.b), face: pair.b?.face }} />
            </section>
          </div>
          <section className="dock" aria-label="What you can do">
            {fight}
            {links}
          </section>
        </div>
      </div>
    </div>
  );
}
