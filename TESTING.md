# Testing

Counts are from real runs on Dec 22 and 23 2026. Nothing that touches a chain is mocked: contract tests run in the Soroban test host with the **real Reflector and Lathra beacon WASMs** (`contracts/fixtures/`), the real Clash and Royale contracts behind Season, the real OpenZeppelin account WASM behind Squads, and real drand quicknet rounds. The testnet suite and the browser runs hit Stellar testnet, Reflector, drand and Horizon live.

CI ([ci.yml](.github/workflows/ci.yml)) runs the contract tests, the unit tests, the typecheck and the web build on every push, then builds the Docker image and checks that it serves the app and the API.

| Suite | Command | Tests | What it covers |
|---|---|---|---|
| Clash contract | `pnpm test:contracts` | 18 | up beats down and the winner takes both, my coin vs your coin on relative move, gold vs bitcoin across two feeds, exact tie refunds, joins close at the start boundary, early or double settle refused, a stale oracle voids, corner and cancel rules, fighter auth, stats, long fights read only two boundaries, nobody opens or joins later than four minutes before the bell, a second contract counts on above the first one's numbers |
| Rooms contract | `pnpm test:contracts` | 13 | three-player pro-rata split, rounding dust paid out, flat and one-sided rounds refund, bets close four minutes before the lock, one side per round, stale oracle refunds, withdraw pays only the player, a bet moves no tokens (so a Rooms-scoped key can sign it), full rounds, seasons |
| Royale contract | `pnpm test:contracts` | 13 | 3-player deal by drand to the last one standing, start needs the committed round (verified through the real Lathra beacon WASM), the draw round is unpublished at creation, ties for last broken by drand, stale oracle voids, join and create rules, lone creator refunded, 16 players run 15 knockouts, nobody hosts or picks later than four minutes before the bell, a second contract counts on above the first one's numbers |
| Season contract | `pnpm test:contracts` | 21 | a fight scores once, unfinished and made-up fights refused, house bots never score, the three-fight cap between two players, stakes under 1 XLM don't count, a late settle can't move a fight into the next week, no early or double close, unclaimed shares roll over, a winner who can't be paid doesn't block the others, a player with points can't turn into a bot, one season scores fights from an old and a new set of contracts side by side, a week from before the change stays with the old Season, which still pays it (both with the WASM that is deployed today, `contracts/fixtures/*_v1.wasm`) |
| Squads contract | `pnpm test:contracts` | 12 | the third join deploys a vault that two members can move and one can't, no seat without the link, a copied or replaced invite is refused, one person can't hold two keys, only the founder removes others, every change needs its owner's signature, older vaults are taken over only if the chain agrees |
| SDK unit | `pnpm test` | 98 | prices on screen (thousands separators, steady decimals); the exact coins on offer; network fees: the spare of 5% or 0.1 XLM, whichever is more, the growth added on a second try, a normal transaction at the 429 XLM limit and a fee bump one stroop over it, how many top-ups a call needs, the message when even four are too few, no top-ups on another network, and one retry only when storage rent went up; a new visitor's whole path at 500, 1,500 and 4,000 XLM per KB ([below](#when-testnet-storage-gets-dear)); auth-credential variants and per-context rule ids against a **real testnet auth entry** (`packages/sdk/test/fixtures`), drand timing, price, score and XLM units, squad invite passes, event paging, waiting out a full RPC queue; which contract a fight, a round or a season is on, before, during and after a change of contracts and back; one call through a whole dear day at a fixed price; which coins and pairs would tie too often today, on a real day of Reflector's prices; the path of a fight, its six endings and the card of fifteen; a call to a server that is still reading testnet for the first time waits, says so once, and gives up after a minute |
| Server | `pnpm test` | 186 | relay policy: sponsors Dohyo's contracts, XLM transfers, OZ account deploys and account self-calls, refuses everything else; opening, joining, betting and picking are in time 241 and 240 seconds before the bell and refused at 239, a fight against a bot closes 20 seconds earlier so the bot can still answer, while settling, cancelling and withdrawing always go through; what one visitor may cost it in a day; which fights the house takes and which side; that it waits on a fight held for a friend, or opened through another server; a squad's vote under attack: a stranger, rubbish as a signature, a right key on another call, somebody else's signature, the same key twice, two people in the same moment, an hour that is over, and a bot that must not sign; a bot that goes along with one person for a tenth of the vault a day, to the stroop, over a restart and with two votes signed in the same moment; no route takes a squad, a vote or a search for a rival without a sign-in; a player's own limits and breaks, across a restart and in a second browser; names that look like somebody else's; the party game on recorded Coinbase trades, where nobody sees a line before all are locked; a page or a vote from before a change of contracts; chat, squads as servers, friends, cards and proofs ([more](docs/SOCIAL.md#tests)); which two squads are paired, and that a squad never meets the same call, another stake, itself or a person in both; a season record that was too dear is tried again; the reserve for a day without Friendbot, and what players are told when it is gone; viewer and cheer counts; file serving can't leave the build folder; no fight is started that would likely tie; how eleven real fights were won, from their real minutes, and nothing made up while Coinbase is down; a contract's list read four pages at a time is the same as page by page; a port that another app holds on any address of localhost isn't free |
| Web unit | `pnpm test` | 86 | a party table's news in whatever order it comes, and messages that arrive while a channel loads; the bout: both fighters inside the rope and in the picture on a phone and a desk, whoever lost by the contract's result is the one thrown, whoever is thrown stays whole in the picture on seven shapes of it, the winner never jumps into the words above them, a tap on Cheer moves nobody, a page opened late plays nothing again; the practice bout's hour of real prices, scored like the contract; the faces at the ends of the chart's lines never touch; a move that rounds to nothing has no sign; the practice games: the price at a moment, what a cell, a line, a zone, a candle and a mine count, odds that agree with ten thousand random walks; which coins Up or Down is offered on, and that a day without a measurement leaves the eleven coins; where every kind of notification leads; the pictures of both fighters of a bout: never the same belt, a chosen gold or white belt stays, and every file exists |
| SDK live testnet | `pnpm test:testnet` | 16 | queries Dohyo contract events in Soroban RPC's retention window, decodes the clash #4 settle call to the Clash contract on Horizon, Reflector XLM history, settled clash #4, fetches and BLS-verifies drand round 34906014, asks Clash, Royale and Rooms whether they accept every coin the app offers, and sends two calls from a throwaway account: a normal transaction offering 429.4967295 XLM and a fee bump offering one stroop more ([`b0a5a10a…`](https://stellar.expert/explorer/testnet/tx/b0a5a10ae2322e926ccedd6b82ed85521d94e3fc8857b852effe9a63a2777c3d)). An account with 0.01 XLM to spend pays for a real transfer by topping itself up first ([`329843d0…`](https://stellar.expert/explorer/testnet/tx/329843d0868305eeeacd6027157694d80ca3350b5752b9d9044adfeea04e63d4)). Two tests need storage to be dear and say so when it isn't: on Dec 22 at 20:32 UTC they skipped at 0.21 XLM per KB. What they showed on the dear day: A passkey alone leads to its account and to the transaction that made it, and an account short of XLM is told exactly that. A season-pot call sent eight ledgers after simulation is turned away with 5% spare ([`fa567fc8…`](https://stellar.expert/explorer/testnet/tx/fa567fc8ccfe7198bd5825fa0fba1f2a1b18b30cee490c8b04670f674943e7d7)) and lands with 0.1 XLM ([`4fb123c3…`](https://stellar.expert/explorer/testnet/tx/4fb123c3fdb75decac059dcb097baedfc1c0b06820a2be28f8a96943bcb9bc4a)); a transfer offered at half its price fails, is simulated again and lands ([`b022a0ed…`](https://stellar.expert/explorer/testnet/tx/b022a0ed4513bf48ab0b444496f1ab0bb69d915a3cc871fde9777955ab2e663e)) |
| Server live testnet | `AGON_FOUND_SQUAD=1 pnpm --filter @agon/server run test:testnet` | 17 | the sign-in contract on testnet and what it refuses; signing in with a passkey and talking, a card only for a fight that exists, the podium and a profile against the contracts, and a new squad whose vote is attacked and still pays, and whose bot stops at the day's limit ([`eb51a0c1…`](https://stellar.expert/explorer/testnet/tx/eb51a0c1e6780007ab0f8c732c50ef659bcdac1df1bfa6a903737e26a50eb3b6)); a limit of one fight a day, where the relay refuses the second, also from a second browser ([`2ffdd9ce…`](https://stellar.expert/explorer/testnet/tx/2ffdd9cef5ed33fa34f6ee8c60b7030f95051c4f1b173b202f98c52695b3bd6d)); clash #121 followed over the live stream from the open corner to the result by both fighters and somebody watching, who lost the connection on the way ([open](https://stellar.expert/explorer/testnet/tx/8aa272aaf4e3232b895d7e2e039179e7592029f18485516f3fd30e30ee3f2c9d), [join](https://stellar.expert/explorer/testnet/tx/4c709233719305cea51f3fdfa46fe72018e13ad9b0157d527caf0bbb08664a72), [settle](https://stellar.expert/explorer/testnet/tx/688486cfe35cb1caba80f6d4e8001c8dbed67a5230b22adc6607c95f7c3d0010)); the party game in real time on Coinbase's prices; which coins hardly move today; how the last fights on testnet were won, and that the counted ones are exactly those on the Season contract's board; a server's first read of testnet takes under 15 seconds |
| **Total** | | **480** | |

## What a bell's price is

`pnpm late-pick` (no key, about a minute) reads Reflector's published prices and Coinbase's public one-minute candles. Run on Dec 22, 19:10 UTC.

**Which reading of the exchange picks the same winner as Reflector?** Its last 198 rounds of five minutes:

| Coin | Price at the moment of the bell | Average of the five minutes before it |
|---|---|---|
| XLM | 136 (69%) | 179 (90%) |
| BTC | 137 (69%) | 185 (93%) |
| ETH | 144 (73%) | 184 (93%) |
| SOL | 127 (64%) | 187 (94%) |

**How often does it win to pick the side that is ahead, this long before the opening bell?** A week, about 1,890 rounds per coin:

| Coin | At the bell | 1 min | 2 min | 3 min | 4 min | 5 min |
|---|---|---|---|---|---|---|
| XLM | 69% | 61% | 57% | 54% | **49%** | 49% |
| BTC | 71% | 63% | 56% | 51% | **49%** | 50% |
| ETH | 70% | 64% | 57% | 52% | **48%** | 48% |
| SOL | 70% | 64% | 59% | 53% | **51%** | 48% |

**How long does Talos need to answer?** In the 22 clashes he took from other accounts on Dec 21 and 22, by ledger times: 5 seconds 3 times, 10 seconds 15 times, 15 seconds 4 times. So the app takes a bell at least 30 seconds before it closes: 20 for Talos, 10 to sign and land.

So `JOIN_LEAD` is four minutes, for players and house bots alike. The unit tests check that a house bot never answers later than that, not even a fight meant for it, and that the server's relay pays for nobody who comes later. The contracts deployed today don't enforce it yet.

## When testnet storage gets dear

Most of a call's fee is rent for the storage it writes, and on Dec 22 testnet's price for a new 1 KB entry for 30 days went from 10 XLM at 10:08 UTC to 121 at 15:17 and about 190 by the evening. At 18:40 testnet raised its storage target from 7 to 9 GB and the price fell to 0.20. It can come back when testnet holds more than 9 GB. This is what each step costs at higher prices, in XLM. How much each step stores is measured from a real transaction ([`steps.json`](packages/sdk/test/fixtures/steps.json)); only the price is made up. `pnpm test` works the table out.

| Step | at 500 per KB | at 1,500 | at 4,000 |
|---|---|---|---|
| House bot signs in | 141 | 422 | 1,125 |
| House bot fills its room wallet | 72 | 217 | 579 |
| Make an account | 110 | 330 | 879 |
| Get test XLM | 109 | 328 | 875 |
| Open a clash | 708 | 2,124 | 5,664 |
| Talos joins | 22 | 65 | 172 |
| Settle the clash | 164 | 493 | 1,315 |
| Score it for the season | 829 | 2,487 | 6,632 |
| Room: put XLM in | 72 | 217 | 579 |
| Room: first bet | 352 | 1,055 | 2,812 + a top-up |
| Room: settle | 161 | 482 | 1,284 |
| Start a squad | 923 | 2,770 | 7,387 |
| Squad: seat 2 | 172 | 516 | 1,376 |
| Squad: seat 3, vault opens | 600 | 1,800 | 4,801 |
| Fund the vault | 109 | 328 | 875 |
| Vault opens a clash | 1,015 | 3,045 + a top-up | 8,120 + a top-up |
| Host a royale | 805 | 2,414 | 6,437 + a top-up |
| Royale: score it, 3 players | 1,067 | 3,200 | 8,532 + a top-up |
| Add to the season pot | 104 | 311 | 828 |
| Close the season, pay three prizes | 524 | 1,572 | 4,192 + a top-up |

Every step passes at all three. The relay, the keeper and the house bots each start with Friendbot's 10,000 XLM and top themselves up when the next call needs it. The player pays none of this. At 4,000 the whole visit costs the relay 33,580 XLM, inside the 49,995 one visitor may cost it in a day. A brand-new player can open a clash up to about 27,000 XLM per KB. Past that the app says so, with the price, and shows clash #83 with its transactions.

What this doesn't cover: at 4,000, scoring a royale with eight or more players who have never scored before would cost more than one call can pay. It is still played and paid out, but not scored. Clashes, royales, squads and season scores keep their storage for 30 or 60 days. The deployed contracts set that, so a new visitor's storage can't be made shorter without new contracts.

One real top-up, Dec 22 15:33 UTC: an account that could spend 2 XLM paid 18.21 XLM for a room deposit. Friendbot filled a throwaway account ([`f46b50dc…`](https://stellar.expert/explorer/testnet/tx/f46b50dc39c396fe29f6611e9a925e95bb3ad0c80a1c8402e7f81490cef04c1f)), it merged into the payer ([`423ef553…`](https://stellar.expert/explorer/testnet/tx/423ef553673d0172b28849efd73f1eef11d88f4fb7d822d5b9917a29ed485874)), and the deposit went through ([`278a7c3b…`](https://stellar.expert/explorer/testnet/tx/278a7c3b82403a208cb18a83af0754546d6b72154cb83bbc5bb2bce9d976a6a2)).

## A server's first start

The chat waits until a new server has read every squad, room and fight from testnet once. Measured on Dec 22 2026 against
`soroban-testnet.stellar.org`:

| First read | Before | Now |
|---|---|---|
| Node 26.5, one set of contracts | 29 to 30 s | 3.1 to 3.8 s |
| Node 26.5, two sets | 73 s | 3.9 to 4.1 s |
| Node 22.22, one set | 13.5 s | 3.9 s |

There were two causes. We asked for each squad on its own. And Node 26's `fetch` sends everything for one host over a single HTTP/2
connection and waits for each answer before the next request.

| Six requests at once | Until the last answer |
|---|---|
| Node 22.22 and 24.23 | 0.76 s |
| Node 26.5 | 4.4 s |
| Node 26.5 with [`apps/server/src/http.ts`](apps/server/src/http.ts) | 0.76 s |

So `import "./http.ts"` has to stay the first line of the server's `main.ts`, although nothing there seems to use it.

A new server also has to get its own accounts from Friendbot before it can pay for anybody. Whoever makes an account in those seconds
waits for that. It used to be an error, which the first try of a fresh clone found.

## End-to-end on testnet

Runs before Dec 23 say "clash" where the app now says "fight", and call the house bot Iwao by its first name, Talos.

| Check | Command | Result |
|---|---|---|
| A squad plays Closest from its channel | `npx tsx e2e/closest.ts <out-dir> --keep=<file>` | Dec 23 00:18 to 00:22 UTC: three browsers, one at 1440 and two at 390 px. Kai opens the game from the + menu, the others join from its card. Five rounds on BTC, ETH, LINK, SOL and XLM; before the lock everybody sees only their own line, and the page says XLM nowhere but in the coin's name. It ended 12, 11 and 7 points, and the card in the channel says "Final". A first run at 00:05 UTC stopped in round one: an answer that crossed with the stream hid somebody else's line. That is fixed, with a unit test |
| The live chart next to every Up and Down, for members | `npx tsx e2e/charts.ts <out-dir> --members --size=phone\|desk --keep=<file>` | Dec 23 00:36 to 00:38 UTC: an open fight, taking a corner, a challenge in the chat, the vault's fight, calling a squad out and a seat in a royale, at both sizes: 12 looks, each with the live chart of the chosen coin in view, 236 px high or more. Fights #148 and #149 and royale #9 were opened for it |
| The first look around | `npx tsx e2e/tour.ts <out-dir>` | Dec 23 00:42 to 00:43 UTC: 15 steps at 390 and at 1440 px. Each lights something real on the screen, the card never covers it, and the tour doesn't come back by itself |
| A call, from the fight to the other corner | `npx tsx e2e/calls.ts <out-dir> --keep=<file>` | Dec 23 00:49 to 00:52 UTC, two browsers: Kai opens fight #152 and calls it, Noa opens "Same call", likes, answers and takes the other corner from the call, and the call says so. Then a sticker by search, made a favourite, and one emoji shown big |
| One person, alone, in the browser (1440 px) | `pnpm start`, then `AGON_WEB=http://localhost:<port> pnpm test:browser` | Dec 22 09:24 to 09:36 UTC, on the recomposed screens: a name and one passkey prompt made the account and opened clash #70 in 28 seconds and Talos joined 12 seconds later; a room bet, squad #10 with two house bots, its vault, a clash signed twice and 5 XLM into the season pot were done by 2 min 25 s; Talos won and the contract paid 4 XLM in [`d9d73f97…`](https://stellar.expert/explorer/testnet/tx/d9d73f97212580e519c6e5ca360b094e4cdc3fefd23f3f9a8d2a8c727333eb66); the rematch opened as clash #73. No page errors. All 20 transactions of the run are successful on Horizon |
| A new player whose first act is a squad, while testnet storage was dear | by hand, with the same virtual passkey | Dec 22 10:17 to 10:18 UTC, when opening a clash cost 14 XLM in network fees instead of the usual 0.4: squad #11 stores the name the player gave ([`08573284…`](https://stellar.expert/explorer/testnet/tx/085732845449d546703a528666616de9c43d9ed82457b12b607f6def75f91c8f)), two house bots took seats and the vault deployed, and clash #81 opened ([`3be8768c…`](https://stellar.expert/explorer/testnet/tx/3be8768c53dbc24359f1d24ebf3435098dee513482652cea18b29088e175640c)) with the fee on screen before signing. Until that morning's fix the relay refused any call over 5 XLM |
| A brand-new player while storage rent climbed | a one-off script with the same virtual passkey | Dec 22 11:06 UTC, with a new 1 KB entry at 31 XLM: from pressing Fight to an open clash #82 in 29 seconds. Account [`7c68c458…`](https://stellar.expert/explorer/testnet/tx/7c68c45811eac29d7618aa7d41b12d6cbcce8821f79c724f7b59993c5e89b54f), test XLM [`bddb9b52…`](https://stellar.expert/explorer/testnet/tx/bddb9b52e02a26cc07ed3f248a196c79830dde3eb940f04f5555607a4d909666), clash [`db447bcf…`](https://stellar.expert/explorer/testnet/tx/db447bcf0eff6393ca273508762398cc754fc344428dc45c3af5cbb6d043d14f), Talos in [`381a4fad…`](https://stellar.expert/explorer/testnet/tx/381a4fadc9256edf4ed7468e2e6db7565d03d8b89f291696e4e0aa3eac0c062d), won and paid 4 XLM by the contract at 11:15:30 in [`243447b4…`](https://stellar.expert/explorer/testnet/tx/243447b43fd0dfd9ac539585e3c9240e6654b84788ee586078e12e10507c9d00). At 10:47 it had failed: the passkey kit keeps back a fixed 5 XLM for that transfer, and it had come to cost more. Again at 12:35 UTC, after the fee-bump change, with 1 KB at about 64 XLM: clash #83 opened in [`c7e95ac6…`](https://stellar.expert/explorer/testnet/tx/c7e95ac6675936db86e3806af2a5e0d1ac0b7a4d52474bdc7acb5305e6e70d7d), settled in [`7d5a1065…`](https://stellar.expert/explorer/testnet/tx/7d5a1065f4ac30eea27b96788c888f8b28eeadd67a098d94ee8535eb7f20e695) and scored for the season in [`3a88b693…`](https://stellar.expert/explorer/testnet/tx/3a88b6930550e5153fdbdc8998fdd53bb6290cd83322a6618cdf14030c0ceab6) |
| A fresh clone, and the first minute in it | `git clone`, `pnpm start`, then headless Chrome at once | Dec 22 23:17 to 23:25 UTC, Node 26.5, with the packages already in this computer's pnpm store: the address answers after 33 seconds. On a server that has never run, a room's chat is there after 4.4 seconds and says "Reading testnet. This happens once." meanwhile; landing, Play, Ranks and Squads take two seconds at most. 16 seconds after Chrome opens, a new player has a passkey account with its test XLM |
| The chat key, in real Chrome | `npx tsx e2e/chat-key.ts <out-dir>` | Dec 22 23:25 UTC, on that fresh clone: one passkey approval opens the chat; the browser keeps one Ed25519 key for this account that can only sign and that the page can't export as pkcs8, jwk or raw; the message is signed by the account, and all five steps of `verifyProof` hold for somebody without a session; after a reload the chat is open without another approval; signing out removes the key |
| Testnet refuses every write | a fresh clone (dependencies already installed), with friendbot and `sendTransaction` made to fail | Dec 22 11:22 UTC: `pnpm start` comes up, `/health` says why it can't fund itself, landing, Home, Rooms, Squads, Royale, a clash and the leaderboard open with real chain data and no page errors, and signing up says that nobody can sign yet |
| The same run before the screens changed | the same | Dec 22 01:13 to 01:21 UTC: clash #43 opened in 29 seconds, squad #9, the verdict (won, 4 XLM paid by the contract) at 7 min 20 s, rematch as clash #45. No page errors. An earlier run on Dec 21 stopped before its verdict because the script waited only 8 minutes |
| One person, alone, on a phone screen (390 px) | the same with `--width=390` | Dec 22 00:15 to 00:26 UTC: the same steps with clash #26 and squad #7 in 2 min 15 s, then the verdict (won, 4 XLM paid by the contract) and a rematch opened as clash #31. No page errors |
| One person, alone, from the command line | `pnpm solo` | Dec 21 23:26 UTC: clash #10, a room round, two-seat royale #5, squad #4 with its vault and a vault clash, and 25 XLM into the season pot. Talos won both the clash and the royale; the clash still scored 3 season points |
| Three-player live demo, from a fresh clone with no `.env` | `pnpm start`, then `pnpm demo` | Dec 22 00:27 to 00:50 UTC: clash #32 settled, a session-key bet and a passkey bet settled in Room #1, royale #7 with 3 fighters to the last one standing, squad #8 filled by invite link, funded, and clash #33 opened with 2 passkey signatures. The attempt before it stopped at royale #6, because the house bots of a second Dohyo server had taken the last seat; a house now leaves fights opened through another server alone until just before the bell |
| Squad against squad | `pnpm squads`, with the server running | Dec 22 15:44 to 15:55 UTC: squads #12 and #13, each a plain key and two house bots with 5 XLM in the vault, wait for a rival at 2 XLM. The server paired them in two seconds, the first vault opened clash #84 for the second one only ([`69c751d4…`](https://stellar.expert/explorer/testnet/tx/69c751d4dac89ae094f4bed87fac098554a3a120ce327c877af216edcc772a0d)), the second joined 11 seconds later ([`361deef9…`](https://stellar.expert/explorer/testnet/tx/361deef9889676e5297d7e2cbbcb68391b136ab9ba8508c3042cb6c4fbe4d2b3)), and at the verdict the vaults held 7 and 3 XLM |
| A passkey made before the new name, then a squad against a squad, in the browser | a one-off script with the same virtual passkey | Dec 22 16:04 to 16:07 UTC: an account made while the app was still called Agon ([`068d8ce5…`](https://stellar.expert/explorer/testnet/tx/068d8ce51946527706e66eab1d559984ed3729fcb5ce592e220be79b236b8c50)) stays signed in after the change, and opens from the passkey alone after everything the browser had saved was wiped, before and after that passkey became a key to a squad's vault. Its squad #20 waited, stopped, took on waiting squad #19, and joined clash #85 with one passkey prompt ([`2fc4fe2a…`](https://stellar.expert/explorer/testnet/tx/2fc4fe2aa828f4d395e4d7afb07691c8a83058d26c104f2cab0146995511fa17) opened, [`c960b5e9…`](https://stellar.expert/explorer/testnet/tx/c960b5e9d0e1d58d2fc7c88d531e217c09e67397572d0763baaf69a1937ecd66) joined). At the bell its squad won 4 XLM ([`0f14340e…`](https://stellar.expert/explorer/testnet/tx/0f14340e98e45c0a315747dfbb3784e46fe1efebf3648a92c17c91ce62ebce1b)). No page errors |
| A season that closes and pays | `npx tsx scripts/prove-season.ts` | A 30-minute season on a copy of the contract: 100 XLM pot, three fights recorded, closing early refused, then closed and paid 50/30/20 in [`b71512f7…`](https://stellar.expert/explorer/testnet/tx/b71512f77dec1b7fc327cec1e7549b2c38593cc3089e7af6be53fe37e8a81f14). The live contract's first week can be closed from Dec 24 02:00 UTC. A running server does it; `pnpm close:season` does it without one, from a throwaway account |
| Three-player live demo | `pnpm demo` (server + web running) | Dec 17 15:22–15:40 UTC: Clash #4 knockout, Rooms round with a session-key bet and a passkey bet, Royale #2 with 3 fighters to the last one standing, squad 2-of-3 vault deploy, fund and a clash opened with 2 passkey signatures |
| Smart-account probe | `npx tsx scripts/probe-account.ts` | fresh OZ account deploys, deposits and bets through the relay |
| Three-player live demo, re-run | `AGON_WEB=http://localhost:5202 pnpm demo` | Dec 18 04:52–05:10 UTC after the web motion commit: Clash #7 knockout, a session-key bet and a passkey bet settled in Room #1, Royale #4 with 3 fighters to the last one standing, squad vault deploy, fund and Clash #8 opened with 2 passkey signatures. The 04:42 attempt stopped at the script's own "5.00 XLM" text check (the vault card renders "5.00XLM"); the check was fixed |
| Every recorded tx on Horizon | `pnpm verify` | **621/621** successful, Dec 22 19:05 UTC |
| Reproducible WASM | `pnpm build:contracts` in a clean clone | The SHA-256 of all five contracts matches the WASM deployed at their IDs (Clash, Rooms and Royale checked Dec 19, Season and Squads Dec 21) |
| Haiku coach | `POST /coach` | `claude-haiku-5-5` answered about clash #4 after one visible `get_clash` tool call; Dec 19 it names the winning corner and its player from the stored start and end prices |

## The change of contracts, rehearsed

The contracts with the four-minute rule are to replace the ones from before, with fights still open. On Dec 22 2026 `pnpm rehearse` ([`e2e/rehearsal.ts`](e2e/rehearsal.ts)) did the whole change on testnet with two sets of contracts of its own ([`rehearsal.json`](deployments/rehearsal.json)), the real relay, keeper and squad server, and script accounts. The app's own contracts weren't part of it. [`rehearsal-proof.json`](deployments/rehearsal-proof.json) has every step.

| What | Expected | What happened |
|---|---|---|
| A fight open before the change | it ends on the old contract and pays | #9: opened [`d2d42070…`](https://stellar.expert/explorer/testnet/tx/d2d42070e4a1ade25adf8d81f32b3aa928d863bfcd166ce6e633e79373e36340), joined [`4debb253…`](https://stellar.expert/explorer/testnet/tx/4debb25315a8765efb098688fbcba1161ac5e0900f9884f657e0357b96c203b6), settled after the change [`ec8e7e4c…`](https://stellar.expert/explorer/testnet/tx/ec8e7e4c11cfa4b07d7936de36fd2bbafc7e453eebec08e2cf0e4c8f247ea948) |
| A room round open before | the same | bets [`8de7b5c7…`](https://stellar.expert/explorer/testnet/tx/8de7b5c73cbae12f64d31c760b300d12a2df2830ccc8bac6160581d25d4f19b4) and [`db86088f…`](https://stellar.expert/explorer/testnet/tx/db86088fcd33dca5a1a8f9832269081736cf35440198049474d9d115e1819ee0), settled [`2cd487a5…`](https://stellar.expert/explorer/testnet/tx/2cd487a57a126b26117d9cd674affc4cdb95d296ec3f3e7d3a51affb23fcb15a) |
| XLM in the old room wallets | everybody can take all of it back | Ada's 12 XLM [`b4f1eef9…`](https://stellar.expert/explorer/testnet/tx/b4f1eef924dfbfbeb4cfa8ed4e9af950af6356e127483c97c1721a960640ad38), Bo's 8 XLM [`7ee93ea6…`](https://stellar.expert/explorer/testnet/tx/7ee93ea6f2f36fd3dfdadad94e6f2fd7482f31dfcb208d48e23d07a0f6dfa78c) |
| A royale open before | it is dealt and ends on the old contract | #3: hosted [`425f8f40…`](https://stellar.expert/explorer/testnet/tx/425f8f40e97c692e2d2568d30691f6752a385cecdcff26ad31e588b5aada4ffa), joined [`51ff0847…`](https://stellar.expert/explorer/testnet/tx/51ff0847479136928f2c0a381a319afb81fb8cac035a410969489a29b23abd35), started [`2eb88179…`](https://stellar.expert/explorer/testnet/tx/2eb88179f324f6c3c100bc866f367ab4b8caa4e89d514c98d4a10fb665a4cce2), ended [`7053d41b…`](https://stellar.expert/explorer/testnet/tx/7053d41b755e6662537b8d1dc7a489cc16202d057c019c9c3cad6c7ac1789ae8) |
| A squad's payment, voted before and signed after | the vault pays | [`88bbccdc…`](https://stellar.expert/explorer/testnet/tx/88bbccdc16d1affd4aefbef462bc876d5fc3f09dc39aebd582e2d88a0e0a9204) |
| A squad's vote to join an old fight, signed after | the vault joins on the old contract | #10: [`af8d01aa…`](https://stellar.expert/explorer/testnet/tx/af8d01aa35e55ab80d937ad8cd2e959832dbdb68f481b5cda78daf70204ddac4), settled [`df0cf707…`](https://stellar.expert/explorer/testnet/tx/df0cf7076875839a056ce9036db6750153c651c4ead5a4e624ec789ef524d322) |
| A squad's vote to open a fight, from before | it ends, and says why | no transaction: “Dohyo moved to new contracts after this vote was made. Propose it again.” |
| An invitation to an old fight, taken after | it is joined on the old contract | #11: [`c81c189b…`](https://stellar.expert/explorer/testnet/tx/c81c189b0db8331e5af1494cd48c4773457de5d37f69d1861d50907e2bd48fc7), settled [`c7da20e8…`](https://stellar.expert/explorer/testnet/tx/c7da20e8c488022c666d060722df8b4599835dfbd896a688045f0b23679cb123) |
| A page loaded before the change | it can't open a fight or fill the old room wallet, and is told to reload | no transaction: the relay refuses |
| Changing while a bet is open | refused, nothing changed | no transaction: the script stops and names the bell |
| A new fight after it | it is on the new contract, with a number above every old one | #1000: opened [`4b1b3119…`](https://stellar.expert/explorer/testnet/tx/4b1b311938b45a61b31d2c5688d24a4b9314ab79f09d5be4c203dc687c9511b2), joined [`42541eb9…`](https://stellar.expert/explorer/testnet/tx/42541eb9ae00bcd4094a1caf22438d95f2c4f864603ae913bf4a34783e77f2e4), settled [`63e10c69…`](https://stellar.expert/explorer/testnet/tx/63e10c69770e56d1f9ef3974832dd880ff33c64b24ce4fc1f5b83d8fb00695cb) |
| A fight opened 3 minutes 48 seconds before its bell, past our relay | the new contract refuses it with `BellTooClose` | [`7deacd61…`](https://stellar.expert/explorer/testnet/tx/7deacd61dc7edc64ffeae2135d888d08cc8c85a7dfbba8a57d48fa792691bc83), a failed transaction |
| One season out of both sets | the new Season scores fights and royales of either | [`7908da50…`](https://stellar.expert/explorer/testnet/tx/7908da50dc3e5c03ca47d322640c891cd03aa1b07678716eda4f474531d3b07f), [`11f68e6d…`](https://stellar.expert/explorer/testnet/tx/11f68e6dc1273ebcf619651a50a4827b9f33c013aa94206a1f6a7824bf10fcd4), [`9fa79ab9…`](https://stellar.expert/explorer/testnet/tx/9fa79ab9240038165d21607ab29061dfbf7bd3be2ff89c82978171e3864b7183). Bo has 59 points, Ada 41, the squad 25. (The proof calls every account without a name “the squad”: the other four are from earlier runs) |
| Going back with one command | new fights are on the old contracts again, counting on | #13: [`19c0de9f…`](https://stellar.expert/explorer/testnet/tx/19c0de9f2bb84e83ac0235b64618f331ae88b07a89a7f37a684972586ea53214), nobody joined, so the keeper gave the stake back at its bell [`989525db…`](https://stellar.expert/explorer/testnet/tx/989525dbe710394f27423f8bd5e551bb7b3458c7d65d9ef792505f63016ea7cc) |
| What was open on the new contracts then | it ends there and pays, and the room wallet can be emptied | #1002: joined [`8b000b40…`](https://stellar.expert/explorer/testnet/tx/8b000b40dc826043919bd20eb04e6d644f46c542be36c8965b44ad36c925101c), settled [`4724db69…`](https://stellar.expert/explorer/testnet/tx/4724db69d65748cb9b9b67784ec43146be85cf7703ef4af2a8d2272fd33ff25a); the wallet [`e1afeb63…`](https://stellar.expert/explorer/testnet/tx/e1afeb6313eac6d4d1d74ae2b6d5fb2f85d05b48134baba62d4e918fff885f2e) |

At 20:51 UTC the computer ran short of memory and its watchdog stopped the server. The script started it again with the same files and went on, so this run also shows that votes and open fights outlive a server that dies.

`pnpm rehearse:check` read all 123 transactions of the run back from testnet, and none of them could touch one of the game's own contracts. The squads registry is the same one, so squads #48 to #51 are this script's; the app leaves them out of its lists.

The proof ends with “Stopped: NotOpen”. By then everything above had been checked, and the script tried to call off fight #13 itself, seconds after the keeper had done it. It now waits for the keeper.

Not rehearsed: the end of a week, which can't be hurried on testnet. [`contracts/season/src/test/moved.rs`](contracts/season/src/test/moved.rs) moves the clock instead: a week with fights of both sets is closed and paid once. After going back, a fight that ends on the new contracts still pays, but the old Season doesn't score it.

## The bout

The fights in the ring are checked in real Chrome, on real prices and real testnet fights, at 390x844 and 1440x900. Each run fails by itself when something on its list is wrong, and leaves pictures to look at. Run on Dec 23 2026.

| Run | What it does | What it checks | Result |
|---|---|---|---|
| [`e2e/bout.ts`](e2e/bout.ts) | plays a practice fight to the end | no sideways or downward scroll; the prices have at least 30% of a desk's height; no word on a face; the two faces at the lines' ends never cover each other, looked at in every frame; hands stay together; no dead button after the bell; every picture loaded once and under 700 KB in all | good: 446 to 499 KB, 32% of the desk's height |
| `e2e/bout.ts --still` | the same for somebody whose computer asks for less movement | nothing shakes, flies or sprays; the words over the ring stand still and can be read for as long as the moving ones | good at both sizes: 1.2 seconds a word, 2.2 for how it was won |
| [`e2e/fight.ts`](e2e/fight.ts) | opens a fight that is on, halfway, and stays to its result | they stand at the score at once, without an entrance and without a shout; another tab for four seconds and back is no jump; nobody is thrown before Reflector's prices are out; the lines have at least 270 of a desk's 900 pixels | good on #135 up to the throw, and on #142 for its last minute but one |
| `e2e/fight.ts --bell --whole` | opens a fight half a minute before its first bell and stays to the result | stamp, salt and the clash at the bell; “Bell!”, and both hold still until Reflector's price is out; then the throw, the right winner and nobody cut off | good on #147 up to the result, 29 seconds after the last bell. How it was won wasn't named: that waits for the fight to be settled, and no keeper ran |
| `e2e/fight.ts --id=129,121,107,109 --way` | opens finished fights, among them a draw and a squad war | the right one won, nothing plays again, no name runs into another, and the game server's name for how it was won is there | good: #109 “Pushed out”, #129 “Flattened” |
| [`e2e/entrance.ts`](e2e/entrance.ts) | two people with passkey accounts: one opens a fight on a phone, the other takes the corner on a desk | the corner is empty until then, and the rival leaps in on both screens | good on #145 |
| [`e2e/poses.ts`](e2e/poses.ts) | puts two fighters through every moment | their hands meet; the rest is for a person to look at | hands meet, and the pictures of four pairs were looked at |

These runs use script accounts, which the app marks as ours.

## UI QA

`npx tsx e2e/shots.ts <dir> [--signed-in]` opens every route at 1440 and 390 px, saves a screenshot and measures the page. It prints horizontal overflow, console and page errors, text under 4.5:1 contrast (3:1 when large), text under 13 px and touch targets under 44 px.

Dec 22, 16 pages at two widths, signed out and signed in (64 screens), against the live contracts: no horizontal overflow, nothing past the right edge, no console or page errors, no text under 13 px, no low-contrast text and no touch target under 44 px.

Tabbing through the landing page, Home, Play and its four lobbies, a clash, a room, Leaderboard and Profile shows a focus ring on every button and link, and a cyan border on every field. A sheet keeps the focus inside, Escape closes it and focus goes back to the button that opened it. With `prefers-reduced-motion` set, nothing animates on the landing page, Home, a clash, a royale or Leaderboard.

[`e2e/charts.ts`](e2e/charts.ts) opens every screen with an Up and Down, on a phone and on a computer. It fails if that coin's live chart isn't in view without scrolling, has no data or shows an old price, and if a coin list offers what the last day's measurement says would mostly tie. Dec 23: 20 looks as a visitor and 12 behind an account, and all of them keep the rule.

Home was watched across a bell while the coin was changed every few seconds (3,256 readings): the largest move shown was 0.146%. Before that fix a corner could flash a false move for a moment after a bell, because the last fight's price was read against the new coin.
