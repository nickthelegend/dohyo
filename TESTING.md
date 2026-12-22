# Testing

Counts are from real runs on Dec 22 2026. Nothing that touches a chain is mocked: contract tests run in the Soroban test host with the **real Reflector and Lathra beacon WASMs** (`contracts/fixtures/`), the real Clash and Royale contracts behind Season, the real OpenZeppelin account WASM behind Squads, and real drand quicknet rounds. The testnet suite and the browser runs hit Stellar testnet, Reflector, drand and Horizon live.

CI ([ci.yml](.github/workflows/ci.yml)) runs the contract tests, the unit tests, the typecheck and the web build on every push, then builds the Docker image and checks that it serves the app and the API.

| Suite | Command | Tests | What it covers |
|---|---|---|---|
| Clash contract | `pnpm test:contracts` | 16 | up beats down and the winner takes both, my coin vs your coin on relative move, gold vs bitcoin across two feeds, exact tie refunds, joins close at the start boundary, early or double settle refused, a stale oracle voids, corner and cancel rules, fighter auth, stats, long fights read only two boundaries |
| Rooms contract | `pnpm test:contracts` | 13 | three-player pro-rata split, rounding dust paid out, flat and one-sided rounds refund, bets close at lock, one side per round, stale oracle refunds, withdraw pays only the player, a bet moves no tokens (so a Rooms-scoped key can sign it), full rounds, seasons |
| Royale contract | `pnpm test:contracts` | 11 | 3-player deal by drand to the last one standing, start needs the committed round (verified through the real Lathra beacon WASM), the draw round is unpublished at creation, ties for last broken by drand, stale oracle voids, join and create rules, lone creator refunded, 16 players run 15 knockouts |
| Season contract | `pnpm test:contracts` | 19 | a fight scores once, unfinished and made-up fights refused, house bots never score, the three-fight cap between two players, stakes under 1 XLM don't count, a late settle can't move a fight into the next week, no early or double close, unclaimed shares roll over, a winner who can't be paid doesn't block the others, a player with points can't turn into a bot |
| Squads contract | `pnpm test:contracts` | 12 | the third join deploys a vault that two members can move and one can't, no seat without the link, a copied or replaced invite is refused, one person can't hold two keys, only the founder removes others, every change needs its owner's signature, older vaults are taken over only if the chain agrees |
| SDK unit | `pnpm test` | 15 | auth-credential variants and per-context rule ids against a **real testnet auth entry** (`packages/sdk/test/fixtures`), drand timing, price, score and XLM units, squad invite passes, event paging, waiting out a full RPC queue |
| Server | `pnpm test` | 25 | relay policy: sponsors Agon's contracts, XLM transfers, OZ account deploys and account self-calls, refuses everything else; which fights the house takes and which side; that it waits on a fight held for a friend, or opened through another server; the squad vote inbox refuses dropped, repeated or replaced signatures; viewer and cheer counts; file serving can't leave the build folder |
| SDK live testnet | `pnpm test:testnet` | 5 | queries Agon contract events in Soroban RPC's retention window, decodes the clash #4 settle call to the Clash contract on Horizon, Reflector XLM history, settled clash #4, fetches and BLS-verifies drand round 34906014 |
| **Total** | | **116** | |

## End-to-end on testnet

