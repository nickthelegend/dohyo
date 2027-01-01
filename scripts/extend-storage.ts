/**
 * Pay testnet storage rent for Dohyo's contracts from outside, without redeploying.
 *
 * Every write tops the contract's instance and code back up to 30 days (clash, rooms, royale, quick, live) or 60 (season,
 * squads), so the first write after a few quiet days pays for all of them at once. When testnet rent spikes, that can
 * pass the 429 XLM a normal transaction can pay, and the write fails. This moves the expiry so far out that no write has to
 * top anything up before `--until`, or as far as the network allows (180 days), in steps that each stay under 400 XLM.
 *
 * With each contract go the entries that every player uses or that a demo needs: the rooms, the house bots' flags,
 * records and room wallets, the demo squads, and the contracts' own XLM balances. The smart accounts in ACCOUNTS and
 * the contracts of others that Dohyo calls go to the longest the network allows. An entry that is archived already is
 * restored first, so that nothing depends on an RPC doing that in its simulations. The keeper, the relay and the bots
 * themselves are classic accounts, which pay no rent.
 *
 *   pnpm extend:storage                       print expiry dates and today's cost, send nothing
 *   pnpm extend:storage --send                pay it
 *   ... --only clash,season                   just these
 *   ... --until 2027-05-20T18:00Z             when the first automatic top-up may happen (default)
 *
 * The payers are throwaway testnet accounts made for this and funded by Friendbot, at most three. Their keys stay in
 * .agon/ (gitignored) and are never printed.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Account, Address, Keypair, Operation, SorobanDataBuilder, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { TESTNET } from "../packages/sdk/src/network.ts";
import { WEB_AUTH, fund, storagePrice, withMargin } from "../packages/sdk/src/index.ts";
import { ownKeypair } from "./accounts.ts";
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
const until = new Date(arg("--until") ?? "2027-05-20T18:00:00Z");
if (Number.isNaN(until.getTime())) throw new Error("--until needs a date, like 2027-05-20T18:00Z");

const d = readDeployments() as { deployer: string; beacon: string; squads: { contract: string }; quick?: { contract: string }; live?: { contract: string }; sets: Record<string, Record<"clash" | "rooms" | "royale" | "season", { contract: string }>> };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const day = (t: Date) => t.toISOString().slice(0, 16).replace("T", " ");
const at = (ledger: number, now: number) => new Date(Date.now() + (ledger - now) * 5000);

type Call = [contract: string, fn: string, ...args: xdr.ScVal[]];
/** `keep`: the days a write tops the contract up to (KEEP in its lib.rs). `calls`: reads that show which entries belong to it. */
interface Target { name: string; id: string; keep?: number; calls: Call[] }
const addr = (a: string) => new Address(a).toScVal();
const u = (n: number, type: "u32" | "u64") => nativeToScVal(n, { type });
const xlmOf = (id: string): Call => [TESTNET.xlm, "balance", addr(id)];
const { talos, milon, atalanta } = JSON.parse(readFileSync(new URL("../deployments/server-accounts.json", import.meta.url), "utf8")) as Record<string, string>;
const bots = [talos, milon, atalanta];
const squads = d.squads.contract;

