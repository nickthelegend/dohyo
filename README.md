# Agon

**Price fights settled by the oracle.** Back an asset, call its direction and fight another player for five minutes. The contract reads Reflector's prices at the round boundaries itself, so nobody can time the result. The winner takes both stakes in one transaction.

Built for **Stellar Hacks: Full Orbit**. Everything runs on **Stellar testnet** with testnet XLM. No real money.

| Mode | What it is | On chain |
|---|---|---|
| **Clash** | 1v1 escrow. Equal stakes, two corners (asset + up/down each), 5 to 60 minutes. | `Clash` contract settles with Reflector `price(asset, ts)` at the start and end boundaries. A tie or a missing price refunds both. |
| **Rooms** | Parimutuel Up/Down rounds every 5, 15 or 60 minutes on one market, with a season leaderboard and a room chat. | `Rooms` contract: in-contract wallet, bets, pro-rata payout, on-chain leaderboard. The chat is **off-chain** (Agon server) and labelled so in the UI. |
| **Royale** | 2 to 16 fighters, one asset each, dealt by drand. The worst performer is knocked out at every boundary. | `Royale` contract verifies the drand quicknet round through **Lathra's BLS beacon** (`CDZBPW…3ZD7`) before dealing. |
| **Squads** | Three players share a **2-of-3 passkey vault** and fight as one corner. | Each vault is an OpenZeppelin smart account with three WebAuthn signers and a threshold-2 policy. |

Every player is an **OpenZeppelin smart account unlocked by a passkey** (no extension, no seed phrase). Rooms can add a **session key**: an Ed25519 context rule on your own account, scoped to the Rooms contract, so you can bet each round without a passkey prompt. A **Claude Haiku coach** (`claude-haiku-5-5`) explains fights with visible, read-only tool calls; it never signs or picks a side. Fight results render as **share cards**.

## Screens

The app screens follow Clashy's app layout (see the disclosure below), reading Agon's live testnet contracts. The landing page, the colours (black, electric cyan `#19E6F5`, marble for the rival, laurel gold for winners) and the art are Agon's own: anime cel style, with Glaux the owl brawler as mascot ([docs/ART.md](docs/ART.md)).

