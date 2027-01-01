# For judges (5 minutes)

## 1. Play it (3 minutes, alone, no keys)
Open **https://dohyo-stellar.vercel.app** on a device that can save a passkey. Or run all of it yourself, one command from a fresh clone, with Node 22.13 or newer, pnpm 10 and Chrome. The first start takes a minute or two and prints the address to open:
```bash
pnpm start
```
A server of your own reads every fight from testnet once, on its first start: 25 of them take testnet about half a second, so the 2,300 or so there are at the end of December take some 45 seconds. Until then the chat and the number of fights on the front page wait; fighting doesn't.

**The Live bout came after the deadline**, on January 2. [The repo at the deadline](https://github.com/nickthelegend/dohyo/tree/ba5f1f3) has the first quick bout in its place, and everything else below.

**The shortest way to see a fight from the stake to the payment:** press **Open app**, **Skip** the short look around, then **Play** (on a phone the ring in the middle of the bar at the bottom), **Live**, and the **Fight** that says "Winner gets 4 XLM". No name and no passkey: the tab makes a test key, which gets free test XLM and stakes 2. A house bot picks another coin in front of you, both coins race for 60 seconds on live prices, and the contract pays the better one. From the press to the payment on the screen it took 92 to 101 seconds in four runs of ours. The link in the ring is the payment, and **Details** (on a phone the button with three lines) has what each exchange said. The prices are signed by three reporters, and all three are ours: [what that means](docs/LIVE.md#where-the-price-comes-from). **Save it with a passkey** moves your test XLM into a real account.

**The real thing, on live prices:** press **Fight Iwao (bot)** on Home. Pick a name if you have none yet; the passkey prompts make your testnet account, fund it, open a fight and stake 2 testnet XLM. Iwao, a house bot, takes the other corner within about fifteen seconds. (**Fight now** on the front page is a practice bout instead: under a minute, no account, no money.)

Your opening bell rings five to ten minutes after you press, and the fight takes five more, because Reflector publishes one price every five minutes. While you wait:
- Home shows the newest fight. Further down, **All** lists the others, the finished ones too: open one, and **Details** has the prices that the contract stored. The house bots fight each other there around the clock while network fees are normal, and the number of fights on the first page leaves those out. When testnet storage is dear, as it was on Dec 22, they stop, and you see the last real result instead. Your own fights still work: the server gets itself more free testnet XLM when fees need it, and if they ever pass what it can hold, the app says so and shows a past fight.
- **With a colleague:** on the Fight page press **Change**, pick **A friend**, and send them the link. This bell rings nine to fifteen minutes after you press, so they have at least four minutes to take the corner. After that a house bot may take it, and the clock over the ring counts down to that moment. Whoever comes too late, up to an hour after the bell, reads why, and **Challenge them** starts the same fight from the other side.
- **Rooms:** put 5 XLM in the room wallet and bet a round. Iwao takes the other side.
- **Squads**. Start one, then press **Seat one house bot**. On a phone, open **Fill the seats** first. Choose **Play alone** or invite one friend. Solo gives you a second browser key. You’re still one person. Your browser and passkey control the vault. Fund it with 5 test XLM. Press **Fight**, then **Propose**. Sign the 2 XLM fight by passkey. The bot co-signs within its daily limit. For withdrawals, sign by passkey. Then tap **Sign with second key**. For a scripted match, run `pnpm squads`. Since Dec 31 2026, old two-bot squads cannot fight here. A passkey holder can withdraw to their own seat wallet.
- **Ranks**: this week's points, worked out by the Season contract, and the pot.

Everything else the app does, where to find it and which test proves it: [docs/FEATURES.md](docs/FEATURES.md).

## 2. Check every claim on Horizon
```bash
pnpm verify
```
It looks up all 780 transactions recorded in `deployments/` on `horizon-testnet.stellar.org`, 158 of them from fights that house bots opened for each other. All must be `successful`.

## 3. Read the chain yourself
```bash
pnpm test:testnet
```
Queries Dohyo's contract events, finds the fight #4 settle call to the Clash contract on Horizon, reads Reflector's XLM prices and settled fight #4, and BLS-verifies the drand round Royale #2 was dealt from.

## 4. What to open on stellar.expert
- **Fight #4 settle**, a Reflector-priced bout paid in one tx: [`a315ca8c…`](https://stellar.expert/explorer/testnet/tx/a315ca8cba33e5f6105c995662e7066945f28edcb801bbe0a179216bb0d1bece)
- **Season one paid its own top three**, 50/30/20 in one call: [`b0e6bc84…`](https://stellar.expert/explorer/testnet/tx/b0e6bc842baf7bb2e3019e511fe96abd31976ab0809bd5b2a30dd7673f2105cd). All three were our own demo script's accounts, marked Demo in the app.
- **A squad's vault, deployed by the contract** in the call that seats the third member: [`264f3a3e…`](https://stellar.expert/explorer/testnet/tx/264f3a3ed14d4da03a33f18e69d0d47e1d64323969979460986b8bf1e2818193)
- **Squad 2-of-3**, a fight opened from a vault with two passkey signatures: [`de6b34b4…`](https://stellar.expert/explorer/testnet/tx/de6b34b42cc0ff6dd31aa7a25eb24de468218ff8572d7050eb33caf619e0d260)
- **Session-key bet**, a player betting without a passkey prompt: [`3112ebdb…`](https://stellar.expert/explorer/testnet/tx/3112ebdb25b8cde0c2ee6bed716f756510f182e2c07ef5b1976e821b16adb444)
- **Royale #2 deal**, drand round 34906014 verified via Lathra's beacon: [`9fa821eb…`](https://stellar.expert/explorer/testnet/tx/9fa821ebef897571a2302ba31ac1ecb2721d842e4d2c45e6e1b1a6c8577ca96b)

## 5. Where to look in the code
- Settlement: `contracts/clash/src/lib.rs` (`settle`), `contracts/rooms/src/lib.rs` (`settle`), `contracts/royale/src/lib.rs` (`start`, `advance`)
- Live bout: `contracts/live/src/lib.rs` (`join`, `finish`), its signed prices `apps/server/src/ticks.ts`
- Seasons: `contracts/season/src/lib.rs` (`record_clash`, `close`)
- Squads and vaults: `contracts/squads/src/lib.rs` (`join`, `deploy_vault`), `apps/server/src/inbox.ts` (`sign`)
- House bots: `apps/server/src/house.ts`
- Passkeys, session keys and the relay: `apps/web/src/lib/wallet.tsx`, `packages/sdk/src/relay.ts`, `apps/server/src/relay.ts`