const ACCOUNTS: [name: string, id: string, squad?: number][] = [
  ["Iron Lotus #1", "CB4GWBDOCXPRJPFVBALBRFVDLVV7UEBXBJ2V6RDE2WAMVVHICPKQJSZE", 1], // the 2-of-3 vault in the README
  ["Iron Lotus #8", "CBPNBOK2HSLOEG263SEVYXDPXAFOUBMVYSYZVYEB45IDSYATQCMR2FOE", 8],
  ["Ada (demo)", "CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6"],
  ["Bo (demo)", "CAMMWIPIPOOUI7ERPJTXXXGSL3LUFQ7PRWAI25GV32HLNDEL7VQMRLE7"], // Ada, Bo and Cy hold the keys of vault #1
  ["Cy (demo)", "CBWTIDNAYSPGB3TSJKPSL37YFQHX7C5VJ2NQ3YSXTTOZUGGPMKRYWSAC"],
  ["Ada of #8", "CD3ZB66HBHA5UMQON5KTXLM74GKKCETQXAGSXUQUWVJ2TKLYVXQUDAXH"],
  ["Bo of #8", "CCFNIZZPKBB636FAKBCH6WFADSQFBGNV5DIFYXY6NMPCJK6XEGAXSNEG"],
  ["Cy of #8", "CBVFOQR2XMZKAZMIHHKYIC5OAAGDIQR4M4QTRTD4FROTQ7E5F4KZYMSI"],
  ["Nia (script)", "CDRHF6CNLPQFVPOGCCN2QWZIG7TNSXKJN2IOSDUD5F2CG2EPCG2JFBVH"],
];
const all: Target[] = [
  ...ACCOUNTS.map(([name, id, squad]): Target => ({ name, id, calls: [xlmOf(id), [id, "get_context_rule", u(0, "u32")], ...(squad ? [[squads, "get", u(squad, "u64")], [TESTNET.oz.thresholdPolicy, "get_threshold", u(0, "u32"), addr(id)]] as Call[] : [])] })),
  // Every set: fights and wallets on the earlier contracts have to stay readable, and their XLM has to come back.
  ...Object.entries(d.sets).flatMap(([set, s]): Target[] => {
    const c = { clash: s.clash.contract, rooms: s.rooms.contract, royale: s.royale.contract, season: s.season.contract };
    const name = (game: string) => (Object.keys(d.sets).length > 1 ? `${game}, set ${set}` : game);
    return [
      { name: name("clash"), id: c.clash, keep: 30, calls: [xlmOf(c.clash), ...bots.map((b): Call => [c.clash, "stats", addr(b)])] },
      { name: name("season"), id: c.season, keep: 60, calls: [xlmOf(c.season), [c.season, "house_names", xdr.ScVal.scvVec(bots.map(addr))]] },
      { name: name("rooms"), id: c.rooms, keep: 30, calls: [xlmOf(c.rooms), [c.rooms, "rooms", u(0, "u32"), u(25, "u32")], ...bots.map((b): Call => [c.rooms, "balance", addr(b)])] },
      { name: name("royale"), id: c.royale, keep: 30, calls: [xlmOf(c.royale), ...bots.map((b): Call => [c.royale, "stats", addr(b)])] },
    ];
  }),
  { name: "squads", id: squads, keep: 60, calls: [] },
  ...(d.quick ? [{ name: "quick bout", id: d.quick.contract, keep: 30, calls: [xlmOf(d.quick.contract)] } satisfies Target] : []),
  ...(d.live ? [{ name: "live bout", id: d.live.contract, keep: 30, calls: [xlmOf(d.live.contract)] } satisfies Target] : []),
  { name: "passkey verifier", id: TESTNET.oz.webauthnVerifier, calls: [] },
  { name: "plain verifier", id: TESTNET.oz.ed25519Verifier, calls: [] },
  { name: "threshold policy", id: TESTNET.oz.thresholdPolicy, calls: [] },
  { name: "chat sign-in", id: WEB_AUTH.contract, calls: [] },
  { name: "drand beacon", id: d.beacon, calls: [] }, // the royale's draw is checked there
];
const targets = all.filter((t) => !only || only.some((o) => t.name.toLowerCase().includes(o.toLowerCase())));
if (!targets.length) throw new Error(`nothing is called ${only}`);

const instanceKey = (id: string) =>
  xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(id).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent }));

