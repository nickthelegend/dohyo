/** Live bouts for the pages: the server's list, one bout from the contract, opening one, and bringing one to its end. */
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Address, scValToNative, xdr } from "@stellar/stellar-sdk";
import { AgonError, DEPLOYMENT, LIVE, cursorLedger, hasLive, hostCall, liveFromWire, relay, resultOf, server, statusOf, tickFromWire, xlmToStroops, type LiveBout } from "@dohyo/sdk";
import { agon } from "./arena";
import { usePoll } from "./hooks";
import { mayPlay } from "./limits";
import { SERVER, api } from "./server";
import { useWallet } from "./wallet";

export const livePath = (b: Pick<LiveBout, "a" | "n">) => `/live/${b.a}/${b.n}`;
/** Its last part says that the opener keeps the corner for a friend, so the page can go on asking our bots to stay out. */
export const FOR_FRIEND = "friend";

export function useLiveList(everyMs = 10_000) {
  return usePoll(async () => {
    if (!hasLive()) return null;
    const l = await api.live();
    const read = (x = [] as NonNullable<typeof l.open>) => x.map(liveFromWire);
    return { open: read(l.open), running: read(l.running), over: read(l.over), coins: l.coins ?? [], error: l.error };
  }, [], everyMs);
}

/** The bout this account is still in. A player's last one is the only one that can be open; joined ones come from our server. */
export function useMyLive() {
  const w = useWallet();
  const me = w.address ?? w.guest;
  const mine = usePoll(async () => {
    if (!me || !hasLive()) return null;
    const n = await agon.live.opened(me);
    const own = n ? await agon.live.get(me, n) : null;
    if (own && ["Open", "Matched"].includes(statusOf(own.status))) return own;
    const joined = await api.live().then((l) => l.running?.find((b) => b.b === me), () => undefined);
    return joined ? liveFromWire(joined) : null;
  }, [me, w.activity.length], 10_000);
  return mine.data ?? null;
}

export function useOpenLive() {
  const w = useWallet();
  const nav = useNavigate();
  return async (t: { coin: string; stake: number; friend?: boolean }, who: string) => {
    await mayPlay(xlmToStroops(t.stake));
    const tx = await agon.live.open(who, t.coin, xlmToStroops(t.stake));
    // Told before it opens, or a house bot would take the friend's corner within seconds. The bout's page repeats it.
    if (t.friend) await api.holdLive(who, Number(resultOf<number>(tx))).catch(() => undefined);
    const n = await w.sendNew(tx, () => `Opened a Live bout: ${t.coin}, ${t.stake} XLM`);
    nav(`${livePath({ a: who, n: Number(n) })}${t.friend ? `?${FOR_FRIEND}` : ""}`);
  };
}

/** One bout, straight from the contract: often while something is about to happen, and once when it is over. */
export function useLiveBout(opener: string, n: number) {
  const [every, setEvery] = useState(1_500);
  const b = usePoll(() => agon.live.get(opener, n), [opener, n], every);
  const st = b.data ? statusOf(b.data.status) : null;
  const end = Number(b.data?.end_ts ?? 0) * 1000;
  useEffect(() => {
    if (st !== "Matched") return setEvery(!st || st === "Open" ? 1_500 : 0);
    // During the race nothing changes on Stellar.
    const left = end - Date.now();
    setEvery(left > 0 ? 15_000 : 1_200);
    if (left <= 0) return;
    const t = setTimeout(() => setEvery(1_200), left + 1_000);
    return () => clearTimeout(t);
  }, [st, end]);
  return b;
}

export interface BotPick {
  bot: string;
  coin: string;
  /** How far its coin had gone in the last minute, in %. */
  move: number;
}
/** What a bot picked against this bout, from the moment it did. Null where a person did, or nobody yet. */
export function useBotPick(b: LiveBout): BotPick | null {
  const [got, setGot] = useState<BotPick | null>(null);
  const st = statusOf(b.status);
  const key = `${b.a}:${b.n}`;
  const asks = (st === "Open" || st === "Matched") && !got;
  const list = usePoll(async () => (asks ? ((await api.live()).picks?.[key] ?? null) : null), [key, asks], asks ? 900 : 0);
  useEffect(() => {
    const p = list.data;
    if (p) setGot({ bot: p.bot, coin: p.coin, move: Number(p.move) / 1e7 });
  }, [list.data]);
  // Somebody else was quicker than the bot: then the contract has another coin in that corner.
  return got && b.b_coin && b.b_coin !== got.coin ? null : got;
}

