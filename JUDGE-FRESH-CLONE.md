# Fresh-clone judge run (Dec 19 2026)

A judge's pass over Agon: clone the repo into an empty folder, follow the README word for word, click every route, and check the on-chain references. Run on macOS with Node 26.5, pnpm 10.29.2, Stellar CLI 30.1.0 and Rust 1.94 (`wasm32v1-none`). No `.env` was copied; `pnpm server:env` wrote `apps/server/.env` from the `agon-relayer` and `agon-keeper` testnet identities, as the README says.

## README steps

| Step | First run | After fixes |
|---|---|---|
| `pnpm install` | pass | pass |
| `pnpm verify` | pass, 73/73 on Horizon | pass, 73/73 |
| `pnpm test` | pass, 11 SDK + 6 server | pass |
| `pnpm test:testnet` | **fail**, 1 of 4: "reads Agon contract events" expected more than 0 events. Soroban RPC keeps events for about a day and the last demo ran Dec 18 05:10 UTC | pass, 5/5 (fixed in `15fabfe`) |
| `pnpm build` / `pnpm typecheck` | pass | pass |
| `pnpm build:contracts` | pass; the three WASMs hash to what is deployed at the Clash, Rooms and Royale IDs | pass |
| `pnpm test:contracts` | pass, 16 + 13 + 11 (a first attempt was killed by the machine's memory watchdog, not by the repo) | pass |
| `stellar keys generate …` / `pnpm server:env` | pass (identities already existed on this machine) | pass |
| `pnpm server` | **fail, silently**: `pnpm server` is pnpm's own store-server command, so it printed nothing and started nothing | README now says `pnpm run server` (`bec9a90`); pass |
| `pnpm dev` | pass, :5190 | pass |
| Other ports | `AGON_SERVER_PORT` / `AGON_WEB_PORT` / `VITE_AGON_SERVER` existed but were not documented, and `pnpm demo` had `:8787` hard-wired for the squad proposal fetch | demo reads `AGON_SERVER` / `AGON_SERVER_PORT` (`d343b36`); README shows how to move both ports (`bec9a90`) |
| Prerequisites | not listed | README lists Node, pnpm, Stellar CLI, Rust target, Chrome for the demo (`bec9a90`) |

## Every route, 1440 and 390 px, server running

16 routes (landing, home, play and its four lobbies, clash #4 and #8, room #1, royale #4, squad, profile, player, leaderboard, 404) at both widths: **0 px horizontal overflow, 0 console or page errors, no API 500s**. Found and fixed:

| Found | Fix |
|---|---|
| The right rail's "Latest clashes" rows faded back to blank after a data refresh (seen in the old Dec 19 screenshots too) | rail rows render without the entrance fade (`47c86e0`) |
| A settled clash older than a day showed "Reflector has no records for this window **yet**". Reflector testnet keeps about a day of records, so the window has rotated out, not pending | the card now says the window rotated out and points at the stored start/end prices (`e123dd6`) |
| The six Dec 18 demo-run players (Ada, Bo, Cy twice) were not labelled "demo player", though the README says every scripted player is | added to the label list (`ae7330d`) |
| The Haiku coach could not tell who won clash #4: its `get_clash` tool returned no player addresses or prices, and it read a down call's positive score as backwards | the tool returns both players, the stored prices and how scores are signed; the coach now answers correctly (`8af8bde`) |
| `hero.webp` (v1 landing hero) shipped but was used nowhere | removed with its dead `ART.hero` entry (`9d56a85`) |
| README screenshots showed "Squads offline" and an empty "Latest clashes" (shot with the server off) | re-shot with the server running (`db6f4a2`) |

Expected and honest, not a bug: a freshly cloned server has an empty squad registry (`apps/server/data/` is gitignored), so `/squads/<demo id>` says "no such squad" and the rail says "0 squad vaults live" until someone forms a squad. The demo's vaults are on chain (README links).

## On-chain references

- All 8 contract IDs in the README resolve on testnet (`stellar contract fetch`): Clash, Rooms, Royale, the second Reflector feed, the Reflector FX feed, Lathra's drand beacon, the OZ WebAuthn verifier and the Iron Lotus vault.
- `pnpm verify`: 73/73 transaction hashes `successful` on Horizon testnet.
- Reproducible build: SHA-256 of `agon_clash.wasm`, `agon_rooms.wasm`, `agon_royale.wasm` from the clean clone equals the deployed WASM.

## Still BLOCKED

Nothing. The coach needs `ANTHROPIC_API_KEY` and shows "Setup required" without it; the Zenex Pro leg and squad-vs-squad are left out on purpose (README, "Not included").

## Score (honest)

| Line | Score | Why |
|---|---|---|
| Working product (30) | 7/10 | Builds, tests and runs from a clean clone; every route works; real testnet history verifies. Minus: needs two terminals and two funded identities, squads live in an off-chain JSON store, and nothing happens on chain without someone (or `pnpm demo`) playing |
| Innovation (25) | 7/10 | Oracle-settled 1v1 escrow where the contract reads Reflector at the boundaries, drand-dealt royale verified via an on-chain BLS beacon, passkey accounts with a Rooms-only session key, 2-of-3 passkey squad vaults |
| Market (25) | 6/10 | Fun, social format; testnet-only with demo players, no real users yet, and the price-fight niche is crowded on other chains |
| Code (20) | 7/10 | Typed SDK, 62 tests with no chain mocks, reproducible WASM, tight relay policy. UI is a port of Clashy's kit (disclosed) |
