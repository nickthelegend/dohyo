/**
 * Import this before anything that asks the network.
 *
 * Node 26 sends all of `fetch`'s requests to one host over a single HTTP/2 connection and waits for each answer before
 * the next request: six reads of testnet at once take 4.4 s there and 0.75 s on Node 22. Over HTTP/1.1 it opens a
 * connection for each, as older versions do. Those don't have this symbol, and nothing changes for them.
 */
const DISPATCHER = Symbol.for("undici.globalDispatcher.2");
type Dispatcher = { constructor: new (o: { allowH2: boolean }) => Dispatcher };
const all = globalThis as unknown as Record<symbol, Dispatcher | undefined>;

void globalThis.Request; // Node makes the dispatcher with the first look at this.
const own = all[DISPATCHER];
if (own?.constructor.name === "Agent") all[DISPATCHER] = new own.constructor({ allowH2: false });
