/**
 * A squad's votes, as chat shows them. The words come from the call the vault would authorise, never from whoever
 * proposed it: "lunch money" on a vote that empties the vault would be a trap.
 */
import { StrKey, scValToNative, xdr } from "@stellar/stellar-sdk";
import { TESTNET, contractId, credentialAddress } from "@agon/sdk";
import { xlm } from "./facts.ts";

interface Side {
  market: { symbol: string };
  up: boolean;
}
const call = (s: Side) => `${s.market.symbol} ${s.up ? "up" : "down"}`;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const clock = (ts: bigint) => `${new Date(Number(ts) * 1000).toISOString().slice(11, 16)} UTC`;
/** What joining puts in: the one XLM transfer this signature allows inside the call. */
function stakeOf(entry: xdr.SorobanAuthorizationEntry): string {
  for (const { function: f } of entry.rootInvocation.subInvocations) {
    if (f.type !== "sorobanAuthorizedFunctionTypeContractFn" || String(f.contractFn.functionName) !== "transfer" || f.contractFn.contractAddress.type !== "scAddressTypeContract") continue;
    if (StrKey.encodeContract(f.contractFn.contractAddress.contractId.value) === TESTNET.xlm) return `, ${xlm(String(scValToNative(f.contractFn.args[2])))} XLM each`;
  }
  return "";
}
/** `nameOf` gives the name an account signed for, or "". Anybody may have the same name, so a payment shows the address too. */
export function describeVote(nameOf: (address: string) => string, auth: string): string {
  const who = (a: string) => nameOf(a) || short(a);
  try {
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(auth, "base64");
    const f = entry.rootInvocation.function;
    if (f.type !== "sorobanAuthorizedFunctionTypeContractFn" || f.contractFn.contractAddress.type !== "scAddressTypeContract") return "Something this app can't read. Look closely.";
    const contract = StrKey.encodeContract(f.contractFn.contractAddress.contractId.value);
    const fn = String(f.contractFn.functionName);
    const args = f.contractFn.args.map((a) => scValToNative(a) as unknown);
    if (contract === TESTNET.xlm && fn === "transfer" && args[0] === credentialAddress(entry)) return `Send ${xlm(String(args[2]))} XLM to ${nameOf(String(args[1])) ? `${nameOf(String(args[1]))}, ${short(String(args[1]))}` : short(String(args[1]))}`;
    if (contract === contractId("clash")) {
      if (fn === "open") {
        const [, a, b, stake, start, , invited] = args as [string, Side, Side | undefined, bigint, bigint, number, string | undefined];
        return `Open a fight${invited ? ` with ${who(invited)}` : ""}, ${xlm(String(stake))} XLM each: ${call(a)}${b ? ` against ${call(b)}` : ""}, bell at ${clock(start)}`;
      }
      if (fn === "join") return `Join fight #${args[0]} with ${call(args[2] as Side)}${stakeOf(entry)}`;
      if (fn === "cancel") return `Call off fight #${args[0]}`;
    }
    return `Call ${fn.slice(0, 32)} on ${short(contract)}`;
  } catch {
    return "Something this app can't read. Look closely.";
  }
}
