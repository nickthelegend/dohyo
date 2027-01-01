# Stellar Hacks: Full Orbit submission

| Field | Answer |
|---|---|
| Project name | Dohyo |
| Tagline | Sumo on live prices. Your coin pushes. Theirs pushes back. |
| Network | Stellar testnet |
| Repository | https://github.com/nickthelegend/dohyo |
| Demo video | none yet |
| Live app | https://dohyo-stellar.vercel.app (testnet, test XLM only); `pnpm start` runs all of it on your own machine |

## Description
Pick a coin and Up or Down. Your wrestler pushes while your call beats your rival's, and whoever is ahead at the bell throws the other out of the ring and wins the pot, paid by a Stellar contract. Both stake the same XLM. At the opening and the final bell the contract reads Reflector's `price(asset, timestamp)` itself, so nobody can feed it a result, and the winner gets both stakes in one transaction. Rooms run parimutuel Up/Down rounds every 5, 15 or 60 minutes, with an on-chain leaderboard. Royale deals up to 16 fighters their assets from a drand round, verified on chain through Lathra's beacon, and knocks out the worst performer every boundary. Stables (squads) are registered on chain: the contract deploys a vault that two of three keys move when the third seat is taken, and the vault fights as one corner. The server finds a squad a rival squad with the same stake. Every week is a tournament: the Season contract reads the finished fights, keeps the banzuke (the ranking) and pays the top three from a pot anyone can add to.

Every finished fight can be watched again in 20 seconds, from the bell to the throw. Its link carries the result as a picture for WhatsApp, X and Discord.

A Live bout lasts 60 seconds. You pick a coin, your rival visibly picks another one, and both race on live prices of Kraken, OKX and Gate. The contract pays the better coin both stakes, about 80 seconds after you opened it. Nothing in it is random. We added it after the event's deadline, on January 2, 2027.

One person can try all of it. House bots, labelled as bots on chain and in the app, take open clashes, balance rooms and fill royales with their own testnet XLM. They earn no points and can't win the week's pot. Our server seats at most one bot in a new squad. **Play alone** fills the third seat with a second key made in your browser, so one person controls that vault: larger fights and payouts need the passkey and one more tap. In 49 squads from before, two seats are bots; there they only sign a payout to the member's own seat that a passkey asked for.

## How it uses Stellar
- Six Soroban contracts (soroban-sdk 30). Clash, Rooms and Royale settle on Reflector v7 boundary prices, and missing data refunds. Season reads their results across contracts and pays out. Squads deploys OpenZeppelin smart accounts itself. The Live bout's contract locks both picks, then takes the prices of the first and the last second, each signed by three reporters that watch one exchange each, checks the signatures, lets the middle exchange decide and pays the winner in the same call. We run all three reporters.
- OpenZeppelin smart accounts with passkeys for every player; session keys as context rules scoped to Rooms; 2-of-3 threshold vaults for squads.
- A fee relay sponsors only Dohyo's contracts, XLM transfers, OZ account deploys and account self-admin.
- drand quicknet randomness verified with BLS12-381 on chain (Lathra's beacon).
- Native XLM SAC for every stake.

## Next to similar projects
Two other new projects on Stellar testnet pay for right forecasts too. We read both READMEs on Dec 24. [Banter Markets](https://github.com/Haikeysgit/banter-markets) turns football arguments in a group chat into YES and NO markets, and its demo pays out in about a minute, without an account. [Guarded Markets](https://github.com/Ivylegend/guarded-markets) sells YES and NO on a coin's price at a date and settles on the median of two oracles. **What Dohyo has and they don't: you meet one rival with the same stake, and the live price pushes one of you out of the ring.** What Guarded Markets has and Dohyo doesn't: a second oracle. Dohyo trusts Reflector alone, and gives both stakes back when a price is missing.

## Proof
- Six contracts; full IDs and links are in the README, with a table of each claim, its transaction and its line of code.
- `pnpm verify` looks up 780 recorded transactions on Horizon: the deploys, the storage payments, four three-player runs, one-person runs against the house, two guest bouts, 158 from fights that house bots opened for each other, and a season that closed and paid its top three.
- 813 tests: 124 contract tests, most of them against the real Reflector and beacon WASMs, 129 SDK unit, 321 server, 201 web unit, 38 live testnet. GitHub Actions runs all but the live ones on every push to main; those ran on Dec 22 to 25.

## Reuse disclosure
The app's screens began as a port of an earlier project of ours, and a prepared emoji list and a few small functions for odds were copied from it; the README's disclosure names it and every part. No contracts, server code or art come from it: Dohyo's art is new (generated with ChatGPT; docs/ART.md). Lathra's drand beacon is our own separate Full Orbit deployment, credited in the README. Everything else was written since Dec 17 2026.
