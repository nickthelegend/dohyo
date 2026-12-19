# Stellar Hacks: Full Orbit submission (draft for Nick)

Due **Dec 29 2026 20:00 UTC**. Prize amounts and tracks: copy them from the event page; they are not guessed here.

| Field | Answer |
|---|---|
| Project name | Agon |
| Tagline | Price fights settled by the oracle: 1v1 clashes, prediction rooms, drand royales and 2-of-3 passkey squads on Stellar. |
| Network | Stellar testnet |
| Repository | _Nick: public repo URL after you push (local only for now)_ |
| Demo video | _to record: live product, three browsers, Horizon proof_ |
| Live app | _not hosted yet_ |
| Team | Nivesh Gajengi |

## Description
Agon turns price moves into fights. Two players stake equal XLM and each backs an asset and a direction. At the start and end boundaries, the Clash contract reads Reflector's `price(asset, timestamp)` itself, so no one can time or feed the result, and the winner gets both stakes in one transaction. Rooms run parimutuel Up/Down rounds every 5, 15 or 60 minutes, with an on-chain leaderboard. Royale deals up to 16 fighters their assets from a drand round, verified on chain through Lathra's beacon, and knocks out the worst performer every boundary. Squads share a 2-of-3 passkey smart-account vault and fight as one corner.

## How it uses Stellar
- Three Soroban contracts (soroban-sdk 30) settle every mode with Reflector v7 boundary prices; missing data refunds.
- OpenZeppelin smart accounts with passkeys for every player; session keys as context rules scoped to Rooms; 2-of-3 WebAuthn threshold vaults for squads.
- A fee relay sponsors only Agon's contracts, XLM transfers, OZ account deploys and account self-admin.
- drand quicknet randomness verified with BLS12-381 on chain (Lathra's beacon).
- Native XLM SAC for every stake.

## Proof
- Contracts: Clash `CBEKQA…SMYVC`, Rooms `CD6KE3…CPFJGFE`, Royale `CAXDAA…7GKKB` (full IDs and links in README).
- 73 transactions from the live three-player demo runs (Dec 17 and Dec 18) and the deployment, every one verified on Horizon with `pnpm verify`.
- 62 tests (40 contract with the real Reflector and beacon WASMs, 11 SDK unit, 6 server, 5 live testnet), all re-run from a clean clone on Dec 19 ([JUDGE-FRESH-CLONE.md](JUDGE-FRESH-CLONE.md)).

## Reuse disclosure
The app screens are ported from Nick's earlier Clashy game (screens, component kit and app shell; listed in the README; the landing page and the colours were replaced with Agon's own on Dec 19), and its mechanics (1v1 clashes, royale, squads with a shared chest) inspired Agon's modes. No Clashy contracts, server code, data or art is reused: Agon's art is new (anime cel style in black, cyan and laurel gold, docs/ART.md). Lathra's drand beacon is our own separate Full Orbit deployment, credited in the README. All Agon code was written Dec 17 2026.