| Check | Command | Result |
|---|---|---|
| One person, alone, in the browser (1440 px) | `pnpm start`, then `AGON_WEB=http://localhost:<port> pnpm test:browser` | Dec 22 09:24 to 09:36 UTC, on the recomposed screens: a name and one passkey prompt made the account and opened clash #70 in 28 seconds and Talos joined 12 seconds later; a room bet, squad #10 with two house bots, its vault, a clash signed twice and 5 XLM into the season pot were done by 2 min 25 s; Talos won and the contract paid 4 XLM in [`d9d73f97…`](https://stellar.expert/explorer/testnet/tx/d9d73f97212580e519c6e5ca360b094e4cdc3fefd23f3f9a8d2a8c727333eb66); the rematch opened as clash #73. No page errors. All 20 transactions of the run are successful on Horizon |
| The same run before the screens changed | the same | Dec 22 01:13 to 01:21 UTC: clash #43 opened in 29 seconds, squad #9, the verdict (won, 4 XLM paid by the contract) at 7 min 20 s, rematch as clash #45. No page errors. An earlier run on Dec 21 stopped before its verdict because the script waited only 8 minutes |
| One person, alone, on a phone screen (390 px) | the same with `--width=390` | Dec 22 00:15 to 00:26 UTC: the same steps with clash #26 and squad #7 in 2 min 15 s, then the verdict (won, 4 XLM paid by the contract) and a rematch opened as clash #31. No page errors |
| One person, alone, from the command line | `pnpm solo` | Dec 21 23:26 UTC: clash #10, a room round, two-seat royale #5, squad #4 with its vault and a vault clash, and 25 XLM into the season pot. Talos won both the clash and the royale; the clash still scored 3 season points |
| Three-player live demo, from a fresh clone with no `.env` | `pnpm start`, then `pnpm demo` | Dec 22 00:27 to 00:50 UTC: clash #32 settled, a session-key bet and a passkey bet settled in Room #1, royale #7 with 3 fighters to the last one standing, squad #8 filled by invite link, funded, and clash #33 opened with 2 passkey signatures. The attempt before it stopped at royale #6, because the house bots of a second Agon server had taken the last seat; a house now leaves fights opened through another server alone until just before the bell |
| A season that closes and pays | `npx tsx scripts/prove-season.ts` | A 30-minute season on a copy of the contract: 100 XLM pot, three fights recorded, closing early refused, then closed and paid 50/30/20 in [`b71512f7…`](https://stellar.expert/explorer/testnet/tx/b71512f77dec1b7fc327cec1e7549b2c38593cc3089e7af6be53fe37e8a81f14). The live contract closes its first week two hours after Dec 24 00:00 UTC |
| Three-player live demo | `pnpm demo` (server + web running) | Dec 17 15:22–15:40 UTC: Clash #4 knockout, Rooms round with a session-key bet and a passkey bet, Royale #2 with 3 fighters to the last one standing, squad 2-of-3 vault deploy, fund and a clash opened with 2 passkey signatures |
| Smart-account probe | `npx tsx scripts/probe-account.ts` | fresh OZ account deploys, deposits and bets through the relay |
| Three-player live demo, re-run | `AGON_WEB=http://localhost:5202 pnpm demo` | Dec 18 04:52–05:10 UTC after the web motion commit: Clash #7 knockout, a session-key bet and a passkey bet settled in Room #1, Royale #4 with 3 fighters to the last one standing, squad vault deploy, fund and Clash #8 opened with 2 passkey signatures. The 04:42 attempt stopped at the script's own "5.00 XLM" text check (the vault card renders "5.00XLM"); the check was fixed |
| Every recorded tx on Horizon | `pnpm verify` | **349/349** successful, Dec 22 |
| Reproducible WASM | `pnpm build:contracts` in a clean clone | The SHA-256 of all five contracts matches the WASM deployed at their IDs (Clash, Rooms and Royale checked Dec 19, Season and Squads Dec 21) |
| Haiku coach | `POST /coach` | `claude-haiku-5-5` answered about clash #4 after one visible `get_clash` tool call; Dec 19 it names the winning corner and its player from the stored start and end prices |

## UI QA

`npx tsx e2e/shots.ts <dir> [--signed-in]` opens every route at 1440 and 390 px, saves a screenshot and measures the page. It prints horizontal overflow, console and page errors, text under 4.5:1 contrast (3:1 when large), text under 13 px and touch targets under 44 px.

Dec 22, 16 pages at two widths, signed out and signed in (64 screens), against the live contracts: no horizontal overflow, nothing past the right edge, no console or page errors, no text under 13 px, no low-contrast text and no touch target under 44 px.

Tabbing through the landing page, Home, Play and its four lobbies, a clash, a room, Leaderboard and Profile shows a focus ring on every button and link, and a cyan border on every field. A sheet keeps the focus inside, Escape closes it and focus goes back to the button that opened it. With `prefers-reduced-motion` set, nothing animates on the landing page, Home, a clash, a royale or Leaderboard.

Home was watched across a bell while the coin was changed every few seconds (3,256 readings): the largest move shown was 0.146%. Before that fix a corner could flash a false move for a moment after a bell, because the last fight's price was read against the new coin.
