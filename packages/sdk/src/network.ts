/** Testnet constants. Every address here was checked live on Dec 17 2026. */
export const TESTNET = {
  name: "testnet",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  passphrase: "Test SDF Network ; September 2015",
  friendbot: "https://friendbot.stellar.org",
  explorer: "https://stellar.expert/explorer/testnet",
  /** Native XLM Stellar Asset Contract. */
  xlm: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  /** Reflector v7 feeds, base USD, 14 decimals, 300 s resolution. They keep their last 256 prices: 21 h 20 min. */
  feeds: {
    crypto: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
    fx: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
  },
  /** Lathra's drand quicknet beacon (BLS12-381 verified on chain). */
  beacon: "CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7",
  /** OpenZeppelin smart accounts (stellar-accounts v0.8.0 set, per stellar/smart-account-kit docs). */
  oz: {
    accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
    webauthnVerifier: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
    ed25519Verifier: "CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4",
    thresholdPolicy: "CAZ2WFUDXGX265LOEARFEOYYUL6F4BYWXZLGUAWZNJY3MRFPNLSZVS4S",
    spendingLimitPolicy: "CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5",
  },
  /** An account that exists on testnet, used as the source of read-only simulations. */
  readAccount: "GDDJG3ZHJTFRH3Q4ZBX5SKCA3KKIB3KUYF6GIZQZQXPI6XKT5UADJ2RN",
} as const;

export type Network = typeof TESTNET;

/** The 300 s oracle boundary every Dohyo mode settles on. */
export const RESOLUTION = 300;

export const STROOPS = 10_000_000n;

export function xlmToStroops(xlm: number | string): bigint {
  const [w, f = ""] = String(xlm).split(".");
  return BigInt(w || "0") * STROOPS + BigInt((f + "0000000").slice(0, 7));
}

export function stroopsToXlm(s: bigint | number, shown = 2): string {
  const v = BigInt(s);
  const neg = v < 0n;
  const a = neg ? -v : v;
  const whole = (a / STROOPS).toLocaleString("en-US");
  const frac = (a % STROOPS).toString().padStart(7, "0").slice(0, shown);
  return `${neg ? "-" : ""}${whole}${shown ? "." + frac : ""}`;
}

export function txUrl(hash: string): string {
  return `${TESTNET.explorer}/tx/${hash}`;
}

export function contractUrl(id: string): string {
  return `${TESTNET.explorer}/contract/${id}`;
}
