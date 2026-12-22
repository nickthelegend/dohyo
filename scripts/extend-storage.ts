/**
 * Pay testnet storage rent for Agon's contracts from outside, without redeploying.
 *
 * Every write tops the contract's instance and code back up to 30 days (clash, rooms, royale) or 60 (season,
 * squads), so the first write after a few quiet days pays for all of them at once. When testnet rent spikes, that can
 * pass the 429 XLM a normal transaction can pay, and the write fails. This moves the expiry so far out that no write has to
 * top anything up before `--until`, in steps that each stay under 400 XLM. It also keeps the smart accounts named in
 * ACCOUNTS alive to 31 Jan 2027.
 *
 *   pnpm extend:storage                       print expiry dates and today's cost, send nothing
 *   pnpm extend:storage --send                pay it
 *   ... --only clash,season                   just these
 *   ... --until 2027-01-24T19:36Z             when the first automatic top-up may happen (default)
 *
 * The payers are throwaway testnet accounts made for this and funded by Friendbot, at most three. Their keys stay in
 * .agon/ (gitignored) and are never printed.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Address, Keypair, Operation, SorobanDataBuilder, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { TESTNET } from "../packages/sdk/src/network.ts";
import { withMargin } from "../packages/sdk/src/index.ts";
import { readDeployments, server } from "./lib.ts";

const DAY = 17_280; // ledgers of 5 s
const STEP_MAX = 400; // XLM one transaction may pay
const HEADROOM = 1.15; // the price can move between the simulation and the ledger; what isn't used comes back
const MAX_PAYERS = 3;
const MAX_PRICE = 60; // stop when a new 1 KB entry for 30 days costs more XLM than this
const DIR = fileURLToPath(new URL("../.agon/", import.meta.url));
const KEYS = `${DIR}extend-storage.secret`;
const LOG = `${DIR}extend-storage.jsonl`;

const arg = (n: string) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : undefined);
const send = process.argv.includes("--send");
const only = arg("--only")?.split(",");
const until = new Date(arg("--until") ?? "2027-01-24T19:36:00Z");
if (Number.isNaN(until.getTime())) throw new Error("--until needs a date, like 2027-01-24T19:36Z");

const d = readDeployments() as { deployer: string; contracts: Record<string, { contract: string }> };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const day = (t: Date) => t.toISOString().slice(0, 16).replace("T", " ");
const at = (ledger: number, now: number) => new Date(Date.now() + (ledger - now) * 5000);

/** `keep`: the days a write tops the contract up to (KEEP in its lib.rs); 0 for an account, which nothing tops up here. */
interface Target { name: string; id: string; keep: number; until: Date }
const JAN_31 = new Date("2027-01-31T19:36:00Z");
const ACCOUNTS: [string, string][] = [
  ["Iron Lotus #1", "CB4GWBDOCXPRJPFVBALBRFVDLVV7UEBXBJ2V6RDE2WAMVVHICPKQJSZE"], // the 2-of-3 vault in the README
  ["Iron Lotus #8", "CBPNBOK2HSLOEG263SEVYXDPXAFOUBMVYSYZVYEB45IDSYATQCMR2FOE"],
  ["Ada (demo)", "CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6"],
  ["Bo (demo)", "CAMMWIPIPOOUI7ERPJTXXXGSL3LUFQ7PRWAI25GV32HLNDEL7VQMRLE7"], // Ada, Bo and Cy hold the keys of vault #1
  ["Cy (demo)", "CBWTIDNAYSPGB3TSJKPSL37YFQHX7C5VJ2NQ3YSXTTOZUGGPMKRYWSAC"],
  ["Nia (script)", "CDRHF6CNLPQFVPOGCCN2QWZIG7TNSXKJN2IOSDUD5F2CG2EPCG2JFBVH"],
];
const targets: Target[] = [
  ...ACCOUNTS.map(([name, id]) => ({ name, id, keep: 0, until: JAN_31 })),
  ...([["clash", 30], ["season", 60], ["rooms", 30], ["royale", 30], ["squads", 60]] as const).map(([name, keep]) => ({ name, id: d.contracts[name].contract, keep, until })),
].filter((t) => !only || only.some((o) => t.name.toLowerCase().includes(o.toLowerCase())));
if (!targets.length) throw new Error(`nothing is called ${only}`);

