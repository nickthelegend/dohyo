# For judges (5 minutes)

## 1. One command: check every claim on Horizon
```bash
pnpm install
pnpm verify
```
It looks up all 73 transactions (3 WASM uploads, 3 deploys, every Clash/Rooms/Royale event transaction from the Dec 17 and Dec 18 live demo runs, plus the two squad vault deploys) on `horizon-testnet.stellar.org`. All must be `successful`.

## 2. Read the chain yourself
```bash
pnpm test:testnet
```
Queries Agon's contract events in Soroban RPC's retention window (about a day on testnet, so a quiet day can return none), finds the clash #4 settle call to the Clash contract on Horizon, reads Reflector's XLM prices and settled clash #4, and BLS-verifies the drand round Royale #2 was dealt from.

## 3. What to open on stellar.expert
- **Clash #4 settle**, a Reflector-priced knockout paid in one tx: [`a315ca8c…`](https://stellar.expert/explorer/testnet/tx/a315ca8cba33e5f6105c995662e7066945f28edcb801bbe0a179216bb0d1bece)
- **Session-key bet**, Ada betting without a passkey prompt: [`3112ebdb…`](https://stellar.expert/explorer/testnet/tx/3112ebdb25b8cde0c2ee6bed716f756510f182e2c07ef5b1976e821b16adb444)
- **Squad 2-of-3**, a clash opened from a vault with two passkey signatures: [`de6b34b4…`](https://stellar.expert/explorer/testnet/tx/de6b34b42cc0ff6dd31aa7a25eb24de468218ff8572d7050eb33caf619e0d260)
- **Royale #2 deal**, drand round 34906014 verified via Lathra's beacon: [`9fa821eb…`](https://stellar.expert/explorer/testnet/tx/9fa821ebef897571a2302ba31ac1ecb2721d842e4d2c45e6e1b1a6c8577ca96b)

## 4. Run it
See README, "Run it locally". `pnpm demo` replays the three-player demo against testnet in about 18 minutes, mostly spent waiting for oracle boundaries.

## 5. Where to look in the code
- Settlement: `contracts/clash/src/lib.rs` (`settle`), `contracts/rooms/src/lib.rs` (`settle`), `contracts/royale/src/lib.rs` (`start`, `advance`)
- Passkeys, session keys and the relay: `apps/web/src/lib/wallet.tsx`, `packages/sdk/src/relay.ts`, `apps/server/src/relay.ts`
- Squad vaults: `apps/server/src/squads.ts`, `apps/web/src/lib/squad.ts`
