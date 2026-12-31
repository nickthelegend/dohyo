# Three-player demo transactions

These tables cover Dec 17, 18 and 24. The [Horizon verifier](../scripts/verify-horizon.ts) checks the [proof entries](../README.md#proof). The Dec 18 account creations, session rule and vault deposit below are separate explorer links.

<details>
<summary>The three-player demo runs, transaction by transaction</summary>


`pnpm demo` drives three real browser contexts (Ada, Bo, Cy). Each has its own virtual WebAuthn authenticator and passkey smart account, funded by Friendbot. They play a full Clash, a Rooms round (Ada bets with a session key, Bo with his passkey), a 3-fighter Royale, and a squad that deploys a 2-of-3 vault, funds it and opens a clash from it with two passkey signatures. Dohyo's keeper (`apps/server/src/keeper.ts`) then makes the permissionless settle/start/advance calls on time.

Demo run: Dec 17 2026, 15:22 to 15:40 UTC. The [Iron Lotus seats](../deployments/squads-v1.json) were Ada `CB63TYEG…ER6U6`, Bo `CAMMWIPI…LE7` and Cy `CBWTIDNA…WSAC`. [Clash #4](../apps/server/test/social/testnet.json) used different demo accounts, `CAJUZ44M…EHKVY` and `CCVJB6J2…6M3FW`. The Dec 17 check reported **43/43 successful**. `pnpm proof` appends recent RPC events and selected extra transactions to the game records.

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

`DOHYO_WEB=http://localhost:5202 pnpm demo`, 04:52 to 05:10 UTC, against a production build of the web app. Players: Ada `CCOVCR7C…6UMZ`, Bo `CB5CS3DU…4CVHO`, Cy `CA5EL35B…LLFM4`. Every step passed; each hash below is `successful` on Horizon. An earlier attempt the same morning (04:42) stopped at the demo script's own check after the vault was funded: the check looked for "5.00 XLM" with a space, and the vault card renders "5.00" and "XLM" in separate spans. The check now accepts both; the transactions of that attempt (clash #6, royale #3, a second vault) are real and are in `deployments/proof.json` too.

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

### Again on Dec 24 2026, on the second set of contracts

`pnpm start`, then `pnpm demo`, 03:46 to 04:15 UTC, in a fresh clone with no `.env`. Players: Ada `CAA7EPJ6…DWQ2V`, Bo `CDTXLU74…4XS2H`, Cy `CCEE4753…ZCMXH`. Every step passed. The public server was running too, so its keeper made some of the calls at the bells, and its bots sat down in the room and against the squad's vault.

| # | What | Tx |
|---|---|---|
| 1 | Ada: OZ passkey account created | [`82f0adda5cc0…`](https://stellar.expert/explorer/testnet/tx/82f0adda5cc0990e6ffc9414e1099e88cf9fc199923206d8c294ccc2d9d4492e) |
| 2 | Bo: OZ passkey account created | [`7e9a0a6acd00…`](https://stellar.expert/explorer/testnet/tx/7e9a0a6acd00b7b7de9fccd46c31639506658882360c8b2f7c88f2cab583a2a6) |
| 3 | Cy: OZ passkey account created | [`e715af1ddea8…`](https://stellar.expert/explorer/testnet/tx/e715af1ddea86b46092b99533b65c0d4fd539b31c9b4ae5ac60377a44cfad445) |
| 4 | Fight #1017 opened by Ada, XLM up, 2 XLM a corner | [`b563699f9b84…`](https://stellar.expert/explorer/testnet/tx/b563699f9b848fb8cb67309a210339641d9011621c2725011fbee4bc37cd2c24) |
| 5 | Fight #1017 matched by Bo | [`56f4a94a3979…`](https://stellar.expert/explorer/testnet/tx/56f4a94a3979eb827ed21afb856f3de4dcdc12e641c176883adb228c878e8a31) |
| 6 | Ada: 5 XLM into her room wallet | [`f3aa856cd90c…`](https://stellar.expert/explorer/testnet/tx/f3aa856cd90c0db753e1550c298ea181154921b6a5fbcd152cd57a3328e79bbc) |
| 7 | Bo: 5 XLM into his room wallet | [`59cb2f264c39…`](https://stellar.expert/explorer/testnet/tx/59cb2f264c39fa7405909d6e569f024b3ca4878916882ba51672e88923ab64f0) |
| 8 | Ada: Rooms session key added (context rule, Rooms only) | [`e14c0459d406…`](https://stellar.expert/explorer/testnet/tx/e14c0459d40657044f3ec32e2131ebeedd33b9529f30b22358df93500a96a326) |
| 9 | Room #1: Ada 1 XLM Up with the session key (no passkey prompt) | [`9f62caa825d9…`](https://stellar.expert/explorer/testnet/tx/9f62caa825d993534b8d259b19a4086eb260c4320fbf3551c478f685feb5b2a1) |
| 10 | Room #1: Bo 1 XLM Down with his passkey | [`fd5a6a890de9…`](https://stellar.expert/explorer/testnet/tx/fd5a6a890de97d783ccb7a1a0d143e5f71a89ae0428fbfbeb91b718829e7de5a) |
| 11 | Royale #1002 opened by Ada, 1 XLM entry | [`6c8cf38deae1…`](https://stellar.expert/explorer/testnet/tx/6c8cf38deae1c570afdbebf8d755e336a273c0079f0e67e150492494e6246b87) |
| 12 | Royale #1002: Bo enters | [`cdf250e87bfc…`](https://stellar.expert/explorer/testnet/tx/cdf250e87bfc8343e38845657f9009a801e73e9a98073a0d263faa7479bb9a89) |
| 13 | Royale #1002: Cy enters | [`251cf32b30b2…`](https://stellar.expert/explorer/testnet/tx/251cf32b30b2a162c8e5ee637e4d87f3c4b3d23e80550d2ea5234b5ba49516fb) |
| 14 | Squad Iron Lotus (#96) started by Ada | [`d9b125d2713d…`](https://stellar.expert/explorer/testnet/tx/d9b125d2713d6eda58ecff4dba11f7e94572b4ac04caaffd4ab1028a1fe836ce) |
| 15 | Squad #96: Bo takes a seat with the invite link | [`b3951de1dd10…`](https://stellar.expert/explorer/testnet/tx/b3951de1dd10105cfbe2780fa3c6875ee4928b9faa29991b05bc8ccf84c3296c) |
| 16 | Squad #96: Cy takes the third seat, and the contract deploys the 2-of-3 vault | [`2165908b73d6…`](https://stellar.expert/explorer/testnet/tx/2165908b73d61d76b69e3aa0c21419033c3176e295a888a29ebc264f30f8f7b6) |
| 17 | Ada: 5 XLM into the squad vault | [`032ebd580b90…`](https://stellar.expert/explorer/testnet/tx/032ebd580b905c8cf080d66104e03c0a0784c129b4742b293df9cacd1a9ad68c) |
| 18 | Fight #1018 opened from the vault, 2 XLM a corner (Ada's and Bo's passkeys, relay submits) | [`e30602e50569…`](https://stellar.expert/explorer/testnet/tx/e30602e5056997900ee1398bdae3c3ed9467808e9c1c8fe5f691a1a81120d645) |
| 19 | Fight #1018 matched by our bot | [`51fc020bf701…`](https://stellar.expert/explorer/testnet/tx/51fc020bf701a763ca38289cb28ffa5af9003f8d8fd2cd9b3bf5dd8b7f34f632) |
| 20 | Fight #1017 settled: knockout, 4 XLM to Ada (keeper) | [`b1d3de49e550…`](https://stellar.expert/explorer/testnet/tx/b1d3de49e550b64a485f57eed354099e825555b490f160fff056fca3af95a63a) |
| 21 | Room #1 round settled, pool 3.00 XLM, 1 of it from our bot (keeper) | [`46380b5023fc…`](https://stellar.expert/explorer/testnet/tx/46380b5023fcf8e547dba03cdd6aa44f7248174c58592153f3b45f17ee255d90) |
| 22 | Fight #1017 on the season's board: Ada +25, Bo +3 (keeper) | [`60362a5507c2…`](https://stellar.expert/explorer/testnet/tx/60362a5507c239c7ec76ac4185e71ff7b2bc57ea93cf5c3f8ebb62437061162f) |
| 23 | Royale #1002 dealt by drand (keeper) | [`262a329494b4…`](https://stellar.expert/explorer/testnet/tx/262a329494b4ceb112a15504b1b950542581a6046a2f81125c95e66f477acb59) |
| 24 | Fight #1018 settled (keeper) | [`4edd94eacbc5…`](https://stellar.expert/explorer/testnet/tx/4edd94eacbc52c840366bf90c32ac5ff71f11e0ebf58d84a96e13395edc188fa) |
| 25 | Royale #1002: knockout (keeper) | [`5971822eebf9…`](https://stellar.expert/explorer/testnet/tx/5971822eebf959db022784f94528660c7321ce411af27a4e488c54d8ecdcbc59) |
| 26 | Royale #1002: last one standing, ended (keeper) | [`6055d357db85…`](https://stellar.expert/explorer/testnet/tx/6055d357db85f516747ab67b72b143da4cbd01d8aea0259c254f44af66f018e8) |

</details>

