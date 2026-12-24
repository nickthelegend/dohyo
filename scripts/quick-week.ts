/** Every price Reflector's crypto feed published on testnet in the last week, from its own update events. No key, signs nothing. */
import { rpc, scValToNative } from "@stellar/stellar-sdk";
import { TESTNET } from "../packages/sdk/src/network.ts";

/** Bell (seconds) -> coin -> price with 14 decimals, oldest bell first. */
export type Week = Map<number, Record<string, bigint>>;

export async function reflectorWeek(): Promise<Week> {
  const server = new rpc.Server(TESTNET.rpcUrl);
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [TESTNET.feeds.crypto] }];
  const { oldestLedger } = await server.getHealth();
  const found: Week = new Map();
  let at: { startLedger: number } | { cursor: string } = { startLedger: oldestLedger + 50 }; // the oldest ones are dropped while we read
  for (;;) {
    const page: rpc.Api.GetEventsResponse = await server.getEvents({ ...at, filters, limit: 200 } as rpc.Api.GetEventsRequest);
    for (const e of page.events) {
      const topics = e.topic.map((t) => scValToNative(t));
      if (topics[1] !== "update") continue;
      const bell = Number(topics[2]) / 1000;
      const row = found.get(bell) ?? {};
      for (const [coin, price] of (scValToNative(e.value) as { update_data: [string, bigint][] }).update_data) row[String(coin)] = price;
      found.set(bell, row);
    }
    const ledger = Number(BigInt(page.cursor.split("-")[0]!) >> 32n);
    if (("cursor" in at && at.cursor === page.cursor) || ledger >= page.latestLedger - 1) break;
    at = { cursor: page.cursor };
  }
  return new Map([...found].sort(([a], [b]) => a - b));
}
