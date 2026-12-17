# Security

Agon is testnet-only and unaudited. Here is what protects the players, and what does not.

## Settlement
- **Nobody submits a price.** Clash, Rooms and Royale call Reflector's `price(asset, timestamp)` themselves, for the exact 300 s boundaries the fight started and ended on. Joining and betting close at or before the start boundary, before that boundary's price exists.
- **Missing data refunds.** If Reflector has no record for a boundary, the fight or round is void and every stake goes back. Nothing is decided by a fallback price.
- **Settle is permissionless.** Anyone can call `settle`, `start` or `advance`; Agon's keeper only does it on time. A dead keeper delays payouts but can't change them.
- **Royale randomness** comes from a drand quicknet round fixed at creation, in the future relative to the entry window. The contract verifies its BLS signature through Lathra's beacon before dealing.

## Accounts and keys
- Players are OpenZeppelin smart accounts. The passkey (secp256r1, WebAuthn) never leaves the device's authenticator; Agon never sees a private key.
- **Session keys** are Ed25519 keys held in this browser's localStorage and added as an on-chain context rule that can only call the **Rooms** contract, until an expiry ledger. Rooms bets draw on the player's in-contract room wallet, and withdrawals only pay the player's own account, so a stolen session key can place Rooms bets with the room-wallet balance but cannot move XLM out. "Forget this key" deletes it from the browser; the rule itself stays until its expiry ledger.
- **Squad vaults** are smart accounts with three WebAuthn signers and a threshold-2 policy. Proposals wait in Agon's off-chain inbox, but the vault checks signatures on chain: the server can't forge or drop a signer. The worst it can do is not relay a proposal.

## The fee relay
- It pays testnet fees only for: calls to the Clash, Rooms and Royale contracts, the native XLM SAC, deploys of the OZ smart-account WASM (`c514d35e…b9e1`), and a smart account calling itself (admin ops like adding a session-key rule). Everything else is refused (`apps/server/src/relay.ts`, tested in `apps/server/test`).
- Resource fees are capped at 5 XLM per transaction. Because XLM transfers are sponsored, anyone could use the relay for fee-free testnet transfers from their own account; on mainnet this would need rate limits.
- Relay and keeper keys are testnet CLI identities, copied into the gitignored `apps/server/.env`. No key is printed or committed.

## Off-chain parts
- Room chat, display names, the squad proposal inbox and share cards live on the Agon server. They are labelled off-chain in the UI and are not authoritative: results always come from the contracts.
- The Haiku coach has read-only tools (clash, room and price reads). It has no signing tools and never places a bet.

## Known limits
- No audit. Contracts are not upgradeable. Testnet only.
- Squads open a clash as one corner. Squad-vs-squad matching isn't built.
