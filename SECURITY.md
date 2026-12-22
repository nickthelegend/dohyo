# Security

Dohyo is testnet-only and unaudited. Here is what protects the players, and what does not.

## Settlement
- **Nobody submits a price.** Clash, Rooms and Royale call Reflector's `price(asset, timestamp)` themselves, for the exact 300 s boundaries the fight started and ended on. Joining and betting close at or before the start boundary, before that boundary's price exists.
- **Missing data refunds.** If Reflector has no record for a boundary, the fight or round is void and every stake goes back. Nothing is decided by a fallback price. If nobody takes a clash before its bell, `cancel` is open to anyone and can only return the stake to its owner; the keeper calls it.
- **Settle is permissionless.** Anyone can call `settle`, `start`, `advance`, `record_clash`, `record_royale` or `close`; Dohyo's keeper only does it on time. A dead keeper delays payouts but can't change them.
- **Royale randomness** comes from a drand quicknet round fixed at creation, in the future relative to the entry window. The contract verifies its BLS signature through Lathra's beacon before dealing.

## Seasons
- **Nobody reports a score.** `record_clash(id)` and `record_royale(id)` take only a number and read the finished fight from the Clash and Royale contracts fixed at deploy. Each fight counts once, in the week of its own final bell, however late it is settled.
- **Farming is capped, not impossible.** Two accounts score at most three fights against each other a week, a player at most three royales, and a stake under 1 XLM scores nothing. Someone willing to run many funded accounts could still climb. On testnet XLM is free, so treat the board as a game and not as proof of skill.
- **The pot only pays out.** `sponsor` has no refund. `close` works two hours after the week ends, pays first, second and third 50/30/20 in that call, and works once. A winner who can't receive XLM doesn't block the others; their share rolls into the next pot, like the share of any place nobody took.
- **House bots can't win.** A bot declares itself with its own signature, after which it never scores and is never paid. An account that already has points can't declare itself a bot.

## Accounts and keys
- Players are OpenZeppelin smart accounts. The passkey (secp256r1, WebAuthn) never leaves the device's authenticator; Dohyo never sees a private key.
- **Session keys** are Ed25519 keys held in this browser's localStorage and added as an on-chain context rule that can only call the **Rooms** contract, until an expiry ledger. Rooms bets draw on the player's in-contract room wallet, and withdrawals only pay the player's own account, so a stolen session key can place Rooms bets with the room-wallet balance but cannot move XLM out. "Forget this key" deletes it from the browser; the rule itself stays until its expiry ledger.
- **Squad vaults** are smart accounts with three signers and a threshold-2 policy. The Squads contract deploys each one itself when the third member joins, so a vault listed there can't be anything else. Half-signed votes wait in Dohyo's off-chain inbox. The vault checks signatures on chain, and the inbox refuses an entry that drops, repeats or replaces one. The worst the server can do is not relay a vote.
- **Squad invites** are one-time ed25519 keys. The public half is on chain and the private half is in the link, after the `#`, so it never reaches a server. A joiner signs their own address with it, so a pass copied off the network is useless to anyone else. Whoever has the link can take a seat, and the founder can replace the link or empty a seat until the squad is full.
- **House bots in a squad** sign from the server with plain ed25519 keys, and only after a human member has signed. A squad with two house seats can be moved by whoever runs the server. The app says so before you seat them.

## The fee relay
- It pays testnet fees only for: calls to the Clash, Rooms, Royale, Season and Squads contracts, the native XLM SAC, deploys of the OZ smart-account WASM (`c514d35e…b9e1`), and a smart account calling itself (admin ops like adding a session-key rule). Everything else is refused (`apps/server/src/relay.ts`, tested in `apps/server/test`).
- The relay and the keeper have no fixed fee cap, because testnet's storage price rose about fortyfold on Dec 22 and any cap would soon refuse real players. When a call costs more than the paying account holds, Friendbot fills a throwaway account that merges into it ([`top-up.ts`](packages/sdk/src/top-up.ts)): at most four times for one call, and never on another network. A call that would cost more than 49,995 XLM isn't sent. Every write, whoever pays for it, offers 5% or 0.1 XLM more than simulation asked, whichever is more: the contracts extend their storage on every call, so a quote can be too low one ledger later. If the ledger still turns the call away over rent, it is simulated again and sent once more with that growth on top ([`fees.ts`](packages/sdk/src/fees.ts)). A normal transaction can offer about 429 XLM, so a dearer call goes out in a fee bump ([`fee-bump.ts`](packages/sdk/src/fee-bump.ts)) signed by the same account.
- Friendbot can be down, so the relay, the keeper and Talos keep enough for 100 first fights at today's storage price ([`reserve.ts`](apps/server/src/reserve.ts)); `/health` says how many are left, and `pnpm verify` warns below 100. A new account that Friendbot can't fill gets 20 XLM from the relay, once, out of its visitor's allowance ([`b539416c…`](https://stellar.expert/explorer/testnet/tx/b539416c133ab7823336ef51f069a0b78451c08517f4caa3ff8b289c2c1aab46)). When nothing is left, the app says so instead of offering a button.
- **One visitor may cost the relay 49,995 XLM in 24 hours**, what one wallet and four top-ups can hold. After that the relay refuses them until older calls are a day old. A visitor is an IP address, or a whole /64 network for IPv6. The count is kept in memory, so a restart clears it. It covers what the relay pays, not what the keeper then pays to settle and score those fights, and someone with many addresses has many allowances. All of it is free testnet XLM. On mainnet, sponsored XLM transfers would need stricter limits.
- Behind a proxy of your own, set `AGON_PROXY=on`, so the relay reads the address the proxy adds to `X-Forwarded-For`. Otherwise every visitor counts as the proxy. Leave it off when there is no proxy: anyone can write that header.
- The relay, the keeper and the house bots use testnet accounts the server makes on first start and keeps in the gitignored `apps/server/data/keys.json`, readable only by its owner. To bring your own, `pnpm server:env` copies two Stellar CLI identities into the gitignored `apps/server/.env`. No key is printed or committed.

## Off-chain parts
- Chat, names, cheers, viewer counts, half-signed squad votes and share cards live on the Dohyo server. Chat and names need a sign-in and a signature; the unsigned routes from before are gone. All of it is labelled off-chain in the UI and is not authoritative: results always come from the contracts.
- The Haiku coach has read-only tools (clash, room and price reads). It has no signing tools and never places a bet.
- The coach costs whoever runs the server money, so a key alone leaves it off. `COACH_DAILY_USD` is its hard daily limit. Before each call the server sets aside the most that call can cost, in its database, and afterwards puts in the cost of the tokens the API reports. A call that broke off counts at its most. Only signed-in players can ask, 10 times a day each.

- The moving line during a fight is Coinbase's public ticker, fetched by the browser. It decides nothing.

## Attack tests
Each of these is refused on chain in `contracts/*/src/test.rs`: settling early or twice, joining after the bell, recording a fight twice or before it is final, a bot scoring, a player with points turning into a bot, closing a season early or twice, taking a squad seat without the link, with a pass copied from the network or with a replaced link, one person holding two of the three keys, and moving a vault with one signature.

## Known limits
- No audit. Contracts are not upgradeable. Testnet only.
- **Squad against squad** is paired by the server, from a list in its memory: same stake, different calls, nobody in both squads. It can pair badly or not at all, but it can't move a vault. The clash it proposes is reserved on chain for the rival's vault, each squad signs its own side, and if the rival never signs the stake goes back. Squad members' addresses are public, so somebody else could put a squad on the list. Its members would then see a vote that nothing obliges them to sign.
