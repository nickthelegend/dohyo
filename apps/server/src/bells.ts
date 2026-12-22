/**
 * The four-minute rule at the relay. Reflector's price at a bell is the average of the five minutes before it, so
 * nobody may open, join, bet or pick once four of them are left (JOIN_LEAD).
 */
import { Address, rpc, scValToNative, type xdr } from "@stellar/stellar-sdk";
import { Agon, AgonError, DEPLOYMENT, JOIN_LEAD, server } from "@agon/sdk";

/** What a call goes into: its opening bell, or the number of the fight that has it. */
export type Entry = { bell: number } | { kind: "clash" | "royale"; id: bigint };

/** Null for every call that doesn't go into a fight, a royale or a round: settling, cancelling and withdrawing always work. */
export function entryOf(func: xdr.HostFunction): Entry | null {
  if (func.type !== "hostFunctionTypeInvokeContract") return null;
  const { contractAddress, functionName, args } = func.invokeContract;
  const contract = Address.fromScAddress(contractAddress).toString();
  const call = `${contract} ${String(functionName)}`;
  const arg = (i: number) => {
    const v = args[i] && scValToNative(args[i]);
    if (typeof v !== "bigint") throw new AgonError("This call isn't one of Dohyo's.", undefined, "BadCall");
    return v;
  };
  if (call === `${DEPLOYMENT.clash} open`) return { bell: Number(arg(4)) };
  if (call === `${DEPLOYMENT.clash} join`) return { kind: "clash", id: arg(0) };
  if (call === `${DEPLOYMENT.rooms} bet`) return { bell: Number(arg(2)) };
  if (call === `${DEPLOYMENT.royale} create`) return { bell: Number(arg(2)) };
  if (call === `${DEPLOYMENT.royale} join`) return { kind: "royale", id: arg(0) };
  return null;
}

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
export const tooClose = (bell: number, now: number) => bell - now < JOIN_LEAD;
