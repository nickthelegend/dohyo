// node example.mjs          work out a finished fight again
// node example.mjs play     play a quick one with a new test wallet (about a minute)
import { Keypair } from "@stellar/stellar-sdk";
import { Agon, checkBout, openGuest, readBout, statusOf } from "dohyo-sdk";

const SERVER = "https://dohyo-api.201-18-198-162.sslip.io"; // our server pays the network fee; it never sees your key

let id = process.argv[2] ?? "1";
if (id === "play") {
  const me = Keypair.random(); // funded with free test XLM
  const { a, n, opened } = await openGuest(`${SERVER}/relay/quick`, me, "BTC", 20_000_000n); // 2 test XLM on Bitcoin
  console.log(`opened: https://stellar.expert/explorer/testnet/tx/${opened}`);
  const { quick } = new Agon();
  for (const end = Date.now() + 180_000; ["Open", "Matched"].includes(statusOf((await quick.get(a, n)).status)); ) {
    if (Date.now() > end) throw new Error("Not over after three minutes. Is the house busy?");
    await new Promise((r) => setTimeout(r, 3000));
  }
  id = `${a}:${n}`;
}
const { ok, lines } = checkBout(await readBout(id)); // read from Stellar and calculated here, not on our server
console.log(lines.join("\n"));
process.exit(ok ? 0 : 1);
