/**
 * The four-minute rule at the relay. Reflector's price at a bell is the average of the five minutes before it, so
 * nobody may open, join, bet or pick once four of them are left (JOIN_LEAD).
 */
import { Address, rpc, scValToNative, type xdr } from "@stellar/stellar-sdk";
import { Agon, AgonError, JOIN_LEAD, currentSet, gameAt, roundSet, seasonSet, server } from "@agon/sdk";

/** What a call goes into: its opening bell, or the number of the fight that has it. `forBot`: a new fight that a bot is to answer. */
export type Entry = { bell: number; forBot?: boolean } | { kind: "clash" | "royale"; id: bigint };
/** Seconds a bot needs to take a new fight before it closes. Talos needed 5 to 15 in 22 fights (TESTING.md). */
export const ANSWER = 20;

/** Null for every call that doesn't go into a fight, a royale or a round: settling, cancelling and withdrawing always work. */
export function entryOf(func: xdr.HostFunction, isBot: (who: string) => boolean = () => false): Entry | null {
  if (func.type !== "hostFunctionTypeInvokeContract") return null;
  const { contractAddress, functionName, args } = func.invokeContract;
  const call = `${gameAt(Address.fromScAddress(contractAddress).toString())?.game} ${String(functionName)}`;
  const arg = (i: number) => {
    const v = args[i] && scValToNative(args[i]);
    if (typeof v !== "bigint") throw new AgonError("This call isn't one of Dohyo's.", undefined, "BadCall");
    return v;
  };
  if (call === "clash open") {
    // Without a name on it Talos takes it, unless a friend is quicker.
    const invited = args[6] && (scValToNative(args[6]) as string | null | undefined);
    return { bell: Number(arg(4)), forBot: !invited || isBot(invited) };
  }
  if (call === "clash join") return { kind: "clash", id: arg(0) };
  if (call === "rooms bet") return { bell: Number(arg(2)) };
  if (call === "royale create") return { bell: Number(arg(2)) };
  if (call === "royale join") return { kind: "royale", id: arg(0) };
  return null;
}

/**
 * Whether a call would begin something on contracts that are no longer in use, from a page loaded before the change.
 * What runs there can still be joined, settled, called off and paid out, and room wallets can be emptied.
 */
export function outdated(func: xdr.HostFunction): boolean {
  if (func.type !== "hostFunctionTypeInvokeContract") return false;
  const { contractAddress, functionName, args } = func.invokeContract;
  const at = gameAt(Address.fromScAddress(contractAddress).toString());
  if (!at) return false;
  const call = `${at.game} ${String(functionName)}`;
  if (call === "rooms bet") return roundSet(scValToNative(args[2]) as bigint) !== at.set;
  if (call === "season sponsor") return seasonSet(scValToNative(args[1]) as bigint) !== at.set;
  return ["clash open", "royale create", "rooms create_room", "rooms deposit"].includes(call) && at.set !== currentSet();
}
export const OUTDATED = "Dohyo has moved to new contracts since this page was loaded. Reload it and try again. Nothing was sent.";

/** The start on chain. Null when there is no such fight: the contract says that better. */
export async function startOf(kind: "clash" | "royale", id: bigint, agon = new Agon()): Promise<number | null> {
  try {
    return Number((await (kind === "clash" ? agon.clash.get(id) : agon.royale.get(id))).start_ts);
  } catch (e) {
    if (e instanceof AgonError && e.name_ === "NotFound") return null;
    throw e;
  }
}

/** By the clock of the last ledger if that is ahead of ours. A slow clock here must not let anybody in late. */
export async function clock(chain: rpc.Server = server): Promise<number> {
  const { closeTime } = (await chain.getLatestLedger()) as { closeTime?: string };
  return Math.max(Math.floor(Date.now() / 1000), Number(closeTime ?? 0));
}

export const TOO_CLOSE = "Too close to the bell. Fights, royales and bets close four minutes before it, because by then the opening price starts to show. Nothing was sent.";
export const NO_ANSWER = "Too close to the bell: a bot couldn't answer before this fight closes, four minutes ahead of it. Pick the next bell. Nothing was sent.";
/** Why nobody gets in any more, or null while there is time. */
export function tooClose({ bell, forBot }: { bell: number; forBot?: boolean }, now: number): string | null {
  const left = bell - now;
  return left < JOIN_LEAD ? TOO_CLOSE : forBot && left < JOIN_LEAD + ANSWER ? NO_ANSWER : null;
}