/** Our server finishes a bout as soon as its last second is signed. This long after it, the page does it itself. */
const SILENT = 15;
/**
 * Anybody may finish a bout and nobody can choose anything by it, so the page does it without a passkey when nobody else
 * has. True while the signed prices of its first or last second can't be had: it asks again by itself.
 */
export function useFinish(b: LiveBout, reload: () => void): boolean {
  const [late, setLate] = useState(false);
  const on = statusOf(b.status) === "Matched";
  const [opener, n, start, end] = [b.a, b.n, Number(b.start_ts), Number(b.end_ts)];
  const finish = useCallback(async (): Promise<number> => {
    const over = Date.now() / 1000 >= end + LIVE.tooLate;
    try {
      const at = async (t: number) => (await api.ticks(t, t)).ticks.map(tickFromWire)[0];
      const [first, last] = over ? [] : await Promise.all([at(start), at(end)]);
      if (!over && (!first || !last)) return setLate(true), 10;
      const tx = over ? await agon.live.callOff(opener, n) : await agon.live.finish(opener, n, first!, last!);
      await relay(`${SERVER}/relay`, hostCall(tx.built!));
    } catch (e) {
      const why = e instanceof AgonError ? e.name_ : undefined;
      if (why === "MissingReports" || why === "MissingPrices") return setLate(true), 15;
      // Somebody was quicker, or our server doesn't answer: the next look at the contract tells.
      return reload(), 20;
    }
    return reload(), 20;
  }, [opener, n, start, end, reload]);
  useEffect(() => {
    if (!on) return setLate(false);
    let t = 0;
    let gone = false;
    const wait = (s: number) => (t = window.setTimeout(() => void finish().then((next) => gone || wait(next)), s * 1000));
    wait(Math.max(0, end + SILENT - Date.now() / 1000));
    return () => ((gone = true), clearTimeout(t));
  }, [on, end, finish]);
  return late;
}

/** The transaction that ended a bout: from our server's log while it is fresh, and otherwise from testnet's events, which it keeps for about a week. */
export function usePayment(kind: "live" | "quick", b: { a: string; n: number; over_at: bigint }): string | null {
  const over = Number(b.over_at);
  const found = usePoll(async () => {
    if (!over) return null;
    const said = await api[kind]().then((l) => l.log?.find((x) => x.hash && x.what.startsWith("ended") && x.bout === `${b.a}:${b.n}`)?.hash, () => undefined);
    return said ?? (await endOf(kind, b, over));
  }, [b.a, b.n, over]);
  return found.data ?? null;
}
async function endOf(kind: "live" | "quick", b: { a: string; n: number }, over: number): Promise<string | null> {
  const [{ sequence }, { oldestLedger }] = await Promise.all([server.getLatestLedger(), server.getHealth()]);
  const ago = Math.max(0, Date.now() / 1000 - over) / 5;
  const from = Math.max(oldestLedger + 1, Math.floor(sequence - ago * 1.04 - 60));
  const word = (x: string) => xdr.ScVal.scvSymbol(x).toXDR("base64");
  const filters = [{ type: "contract" as const, contractIds: [DEPLOYMENT[kind]!], topics: [[word(kind), "*", new Address(b.a).toScVal().toXDR("base64")]] }];
  let page = await server.getEvents({ startLedger: Math.min(from, sequence), filters, limit: 100 });
  for (let i = 0; i < 6; i++) {
    const hit = page.events.find((e) => ["over", "back"].includes(String(scValToNative(e.topic[1]))) && Number((scValToNative(e.value) as { n: number }).n) === b.n);
    if (hit) return hit.txHash;
    if (cursorLedger(page.cursor) >= sequence - 1) return null;
    page = await server.getEvents({ cursor: page.cursor, filters, limit: 100 });
  }
  return null;
}