const instanceKey = (id: string) =>
  xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(id).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent }));

/** The contract's own instance and the code it runs, read from the network. */
async function keysOf(t: Target): Promise<xdr.LedgerKey[]> {
  const e = (await server.getLedgerEntries(instanceKey(t.id))).entries[0] as any;
  if (!e) throw new Error(`${t.name}: ${t.id} has no live instance on testnet`);
  const code = e.val.contractData.val.instance.executable;
  return code.type === "contractExecutableWasm" ? [instanceKey(t.id), xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: code.wasmHash }))] : [instanceKey(t.id)];
}

async function expiry(t: Target, keys: xdr.LedgerKey[]) {
  const res = await server.getLedgerEntries(...keys);
  const of = (type: string) => (res.entries as any[]).find((e) => e.val.type === type)?.liveUntilLedgerSeq as number | undefined;
  const instance = of("contractData");
  const code = of("contractCode");
  if (!instance || !code) throw new Error(`${t.name}: testnet returned no expiry for its ${instance ? "code" : "instance"}`);
  return { instance, code, first: Math.min(instance, code), now: res.latestLedger };
}

/** Simulated XLM for making these entries live `extendTo` ledgers from now, and the transaction to do it. */
async function simulate(t: Target, keys: xdr.LedgerKey[], extendTo: number, source: string) {
  const build = (fee: string, data: any, account: any) =>
    new TransactionBuilder(account, { fee, networkPassphrase: TESTNET.passphrase }).addOperation(Operation.extendFootprintTtl({ extendTo })).setSorobanData(data).setTimeout(60).build();
  const sim = await server.simulateTransaction(build("100", new SorobanDataBuilder().setReadOnly(keys).build(), await server.getAccount(source)));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${t.name}: simulation failed: ${sim.error}`);
  return {
    cost: Number(sim.minResourceFee) / 1e7,
    async tx() {
      const resource = BigInt(Math.ceil(Math.max(Number(sim.minResourceFee) * HEADROOM, Number(withMargin(BigInt(sim.minResourceFee))))));
      // the builder adds the resource fee in the footprint data to this inclusion fee
      return build("1000", sim.transactionData.setResourceFee(resource.toString()).build(), await server.getAccount(source));
    },
  };
}

const spare = async (pk: string) => {
  try {
    return Number(((await server.getAccountEntry(pk)) as any).balance) / 1e7 - 5;
  } catch {
    return 0; // not on the network yet
  }
};

/** A payer with at least `need` XLM: an existing one, or a new one from Friendbot. */
async function payer(need: number): Promise<Keypair> {
  const all = existsSync(KEYS) ? readFileSync(KEYS, "utf8").split("\n").filter(Boolean).map((s) => Keypair.fromSecret(s)) : [];
  for (const k of all) if ((await spare(k.publicKey())) >= need) return k;
  if (all.length >= MAX_PAYERS) throw new Error(`all ${MAX_PAYERS} payers are spent; stopped here`);
  const k = Keypair.random();
  mkdirSync(DIR, { recursive: true });
  if (!existsSync(KEYS)) writeFileSync(KEYS, "", { mode: 0o600 });
  appendFileSync(KEYS, k.secret() + "\n");
  const res = await fetch(`${TESTNET.friendbot}?addr=${k.publicKey()}`);
  if (!res.ok) throw new Error(`Friendbot: HTTP ${res.status}`);
  for (let i = 0; i < 15 && (await spare(k.publicKey())) < need; i++) await wait(1000);
  console.log(`payer ${all.length + 1} of ${MAX_PAYERS}: ${k.publicKey()}`);
  return k;
}

/** XLM a new 1 KB entry costs for 30 days now, from the network's own settings. */
async function price(): Promise<number> {
  const id = (n: string) => xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: (xdr.ConfigSettingId as any)[n] }));
  const { entries } = await server.getLedgerEntries(id("configSettingContractLedgerCostV0"), id("configSettingStateArchival"), id("configSettingLiveSorobanStateSizeWindow"));
  const of = (k: string) => (entries as any[]).map((e) => e.val.configSetting?.[k]).find(Boolean);
  const c = of("contractLedgerCost"), a = of("stateArchivalSettings"), w = (of("liveSorobanStateSizeWindow") as any[]).map(Number);
  const target = Number(c.sorobanStateTargetSizeBytes), lo = Number(c.rentFee1KbSorobanStateSizeLow), hi = Number(c.rentFee1KbSorobanStateSizeHigh);
  const size = w.reduce((x, y) => x + y, 0) / w.length;
  const rate = size < target ? Math.max(1000, lo + ((hi - lo) * size) / target) : hi + (Number(c.sorobanStateRentFeeGrowthFactor) * (hi - lo) * (size - target)) / target;
  return (rate * 30 * DAY) / Number(a.persistentRentRateDenominator) / 1e7;
}

console.log(`${day(new Date())} UTC: a new 1 KB entry for 30 days costs ${(await price()).toFixed(2)} XLM`);
const plan: { t: Target; keys: xdr.LedgerKey[]; goal: number }[] = [];
let total = 0;
for (const t of targets) {
  const keys = await keysOf(t);
  const e = await expiry(t, keys);
  const goal = e.now + Math.ceil((t.until.getTime() - Date.now()) / 5000) + t.keep * DAY; // both entries must live this long
  const missing = goal - e.first;
  const cost = missing > 0 ? (await simulate(t, keys, goal - e.now, d.deployer)).cost : 0;
  total += cost;
  plan.push({ t, keys, goal });
  console.log(`${t.name.padEnd(17)} instance to ${day(at(e.instance, e.now))}, code to ${day(at(e.code, e.now))}  ${missing > 0 ? `+${(missing / DAY).toFixed(1)} days: ${cost.toFixed(2)} XLM` : "far enough"}`);
}
console.log(`${total.toFixed(2)} XLM in all`);
if (!send) {
  console.log("Nothing sent. Add --send to pay it.");
  process.exit(0);
}

for (const { t, keys, goal } of plan) {
  let spent = 0;
  for (;;) {
    const e = await expiry(t, keys);
    const missing = goal - e.first;
    if (missing < 60) break; // within five minutes
    const kb = await price();
    if (kb > MAX_PRICE) throw new Error(`${t.name}: a new 1 KB entry for 30 days now costs ${kb.toFixed(1)} XLM, over ${MAX_PRICE}; stopped here`);
    const probe = await simulate(t, keys, e.first - e.now + Math.min(DAY, missing), d.deployer);
    const step = Math.min(missing, Math.floor((Math.min(DAY, missing) * STEP_MAX * 0.97) / HEADROOM / probe.cost));
    const from = await payer(STEP_MAX);
    const s = await simulate(t, keys, e.first - e.now + step, from.publicKey());
    if (s.cost * HEADROOM > STEP_MAX) continue; // the price rose in between: size the step again
    const before = await spare(from.publicKey());
    const tx = await s.tx();
    tx.sign(from);
    console.log(`${t.name}: +${(step / DAY).toFixed(2)} days, simulated ${s.cost.toFixed(2)} XLM, may pay up to ${(Number(tx.fee) / 1e7).toFixed(2)}`);
    const sent = await server.sendTransaction(tx);
    if (sent.status === "TRY_AGAIN_LATER") {
      await wait(5000);
      continue;
    }
    if (sent.status !== "PENDING") throw new Error(`${t.name}: testnet refused ${sent.hash}: ${sent.status}`);
    const res = await server.pollTransaction(sent.hash, { attempts: 60, sleepStrategy: () => 1000 });
    if (res.status !== "SUCCESS") throw new Error(`${t.name}: ${sent.hash} ended ${res.status}`);
    const paid = before - (await spare(from.publicKey()));
    spent += paid;
    appendFileSync(LOG, JSON.stringify({ name: t.name, hash: sent.hash, ledger: res.ledger, days: step / DAY, xlm: paid, payer: from.publicKey(), at: new Date().toISOString() }) + "\n");
    console.log(`  paid ${paid.toFixed(2)} XLM  ${sent.hash}`);
  }
  const e = await expiry(t, keys);
  console.log(`${t.name} done: ${spent.toFixed(2)} XLM. Instance to ${day(at(e.instance, e.now))}, code to ${day(at(e.code, e.now))} UTC`);
}
