# Testing

Counts are from real runs on Dec 17 2026, re-run from a clean clone on Dec 19 2026 (all 62 pass). Nothing that touches a chain is mocked: contract tests run in the Soroban test host with the **real Reflector and Lathra beacon WASMs** (`contracts/fixtures/`) and real drand quicknet rounds. The testnet suite and the demo hit Stellar testnet, Reflector, drand and Horizon live.

| Suite | Command | Tests | What it covers |
|---|---|---|---|
| Clash contract | `pnpm test:contracts` | 16 | up beats down and the winner takes both, my coin vs your coin on relative move, gold vs bitcoin across two feeds, exact tie refunds, joins close at the start boundary, early or double settle refused, a stale oracle voids, corner and cancel rules, fighter auth, stats, long fights read only two boundaries |
| Rooms contract | `pnpm test:contracts` | 13 | three-player pro-rata split, rounding dust paid out, flat and one-sided rounds refund, bets close at lock, one side per round, stale oracle refunds, withdraw pays only the player, a bet moves no tokens (so a Rooms-scoped key can sign it), full rounds, seasons |
| Royale contract | `pnpm test:contracts` | 11 | 3-player deal by drand to the last one standing, start needs the committed round (verified through the real Lathra beacon WASM), the draw round is unpublished at creation, ties for last broken by drand, stale oracle voids, join and create rules, lone creator refunded, 16 players run 15 knockouts |
| SDK unit | `pnpm test` | 11 | auth-credential variants and per-context rule ids against a **real testnet auth entry** (`packages/sdk/test/fixtures`), drand timing, price/score/XLM units |
| Server | `pnpm test` | 6 | relay policy: sponsors Agon contracts, XLM SAC, OZ account deploys and account self-calls; refuses everything else |
| SDK live testnet | `pnpm test:testnet` | 5 | queries Agon contract events in Soroban RPC's retention window (about a day on testnet; a quiet day returns none), decodes the clash #4 settle call to the Clash contract on Horizon, Reflector XLM history, settled clash #4, fetches and BLS-verifies drand round 34906014 |
| **Total** | | **62** | |

## End-to-end on testnet

| Check | Command | Result |
|---|---|---|
| Three-player live demo | `pnpm demo` (server + web running) | Dec 17 15:22–15:40 UTC: Clash #4 knockout, Rooms round with a session-key bet and a passkey bet, Royale #2 with 3 fighters to the last one standing, squad 2-of-3 vault deploy, fund and a clash opened with 2 passkey signatures |
| Smart-account probe | `npx tsx scripts/probe-account.ts` | fresh OZ account deploys, deposits and bets through the relay |
| Three-player live demo, re-run | `AGON_WEB=http://localhost:5202 pnpm demo` | Dec 18 04:52–05:10 UTC after the web motion commit: Clash #7 knockout, a session-key bet and a passkey bet settled in Room #1, Royale #4 with 3 fighters to the last one standing, squad vault deploy, fund and Clash #8 opened with 2 passkey signatures. The 04:42 attempt stopped at the script's own "5.00 XLM" text check (the vault card renders "5.00XLM"); the check was fixed |
| Every recorded tx on Horizon | `pnpm verify` | **73/73** successful (after the Dec 18 runs; re-checked from a clean clone Dec 19) |
| Reproducible WASM | `pnpm build:contracts` in a clean clone | Dec 19: the SHA-256 of `agon_clash`, `agon_rooms` and `agon_royale` matches the WASM deployed at the three contract IDs |
| Haiku coach | `POST /coach` | `claude-haiku-5-5` answered about clash #4 after one visible `get_clash` tool call; Dec 19 it names the winning corner and its player from the stored start and end prices |

## UI QA

Run on the built `dist/` (Clashy UI port, Dec 17) with Playwright on Chrome, for all 16 routes (landing, home, play hub and its four lobbies, clash, room, royale, squad, profile, player, leaderboard, 404), each after a scroll pass:

- **Overflow:** 0 px horizontal overflow at 1440 and 390 px.
- **Errors:** 0 console or page errors.
- **Contrast:** every text node is at least 4.5:1 (3:1 for large text) against its background.
- **Touch targets:** every control is 44 px or taller at 390 px with touch. Inline explorer links keep their line height and get a 44 px touch area through `a.link::after`.
- **Reduced motion:** the landing's auto-advancing tabs, the floats and the marquee stop under `prefers-reduced-motion`.

Screenshots are in the hackathon workspace, in `shots/stellar-ui-redo/agon/clashy-ui/`.

**Dec 19, clean clone, Agon server running:** the same 16 routes at 1440 and 390 px on `pnpm dev`: 0 px overflow, 0 console or page errors, no API errors. Found and fixed on the way: rail rows that faded back to blank after a poll, a stale "no records yet" chart message on old clashes, unlabelled Dec 18 demo players. Details: [JUDGE-FRESH-CLONE.md](JUDGE-FRESH-CLONE.md). Current screenshots (server on): `shots/stellar-ui-redo/agon/v2/` and `docs/screens/`.
