/** Records what testnet says today, for the tests that run without a network: npx tsx test/social/record.ts */
import { writeFileSync } from "node:fs";
import { Db } from "../../src/social/db.ts";
import { Facts, Feed } from "../../src/social/facts.ts";

const db = new Db(":memory:");
const facts = new Facts(db);
const t = Date.now();
await new Feed(db, facts).readAll();
console.log(`read in ${Date.now() - t} ms: ${facts.squads.size} squads, ${facts.clashes.size} clashes, ${facts.royales.size} royales, ${facts.rooms.size} rooms`);
const rows = db.all<{ kind: string; id: string; value: string }>("SELECT kind, id, value FROM facts ORDER BY kind, CAST(id AS INTEGER)");
writeFileSync(new URL("./testnet.json", import.meta.url), `[\n${rows.map((r) => JSON.stringify({ ...r, value: JSON.parse(r.value) })).join(",\n")}\n]\n`);