![Clashy's arena screen next to Agon's play screen, before Agon's Dec 19 recolour](docs/screens/clashy-vs-agon-play.jpg)

*The layout comparison above predates Agon's own palette (Dec 19); the screens below are current, shot Dec 19 with the Agon server running.*

| Landing | Play |
|---|---|
| ![Agon landing page](docs/screens/landing.jpg) | ![Play hub with clash, rooms, royale and squads](docs/screens/play.jpg) |
| **Settled clash #4** (start and end prices the contract stored) | **Room #1** (round card, pools, podium) |
| ![Clash #4 result: a 4 XLM pot paid to the winner](docs/screens/clash-result.jpg) | ![Trading room XLM 5 min](docs/screens/room.jpg) |

Ada, Bo and Cy are the scripted browser players of `pnpm demo` and are labelled "demo player" everywhere they appear.

## Live on testnet

| Contract | ID |
|---|---|
| Clash | [`CBEKQA2IRT6UGTTHQNOM7FIHVWWR7GMPSVN63ZDKB54MGCUGKZISMYVC`](https://stellar.expert/explorer/testnet/contract/CBEKQA2IRT6UGTTHQNOM7FIHVWWR7GMPSVN63ZDKB54MGCUGKZISMYVC) |
| Rooms | [`CD6KE3NFWY4GN3XWNPDKO7P32L3XWTRQG3WW2CQURKFSDESGCCPFJGFE`](https://stellar.expert/explorer/testnet/contract/CD6KE3NFWY4GN3XWNPDKO7P32L3XWTRQG3WW2CQURKFSDESGCCPFJGFE) |
| Royale | [`CAXDAAUDL7COYS55LQHRV4EIFY6ENEZW2T4DTWAH5LZZC76BLKR7GKKB`](https://stellar.expert/explorer/testnet/contract/CAXDAAUDL7COYS55LQHRV4EIFY6ENEZW2T4DTWAH5LZZC76BLKR7GKKB) |
| Reflector v7 CEX/DEX feed (not ours) | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |
| Reflector v7 FX feed (not ours) | [`CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |
| drand beacon, Lathra (not ours) | [`CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7`](https://stellar.expert/explorer/testnet/contract/CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7) |
| OZ WebAuthn verifier (not ours) | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |
| Demo squad vault "Iron Lotus" (2-of-3) | [`CB4GWBDOCXPRJPFVBALBRFVDLVV7UEBXBJ2V6RDE2WAMVVHICPKQJSZE`](https://stellar.expert/explorer/testnet/contract/CB4GWBDOCXPRJPFVBALBRFVDLVV7UEBXBJ2V6RDE2WAMVVHICPKQJSZE) |

## The live demo, transaction by transaction

`pnpm demo` drives three real browser contexts (Ada, Bo, Cy). Each has its own virtual WebAuthn authenticator and passkey smart account, funded by Friendbot. They play a full Clash, a Rooms round (Ada bets with a session key, Bo with his passkey), a 3-fighter Royale, and a squad that deploys a 2-of-3 vault, funds it and opens a clash from it with two passkey signatures. Agon's keeper (`apps/server/src/keeper.ts`) then makes the permissionless settle/start/advance calls on time.

Demo run: Dec 17 2026, 15:22 to 15:40 UTC. Players in the second run: Ada `CB63TYEG…ER6U6`, Bo `CAMMWIPI…LE7`, Cy `CBWTIDNA…NSAC`. `pnpm proof` lists every Agon contract event's transaction, and `pnpm verify` checks each hash on Horizon: **43/43 successful**.

| # | What | Tx | Note |
|---|---|---|---|
| 1 | clash wasm upload | [`2aeda011c6cb…`](https://stellar.expert/explorer/testnet/tx/2aeda011c6cb32a418cd92b6d2e9c4958134a42749d0b814b79ebd9f2243d4c3) | |
| 2 | clash deploy | [`f2c87bf4721d…`](https://stellar.expert/explorer/testnet/tx/f2c87bf4721d36e2ed7a3aa67dabd2881c773b8bce7e54ad3b7236001817318d) | |
| 3 | rooms wasm upload | [`9826f8568ae1…`](https://stellar.expert/explorer/testnet/tx/9826f8568ae18f14a6da4110abbd55b898ec9851983ad6f49307ae1590a84229) | |
| 4 | rooms deploy | [`34c0565b90c2…`](https://stellar.expert/explorer/testnet/tx/34c0565b90c249b572d80a4861c597ad82f015593cf835e3eb0dc1c539da0889) | |
| 5 | royale wasm upload | [`af0d18e55e8d…`](https://stellar.expert/explorer/testnet/tx/af0d18e55e8d1516bd0eeea467685719b80e6c0a0d0b58e3bfbe59a421df2555) | |
| 6 | royale deploy | [`7583c5c3b69d…`](https://stellar.expert/explorer/testnet/tx/7583c5c3b69d33e7d59c6f0cc468da67768f89098504df3a3b475be2db86802c) | |
| 7 | Clash #1 opened, 1.00 XLM a corner | [`ad5fba1534af…`](https://stellar.expert/explorer/testnet/tx/ad5fba1534af40edc5badd2c718f59a810d42a7a254a1ce387b640f5953dc64e) |  |
| 8 | Clash #1 matched | [`7458579f1864…`](https://stellar.expert/explorer/testnet/tx/7458579f1864f4c2beb6348a235896432c28dda1ffc7dfa438b62b20ebfd308e) |  |
| 9 | Room #1 opened | [`d7e506c3d8e2…`](https://stellar.expert/explorer/testnet/tx/d7e506c3d8e295cdf5170950bb3c7bb1413611b274ad6cd7f3fbd257405567dc) |  |
| 10 | Clash #1 knockout | [`090d30faf1b0…`](https://stellar.expert/explorer/testnet/tx/090d30faf1b010ba23dbb3e4edec144f5ad750a3d4dc8293da3cc3228df0b451) | keeper; smoke test |
| 11 | Room wallet deposit | [`41c86ef1f5c1…`](https://stellar.expert/explorer/testnet/tx/41c86ef1f5c10cc15b0f2145cc547635c4a6a34b6be109041aa395d97bb427a1) |  |
| 12 | Room wallet deposit | [`7552d734c81c…`](https://stellar.expert/explorer/testnet/tx/7552d734c81c41381fa69a9558e20b30ad145b6da84fec6d53343ae21e184916) |  |
| 13 | Clash #2 opened, 2.00 XLM a corner | [`b42f4b7ec150…`](https://stellar.expert/explorer/testnet/tx/b42f4b7ec1500383ac09f45d2900d5ae59bbc0bade4f6ee12cf38d9cb7f82637) | nobody joined; expired |
| 14 | Clash #3 opened, 2.00 XLM a corner | [`dcaa92934217…`](https://stellar.expert/explorer/testnet/tx/dcaa92934217e79920c3bdba26af9f79d1635cebacf223b04b60ebc7038361be) |  |
| 15 | Clash #3 matched | [`9cf84beecc9f…`](https://stellar.expert/explorer/testnet/tx/9cf84beecc9f53297189492c4882c0be3492d5ec310bc7ffe027183bcfa1543d) |  |
| 16 | Room wallet deposit | [`f5ec0cfa848b…`](https://stellar.expert/explorer/testnet/tx/f5ec0cfa848b0459215e2b991566f434f8504f892d3945705c243bb93fa1a323) |  |
| 17 | Room wallet deposit | [`4d756d098895…`](https://stellar.expert/explorer/testnet/tx/4d756d098895db534389ac188787a4dab1276955ad712b269a90a1a11ebfc22e) |  |
| 18 | Room wallet deposit | [`03742dc0af49…`](https://stellar.expert/explorer/testnet/tx/03742dc0af49cf5925218d79c6628ee00b608280fd05bbcf87b49eee24b67df9) |  |
| 19 | Room wallet deposit | [`cee4e0b00dce…`](https://stellar.expert/explorer/testnet/tx/cee4e0b00dce707e6d85d6d243840ffc609e22235694e96404d0665ada939f1e) |  |
| 20 | Clash #3 knockout | [`04bb9fddcad2…`](https://stellar.expert/explorer/testnet/tx/04bb9fddcad2b1e0d98877570548e9c37179613abdc646ead6e3e7a0b475290e) |  |
| 21 | Room wallet deposit | [`a2cd6ce59445…`](https://stellar.expert/explorer/testnet/tx/a2cd6ce594458f84b76cdafeb61ab45539ece8825a946aefb71e55cc31622b54) |  |
| 22 | Room wallet deposit | [`bcfa67c42b2a…`](https://stellar.expert/explorer/testnet/tx/bcfa67c42b2abc4121bc0e2d6992c5c1b93fc420d3e902a4e5130e58afb0fb5b) |  |
| 23 | Room wallet deposit | [`8dcf1278deb7…`](https://stellar.expert/explorer/testnet/tx/8dcf1278deb7064b3c6a1320aee7c632f99f7abeea74d26a9d1797cb060eaefc) |  |
| 24 | Room #1: 1.00 XLM on Up | [`0b52b1f1244f…`](https://stellar.expert/explorer/testnet/tx/0b52b1f1244fc4787df816287e4bafe0a5656c8750c6648d1559218a3b4314d4) | probe: fresh OZ account (Ed25519 signer) bets through the relay |
| 25 | Clash #4 opened, 2.00 XLM a corner | [`a5ad332d872e…`](https://stellar.expert/explorer/testnet/tx/a5ad332d872e46951f87c49d36e7639ec795a9362f1b88d5a7847f54940e23e0) | Ada |
| 26 | Clash #4 matched | [`148d040937f7…`](https://stellar.expert/explorer/testnet/tx/148d040937f74b569c8698c38d4492001b94f3f82b90ba63c2babb4282f6f655) | Bo |
| 27 | Room wallet deposit | [`950867de4955…`](https://stellar.expert/explorer/testnet/tx/950867de49552118e5d0b825b56a3c5cffe20c67c0f590e3efc19b9734672267) |  |
| 28 | Room wallet deposit | [`586de2624507…`](https://stellar.expert/explorer/testnet/tx/586de2624507c0213ab6fd8f338b3d0dc8421dde955248f83483c8773b5113f3) |  |
| 29 | Room #1: 1.00 XLM on Up | [`3112ebdb25b8…`](https://stellar.expert/explorer/testnet/tx/3112ebdb25b8cde0c2ee6bed716f756510f182e2c07ef5b1976e821b16adb444) | Ada, **session key** (no passkey prompt) |
| 30 | Room #1: 1.00 XLM on Down | [`207145ea0304…`](https://stellar.expert/explorer/testnet/tx/207145ea030473b2c1aced8ced0103771006527ba32d9889443d083153fc750a) | Bo, passkey |
| 31 | Royale #1 opened, entry 1.00 XLM | [`7d3a72f574ff…`](https://stellar.expert/explorer/testnet/tx/7d3a72f574ff50617978d38ca2f885753539a14b8832790956d9303823accfeb) |  |
| 32 | Royale #2 opened, entry 1.00 XLM | [`315fdbf1e406…`](https://stellar.expert/explorer/testnet/tx/315fdbf1e406047add0a7aaf0a8d0ac842740f740415616187589866413ddcac) | Ada |
| 33 | Royale #2: fighter entered | [`93ff69621614…`](https://stellar.expert/explorer/testnet/tx/93ff69621614143155c3db5a6de94ad4de0ec00a6a21ca8c33a4903e7f5e8127) | Bo |
| 34 | Royale #2: fighter entered | [`05275e1bf614…`](https://stellar.expert/explorer/testnet/tx/05275e1bf614f98e65b00adbad778743291b55e404eb9fd75177c816f83383cb) | Cy |
| 35 | Royale #2 dealt by drand | [`9fa821ebef89…`](https://stellar.expert/explorer/testnet/tx/9fa821ebef897571a2302ba31ac1ecb2721d842e4d2c45e6e1b1a6c8577ca96b) | keeper; BLS-verified drand round 34906014 via Lathra's beacon |
| 36 | Royale #1 ended | [`d5a8902ea46e…`](https://stellar.expert/explorer/testnet/tx/d5a8902ea46e770c759eb556ee3c6c546a84c0064f3bcbe72849acd260cb72bd) | cancelled: only 1 fighter (an aborted run), stake refunded |
| 37 | Room #1 round settled, pool 1.00 XLM | [`a8d543eea066…`](https://stellar.expert/explorer/testnet/tx/a8d543eea06652f76916bdea9dcf235ad33be5e6760f473ce5d7149b87c7a673) |  |
| 38 | Clash #5 opened, 2.00 XLM a corner | [`de6b34b42cc0…`](https://stellar.expert/explorer/testnet/tx/de6b34b42cc0ff6dd31aa7a25eb24de468218ff8572d7050eb33caf619e0d260) | **squad vault**, signed by 2 of 3 passkeys (Ada + Bo) |
| 39 | Clash #4 knockout | [`a315ca8cba33…`](https://stellar.expert/explorer/testnet/tx/a315ca8cba33e5f6105c995662e7066945f28edcb801bbe0a179216bb0d1bece) | keeper; winner Bo, +0.296% vs -0.296% |
| 40 | Room #1 round settled, pool 2.00 XLM | [`c41bb075937e…`](https://stellar.expert/explorer/testnet/tx/c41bb075937e8a8777514a95bf4c0c6e9c790ee6d0b3f74aef1dbe791f591d2c) |  |
| 41 | Royale #2: knockout | [`7c27176c2b3b…`](https://stellar.expert/explorer/testnet/tx/7c27176c2b3b5d88b4a277ecb53b410d25ef1d2a9e659e6a86a489563b514c78) |  |
| 42 | Royale #2: knockout; Royale #2: last one standing; Royale #2 ended | [`8a4282af9f86…`](https://stellar.expert/explorer/testnet/tx/8a4282af9f8614447a95916ead2f827e98dbeb0648c5cbf1defb015127c05fa9) | keeper; Ada (XRP) last one standing |
| 43 | Squad Iron Lotus: 2-of-3 passkey vault CB4GWBDOCXPRJPFVBALBRFVDLVV7UEBXBJ2V6RDE2WAMVVHICPKQJSZE deployed (OZ smart account, three WebAuthn signers, threshold policy 2) | [`f27864765e4c…`](https://stellar.expert/explorer/testnet/tx/f27864765e4c56f22d278b8409b09ff3df63d3fd9691a051c5b6c90399190cb6) |  |

### Re-run, Dec 18 2026 (after the web motion commit)

`AGON_WEB=http://localhost:5202 pnpm demo`, 04:52 to 05:10 UTC, against a production build of the web app. Players: Ada `CCOVCR7C…6UMZ`, Bo `CB5CS3DU…4CVHO`, Cy `CA5EL35B…LLFM4`. Every step passed; each hash below is `successful` on Horizon. An earlier attempt the same morning (04:42) stopped at the demo script's own check after the vault was funded: the check looked for "5.00 XLM" with a space, and the Clashy-layout vault card renders "5.00" and "XLM" in separate spans. The check now accepts both; the transactions of that attempt (clash #6, royale #3, a second vault) are real and are in `deployments/proof.json` too.

| # | What | Tx |
|---|---|---|
| 1 | Ada: OZ passkey account created | [`b111e2a25eff…`](https://stellar.expert/explorer/testnet/tx/b111e2a25eff6c300d2709039941a8506541e5c022c4f5fd5245803f3c151d55) |
| 2 | Bo: OZ passkey account created | [`b3f767fdacc2…`](https://stellar.expert/explorer/testnet/tx/b3f767fdacc2875560625d9799e539118629a8ec16580c6a48639441e506e243) |
| 3 | Cy: OZ passkey account created | [`b86c91d074e9…`](https://stellar.expert/explorer/testnet/tx/b86c91d074e93ccd3b21169a1c25a9c999b480badf9cc19d99d631edf9cbf037) |
| 4 | Clash #7 opened by Ada, XLM up, 2 XLM a corner | [`f641db79de50…`](https://stellar.expert/explorer/testnet/tx/f641db79de50f8dfa3474aee0b77ea14369b5993e0f134441959a342b57c6d1a) |
| 5 | Clash #7 matched by Bo | [`32ce723de533…`](https://stellar.expert/explorer/testnet/tx/32ce723de533d503a7f9d2a5791ea7d2b0303d1c1481bf24ebc8b43ff68a87f6) |
| 6 | Ada: 5 XLM into her room wallet | [`83e8739e8438…`](https://stellar.expert/explorer/testnet/tx/83e8739e8438d8eb4c81bf85583d05aa450ba85dc748a6d9753d422df01f77e6) |
| 7 | Bo: 5 XLM into his room wallet | [`ec7ab9eb382a…`](https://stellar.expert/explorer/testnet/tx/ec7ab9eb382a52f820b324d65e41d1ade83ff1e3f6dab9fa19ecb3e297d9172b) |
| 8 | Ada: Rooms session key added (context rule, Rooms only) | [`90be62a17dc6…`](https://stellar.expert/explorer/testnet/tx/90be62a17dc6d8c643dadd108dd7b80b88bc56b304b37ce0064085c3a4015ea3) |
| 9 | Room #1: Ada 1 XLM Up with the session key (no passkey prompt) | [`f6da30485439…`](https://stellar.expert/explorer/testnet/tx/f6da30485439d09595dacc96e7174cf05c7c876d4ffd3da67126ffcd127a508c) |
| 10 | Room #1: Bo 1 XLM Down with his passkey | [`206c08f58b01…`](https://stellar.expert/explorer/testnet/tx/206c08f58b013a0b2e0ac59e1273b12ec226121b40f7ba200ba447c028b9876d) |
| 11 | Royale #4 opened by Ada, 1 XLM entry | [`97f655370292…`](https://stellar.expert/explorer/testnet/tx/97f655370292b5bbe18f1f0824464e32ef4c3f02f0d6e0cd933c18703d8a58bb) |
| 12 | Royale #4: Bo enters | [`6ae1ae9933ec…`](https://stellar.expert/explorer/testnet/tx/6ae1ae9933ec13a394d9581028b3b435f8b8dd5b86e709ec53cda15724ffa3f3) |
| 13 | Royale #4: Cy enters | [`7d70f489d62a…`](https://stellar.expert/explorer/testnet/tx/7d70f489d62aacf9781a5a9669c9ad860607c718f4440f9e680a201cd6f86491) |
| 14 | Squad Iron Lotus: 2-of-3 passkey vault `CBPQCD…HLN3C` deployed | [`726d0093113b…`](https://stellar.expert/explorer/testnet/tx/726d0093113b8186f9f7800c3948fe5b4b6b18cd74d47d92b877f6e817f45ee1) |
| 15 | Ada: 5 XLM into the squad vault | [`6d3d028367bc…`](https://stellar.expert/explorer/testnet/tx/6d3d028367bc58d4de00df6722b0bf7a20b03fe2662287d6079ec6580b4673c0) |
| 16 | Clash #8 opened from the vault (Ada's and Bo's passkeys, relay submits) | [`7e572cdfa683…`](https://stellar.expert/explorer/testnet/tx/7e572cdfa68353517f0f282800cd7c7a78066ad26c308776e193ed2ef52a7a84) |
| 17 | Royale #4 dealt by drand (keeper) | [`061ba3810fae…`](https://stellar.expert/explorer/testnet/tx/061ba3810fae67f3c3c506e347c77743ee74537b00defb176accc92b2c7fc1be) |
| 18 | Clash #7 settled: knockout (keeper) | [`41316ee06d86…`](https://stellar.expert/explorer/testnet/tx/41316ee06d86e265d61cdd7a5bf9570820d6e1eba45044939d0f32ac23f90489) |
| 19 | Room #1 05:00 round settled, pool 2.00 XLM (keeper) | [`73e4b2121aa8…`](https://stellar.expert/explorer/testnet/tx/73e4b2121aa8be278f81ad1bbd1edd7af0bedaecbb60023f43a62b1896ff11d3) |
| 20 | Royale #4: knockout (keeper) | [`e3a943dfa5b6…`](https://stellar.expert/explorer/testnet/tx/e3a943dfa5b6cb9fec64c03f3ace79098ff24339423778d968746e43a1e7c90a) |
| 21 | Royale #4: last one standing, ended (keeper) | [`549d251a3d3c…`](https://stellar.expert/explorer/testnet/tx/549d251a3d3c5e7dd848527fa1010f917135f4426a18c1e4b4a3bcc20b578277) |

After both Dec 18 runs, `pnpm proof` and `pnpm verify`: **73/73 successful** (6 deployment transactions, 65 contract-event transactions from the Dec 17 and Dec 18 runs, 2 squad vault deploys).

## Verify it yourself

```bash
pnpm install
pnpm verify          # looks up every hash above on Horizon testnet
pnpm test:testnet    # reads the live contracts, Reflector and drand
```

See [JUDGES.md](JUDGES.md) for a 5-minute tour and [TESTING.md](TESTING.md) for every test.

## Run it locally

Needs Node 22.12+, pnpm 10, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) (tested with 30.1) and, only for `pnpm build:contracts` / `pnpm test:contracts`, Rust with the `wasm32v1-none` target. `pnpm demo` drives the Google Chrome you have installed (Playwright `channel: "chrome"`).

```bash
pnpm install
pnpm build:contracts && pnpm test:contracts   # optional: the contracts are already deployed
stellar keys generate agon-relayer --network testnet --fund
stellar keys generate agon-keeper --network testnet --fund
pnpm server:env      # copies those two testnet identities into apps/server/.env (gitignored); prints no secrets
pnpm run server      # terminal 1: relay, keeper, squads inbox, chat, share cards, coach on :8787
pnpm dev             # terminal 2: web on http://localhost:5190
```

Keep the `run`: plain `pnpm server` is pnpm's own store-server command and starts nothing. Without the Agon server the app still reads the chain, but squads, the coach and share cards say the server isn't reachable, and passkey sign-in has no fee relay.

**Other ports.** If 8787 or 5190 is taken, move both sides together:

```bash
AGON_SERVER_PORT=8797 pnpm run server
AGON_WEB_PORT=5191 VITE_AGON_SERVER=http://localhost:8797 pnpm dev
AGON_WEB=http://localhost:5191 AGON_SERVER=http://localhost:8797 pnpm demo   # the live three-player demo
```

The coach is optional: export `ANTHROPIC_API_KEY` (or point `AGON_ANTHROPIC_ENV` at an env file holding it) before `pnpm run server`. Without it the coach panel says "Setup required" and the rest works.

## Layout

```
contracts/clash      1v1 escrow + Reflector settlement            16 tests
contracts/rooms      parimutuel rounds, room wallet, leaderboard  13 tests
contracts/royale     drand-dealt knockout via Lathra's beacon     11 tests
packages/sdk         @agon/sdk: typed reads/builders, oracle, drand, relay helpers, events
apps/server          fee relay (Agon contracts only), keeper, squads inbox, chat, cards, Haiku coach
apps/web             React + Vite app on a port of Clashy's UI kit, Agon's own palette, landing and anime art (passkeys via smart-account-kit)
e2e                  live three-player demo (Playwright + virtual authenticators)
docs                 ART.md (art direction, asset list), screens/
scripts              deploy, proof, Horizon verify, account probe
```

## What is reused, and from where (disclosure)

Only work from Dec 14 to 29 2026 should be scored. Agon was written in this window, in this repo. What came from elsewhere:

- **Clashy's UI** (Nick's earlier PvP trading game on Solana/Base, `projects/clashy`): Agon's web app is a port of Clashy's screens and component kit, rewired to Agon's Soroban contracts. Ported (layout, structure and CSS, rewritten for the DOM): the app shell (phone tab bar with the raised Play square, collapsible desktop sidebar with the Battle button, right rail of live clashes and squads), the design token structure (until Dec 19 also Clashy's colours: black, lavender `#AB9FF2`, pink rival `#F0468C`, gold; Agon's own palette replaced them on Dec 19), hero cards, strip rows, versus rows, the clash lobby ("Pick a game" choice rows, stake segments, the coin picker), the live duel (countdown, tug bar, scores) and result screens, the trade page layout for Rooms, the squad screens, the profile, the leaderboard podium and ladder, the "Pick your name" onboarding, and the chat bubbles. Until Dec 19 the landing page was a scoped copy of Clashy's landing too; it has since been replaced by Agon's own landing (stadium hero, live Reflector price band, the four steps of a clash, live contract reads, modes, proof and questions). Clashy's game mechanics (1v1 price clashes, a royale knockout, squads with a shared chest) inspired Agon's modes too. **Not reused:** Clashy's contracts, server, data or art. Agon's contracts, SDK, server and every number on screen are Agon's own, read from Stellar testnet.
- **Lathra's drand beacon contract** (`CDZBPW…3ZD7`, another Full Orbit entry by the same team) verifies drand quicknet BLS signatures on chain. Royale calls it; Agon does not redeploy it.
- **OpenZeppelin stellar-accounts** (smart account WASM, WebAuthn verifier, threshold policy) and **smart-account-kit 0.11.1** for passkey accounts, session-key context rules and the 2-of-3 vaults.
- **Reflector v7** price feeds; **drand quicknet** randomness.
- **Art:** new for Agon and unlike Clashy's clay renders: cel-shaded anime fighting-game art with Glaux the owl brawler as the mascot, generated with OpenAI's image model (via the Codex CLI); recoloured to Agon's black, cyan and gold palette on Dec 19. Art direction and asset list: [docs/ART.md](docs/ART.md); every prompt: [apps/web/public/art/PROMPTS.md](apps/web/public/art/PROMPTS.md). Coin marks are the real projects' marks ([credits](apps/web/public/coins/CREDITS.md)). Nothing is copied from reference sites.

## What's real vs BLOCKED

- **Real, on Stellar testnet:** the Clash, Rooms and Royale contracts (the WASM built from this repo hashes to what is deployed), every transaction in the tables above (`pnpm verify`), passkey smart accounts, the Rooms session key, the 2-of-3 squad vaults, Reflector settlement, drand dealing through Lathra's beacon, the keeper and the fee relay.
- **Off-chain, and labelled so in the app:** room chat, the squad registry and signing inbox, and display names live in the Agon server's JSON file (`apps/server/data/`, gitignored). A freshly cloned server starts empty, so the demo's squad page says "no such squad" there even though its vault is on chain (links above).
- **Needs a key:** the Haiku coach needs `ANTHROPIC_API_KEY` on the server; without it the panel says "Setup required". The relay needs the `agon-relayer` testnet identity (`pnpm server:env`).
- **BLOCKED:** nothing. The two items below are left out on purpose, not blocked.

## Not included

- **Zenex Pro leg:** left out. Zenex lists only mainnet deployments (XLM-USD market, USDC collateral, Chainlink Data Streams), and this entry is testnet-only, so we can't run it. Shipping a mock of it would be fake.
- **Squad vs squad:** a squad's vault opens a clash as one corner (demo: clash #5), but in the demo nobody took the other corner before the join window closed, so #5 shows as expired.

## Security

See [SECURITY.md](SECURITY.md). Short version: the relay pays fees only for calls to the Clash, Rooms and Royale contracts, native XLM transfers, OZ smart-account deploys, and a smart account's own admin calls. Session keys are context rules that can only call Rooms. Settlement reads prices on chain. Missing data refunds.

## License

MIT. Copyright (c) 2026 Nivesh Gajengi.
