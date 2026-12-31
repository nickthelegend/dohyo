import { actions } from "../lib/action";
/** Calling another squad out, and the answer. Both are votes of a vault, so both show who has signed. */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { closesAt, statusOf, stroopsToXlm, type Clash } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { useNow, usePoll } from "../lib/hooks";
import { nextBell } from "../lib/fight";
import { notToday } from "../lib/offer";
import { useOffer } from "../lib/prices";
import { CallPick } from "./Desk";
import { api } from "../lib/server";
import { canFightAs, cosign, cosignSecond, needsSecond, type Proposal, type Squad } from "../lib/squad";
import { WAR_LEADS, WAR_STAKES, acceptWar, callOut, joins } from "../lib/war";
import { social, useTalk } from "../lib/social";
import { ErrorBox, useVaults } from "./common";
import { Avatar, Seg } from "./ui";
import { Sheet } from "./sheet";
import { Crest } from "../chat/crest";

/** The squads you can fight for. */
export function useMyVaults(): Squad[] {
  const w = useWallet();
  const all = useVaults();
  return w.address ? [...all.values()].filter((s) => canFightAs(s) && s.members.some((m) => m.address === w.address)) : [];
}

/** Two crests across the ring. */
function Versus({ a, b }: { a: Squad; b: Squad }) {
  const looks = usePoll(() => Promise.all([a, b].map((s) => social.squad(s.id))), [a.id, b.id], 0);
  return (
    <div className="versus">
      {[a, b].map((s, i) => (
        <span key={s.id}>
          <Crest s={{ id: s.id, crest: looks.data?.[i].crest ?? "" }} size={84} />
          <b className="lines-1">{s.name}</b>
        </span>
      ))}
    </div>
  );
}

/** The button on a rival's page. Without a key of your own it is a plain challenge from you to their vault. */
export function CallOutButton({ rival, className }: { rival: Squad; className: string }) {
  const mine = useMyVaults().filter((s) => s.id !== rival.id);
  const [open, setOpen] = useState(false);
  if (!canFightAs(rival)) return null;
  if (!mine.length)
    return (
      <Link className={className} to={`/play/clash?against=${rival.vault}`}>
        Fight this squad
      </Link>
    );
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>
        Fight this squad
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Fight ${rival.name}`}>
        <CallOut mine={mine} rival={rival} />
      </Sheet>
    </>
  );
}

function CallOut({ mine, rival }: { mine: Squad[]; rival: Squad }) {
  const now = useNow();
  const w = useWallet();
  const nav = useNavigate();
  const talk = useTalk();
  const [as, setAs] = useState(mine[0].id);
  const [symbol, setSymbol] = useState("BTC");
  const [up, setUp] = useState(true);
  const [stake, setStake] = useState("5");
  const [lead, setLead] = useState(WAR_LEADS[0].key);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const offer = useOffer();
  const still = !offer.ok(symbol, null, 1);
  const me = mine.find((s) => s.id === as) ?? mine[0];
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      await talk(w.address!, async () => {
        const { vote, told } = await callOut(me, rival, w.address!, { symbol, up, stake, lead });
        const signer = me.members.find((x) => x.address === w.address && x.credentialId);
        const done = signer && await cosign(me, vote, signer);
        const pending = done && needsSecond(me, done, w.address);
        nav(`/squads/${me.id}/${told && !pending ? "wars" : "vault"}`);
      });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Versus a={me} b={rival} />
      {mine.length > 1 && <Seg label="Your squad" value={as} onChange={setAs} items={mine.map((s) => ({ key: s.id, label: s.name }))} />}
      <CallPick symbol={symbol} onSymbol={setSymbol} up={up} onUp={setUp} bet={nextBell(now, 1, lead)} />
      <Seg label="Stake" unit="XLM each" value={stake} onChange={setStake} items={WAR_STAKES.map((x) => ({ key: x, label: x }))} />
      <Seg label="Time until it starts" value={lead} onChange={setLead} items={WAR_LEADS} />
      <button className="btn lg block" disabled={busy || !!w.busy || still} onClick={() => void actions.run(go)}>
        {busy ? <span className="spinner" /> : null} {still ? notToday(offer, symbol) : <span className="lines-1">Sign for {me.name}</span>}
      </button>
      <p className="hint">Two keys must sign the challenge.</p>
      {err && <ErrorBox error={err} />}
    </>
  );
}

/** For the squad that was called out: accept, or add your signature to the answer that is waiting for it. */
export function AcceptWar({ c, className = "btn lg" }: { c: Clash; className?: string }) {
  const w = useWallet();
  const talk = useTalk();
  const mine = useMyVaults().find((s) => s.vault === c.invited);
  const votes = usePoll(() => (mine ? api.get<Proposal[]>(`/squads/${mine.id}/proposals`) : Promise.resolve([])), [mine?.id], 5_000);
  const [busy, setBusy] = useState(false);
  const now = useNow();
  if (!mine || statusOf(c.status) !== "Open" || now >= closesAt(c.start_ts)) return null;
  const vote = votes.data?.find((v) => v.status !== "failed" && joins(v, c.id));
  const signed = !!vote && vote.signers.includes(w.address ?? "");
  const second = vote && needsSecond(mine, vote, w.address);
  const go = async () => {
    setBusy(true);
    try {
      await talk(w.address!, async () => {
        const v = vote ?? (await acceptWar(mine, c, w.address!)).vote;
        const signer = mine.members.find((x) => x.address === w.address && x.credentialId);
        if (!signer) throw new Error("Your key to this vault isn't a passkey, so it can't sign here.");
        const done = second ? await cosignSecond(mine, v, signer.address) : await cosign(mine, v, signer);
        if (done.status === "failed") throw new Error(done.error ?? "The relay rejected the transaction.");
      });
    } catch (e) {
      w.report(e);
    } finally {
      setBusy(false);
      votes.reload();
    }
  };
  if (second) return <button className={className} disabled={busy} onClick={() => void actions.run(go)}>{busy && <span className="spinner" />} Sign with second key</button>;
  if (signed) return <span className="dock-note">{vote.status === "submitted" ? "Your squad is in" : `Signed. One more key from ${mine.name}`}</span>;
  // A squad's name can have 32 letters, and the button on a card has room for about twenty.
  const put = `Put in ${stroopsToXlm(c.stake, 0)} XLM`;
  return (
    <button className={className} disabled={busy || !votes.data} onClick={() => void actions.run(go)} aria-label={vote ? `Sign for your squad, ${mine.name}` : `${put} for ${mine.name}`}>
      {busy ? <span className="spinner" /> : null} {vote ? "Sign for your squad" : put}
    </button>
  );
}

/** Who fights for a vault: its three faces. */
export const Keys = ({ vault }: { vault?: string | null }) => {
  const s = useVaults().get(vault ?? "");
  return s ? (
    <span className="war-keys" aria-label={s.members.map((x) => x.name).join(", ")}>
      {s.members.map((x) => (
        <Avatar key={x.address} address={x.address === s.secondKey ? s.founder : x.address} size={28} />
      ))}
    </span>
  ) : null;
};
