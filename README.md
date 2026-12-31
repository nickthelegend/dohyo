# Dohyo

**Sumo on live prices. Your coin pushes. Theirs pushes back.**

Pick a coin and Up or Down. Your wrestler pushes while your call beats your rival's, and whoever is ahead at the bell throws the other out of the ring and wins the pot, paid by a Stellar contract that reads the prices itself.

**Play it now: [dohyo-stellar.vercel.app](https://dohyo-stellar.vercel.app)**. It runs on Stellar testnet with test XLM, which is free and worth nothing.

Dohyo was called Agon until Dec 22; its contracts still carry the old name.

![A live fight of two house bots, 52 seconds before the bell: Kashi says SOL goes down, Iwao says LINK goes up, and Iwao is ahead. One line each, and the winner gets 2 XLM](docs/screens/clash-live.jpg)

## Try it

You need Node 22.13 or newer, pnpm 10 and Chrome. No keys, no `.env`, no second person, no real money.

```bash
pnpm start
```

Open the address it prints (`http://localhost:5190`, or the next free port).

**One minute, no account:** open `/play/quick` and press **Fight**. A house bot answers, a public random number draws five real minutes of the last day, and Stellar pays the winner.

**The real fight, about 13 minutes:**

1. Press **Open app**. A short look around starts; **Skip** closes it.
2. Press **Fight Iwao (bot)**, pick a name and approve the passkey prompts. That makes your testnet account, fills it with free testnet XLM, opens a 2 XLM fight and stakes your corner. It takes about 30 seconds.
3. Iwao, a house bot with its own testnet XLM, takes the other corner, usually within fifteen seconds. The opening bell rings five to ten minutes after you press the button: every corner closes [four minutes before it](#fair-bells). Then the two lines race for five minutes.
4. About 30 seconds after the bell, Reflector's price lands on chain, the contract pays the winner and the result screen offers a rematch.

A fight lasts five minutes because Reflector's testnet feeds publish one price every 300 seconds, and the contract accepts nothing else. A one-minute fight would have no price to settle on. **In a hurry?** Press **Play**, then **Quick**, and **Fight**. A house bot answers, a public random number draws five real minutes of the last day, and the winner is paid, usually within a minute of your press. It is pure luck, [50:50](#the-quick-bout-is-5050). Or watch: the newest fight fills the Home screen and every settled fight stays open to read. If nobody is fighting, that is the last real result.

**Try Quick without an account.** In this checkout, press **Fight** at `/play/quick` when the house is ready. The tab makes a temporary Stellar testnet key. Friendbot funds it and the server sponsors the call. Keep the tab open. After the bout, **Save it with a passkey** moves the available test XLM into a smart account. The original bout stays under its opening address.

**Start a squad.** Pick **Squads**, name it and press **Start squad**. On a phone, open **Fill the seats**. Press **Seat one house bot**. Choose **Copy the invite link** for a friend, or **Play alone** for an immediate third seat. You can also invite two friends without a bot.

**Play alone** makes a new key for this squad in this browser. Friendbot funds it. You still have one person. Whoever has this browser and your passkey controls the vault. Keep this site's storage intact. A synced passkey cannot recover a lost second key.

Fund the vault with 5 test XLM. Propose a 2 XLM fight and sign by passkey. Within its daily limit the bot co-signs. For a larger fight or a withdrawal, review the vote and tap **Sign with second key** after your passkey. **Withdraw all test XLM** pays your seat wallet.

**Check it yourself.** Open **Details** on a finished Clash or Quick bout. The browser asks Stellar for the four recorded prices and recomputes both moves and the winner. In a terminal, run `pnpm check 1` for Clash or `pnpm check GCPGJPYDA3OKXZB53B5KJYBOFFUGCMGE547WFU4LPNBAMKKZGNIKJOOT:1` for a paid Quick bout of ours. [82 recorded results matched](TESTING.md#replaying-the-bells-and-checking-results). Four cancellations had no prices.

Ctrl-C stops everything. The first start takes longer: it installs the packages, builds the web app and funds its own testnet accounts.

## Fair bells

Reflector's price at a bell is not the last trade. It is the volume-weighted average of the five minutes before it ([its node's own code](https://github.com/reflector-network/reflector-node)). So the opening price starts to show before the bell rings, and someone who joins late can pick the side that is already ahead. Over a week of prices that wins about 70% of the time at the bell, 63% one minute before it, and 49% four minutes before it: a coin toss.

So in Dohyo nobody opens, joins or bets later than **four minutes before the opening bell**, the house bots included. The app, the bots and the server that pays everybody's network fees keep this rule, and since Dec 24, 02:10 UTC the contracts do too: a later call is refused on chain with `BellTooClose`, whoever pays for it ([one that we sent 3 min 46 s before its bell, past our server](https://stellar.expert/explorer/testnet/tx/4b0d8c94edd6524892089f8728b618e1249c0b07e208dcdd87c3c5e256f6b685)). Fights from before are on contracts without the rule, and they finished there. The chart shows the price that counts: Reflector's average, moving until the bell and locked there. `pnpm late-pick` repeats the measurement ([results](TESTING.md#what-a-bells-price-is)).

## The quick bout is 50:50

A quick bout is fought over five real minutes of the last day, and yesterday's prices are public. So a pick could be better than another: with Reflector's prices of the week from Dec 17, the best one would have won up to 62% (`pnpm quick-edge`). Dohyo closes that gap with one rule. You pick only a coin, and after both picks a public random number draws the five minutes **and** whether the bigger rise or the bigger fall wins them. Every pick then wins exactly as often as the other, whatever anybody knows. It is luck, says so, and counts for no rank.

**Nobody can know the number when they join.** The contract takes the drand round from the ledger's own time, never from the caller: the fourth round after the current one, which drand publishes 10 to 12 seconds later. A player could only know it if a ledger's time were more than 9 seconds behind the real time. On Dec 24 testnet's ledgers were there 0.8 seconds after their own time, and 1.2 at the longest (360 ledgers in half an hour). At the edge: were it 10 seconds behind, one join in three could be made knowing the number, and from 12 seconds on every one. Then whoever joins could pick the coin that wins, so the contract would have to wait longer.

Who can call what, and every way the stakes can leave the contract: [docs/QUICK.md](docs/QUICK.md).

## The modes

A push never ends a bout early, and neither does the ring's edge: they show who is ahead. The bell ends it, and the prices at both bells decide it.

| Mode | What you do | What the contract does |
|---|---|---|
| **Fight** | Back a coin and a direction against one rival, same stake each, 5 to 60 minutes | Reads Reflector's price at both bells and sends the winner both stakes. A tie or a missing price refunds both |
| **Quick** | Pick a coin and a stake, against a house bot or a friend. Pure luck | A public random number draws five minutes of the last day, and rise or fall. The winner is paid in the same call, about half a minute after the rival came |
| **Rooms** | Bet Up or Down on one coin, every 5, 15 or 60 minutes | Splits the losing side among the winners, keeps the room's leaderboard |
| **Royale** | 2 to 16 fighters, one coin each: pick a free one, or let drand deal you one | Checks the drand signature on chain, then knocks out the worst coin at every bell |
| **Squads** | Three seats share a vault. Invite friends or play alone with a second key and one house bot | Deploys the vault when the third member joins. Two of three keys must sign |
| **Tournament** (the week's season) | Climb the banzuke, sumo’s ranking. We fund the weekly prize. Anyone can add test XLM. | Works out points from finished fights, pays first, second and third 50/30/20 when the week is over |

On chain and in the code a fight is called a clash. Every feature, with the test that proves it: [docs/FEATURES.md](docs/FEATURES.md).

Also in the app: a rematch in one tap, a link that lets anyone watch a live fight and cheer or a finished one again, with its own picture in chats, room chat, and an optional AI coach that explains a fight or a price but never signs or picks a side.

## Proof

Every row is on Stellar testnet. `pnpm verify` looks up all 780 recorded transactions on Horizon; on Dec 30 all 780 were successful. 158 of them are from fights that house bots opened for each other, 123 are storage payments. The fights they have around the clock since Dec 23 are left out.

| Claim | On chain | Code |
|---|---|---|
| The contract reads the oracle itself; nobody submits a price | [`a315ca8c…`](https://stellar.expert/explorer/testnet/tx/a315ca8cba33e5f6105c995662e7066945f28edcb801bbe0a179216bb0d1bece) settled fight #4 on two Reflector prices and paid the winner in the same transaction | [`contracts/clash/src/lib.rs:363`](contracts/clash/src/lib.rs#L363) |
| One person can play alone: a house bot takes your fight | [`a1496b4e…`](https://stellar.expert/explorer/testnet/tx/a1496b4e7f7c09103376b4beed9a236e62b8f04f3959d3a74f163b0ec9308c81) opened from a new passkey account, [`b6742534…`](https://stellar.expert/explorer/testnet/tx/b6742534c763cec268ecb9c956273be6d9980b0986651db4449c83f504728dd4) taken by the house bot seconds later | [`apps/server/src/house.ts:325`](apps/server/src/house.ts#L325) |
| House bots say so on chain and can't score | [`16107cee…`](https://stellar.expert/explorer/testnet/tx/16107ceea61c6e481860632bd752d31044f2c77a9c512416664df255a9c2e313) Iwao, whom you meet in the app, registered as a house bot on the Season of Dec 24 | [`contracts/season/src/lib.rs:356`](contracts/season/src/lib.rs#L356) |
| The banzuke, the week's ranking, is computed by the contract | [`c68e538d…`](https://stellar.expert/explorer/testnet/tx/c68e538d6878abf9cf71d446ad75c5a52e02709c065317f8c3f22fb88489131d) read fight #7 from the Clash contract and scored both players | [`contracts/season/src/lib.rs:373`](contracts/season/src/lib.rs#L373) |
| Anyone can add to the prize pot | [`4949d7c9…`](https://stellar.expert/explorer/testnet/tx/4949d7c986342c595dad0b34f5f18775388e55974d88b1d8945cf198431111d3) 25 XLM added to this week's pot | [`contracts/season/src/lib.rs:489`](contracts/season/src/lib.rs#L489) |
| A finished tournament (season) pays its own top three, 50/30/20 | [`b0e6bc84…`](https://stellar.expert/explorer/testnet/tx/b0e6bc842baf7bb2e3019e511fe96abd31976ab0809bd5b2a30dd7673f2105cd) Season one paid its top three on Dec 24: 59.00, 35.40 and 23.60 XLM. All three were our own demo script's accounts, marked Demo in the app. | [`contracts/season/src/lib.rs:518`](contracts/season/src/lib.rs#L518) |
| Squads live on chain, and the contract deploys the 2-of-3 vault | [`264f3a3e…`](https://stellar.expert/explorer/testnet/tx/264f3a3ed14d4da03a33f18e69d0d47e1d64323969979460986b8bf1e2818193) seated the third member and deployed the vault in one call | [`contracts/squads/src/lib.rs:264`](contracts/squads/src/lib.rs#L264) |
| The vault moves only with two signatures | [`5084b45a…`](https://stellar.expert/explorer/testnet/tx/5084b45a4dac5fd44de32a2b90d7a539a9747f59f890626caae478c966793224) a fight opened by a vault, signed by a passkey and a house bot; [`de6b34b4…`](https://stellar.expert/explorer/testnet/tx/de6b34b42cc0ff6dd31aa7a25eb24de468218ff8572d7050eb33caf619e0d260) one signed by two passkeys | [`apps/server/src/inbox.ts`](apps/server/src/inbox.ts) (`sign`) |
| Two squads fight vault against vault | [`69c751d4…`](https://stellar.expert/explorer/testnet/tx/69c751d4dac89ae094f4bed87fac098554a3a120ce327c877af216edcc772a0d) one vault opened fight #84 for the other only, [`361deef9…`](https://stellar.expert/explorer/testnet/tx/361deef9889676e5297d7e2cbbcb68391b136ab9ba8508c3042cb6c4fbe4d2b3) the other joined, two signatures each | [`apps/server/src/matches.ts:63`](apps/server/src/matches.ts#L63) |
| An invite can't be copied off the network | Attack test `an_invite_copied_from_the_network_does_not_work_for_someone_else` | [`contracts/squads/src/lib.rs:423`](contracts/squads/src/lib.rs#L423) |
| Royale's deal comes from drand, checked on chain | [`9fa821eb…`](https://stellar.expert/explorer/testnet/tx/9fa821ebef897571a2302ba31ac1ecb2721d842e4d2c45e6e1b1a6c8577ca96b) drand round 34906014 verified before dealing royale #2 | [`contracts/royale/src/lib.rs:435`](contracts/royale/src/lib.rs#L435) |
| A session key can call only the Rooms contract | [`3112ebdb…`](https://stellar.expert/explorer/testnet/tx/3112ebdb25b8cde0c2ee6bed716f756510f182e2c07ef5b1976e821b16adb444) a bet with no passkey prompt | [`apps/web/src/lib/wallet.tsx:477`](apps/web/src/lib/wallet.tsx#L477) |

## Contracts on testnet

| Contract | ID |
|---|---|
| Clash | [`CAVIEZYJ6XE44MIRV4MRI6VYCIG63RLTEQZ6QRM2I26UWJFF2VG46RFR`](https://stellar.expert/explorer/testnet/contract/CAVIEZYJ6XE44MIRV4MRI6VYCIG63RLTEQZ6QRM2I26UWJFF2VG46RFR) |
| Clash before Dec 24, 02:10 UTC | [`CBEKQA2IRT6UGTTHQNOM7FIHVWWR7GMPSVN63ZDKB54MGCUGKZISMYVC`](https://stellar.expert/explorer/testnet/contract/CBEKQA2IRT6UGTTHQNOM7FIHVWWR7GMPSVN63ZDKB54MGCUGKZISMYVC) |
| Rooms | [`CCUR674IMBW4SCWJBSIECTTBJ2QDKIJ43BXLBZFGRU4KPNHG2HNO5QXW`](https://stellar.expert/explorer/testnet/contract/CCUR674IMBW4SCWJBSIECTTBJ2QDKIJ43BXLBZFGRU4KPNHG2HNO5QXW) |
| Rooms before Dec 24, 02:10 UTC | [`CD6KE3NFWY4GN3XWNPDKO7P32L3XWTRQG3WW2CQURKFSDESGCCPFJGFE`](https://stellar.expert/explorer/testnet/contract/CD6KE3NFWY4GN3XWNPDKO7P32L3XWTRQG3WW2CQURKFSDESGCCPFJGFE) |
| Royale | [`CDCWPOGGWMPKMEGJ3TVDQ43BTPN7QLTNIVU6ZDP73GDT7PPDRZ36KFKL`](https://stellar.expert/explorer/testnet/contract/CDCWPOGGWMPKMEGJ3TVDQ43BTPN7QLTNIVU6ZDP73GDT7PPDRZ36KFKL) |
| Royale before Dec 24, 02:10 UTC | [`CAXDAAUDL7COYS55LQHRV4EIFY6ENEZW2T4DTWAH5LZZC76BLKR7GKKB`](https://stellar.expert/explorer/testnet/contract/CAXDAAUDL7COYS55LQHRV4EIFY6ENEZW2T4DTWAH5LZZC76BLKR7GKKB) |
| Season | [`CC7QCHO4JBSLOM2OILALKHYQTW66X2QKBLX7WFS4JQCB7RVYRIQW4RWV`](https://stellar.expert/explorer/testnet/contract/CC7QCHO4JBSLOM2OILALKHYQTW66X2QKBLX7WFS4JQCB7RVYRIQW4RWV) |
| Season before Dec 24, 02:10 UTC | [`CDQBEGKNXTEDDSCWWHB3CYVHQLI6QMNFBCJX5FPCSOFUOTBGWSBSZUAP`](https://stellar.expert/explorer/testnet/contract/CDQBEGKNXTEDDSCWWHB3CYVHQLI6QMNFBCJX5FPCSOFUOTBGWSBSZUAP) |
| Squads (new, Dec 21) | [`CBRMIAGFZVNCCYSUWPXVCVNPQZ64Z5CJBC7FB7GGSMDCS64AJKXRY6M2`](https://stellar.expert/explorer/testnet/contract/CBRMIAGFZVNCCYSUWPXVCVNPQZ64Z5CJBC7FB7GGSMDCS64AJKXRY6M2) |
| Quick bout (new, Dec 24) | [`CCNE6RDO6H6MYX3X22GM7I3XLTL75T3754SV3GNPAJG2LZSMZL6FNPEP`](https://stellar.expert/explorer/testnet/contract/CCNE6RDO6H6MYX3X22GM7I3XLTL75T3754SV3GNPAJG2LZSMZL6FNPEP) |
| Reflector v7 CEX/DEX feed (not ours) | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |
| Reflector v7 FX feed (not ours) | [`CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |
| drand beacon, from Lathra (another entry of ours) | [`CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7`](https://stellar.expert/explorer/testnet/contract/CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7) |
| OZ WebAuthn verifier (not ours) | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |
| Demo squad vault "Iron Lotus" (2-of-3) | [`CB4GWBDOCXPRJPFVBALBRFVDLVV7UEBXBJ2V6RDE2WAMVVHICPKQJSZE`](https://stellar.expert/explorer/testnet/contract/CB4GWBDOCXPRJPFVBALBRFVDLVV7UEBXBJ2V6RDE2WAMVVHICPKQJSZE) |

Until Dec 24, 02:10 UTC the game ran on the first Clash, Rooms, Royale and Season. Everything that began there ended and paid there, its history and links still open in the app, and XLM left in an old room wallet can be taken back on the Me page. Numbers on the new contracts start at 1000. The Squads contract stayed the same. Squads used to be a JSON file on the server. That registry is now called v1: its squads were moved into the Squads contract at deploy, which checked each vault's three keys and its threshold on chain, and old `/squads/<v1 id>` links still open them.

**Storage paid ahead, Dec 22 2026:** for one day testnet's storage was very dear. A new 1 KB entry for 30 days went from 10 XLM at 10:08 UTC to about 190, because testnet held more data than its target of 7 GB. At 18:40 UTC, [ledger 6388230](https://horizon-testnet.stellar.org/ledgers/6388230), testnet raised that target to 9 GB, and the price fell to 0.20 XLM. It can come back when testnet holds 9 GB; it held 7.26 that evening and was growing fast. So `pnpm extend:storage --send` paid the rent ahead from outside, as far as the network allows. These now live into June 2027: the five contracts, the rooms, the bots' records, the demo vaults and the accounts that hold their keys. A write tops Clash, Rooms and Royale up again from May 20 2027 at the earliest, Season and Squads from Apr 23, because those two keep 60 days instead of 30. The four contracts of Dec 24 were paid ahead the same way on that day, and at 04:06 UTC everything named here again, until June 19 2027 or later. All 123 transactions, the first 78 from the dear morning, are in [`deployments/storage.json`](deployments/storage.json); `pnpm extend:storage` without `--send` prints today's dates and cost. A new player's own storage is paid when they play. If that gets dear again, the relay and the keeper get themselves more free testnet XLM when a call needs it, which is tested up to 4,000 XLM for 1 KB over 30 days, about 20 times the highest price of that day ([table](TESTING.md#when-testnet-storage-gets-dear)).

## Screens

Taken on Dec 31, all from the live page except the squad's chat, which is from our own test of the same commit. Every fight, quick bout, squad and royale in them is on Stellar testnet. "Demo" and "Test" mark our own accounts, "Bot" a house bot.

| Landing | Home |
|---|---|
| ![Landing page with the live fight in the hero](docs/screens/landing.jpg) | ![Home: the coin's live chart above Up and Down, and the fight that is on](docs/screens/home.jpg) |
| **How a bout ends** (the prices the contract stored) | **A stable (squad) and its vault** |
| ![A decided fight: the winner in the ring, the other one thrown out, and both coins' moves](docs/screens/clash-result.jpg) | ![A squad's vault: 7 XLM, two demo players and one house bot hold a key each, any two of them move it](docs/screens/squad.jpg) |
| **A quick bout, in the middle of the drawn minutes** | **The same bout, paid** |
| ![A quick bout: XLM against ATOM over five real minutes of Dec 30, the higher line wins](docs/screens/quick.jpg) | ![A quick bout's end: a test guest without a passkey won, 4 XLM paid out, the higher line won](docs/screens/quick-result.jpg) |
| **Squad against squad** | **Royale** |
| ![A war between two squads, 4 XLM paid out to the winner's vault](docs/screens/war.jpg) | ![A royale: the last one standing took 2 XLM, the other one sits outside](docs/screens/royale.jpg) |
| **Play** | **A room** |
| ![Play: fight, quick, rooms, royale and squads side by side](docs/screens/play.jpg) | ![A room for SOL: the live chart, and how much is in on Up and on Down](docs/screens/room.jpg) |
| **The banzuke (ranks) of this week** | **Pick a fight** |
| ![The banzuke of Dec 24 to 31, 48 minutes before it closes: a pot of 40 XLM, 20, 12 and 8 for the first three, all three our own demo accounts](docs/screens/season.jpg) | ![Pick a fight: the coin's live chart, the average that decides, Up or Down, and the stake](docs/screens/fight.jpg) |

On a phone:

| Home | A live fight | How it ends | A quick bout, paid | Squad | Its chat: the vault votes | Royale | Play | Rooms |
|---|---|---|---|---|---|---|---|---|
| ![Home on a phone](docs/screens/home-phone.jpg) | ![A live fight on a phone](docs/screens/clash-live-phone.jpg) | ![A decided fight on a phone](docs/screens/clash-result-phone.jpg) | ![A quick bout's end on a phone: a test guest won, 4 XLM paid out](docs/screens/quick-result-phone.jpg) | ![A squad's vault on a phone](docs/screens/squad-phone.jpg) | ![A squad's channel on a phone: another squad challenges it, and two of three keys say yes](docs/screens/squad-chat-phone.jpg) | ![A decided royale on a phone](docs/screens/royale-phone.jpg) | ![Play on a phone](docs/screens/play-phone.jpg) | ![The rooms on a phone](docs/screens/rooms-phone.jpg) |

The landing page, the colours (black, electric cyan `#19E6F5`, rice white for the rival, straw gold for winners) and the art are Dohyo's own, with the young wrestler Kaji as mascot ([docs/ART.md](docs/ART.md)).

## What's real, and what's not

| Part | Honest answer |
|---|---|
| Contracts, stakes, payouts, prices, randomness | Real, on Stellar testnet, in testnet XLM. The WASM built from this repo hashes to what is deployed |
| Your account | A passkey protects an OpenZeppelin smart account. A Quick guest uses a temporary testnet key. The server sponsors approved calls. Passkey players see a fee estimate while signing |
| **Iwao, Kashi and Sugi** | House bots run by this server, each with its own testnet XLM. Every fight, seat and profile they are in carries a "Bot" or "Bots" tag, from a flag on the Season contract. The first season has the same three accounts as Talos, Milon and Atalanta. They pick a side at random, see nothing you can't, earn no points and can't win the pot. Between other people's fights two of them fight each other, on our public server around the clock through Jan 31, 2027, so whoever comes finds a fight that runs. Where the app counts fights, these are counted apart. They stop while one of the two can spend less than 300 XLM, which `/health` says, and while testnet storage is so dear that opening one costs more than 1 XLM, as it was on Dec 22 until 18:40 UTC; Home then shows the last real result |
| **Players tagged "Demo" or "Test"** | Accounts we made ourselves, in our test runs (`pnpm demo`, `pnpm solo`, `pnpm test:browser`) and when we tried the game as a judge would. Their transactions are real; they are not other people. We know of no outside players yet |
| Gold and currencies | Reflector often publishes the same price for them twice: on Dec 21 to 22 gold tied in 99 of 100 five-minute rounds. Once an hour the server measures the last day, and a coin is offered only at lengths where fewer than 1 in 5 rounds tied; the relay refuses the rest. That is this app's rule, not the contract's: a call sent without our relay still goes through |
| Squad keys since Dec 31 2026 | This server seats at most one bot. A person must sign every vote. A bot can co-sign fights up to the larger of 2 test XLM or 10% of the vault over 24 hours. Larger stakes and payouts require two member keys. In a solo squad the founder holds both. The contract enforces two signatures, while the server enforces the bot limit |
| Old squads with two house bots | The server still holds enough keys to move those vaults. Its bots refuse fights and co-sign a payout to the remaining member’s own seat wallet after that member requests it and signs with their passkey. Plain-key script seats have no passkey recovery. [Details](SECURITY.md#accounts-and-keys) |
| The moving line during a fight | The ring and lines use a five-minute volume-weighted estimate from Coinbase, then move to Reflector’s prices. A change of leader is called out after payout. Across 11 recorded fights the old line and the new estimate each disagreed with the contract 0 times. The last trade disagreed twice |
| Chat, names, cheers, viewer counts, half-signed votes | Off chain, on the Dohyo server, and labelled so where you type. Chat and names are signed by the player, and [anybody can check it](docs/SOCIAL.md#check-it-yourself). A vote counts only signatures by keys in the vault, checked as they come in. A fresh server starts without them; the squads, fights and scores are read from the chain |
| AI coach (Claude Haiku) | Needs `ANTHROPIC_API_KEY` and `COACH_DAILY_USD`, the dollars it may spend a day. Without both the coach sheet says "Setup required" and nothing else changes |
| Unaudited | Yes. Testnet only |

**Left out:** a Zenex Pro leg (Zenex lists only mainnet deployments, and a mock would be fake), rooms that bet on a price band (they need a new Rooms contract), and one-minute fights (Reflector publishes a price every five minutes).

## Check it yourself

```bash
pnpm check:squads    # count house seats on testnet, default cutoff ledger 6528674
pnpm check 1         # recalculate Clash #1 from Stellar testnet
pnpm verify          # every recorded transaction, on Horizon
pnpm test            # SDK, server and web unit tests
pnpm test:contracts  # contract tests, against the real Reflector and beacon WASM (needs Rust)
pnpm test:testnet    # reads the live contracts, Reflector and drand
pnpm test:browser    # one browser through a settled squad fight and withdrawal
pnpm solo            # CLI run with one passkey, one second key and one bot
```

Use `pnpm check:squads --after 6528674` to set the cutoff. It reads every squad, including rehearsals, the [published bot accounts](deployments/server-accounts.json) and both Season registers. It compares the squad’s creation time with the ledger’s close time. A “member's second key” label comes from the seat name and matching public key. It adds nothing to the house count. Exit 1 means a later squad has at least two house seats. Exit 2 means the check could not finish.

[JUDGES.md](JUDGES.md) is a five-minute tour and [TESTING.md](TESTING.md) lists every test. Where GitHub Actions is available, CI runs the contract tests, the unit tests, the typecheck, the web build and the Docker image on every push to main ([ci.yml](.github/workflows/ci.yml)). It passed on Dec 31 at [`f9ab0ce`](https://github.com/nickthelegend/dohyo/actions/runs/52877359470): 102 contract and 601 unit tests. The testnet replays are [here](TESTING.md#replaying-the-bells-and-checking-results).

## Running it other ways

| You want | Do this |
|---|---|
| A fixed port | `DOHYO_PORT=8080 pnpm start` |
| The AI coach | `ANTHROPIC_API_KEY=… COACH_DAILY_USD=0.50 pnpm start`. It is for signed-in players and stops at that amount each day, at $4 at the latest |
| No house bots | `DOHYO_HOUSE=off pnpm start` |
| House bots that fight each other with nobody watching, through a day in UTC | `DOHYO_HOUSE_ALWAYS_UNTIL=2027-01-31 pnpm start` |
| Weekly testnet prize | Our keeper adds a fixed `DOHYO_WEEKLY_XLM` (default 100 test XLM, 0 disables it) once if the running pot is below that amount. It checks the Season pot and sponsor list every five minutes and at rollover. Keep the same keeper account across restarts and replicas. |
| Your own relay and keeper accounts | `stellar keys generate agon-relayer --network testnet --fund`, the same for `agon-keeper`, then `pnpm server:env`. It writes the gitignored `apps/server/.env` and prints no secrets |
| Hot reload while you change the web app | `pnpm run server` (port 8787) and `pnpm dev` (port 5190). To move them: `DOHYO_SERVER_PORT=8797 pnpm run server` and `DOHYO_WEB_PORT=5191 VITE_DOHYO_SERVER=http://localhost:8797 pnpm dev` |
| Three browsers playing each other | `pnpm demo`, with Dohyo running |
| To rebuild or redeploy the contracts | Rust with the `wasm32v1-none` target and the Stellar CLI (30.1), then `pnpm build:contracts` and `pnpm deploy:testnet` |

Keep the `run` in `pnpm run server`: plain `pnpm server` is a command of pnpm's own and starts nothing.

`agon`, the old name, stays in the contracts and the tags they check signatures against, in what a browser has saved, and in data files, because changing it there would break what people have signed or saved. Settings called `AGON_…` still work.

## Putting it online

For the guest flow, roll out the server and rebuilt SDK before the page. Forward `POST /relay/quick` under the same API base as `/relay` (normally `/api`). Keep the testnet house and keeper enabled. Check that `/health` reports a ready house. There is no contract or key migration.

[dohyo-stellar.vercel.app](https://dohyo-stellar.vercel.app) is the page on Vercel, with its server on a small machine of ours. To host your own:

- **Everything in one container:** `docker compose up --build`. It serves the app, the API, the keeper and the bots on port 5190 and keeps its keys and data in the `agon-data` volume. Passkeys need HTTPS on any address other than localhost, so put a TLS proxy in front and set `DOHYO_PROXY=on`.
- **Page and server apart:** `bash deploy/page.sh <new folder> <server address> <page address>` builds the page of the commit that is checked out, looks through it for keys, and says how to upload it. [deploy/docker-compose.yml](deploy/docker-compose.yml) runs the server alone, behind Traefik. The server has to know the page's address (`DOHYO_ORIGINS`), and passkeys belong to that address for good. `npx tsx e2e/as-online.ts <page folder> -- <test>` runs any browser test at that address before the page is there.

## Layout

```
contracts/clash      1v1 escrow, settled by Reflector              18 tests
contracts/rooms      Up/Down rounds, room wallet, leaderboard      13 tests
contracts/royale     drand-dealt knockout                          13 tests
contracts/season     weekly points, prize pot, payouts             22 tests
contracts/squads     squad registry, invites, vault deployer       12 tests
contracts/quick      a bout on a piece of the last day, by drand       24 tests
packages/sdk         @dohyo/sdk: typed reads and builders, oracle, drand, relay helpers, events
apps/server          serves the app; fee relay, keeper, house bots, squad votes and pairing, chat, cards, coach
apps/web             React and Vite app
scripts              start, deploy, proof, Horizon check, solo run, squad against squad, season close
e2e                  one-person and three-player browser runs, screenshots
docs                 FEATURES.md, QUICK.md, SOCIAL.md, ART.md, screens/
```

## What is reused, and from where (disclosure)

Only work from Dec 14 2026 to the deadline, Jan 1 2027, should be scored. Dohyo was written in this window, in this repo. What came from elsewhere:

- **Our own earlier code: Clashy** (a trading game of ours on Solana and Base; MIT, same author). Dohyo's web app began as a port of its screens and component kit: the app shell, the stake and coin pickers, the fight, result, room, squad, profile and ranking screens, the name picker and the chat bubbles. On Dec 22 and 23 the screens were recomposed around Dohyo's own scenes; the landing page, the colours and all art are Dohyo's own. Its ideas (one against one, a royale, squads with a shared chest and a chat, squad wars, calls, practice games) inspired Dohyo's modes. Copied as they were: the emoji list prepared from [emojibase-data](https://github.com/milesj/emojibase) (MIT) with `jumbo` and `backspace` ([`chat/stickers.ts`](apps/web/src/chat/stickers.ts)), and the odds `phi`, `pTouch`, `pStay` and the mines formula ([`games/odds.ts`](apps/web/src/games/odds.ts), [`games/rules.ts`](apps/web/src/games/rules.ts)). **Not reused:** its contracts, server or art.
- **Coinbase's public market data** draws the live line between two Reflector prices and runs the practice games. It never decides a fight: only Reflector does, on chain.
- **Lathra's drand beacon contract** (`CDZBPW…3ZD7`, another Full Orbit entry by the same team) verifies drand quicknet BLS signatures on chain. Royale calls it; Dohyo does not redeploy it.
- **OpenZeppelin stellar-accounts** (smart account WASM, WebAuthn verifier, threshold policy) and **smart-account-kit 0.11.1** for passkey accounts, session-key context rules and the 2-of-3 vaults.
- **Reflector v7** price feeds; **drand quicknet** randomness.
- **Art generated with ChatGPT.** Every picture in the app was drawn for Dohyo with ChatGPT's image model on Dec 23. The game's first, Greek look was made with OpenAI's image model through the Codex CLI and ChatGPT between Dec 17 and 22; no page uses it any more. Art direction and how the app's files are made: [docs/ART.md](docs/ART.md); the earlier prompts: [apps/web/public/art/PROMPTS.md](apps/web/public/art/PROMPTS.md). Coin marks are the real projects' marks ([credits](apps/web/public/coins/CREDITS.md)). Nothing is copied from reference sites.

## Security

[SECURITY.md](SECURITY.md) has the full picture. In short: settlement reads prices on chain, a missing price or an absent rival refunds the stake, the relay pays fees only for Dohyo's contracts, XLM transfers and account setup, session keys can only call Rooms, and the attack tests cover copied invites, double seats, early or double payouts and house bots trying to score.

## Every recorded transaction

`deployments/` holds the full list, most of it in `proof.json`. The three-player demo runs from Dec 17, 18 and 24 are below, step by step.

<details>
<summary>The three-player demo runs, transaction by transaction</summary>


`pnpm demo` drives three real browser contexts (Ada, Bo, Cy). Each has its own virtual WebAuthn authenticator and passkey smart account, funded by Friendbot. They play a full Clash, a Rooms round (Ada bets with a session key, Bo with his passkey), a 3-fighter Royale, and a squad that deploys a 2-of-3 vault, funds it and opens a clash from it with two passkey signatures. Dohyo's keeper (`apps/server/src/keeper.ts`) then makes the permissionless settle/start/advance calls on time.

Demo run: Dec 17 2026, 15:22 to 15:40 UTC. Players in the second run: Ada `CB63TYEG…ER6U6`, Bo `CAMMWIPI…LE7`, Cy `CBWTIDNA…NSAC`. `pnpm proof` lists every Dohyo contract event's transaction, and `pnpm verify` checks each hash on Horizon: **43/43 successful**.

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

## License

MIT. Copyright (c) 2026 Nivesh Gajengi.
