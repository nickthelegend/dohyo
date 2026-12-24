/**
 * Shows the page a quick bout in a state that testnet can't be made to give at will: a price that is late, a number that
 * never came, a dead heat. It takes the contract's real answer about a real bout and changes single fields of it, in the
 * browser of the test only. Nothing is sent. What the contract does in these cases is tested in contracts/quick.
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

/** `now()` gives the fields to change at this moment, or null for the real answer. */
export async function pretend(page: Page, now: () => Changes | null) {
  await page.route(`${TESTNET.rpcUrl}**`, async (route) => {
    const ask = route.request().postDataJSON() as { method?: string; params?: { transaction?: string } } | null;
    const changes = ask?.method === "simulateTransaction" && ask.params?.transaction && isGet(ask.params.transaction) ? now() : null;
    if (!changes) return route.continue();
    const r = await route.fetch();
    const body = await r.json();
    const got = body.result?.results?.[0];
    if (got) got.xdr = change(got.xdr, changes);
    await route.fulfill({ response: r, json: body });
  });
}
function isGet(tx: string): boolean {
  const op = TransactionBuilder.fromXDR(tx, TESTNET.passphrase).operations[0];
  if (op?.type !== "invokeHostFunction" || op.func.type !== "hostFunctionTypeInvokeContract") return false;
  const { contractAddress, functionName } = op.func.invokeContract;
  return Address.fromScAddress(contractAddress).toString() === DEPLOYMENT.quick && String(functionName) === "get";
}
function change(answer: string, changes: Changes): string {
  const v = ScVal.fromXDR(answer, "base64");
  if (v.type !== "scvMap") throw new Error(`the contract answered with ${v.type}, not with a bout`);
  return ScVal.scvMap(v.map!.map((e) => new xdr.ScMapEntry({ key: e.key, val: changes[String(scValToNative(e.key))] ?? e.val }))).toXDR("base64");
}
