/** Lists what people reported, newest first: pnpm --filter @dohyo/server run reports */
import "../../../../packages/sdk/src/old-names.ts";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const old = process.env.DOHYO_DATA ?? fileURLToPath(new URL("../../data/agon.json", import.meta.url));
const db = new DatabaseSync(join(dirname(old), "social.db"), { readOnly: true });
const rows = db
  .prepare("SELECT r.at, r.by, r.who, r.why, m.channel, m.text AS said, p.text AS posted FROM reports r LEFT JOIN messages m ON m.id = r.message LEFT JOIN posts p ON p.id = r.post ORDER BY r.id DESC LIMIT 100")
  .all() as Record<string, string | number | null>[];
for (const r of rows) console.log(`${new Date(Number(r.at)).toISOString()}  ${r.who}\n  reported by ${r.by}: ${JSON.stringify(r.why)}\n  ${r.channel ? `in ${r.channel}: ${JSON.stringify(r.said)}` : r.posted !== null ? `post: ${JSON.stringify(r.posted)}` : "their profile"}`);
if (!rows.length) console.log("No reports.");
