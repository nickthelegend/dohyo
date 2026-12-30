/** Quick bouts for the pages: the server's list, one bout from the contract, opening one, and bringing one to its end. */
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Address, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  AgonError, DEPLOYMENT, RESOLUTION, cursorLedger, fetchRound, fromWire, hasQuick, hostCall, numberAt, relay, resultOf, server, statusOf, stroopsToXlm, uncompressG1, xlmToStroops,
  type Minute, type QuickBout,
} from "@dohyo/sdk";
import { agon } from "./arena";
import { usePoll } from "./hooks";
import { mayPlay } from "./limits";
import { candles, product } from "./live";
import { drumOf } from "./quick";
import { SERVER, api } from "./server";
import { useWallet } from "./wallet";

/** A stake in words: "2", and "0.5" where it isn't whole. */
export const xlmOf = (stroops: bigint) => stroopsToXlm(stroops, stroops % 10_000_000n ? undefined : 0);
export const quickPath = (b: Pick<QuickBout, "a" | "n">) => `/quick/${b.a}/${b.n}`;
/** Its last part says that the opener keeps the corner for a friend, so the page can go on asking our bots to stay out. */
export const FOR_FRIEND = "friend";

export function useQuickList(everyMs = 10_000) {
  return usePoll(async () => {
    if (!hasQuick()) return null;
    const l = await api.quick();
    const read = (x = [] as NonNullable<typeof l.open>) => x.map(fromWire);
    return { open: read(l.open), running: read(l.running), over: read(l.over), log: l.log ?? [] };
  }, [], everyMs);
}

/** The bout this account is still in. A player's last one is the only one that can be open; joined ones come from our server. */
export function useMyQuick() {
  const w = useWallet();
  const me = w.address ?? w.guest;
  const mine = usePoll(async () => {
    if (!me || !hasQuick()) return null;
    const n = await agon.quick.opened(me);
    const own = n ? await agon.quick.get(me, n) : null;
    if (own && (me === w.guest || ["Open", "Matched"].includes(statusOf(own.status)))) return own;
    const joined = await api.quick().then((l) => l.running?.find((b) => b.b === me), () => undefined);
    return joined ? fromWire(joined) : null;
  }, [me, w.activity.length], 10_000);
  return mine.data ?? null;
}

export function useOpenQuick() {
  const w = useWallet();
  const nav = useNavigate();
  return async (t: { coin: string; stake: number; friend?: boolean }, who: string) => {
    await mayPlay(xlmToStroops(t.stake));
    const tx = await agon.quick.open(who, t.coin, xlmToStroops(t.stake));
    // Told before it opens, or a house bot would take the friend's corner within seconds. The bout's page repeats it.
    if (t.friend) await api.holdQuick(who, Number(resultOf<number>(tx))).catch(() => undefined);
    const n = await w.sendNew(tx, () => `Opened a quick bout: ${t.coin}, ${t.stake} XLM`);
    nav(`${quickPath({ a: who, n: Number(n) })}${t.friend ? `?${FOR_FRIEND}` : ""}`);
  };
}

/** One bout, straight from the contract: often while something is about to happen, and once when it is over. */
export function useQuickBout(opener: string, n: number) {
  const [every, setEvery] = useState(2_500);
  const b = usePoll(() => agon.quick.get(opener, n), [opener, n], every);
  const st = b.data ? statusOf(b.data.status) : null;
  useEffect(() => setEvery(st === "Open" ? 2_500 : st === "Matched" || !st ? 1_500 : 0), [st]);
  return b;
}

const NONE: Minute[] = [];
/** Rows of both coins from the exchange, asked for until they are there. They are for watching: the contract never reads them. */
function useBoth(b: QuickBout, from: number, to: number, every: 60 | 300, on: boolean) {
  const [got, setGot] = useState(false);
  const rows = usePoll(
    async () => {
      if (!on || !b.b_coin) return null;
      const both = await Promise.all([b.a_coin, b.b_coin].map((c) => candles(product(c)!, from, to, every)));
      setGot(true);
      return both;
    },
    [b.a, b.n, b.b_coin, from, on],
    on && !got ? 5_000 : 0,
  );
  return { a: rows.data?.[0] ?? NONE, b: rows.data?.[1] ?? NONE };
}
/** The minutes that were drawn, with the hour before them. */
export const useDrawnMinutes = (b: QuickBout) => useBoth(b, Number(b.start_ts) - 3_600, Number(b.start_ts) + RESOLUTION, 60, b.start_ts > 0n);
/** The 20 hours they come out of. */
export const useDrumRows = (b: QuickBout) => useBoth(b, drumOf(b).from, drumOf(b).to - RESOLUTION, 300, b.day_end > 0n);