/** The entries a read touches in the contract's own storage, without the instance and code that other targets pay for. */
async function touched([contract, fn, ...args]: Call): Promise<xdr.LedgerKey[]> {
  const tx = new TransactionBuilder(new Account(TESTNET.readAccount, "0"), { fee: "100", networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.invokeContractFunction({ contract, function: fn, args }))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${contract} ${fn}: ${sim.error.split("\n")[0]}`);
  return [...sim.transactionData.getReadOnly(), ...sim.transactionData.getReadWrite()].filter((k: any) => k.type === "contractData" && k.contractData.durability.name === "persistent" && k.contractData.key.type !== "scvLedgerKeyContractInstance");
}
/** The contract's instance, the code it runs, and the entries its reads touch, from the network. `live` is without the archived ones. */
async function keysOf(t: Target): Promise<{ keys: xdr.LedgerKey[]; live: xdr.LedgerKey[]; archived: xdr.LedgerKey[] }> {
  const e = (await server.getLedgerEntries(instanceKey(t.id))).entries[0] as any;
  if (!e) throw new Error(`${t.name}: ${t.id} has no instance on testnet`);
  const code = e.val.contractData.val.instance.executable;
  const keys: xdr.LedgerKey[] = [instanceKey(t.id), ...(code.type === "contractExecutableWasm" ? [xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: code.wasmHash }))] : [])];
  for (const call of t.calls) keys.push(...(await touched(call)));
  const alive = new Map((await server.getLedgerEntries(...keys)).entries.map((x) => [x.key.toXDR("base64"), !!x.liveUntilLedgerSeq]));
  const there = [...new Map(keys.map((k) => [k.toXDR("base64"), k])).entries()].filter(([k]) => alive.has(k)); // a bot that never fought has no record yet
  return { keys: there.map(([, k]) => k), live: there.filter(([k]) => alive.get(k)).map(([, k]) => k), archived: there.filter(([k]) => !alive.get(k)).map(([, k]) => k) };
}
/** The longest an entry may live from now, in ledgers. */
async function longest(): Promise<number> {
  const key = xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: xdr.ConfigSettingId.configSettingStateArchival }));
  const s = ((await server.getLedgerEntries(key)).entries[0] as any)?.val.configSetting.stateArchivalSettings;
  if (!s?.maxEntryTtl) throw new Error("testnet didn't say how long an entry may live");
  return Number(s.maxEntryTtl) - 1;
}

async function expiry(t: Target, keys: xdr.LedgerKey[]) {
  const res = await server.getLedgerEntries(...keys);
  if (res.entries.length !== keys.length) throw new Error(`${t.name}: testnet returned ${res.entries.length} of its ${keys.length} entries`);
  const until = res.entries.map((e) => e.liveUntilLedgerSeq ?? 0);
  return { first: Math.min(...until), last: Math.max(...until), now: res.latestLedger };
}

/** Simulated XLM for making these entries live `extendTo` ledgers from now, or for restoring archived ones, and the transaction to do it. */
async function simulate(t: Target, keys: xdr.LedgerKey[], extendTo: number | "restore", source: string) {
  const op = extendTo === "restore" ? Operation.restoreFootprint({}) : Operation.extendFootprintTtl({ extendTo });
  const data = extendTo === "restore" ? new SorobanDataBuilder().setReadWrite(keys).build() : new SorobanDataBuilder().setReadOnly(keys).build();
  const build = (fee: string, data: any, account: any) => new TransactionBuilder(account, { fee, networkPassphrase: TESTNET.passphrase }).addOperation(op).setSorobanData(data).setTimeout(60).build();
  const sim = await server.simulateTransaction(build("100", data, await server.getAccount(source)));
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
  const k = ownKeypair("scripts/extend-storage.ts");
  mkdirSync(DIR, { recursive: true });
  if (!existsSync(KEYS)) writeFileSync(KEYS, "", { mode: 0o600 });
  appendFileSync(KEYS, k.secret() + "\n");
  await fund(server, TESTNET.friendbot, k.publicKey());
  for (let i = 0; i < 15 && (await spare(k.publicKey())) < need; i++) await wait(1000);
  console.log(`payer ${all.length + 1} of ${MAX_PAYERS}: ${k.publicKey()}`);
  return k;
}

console.log(`${day(new Date())} UTC: a new 1 KB entry for 30 days costs ${(await storagePrice()).toFixed(2)} XLM`);
const most = await longest();
const plan: { t: Target; keys: xdr.LedgerKey[]; archived: xdr.LedgerKey[]; goal: number }[] = [];
let total = 0;
for (const t of targets) {
  const { keys, live, archived } = await keysOf(t);
  if (archived.length) {
    const { cost } = await simulate(t, archived, "restore", d.deployer);
    total += cost;
    console.log(`${t.name}: ${archived.length} of its ${keys.length} entries are archived. Restoring them costs ${cost.toFixed(2)} XLM, and extending them comes on top`);
  }
  if (!live.length) throw new Error(`${t.name}: everything it has is archived`);
  const e = await expiry(t, live);
  // Everything lives until `--until` and what a write would top it up to, if the network allows that much.
  const wanted = t.keep === undefined ? most : Math.ceil((until.getTime() - Date.now()) / 5000) + t.keep * DAY;
  const goal = e.now + Math.min(most, wanted);
  const missing = goal - e.first;
  const cost = missing > 0 ? (await simulate(t, live, goal - e.now, d.deployer)).cost : 0;
  total += cost;
  plan.push({ t, keys, archived, goal });
  const lives = `${live.length} entries, the first ends ${day(at(e.first, e.now))}`;
  const topUp = t.keep === undefined ? "" : `, first top-up ${day(at(goal - t.keep * DAY, e.now)).slice(0, 10)}`;
  console.log(`${t.name.padEnd(17)} ${lives}  ${missing > 0 ? `+${(missing / DAY).toFixed(1)} days to ${day(at(goal, e.now)).slice(0, 10)}${topUp}: ${cost.toFixed(2)} XLM` : "far enough"}`);
}
console.log(`${total.toFixed(2)} XLM in all`);
if (!send) {
  console.log("Nothing sent. Add --send to pay it.");
  process.exit(0);
}

/** Signs, sends and writes down one payment. False when testnet wants it later. */
async function paid(t: Target, from: Keypair, s: Awaited<ReturnType<typeof simulate>>, days: number, what: string): Promise<number | false> {
  const before = await spare(from.publicKey());
  const tx = await s.tx();
  tx.sign(from);
  console.log(`${t.name}: ${what}, simulated ${s.cost.toFixed(2)} XLM, may pay up to ${(Number(tx.fee) / 1e7).toFixed(2)}`);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "TRY_AGAIN_LATER") {
    await wait(5000);
    return false;
  }
  if (sent.status !== "PENDING") throw new Error(`${t.name}: testnet refused ${sent.hash}: ${sent.status}`);
  const res = await server.pollTransaction(sent.hash, { attempts: 60, sleepStrategy: () => 1000 });
  if (res.status !== "SUCCESS") throw new Error(`${t.name}: ${sent.hash} ended ${res.status}`);
  const xlm = before - (await spare(from.publicKey()));
  appendFileSync(LOG, JSON.stringify({ name: t.name, hash: sent.hash, ledger: res.ledger, days, xlm, payer: from.publicKey(), at: new Date().toISOString() }) + "\n");
  console.log(`  paid ${xlm.toFixed(2)} XLM  ${sent.hash}`);
  return xlm;
}
for (const { t, keys, archived, goal } of plan) {
  let spent = 0;
  while (archived.length) {
    const from = await payer(STEP_MAX);
    const s = await simulate(t, archived, "restore", from.publicKey());
    if (s.cost * HEADROOM > STEP_MAX) throw new Error(`${t.name}: restoring costs ${s.cost.toFixed(2)} XLM, over ${STEP_MAX}; stopped here`);
    const xlm = await paid(t, from, s, 0, `restoring ${archived.length} archived`);
    if (xlm === false) continue;
    spent += xlm;
    break;
  }
  for (;;) {
    const e = await expiry(t, keys);
    const missing = goal - e.first;
    if (missing < 60) break; // within five minutes
    const kb = await storagePrice();
    if (kb > MAX_PRICE) throw new Error(`${t.name}: a new 1 KB entry for 30 days now costs ${kb.toFixed(1)} XLM, over ${MAX_PRICE}; stopped here`);
    const probe = await simulate(t, keys, e.first - e.now + Math.min(DAY, missing), d.deployer);
    const step = Math.min(missing, Math.floor((Math.min(DAY, missing) * STEP_MAX * 0.97) / HEADROOM / probe.cost));
    const from = await payer(STEP_MAX);
    const s = await simulate(t, keys, e.first - e.now + step, from.publicKey());
    if (s.cost * HEADROOM > STEP_MAX) continue; // the price rose in between: size the step again
    spent += (await paid(t, from, s, step / DAY, `+${(step / DAY).toFixed(2)} days`)) || 0;
  }
  const e = await expiry(t, keys);
  console.log(`${t.name} done: ${spent.toFixed(2)} XLM. Its ${keys.length} entries live to ${day(at(e.first, e.now))} UTC or longer`);
}
