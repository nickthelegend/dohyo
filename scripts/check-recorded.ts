/** Re-read each recorded fight on Stellar. A cancellation has no prices to check. */
import { readFileSync } from "node:fs";
import { checkBout, readBout } from "../packages/sdk/src/index.ts";
import { asClash } from "../apps/web/src/lib/past.ts";
import type { FightCopy } from "../apps/web/src/lib/server.ts";

const rows: { kind: string; value: FightCopy }[] = JSON.parse(readFileSync(new URL("../apps/server/test/social/testnet.json", import.meta.url), "utf8"));
let checked = 0, wrong = 0, skipped = 0;
for (const { kind, value } of rows) {
  if (kind !== "clash") continue;
  try {
    const chain = await readBout(value.id);
    const result = checkBout(chain, asClash(value));
    if (result.ok === null) {
      skipped++;
      console.log(value.id, value.status, result.lines[0]);
      if (value.status !== "Cancelled") process.exitCode = 1;
    } else {
      if (result.ok) checked++;
      else wrong++;
      console.log(value.id, result.lines.at(-1));
    }
  } catch (e) {
    skipped++;
    process.exitCode = 1;
    console.log(value.id, (e as Error).message.slice(0, 160));
  }
}
console.log({ checked, wrong, skipped });
if (checked < 20 || wrong) process.exitCode = 1;