/** Our server finishes a bout half a second after its number. This long after it, the page does it itself. */
const SILENT = 15;
/** An hour without a price or without the number, and the contract gives both stakes back. */
export const GIVES_UP = 3_600;
export type Missing = "price" | "number" | null;
/**
 * Anybody may finish a bout and nobody can choose anything by it, so the page does it without a passkey when nobody else
 * has. A price or a number that is late is no mistake: it says which, and asks again by itself.
 */
export function useFinish(b: QuickBout, reload: () => void): Missing {
  const [missing, setMissing] = useState<Missing>(null);
  const on = statusOf(b.status) === "Matched";
  const [opener, n, round, due, until] = [b.a, b.n, Number(b.draw_round), numberAt(b) + SILENT, Number(b.joined_at) + GIVES_UP];
  const finish = useCallback(async (): Promise<number> => {
    const signature = await fetchRound(round).then((r) => uncompressG1(r.signature), () => undefined);
    if (!signature && Date.now() / 1000 < until) return setMissing("number"), 10;
    try {
      const tx = await agon.quick.finish(opener, n, signature);
      await relay(`${SERVER}/relay`, hostCall(tx.built!));
    } catch (e) {
      const why = e instanceof AgonError ? e.name_ : undefined;
      if (why === "PricePending") return setMissing("price"), 60;
      if (why === "NumberPending") return setMissing("number"), 10;
      // Somebody was quicker, or our server doesn't answer: the next look at the contract tells.
      return reload(), 20;
    }
    return reload(), 20;
  }, [opener, n, round, until, reload]);
  useEffect(() => {
    if (!on) return setMissing(null);
    let t = 0;
    let gone = false;
    const wait = (s: number) => (t = window.setTimeout(() => void finish().then((next) => gone || wait(next)), s * 1000));
    wait(Math.max(0, due - Date.now() / 1000));
    return () => ((gone = true), clearTimeout(t));
  }, [on, due, finish]);
  return missing;
}

/** The transaction that ended a bout: from our server's log while it is fresh, and otherwise from testnet's events, which it keeps for about a week. */
export function usePayment(b: QuickBout): string | null {
  const over = Number(b.over_at);
  const found = usePoll(async () => {
    if (!over) return null;
    const said = await api.quick().then((l) => l.log?.find((x) => x.hash && x.what.startsWith("ended") && x.bout === `${b.a}:${b.n}`)?.hash, () => undefined);
    return said ?? (await endOf(b, over));
  }, [b.a, b.n, over]);
  return found.data ?? null;
}
async function endOf(b: QuickBout, over: number): Promise<string | null> {
  const [{ sequence }, { oldestLedger }] = await Promise.all([server.getLatestLedger(), server.getHealth()]);
  const ago = Math.max(0, Date.now() / 1000 - over) / 5;
  const from = Math.max(oldestLedger + 1, Math.floor(sequence - ago * 1.04 - 60));
  const word = (x: string) => xdr.ScVal.scvSymbol(x).toXDR("base64");
  const filters = [{ type: "contract" as const, contractIds: [DEPLOYMENT.quick!], topics: [[word("quick"), "*", new Address(b.a).toScVal().toXDR("base64")]] }];
  let page = await server.getEvents({ startLedger: Math.min(from, sequence), filters, limit: 100 });
  for (let i = 0; i < 6; i++) {
    const hit = page.events.find((e) => ["over", "back"].includes(String(scValToNative(e.topic[1]))) && Number((scValToNative(e.value) as { n: number }).n) === b.n);
    if (hit) return hit.txHash;
    if (cursorLedger(page.cursor) >= sequence - 1) return null;
    page = await server.getEvents({ cursor: page.cursor, filters, limit: 100 });
  }
  return null;
}

/* ---- which endings this browser has shown ---- */
const SEEN = "dohyo:quick:seen";
const seen = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? "[]");
  } catch {
    return [];
  }
};
/** Whoever closed the page in the middle sees the draw when they come back, and only once. */
export const hasSeen = (b: Pick<QuickBout, "a" | "n">) => seen().includes(`${b.a}:${b.n}`);
export function noteSeen(b: Pick<QuickBout, "a" | "n">) {
  try {
    localStorage.setItem(SEEN, JSON.stringify([`${b.a}:${b.n}`, ...seen().filter((x) => x !== `${b.a}:${b.n}`)].slice(0, 40)));
  } catch {
    /* storage blocked: they see it again */
  }
}
