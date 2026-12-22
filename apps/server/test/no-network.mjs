// Loaded before main.ts in a test that must not touch testnet: no name but this computer's can be looked up.
import dns from "node:dns";

const real = dns.lookup;
dns.lookup = (host, options, done) => {
  if (host === "localhost") return real(host, options, done);
  const answer = typeof options === "function" ? options : done;
  process.nextTick(answer, Object.assign(new Error(`no network in this test: ${host}`), { code: "ENOTFOUND" }));
};
