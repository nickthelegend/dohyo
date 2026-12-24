/**
 * Shows the page a quick bout in a state that testnet can't be made to give at will: a price that is late, a number that
 * never came, a dead heat, a wallet that is nearly empty. It takes testnet's real answer and changes single fields of
 * it, in the browser of the test only. Nothing is sent. What the contract does in these cases is tested in contracts/quick.
 */
import type { Page } from "@playwright/test";
import { Address, TransactionBuilder, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import { DEPLOYMENT, TESTNET } from "../packages/sdk/dist/index.js";

const { ScVal } = xdr;
export const field = {
  u64: (n: number | bigint) => nativeToScVal(BigInt(n), { type: "u64" }),
  i128: (n: bigint) => nativeToScVal(n, { type: "i128" }),
  bool: (b: boolean) => ScVal.scvBool(b),
  coin: (s: string) => ScVal.scvSymbol(s),
  who: (a: string) => new Address(a).toScVal(),
  status: (s: string) => ScVal.scvVec([ScVal.scvSymbol(s)]),
  none: () => ScVal.scvVoid(),
};
export type Changes = Partial<Record<string, xdr.ScVal>>;
export interface Pretence {
  /** Fields of the bout to change at this moment, or null for the real answer. */
  bout?: () => Changes | null;
  /** The number of the contract's own error that `finish` runs into, in place of the one it really gave. Null: the real one. */
  finish?: () => number | null;
  /** What the wallet holds, in stroops. Null: what it really holds. */
  balance?: () => bigint | null;
}

export async function pretend(page: Page, p: Pretence) {
  await page.route(`${TESTNET.rpcUrl}**`, async (route) => {
    const ask = route.request().postDataJSON() as { method?: string; params?: { transaction?: string } } | null;
    const call = ask?.method === "simulateTransaction" && ask.params?.transaction ? called(ask.params.transaction) : "";
    const changes = call === "quick get" ? p.bout?.() : null;
    const code = call === "quick finish" ? p.finish?.() : null;
    const holds = call === "xlm balance" ? p.balance?.() : null;
    if (changes == null && code == null && holds == null) return route.continue();
    const r = await route.fetch();
    const body = await r.json();
    const got = body.result?.results?.[0];
    if (changes && got) got.xdr = change(got.xdr, changes);
    if (holds != null && got) got.xdr = field.i128(holds).toXDR("base64");
    if (code != null) {
      if (!/Error\(Contract, #\d+\)/.test(body.result?.error ?? "")) throw new Error("the contract didn't refuse this finish, so there is no refusal to change");
      body.result.error = body.result.error.replace(/Error\(Contract, #\d+\)/g, `Error(Contract, #${code})`);
    }
    await route.fulfill({ response: r, json: body });
  });
}
function called(tx: string): string {
  const op = TransactionBuilder.fromXDR(tx, TESTNET.passphrase).operations[0];
  if (op?.type !== "invokeHostFunction" || op.func.type !== "hostFunctionTypeInvokeContract") return "";
  const { contractAddress, functionName } = op.func.invokeContract;
  const at = Address.fromScAddress(contractAddress).toString();
  return `${at === DEPLOYMENT.quick ? "quick" : at === TESTNET.xlm ? "xlm" : at} ${String(functionName)}`;
}
function change(answer: string, changes: Changes): string {
  const v = ScVal.fromXDR(answer, "base64");
  if (v.type !== "scvMap") throw new Error(`the contract answered with ${v.type}, not with a bout`);
  return ScVal.scvMap(v.map!.map((e) => new xdr.ScMapEntry({ key: e.key, val: changes[String(scValToNative(e.key))] ?? e.val }))).toXDR("base64");
}
