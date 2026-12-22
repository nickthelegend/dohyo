# Stellar Hacks: Full Orbit submission (draft for Nick)

Due **Dec 29 2026 20:00 UTC**. Prize amounts and tracks: copy them from the event page; they are not guessed here.

| Field | Answer |
|---|---|
| Project name | Dukrav |
| Tagline | Bet a friend, or a house bot, that your coin will beat theirs in five minutes. A Stellar contract reads the oracle and pays the winner. |
| Network | Stellar testnet |
| Repository | https://github.com/nickthelegend/agon _(private until submission)_ |
| Demo video | _to record_ |
| Live app | _not hosted yet; `pnpm install && pnpm start` runs all of it, and the Dockerfile and vercel.json are ready_ |
| Team | Nivesh Gajengi |

## Description
Dukrav turns price moves into fights. Two players stake equal XLM and each backs an asset and a direction. At the start and end boundaries, the Clash contract reads Reflector's `price(asset, timestamp)` itself, so no one can time or feed the result, and the winner gets both stakes in one transaction. Rooms run parimutuel Up/Down rounds every 5, 15 or 60 minutes, with an on-chain leaderboard. Royale deals up to 16 fighters their assets from a drand round, verified on chain through Lathra's beacon, and knocks out the worst performer every boundary. Squads are registered on chain: the contract deploys a 2-of-3 passkey vault when the third member joins, and the vault fights as one corner. The server finds a squad a rival squad with the same stake. Every week the Season contract reads the finished fights, keeps the leaderboard and pays the top three from a pot anyone can add to.

One person can try all of it. House bots, labelled as bots on chain and in the app, take open clashes, balance rooms, fill royales and sit in squads with their own testnet XLM. They earn no points and can't win the pot.

## How it uses Stellar
- Five Soroban contracts (soroban-sdk 30). Clash, Rooms and Royale settle on Reflector v7 boundary prices, and missing data refunds. Season reads their results across contracts and pays out. Squads deploys OpenZeppelin smart accounts itself.
- OpenZeppelin smart accounts with passkeys for every player; session keys as context rules scoped to Rooms; 2-of-3 WebAuthn threshold vaults for squads.
- A fee relay sponsors only Dukrav's contracts, XLM transfers, OZ account deploys and account self-admin.
- drand quicknet randomness verified with BLS12-381 on chain (Lathra's beacon).
- Native XLM SAC for every stake.

## Proof
- Five contracts; full IDs and links are in the README, with a table of each claim, its transaction and its line of code.
- `pnpm verify` looks up 601 recorded transactions on Horizon: the deploys, the storage payments, three three-player runs, one-person runs against the house, and a season that closed and paid its top three.
- 157 tests: 71 contract tests against the real Reflector and beacon WASMs, 36 SDK unit, 37 server, 13 live testnet. CI runs the contract and unit tests, the typecheck, the web build and the Docker image on every push.

## Reuse disclosure
The app screens are ported from Nick's earlier Clashy game (screens, component kit and app shell; listed in the README; the landing page and the colours were replaced with Dukrav's own on Dec 19), and its mechanics (1v1 clashes, royale, squads with a shared chest) inspired Dukrav's modes. No Clashy contracts, server code, data or art is reused: Dukrav's art is new (anime cel style in black, cyan and laurel gold, generated with ChatGPT; docs/ART.md). Lathra's drand beacon is our own separate Full Orbit deployment, credited in the README. All Dukrav code was written between Dec 17 and 22 2026.
