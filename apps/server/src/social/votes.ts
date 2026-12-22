/**
 * A squad's votes, as chat shows them. The words come from the call the vault would authorise, never from whoever
 * proposed it: "lunch money" on a vote that empties the vault would be a trap.
 */
import { StrKey, scValToNative, xdr } from "@stellar/stellar-sdk";
import { TESTNET, contractId, credentialAddress } from "@agon/sdk";
import type { Proposal } from "../store.ts";
import { nameOf, type Context } from "./context.ts";
import { xlm } from "./facts.ts";

interface Side {
  market: { symbol: string };
  up: boolean;
}
const call = (s: Side) => `${s.market.symbol} ${s.up ? "up" : "down"}`;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const who = (x: Context, a: string) => nameOf(x, a) || short(a);
export function describeVote(x: Context, v: Proposal): string {
  try {
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(v.auth, "base64");
    const f = entry.rootInvocation.function;
    if (f.type !== "sorobanAuthorizedFunctionTypeContractFn" || f.contractFn.contractAddress.type !== "scAddressTypeContract") return "Something this app can't read. Look closely.";
    const contract = StrKey.encodeContract(f.contractFn.contractAddress.contractId.value);
    const fn = String(f.contractFn.functionName);
    const args = f.contractFn.args.map((a) => scValToNative(a) as unknown);
    if (contract === TESTNET.xlm && fn === "transfer" && args[0] === credentialAddress(entry)) return `Send ${xlm(String(args[2]))} XLM to ${who(x, String(args[1]))}`;
    if (contract === contractId("clash")) {
      if (fn === "open") {
        const [, a, b, stake, , , invited] = args as [string, Side, Side | undefined, bigint, bigint, number, string | undefined];
        return `Open a ${xlm(String(stake))} XLM fight${invited ? ` with ${who(x, invited)}` : ""}: ${call(a)}${b ? ` against ${call(b)}` : ""}`;
      }
      if (fn === "join") return `Join fight #${args[0]} with ${call(args[2] as Side)}`;
      if (fn === "cancel") return `Call off fight #${args[0]}`;
    }
    return `Call ${fn.slice(0, 32)} on ${short(contract)}`;
  } catch {
    return "Something this app can't read. Look closely.";
  }
}
