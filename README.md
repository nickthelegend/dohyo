# Dohyo
[![CI](https://github.com/nickthelegend/dohyo/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nickthelegend/dohyo/actions/workflows/ci.yml) [![Security scan](https://github.com/nickthelegend/dohyo/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/nickthelegend/dohyo/actions/workflows/codeql.yml) [![813 tests](https://img.shields.io/badge/tests-813-blue)](#tests) ![Stellar testnet](https://img.shields.io/badge/Stellar-testnet-161616) [![MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**Sumo on live prices. Your coin pushes. Theirs pushes back.**

Pick a coin and Up or Down. Your wrestler pushes while your call beats your rival's, and whoever is ahead at the bell throws the other out of the ring and wins the pot, paid by a Stellar contract that reads the prices itself.

**For friends and group chats who argue about which coin does better.** What's new: you meet one rival with the same stake and watch the live price push one of you out of the ring. Nobody submits the result: the contract works it out from prices.

**Play it now: [dohyo-stellar.vercel.app](https://dohyo-stellar.vercel.app)**. It runs on Stellar testnet with test XLM, which is free and worth nothing.

Dohyo was called Agon until Dec 22. The older contracts still carry that name.

![A live fight of two house bots, 52 seconds before the bell: Kashi says SOL goes down, Iwao says LINK goes up, and Iwao is ahead. One line each, and the winner gets 2 XLM](docs/screens/clash-live.jpg)

## For judges

| Question | Where to look |
|---|---|
| Try it | Open [Live](https://dohyo-stellar.vercel.app/play/live) and press **Fight**. A bot picks another coin, both race for 60 seconds on live prices, and the contract pays. Allow a minute and a half, with no wallet setup or real money. |
| What runs on Stellar | Dohyo has [six current game contracts on testnet](#contracts-on-testnet), and one more that only old links still use. Open [Clash](https://stellar.expert/explorer/testnet/contract/CAVIEZYJ6XE44MIRV4MRI6VYCIG63RLTEQZ6QRM2I26UWJFF2VG46RFR) for live fights. |
| Working tests | [813 cases](TESTING.md) include 124 contract, 651 unit and 38 live tests. Run `pnpm test` for the unit suites or see [all commands](#tests) and [CI](.github/workflows/ci.yml). |
| Proof | Run `pnpm verify` to check every entry in the [proof list](#proof) for success on Horizon. |
| Innovation | A price bet as a one-against-one sumo bout. We [measured that late picks win](#fair-bells), so entry closes four minutes before the opening bell. In a [Live bout](docs/LIVE.md) both picks are locked on Stellar before the opening price is signed, and the ring moves by the very prices that the contract pays by. |
| Who needs it | Friends and group chats who argue about which coin does better. A [house bot](#try-it) takes the fight when nobody is there. [What players do today](#who-needs-it). |
| Not real yet | [Dohyo uses test XLM and has had no security audit](#whats-real-and-whats-not). We know of no outside players yet. |
| Built since December 14 | The [first commit](https://github.com/nickthelegend/dohyo/commit/bf680a29171cd894bc6eff61909ed56e376978a6) dates to Dec 17, 2026, with 893 commits through `ccf13bb`. [Reuse](#what-is-reused-and-from-where-disclosure) includes Clashy screens and formulas, Lathra’s beacon and OpenZeppelin accounts. |

## Who needs it

- **People like this bet.** Up-or-down markets on coin prices matched $1.12 billion on Polymarket in March 2026 alone, says [Bitquery's count of the ledger](https://www.bitquery.io/investigations/polymarket-five-minute-casino).
- **And they leave.** By the same count, 3.6% of February's players were still betting in August. There you bet against a crowd you never see.
- **Our idea.** People come back for people. So here you have one rival with a name, a chat, a squad that shares a vault, and a weekly ranking nobody can edit. We haven't proven that it keeps players.
- **Who.** Friends and group chats who already argue about which coin does better.
- **How it could earn.** A small part of each pot. Today the contracts take nothing. Betting with real money needs a licence in most places, so that question comes before a mainnet.
- **Where it stands.** On testnet, with house bots and our own test players. We know of no outside players yet.

## Try it

You need Node 22.13 or newer, pnpm 10 and Chrome. No keys, no `.env`, no second person, no real money.

```bash
git clone https://github.com/nickthelegend/dohyo && cd dohyo
pnpm start
```

Open the address it prints (`http://localhost:5190`, or the next free port).


**The real fight, about 13 minutes:**

1. Press **Open app**. A short look around starts; **Skip** closes it.
2. Press **Fight Iwao (bot)**, pick a name and approve the passkey prompts. That makes your testnet account, fills it with free testnet XLM, opens a 2 XLM fight and stakes your corner. It takes about 30 seconds.
3. Iwao, a house bot with its own testnet XLM, takes the other corner, usually within fifteen seconds. The opening bell usually rings five to ten minutes after you press the button. Entry closes [at least four minutes before it](#fair-bells). Then the two lines race for five minutes.
4. About 30 seconds after the bell, Reflector's price lands on chain, the contract pays the winner and the result screen offers a rematch.

The default fight lasts five minutes because Reflector's testnet feeds publish one price every 300 seconds. The one-minute [Live bout](#the-live-bout) has its own signed prices. You can also watch on Home. When nobody is fighting, it shows the last result.

**Try Live without an account.** Choose **Play**, then **Live**, a coin and **Fight**. A house bot picks another coin within seconds, and [both race for a minute](#the-live-bout). The tab makes a temporary Stellar testnet key. Friendbot funds it and the server sponsors the call. Keep the tab open. After the bout, **Save it with a passkey** moves the available test XLM into a smart account. The original bout stays under its opening address.

**Start a squad.** Pick **Squads**, name it and press **Start squad**. On a phone, open **Fill the seats**. Press **Seat one house bot**. Choose **Copy the invite link** for a friend, or **Play alone** for an immediate third seat. You can also invite two friends without a bot.

**Play alone** makes a new key for this squad in this browser. Friendbot funds it. You still have one person. Whoever has this browser and your passkey controls the vault. Keep this site's storage intact. A synced passkey cannot recover a lost second key.

Fund the vault with 5 test XLM. Propose a 2 XLM fight and sign by passkey. Within its daily limit the bot co-signs. In a solo squad, for a larger fight or a withdrawal, review the vote and tap **Sign with second key** after your passkey. **Withdraw all test XLM** pays your seat wallet.

**Check it yourself.** In **Details**, press **Check it yourself** on a finished Clash or Live bout. The browser reads the prices that decided it from Stellar and recomputes both moves and the result. In a terminal, run `pnpm check 1` for Clash or `pnpm check GC37ZRDZRXJ5QTCWD3W5HI5EMNUPGF2VKWNJMBICLIXOXDWEUMMACVJ4:1` for a paid Live bout of ours. [82 recorded results matched](TESTING.md#replaying-the-bells-and-checking-results). Four cancellations had no prices.

Ctrl-C stops everything. The initial start takes longer because it installs the packages, builds the web app and funds its own testnet accounts.

## Fair bells

Reflector's price at a bell is not the last trade. It is the volume-weighted average of the five minutes before it ([its node's own code](https://github.com/reflector-network/reflector-node)). So the opening price starts to show before the bell rings, and someone who joins late can pick the side that is already ahead. In a week of Coinbase candles, using five-minute averages to approximate the oracle, that strategy won about 70% of the time at the bell, 63% one minute before it, and 49% four minutes before it: a coin toss.

For live games, entry closes at least **four minutes before the opening bell**, including for house bots. The app, bots and fee relay enforce this rule. The replacement contracts enforce it on chain. A later call is refused on chain with `BellTooClose`, whoever pays for it ([one that we sent 3 min 46 s before its bell, past our server](https://stellar.expert/explorer/testnet/tx/4b0d8c94edd6524892089f8728b618e1249c0b07e208dcdd87c3c5e256f6b685)). The older contracts lack this rule. Games opened there finished there. The chart estimates the average from Coinbase trades until Reflector supplies the official price. `pnpm late-pick` repeats the measurement ([results](TESTING.md#what-a-bells-price-is)).

## The Live bout

*Added after the event's deadline, on January 2, 2027. [The repo at the deadline](https://github.com/nickthelegend/dohyo/tree/ba5f1f3) has the first quick bout in its place.*

Both coins race for 60 seconds on live exchange prices, and nothing in it is random. You pick a coin, and your rival, a friend or a house bot, picks another one that you see at once. Only when both picks are on Stellar does the contract set the start, 10 to 12 seconds later by the ledger's time. So nobody picks knowing the opening price.

**Where the price comes from.** Reflector's testnet feed has one price every five minutes, too slow for this. Three reporters each watch one exchange (Kraken, OKX, Gate) and sign every second what it shows. Whoever finishes the bout brings the signed prices of its first and last second, and the contract checks the signatures, works out both moves on each exchange, and takes the middle one of the three. **We run all three reporters.** One wrong exchange can't decide a bout and nobody else can make up a price, but you do have to trust us. That is fit for test XLM and not for real money.

**What the bot goes by.** It takes the coin that did best in the last minute, never yours, and says so on the screen. That is no obvious advantage: on a recording of 15 minutes the rule won 49.2% of 1,500 overlapping tries.

If a price is missing, both stakes go back. Who can call what, and every way the stakes can leave the contract: [docs/LIVE.md](docs/LIVE.md).

## The modes

In Clash, the ring shows who is ahead. Reaching the edge never ends a fight early. Prices at the two bells decide the result.

| Mode | What you do | What the contract does |
|---|---|---|
| **Fight** | Back a coin and a direction against one rival, same stake each, 5 to 60 minutes | Reads Reflector's price at both bells and sends the winner both stakes. Ties refund both stakes, as do prices still missing after an hour |
| **Live** | Pick a coin. A bot or a friend picks another one. Both race for 60 seconds | Locks both picks, checks the signed prices of the first and the last second, and pays the better coin both stakes. Our runs took 80 seconds from the opening to the payment |
| **Rooms** | Bet Up or Down on one coin, every 5, 15 or 60 minutes | Splits the losing side among the winners, keeps the room's leaderboard |
| **Royale** | 2 to 16 fighters, one coin each: pick a free one, or let drand deal you one | Checks the drand signature on chain, then knocks out the worst coin at every bell |
| **Squads** | Three seats share a vault. Invite friends or play alone with a second key and one house bot | Deploys the vault when the third member joins. Two of three keys must sign |
| **Tournament** (the week's season) | Climb the banzuke, sumo’s ranking. The keeper can fund the weekly prize. Anyone can add test XLM. | Works out points from finished fights, pays first, second and third 50/30/20 from two hours after the week ends |

On chain and in the code a fight is called a clash. [Feature guide and checks](docs/FEATURES.md).

Also in the app: a rematch in one tap, a link that lets anyone watch a live fight and cheer or a finished one again, with its own picture in chats, room chat, and an optional AI coach that explains a fight or a price with no signing tools and instructions against picking a side.

## Proof

`pnpm verify` looks up every recorded transaction on Horizon; on Jan 1 all 836 checks were successful. Some hashes appear in both the [game records](deployments/proof.json) and the [season run](deployments/season-proof.json). The checks include [uploads and deployments](deployments/testnet.json), house exhibitions and 123 [storage payments](deployments/storage.json). The verifier skips the failed late call above, the unused Clash in deployment history and the separate rehearsal file. The [verifier](scripts/verify-horizon.ts) checks transaction status. Use the code and event records to check what each call did.

| Claim | On chain | Code |
|---|---|---|
| A Live bout is paid by the contract on prices it checks itself, 80 s after the opening | [`043c2e04…`](https://stellar.expert/explorer/testnet/tx/043c2e04806771f1f53bd6545b829b0314f0fa9278522a9b79757819e1f63e71) SOL +0.049% against XRP +0.026%, 4 XLM to the guest who had picked SOL | [`contracts/live/src/lib.rs:412`](contracts/live/src/lib.rs#L412) |
| In a fight the contract reads the oracle itself; nobody submits a price | [`a315ca8c…`](https://stellar.expert/explorer/testnet/tx/a315ca8cba33e5f6105c995662e7066945f28edcb801bbe0a179216bb0d1bece) settled fight #4 on two Reflector prices and paid the winner in the same transaction | [`contracts/clash/src/lib.rs:363`](contracts/clash/src/lib.rs#L363) |
| One person can play alone: a house bot takes your fight | [`a1496b4e…`](https://stellar.expert/explorer/testnet/tx/a1496b4e7f7c09103376b4beed9a236e62b8f04f3959d3a74f163b0ec9308c81) opened from a new passkey account, [`b6742534…`](https://stellar.expert/explorer/testnet/tx/b6742534c763cec268ecb9c956273be6d9980b0986651db4449c83f504728dd4) taken by the house bot seconds later | [`apps/server/src/house.ts:325`](apps/server/src/house.ts#L325) |
| House bots say so on chain and can't score | [`16107cee…`](https://stellar.expert/explorer/testnet/tx/16107ceea61c6e481860632bd752d31044f2c77a9c512416664df255a9c2e313) Iwao, whom you meet in the app, registered as a house bot on the Season of Dec 24 | [`contracts/season/src/lib.rs:356`](contracts/season/src/lib.rs#L356) |
| The banzuke, the week's ranking, is computed by the contract | [`c68e538d…`](https://stellar.expert/explorer/testnet/tx/c68e538d6878abf9cf71d446ad75c5a52e02709c065317f8c3f22fb88489131d) read fight #7 from the Clash contract and scored both players | [`contracts/season/src/lib.rs:373`](contracts/season/src/lib.rs#L373) |
| Anyone can add to the prize pot | [`4949d7c9…`](https://stellar.expert/explorer/testnet/tx/4949d7c986342c595dad0b34f5f18775388e55974d88b1d8945cf198431111d3) 25 XLM added to the pot on Dec 21 | [`contracts/season/src/lib.rs:489`](contracts/season/src/lib.rs#L489) |
| A finished tournament (season) pays its own top three, 50/30/20 | [`b0e6bc84…`](https://stellar.expert/explorer/testnet/tx/b0e6bc842baf7bb2e3019e511fe96abd31976ab0809bd5b2a30dd7673f2105cd) Season one paid its top three on Dec 24: 59.00, 35.40 and 23.60 XLM. All three were our own demo script's accounts, marked Demo in the app. | [`contracts/season/src/lib.rs:518`](contracts/season/src/lib.rs#L518) |
| Squads live on chain, and the contract deploys the 2-of-3 vault | [`264f3a3e…`](https://stellar.expert/explorer/testnet/tx/264f3a3ed14d4da03a33f18e69d0d47e1d64323969979460986b8bf1e2818193) seated the third member and deployed the vault in one call | [`contracts/squads/src/lib.rs:264`](contracts/squads/src/lib.rs#L264) |
| The vault moves only with two signatures | [`5084b45a…`](https://stellar.expert/explorer/testnet/tx/5084b45a4dac5fd44de32a2b90d7a539a9747f59f890626caae478c966793224) a fight opened by a vault, signed by a passkey and a house bot; [`de6b34b4…`](https://stellar.expert/explorer/testnet/tx/de6b34b42cc0ff6dd31aa7a25eb24de468218ff8572d7050eb33caf619e0d260) one signed by two passkeys | [`apps/server/src/inbox.ts`](apps/server/src/inbox.ts) (`sign`) |
| Two squads fight vault against vault | [`69c751d4…`](https://stellar.expert/explorer/testnet/tx/69c751d4dac89ae094f4bed87fac098554a3a120ce327c877af216edcc772a0d) one vault opened fight #84 for the other in the [old two-bot setup](TESTING.md#end-to-end-on-testnet), [`361deef9…`](https://stellar.expert/explorer/testnet/tx/361deef9889676e5297d7e2cbbcb68391b136ab9ba8508c3042cb6c4fbe4d2b3) the other joined, two signatures each | [`apps/server/src/matches.ts:63`](apps/server/src/matches.ts#L63) |
| A copied join signature fails for a different address | [Local contract test](contracts/squads/src/test.rs#L159). Someone with the invite link itself can still use it. | [Join checks](contracts/squads/src/lib.rs#L365) |
| Royale's deal comes from drand, checked on chain | [`9fa821eb…`](https://stellar.expert/explorer/testnet/tx/9fa821ebef897571a2302ba31ac1ecb2721d842e4d2c45e6e1b1a6c8577ca96b) drand round 34906014 verified before dealing royale #2 | [`contracts/royale/src/lib.rs:435`](contracts/royale/src/lib.rs#L435) |
| A session key can call only the Rooms contract | [`3112ebdb…`](https://stellar.expert/explorer/testnet/tx/3112ebdb25b8cde0c2ee6bed716f756510f182e2c07ef5b1976e821b16adb444) a bet with no passkey prompt | [`apps/web/src/lib/wallet.tsx:504`](apps/web/src/lib/wallet.tsx#L504) |

## Tests

After `pnpm start` has installed dependencies and built the SDK, run these from the repository root. The [813 cases](TESTING.md) include live tests that can skip when conditions change. The server suite creates testnet accounts and spends test XLM.

| Suite | Cases | Command | What it checks |
|---|---:|---|---|
| Soroban contracts | 124 | `pnpm test:contracts` | Escrow, oracle reads, signed prices, draws, vaults and payouts in the Rust test host |
| SDK, server and web | 651 | `pnpm test` | SDK results (129), server rules (321) and browser logic (201) |
| SDK on testnet | 16 | `pnpm test:testnet` | Contract events, prices and drand rounds |
| Server on testnet | 22 | `DOHYO_FOUND_SQUAD=1 pnpm --filter @dohyo/server run test:testnet` | Sign-in, squad votes and live game updates |

On every push to main and on pull requests, [CI](.github/workflows/ci.yml) runs contract and unit tests, typechecks, builds the SDK and web app, and builds and checks the Docker image. The live suites run separately.

On every push to main, and once a week, a [security scan](.github/workflows/codeql.yml) (GitHub's CodeQL) reads the TypeScript, the Rust, the Python and the workflows. A serious finding fails it until somebody has read it and [written down why it is fine](.github/scan/reviewed.json). It is a scanner, not an audit.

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
| Live bout (new, added after the deadline) | [`CA2RVBJFW5JMJCYPMZZXN5JMQBITDAXJ2VEBJS56XGPY7OJBPCQUY3OC`](https://stellar.expert/explorer/testnet/contract/CA2RVBJFW5JMJCYPMZZXN5JMQBITDAXJ2VEBJS56XGPY7OJBPCQUY3OC) |
| The first quick bout (Dec 24 to Jan 1, no longer offered) | [`CCNE6RDO6H6MYX3X22GM7I3XLTL75T3754SV3GNPAJG2LZSMZL6FNPEP`](https://stellar.expert/explorer/testnet/contract/CCNE6RDO6H6MYX3X22GM7I3XLTL75T3754SV3GNPAJG2LZSMZL6FNPEP) |
| Reflector v7 CEX/DEX feed (not ours) | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |
| Reflector v7 FX feed (not ours) | [`CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |
| drand beacon, from Lathra (another entry of ours) | [`CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7`](https://stellar.expert/explorer/testnet/contract/CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7) |
| OZ WebAuthn verifier (not ours) | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |
| Demo squad vault "Iron Lotus" (2-of-3) | [`CB4GWBDOCXPRJPFVBALBRFVDLVV7UEBXBJ2V6RDE2WAMVVHICPKQJSZE`](https://stellar.expert/explorer/testnet/contract/CB4GWBDOCXPRJPFVBALBRFVDLVV7UEBXBJ2V6RDE2WAMVVHICPKQJSZE) |

The [deployment timeline](deployments/testnet.json) switches sets on Dec 24 at 02:10 UTC. The [public app switched at 02:27 UTC](TESTING.md#the-change-itself-dec-24). Existing games finished on their original contracts. History and links still work, and XLM left in an old room wallet can be taken back on the Me page. New Clash and Royale IDs start at 1000. The new Season starts at week 2973. The Squads contract stayed the same. Squads used to be a JSON file on the server. That registry is now called v1: its squads were moved into the Squads contract at deploy, which checked each vault's three keys and its threshold on chain, and old `/squads/<v1 id>` links still open them.

**Storage paid ahead, Dec 22 2026:** for one day testnet's storage was very dear. A new 1 KB entry for 30 days went from 10 XLM at 10:08 UTC to about 190, because testnet held more data than its target of 7 GB. At 18:40 UTC, [ledger 6388230](https://horizon-testnet.stellar.org/ledgers/6388230), testnet raised that target to 9 GB, and the price fell to 0.20 XLM. It can come back when testnet holds 9 GB; it held 7.26 that evening and was growing fast. So `pnpm extend:storage --send` paid the rent ahead from outside, as far as the network allows. At five seconds per ledger, the estimated expiry was in June 2027 for the five contracts then deployed, the rooms, the bots' records, the demo vaults and the accounts that hold their keys. At that pace, a write tops Clash, Rooms and Royale up again from May 20 2027 at the earliest, Season and Squads from Apr 23, because those two keep 60 days instead of 30. The four replacement contracts of Dec 24 were paid ahead the same way on that day, and at 04:06 UTC everything named here again, with estimated coverage through June 19 2027 or later. All 123 transactions, the first 78 from the dear morning, are in [`deployments/storage.json`](deployments/storage.json); `pnpm extend:storage` without `--send` prints today's dates and cost. A new player's own storage is paid when they play. If that gets dear again, the relay and the keeper get themselves more free testnet XLM when a call needs it, which is tested up to 4,000 XLM for 1 KB over 30 days, about 20 times the highest price of that day ([table](TESTING.md#when-testnet-storage-gets-dear)).

## Screens

Taken on Dec 31, all from the live page except the squad's chat, which is from our own test of the same commit. The Live bouts are from Jan 1, from our own computer before the page was online. Every fight, bout, squad and royale in them is on Stellar testnet. "Demo" and "Test" mark our own accounts, "Bot" a house bot.

| Landing | Home |
|---|---|
| ![Landing page with the live fight in the hero](docs/screens/landing.jpg) | ![Home: the coin's live chart above Up and Down, and the fight that is on](docs/screens/home.jpg) |
| **How a bout ends** (the prices the contract stored) | **A stable (squad) and its vault** |
| ![A decided fight: the winner in the ring, the other one thrown out, and both coins' moves](docs/screens/clash-result.jpg) | ![A squad's vault: 7 XLM, two demo players and one house bot hold a key each, any two of them move it](docs/screens/squad.jpg) |
| **A Live bout, 20 seconds before the end** | **The same bout, paid** |
| ![A Live bout with 20 seconds to go: you with SOL push back the bot Iwao with UNI, and both percentages move with every signed price](docs/screens/live.jpg) | ![The same bout's end: a test guest without a passkey won, and 4 XLM were paid out](docs/screens/live-result.jpg) |
| **Squad against squad** | **Royale** |
| ![A war between two squads, 4 XLM paid out to the winner's vault](docs/screens/war.jpg) | ![A royale: the last one standing took 2 XLM, the other one sits outside](docs/screens/royale.jpg) |
| **Play** | **A room** |
| ![Play: fight, live, rooms, royale and squads side by side](docs/screens/play.jpg) | ![A room for SOL: the live chart, and how much is in on Up and on Down](docs/screens/room.jpg) |
| **The banzuke (ranks) of Dec 24 to 31** | **Pick a fight** |
| ![The banzuke of Dec 24 to 31, 48 minutes before it closes: a pot of 40 XLM, 20, 12 and 8 for the first three, all three our own demo accounts](docs/screens/season.jpg) | ![Pick a fight: the coin's live chart, the average that decides, Up or Down, and the stake](docs/screens/fight.jpg) |

On a phone:

| Home | A live fight | How it ends | The bot picks its coin | Squad | Its chat: the vault votes | Royale | Play | Rooms |
|---|---|---|---|---|---|---|---|---|
| ![Home on a phone](docs/screens/home-phone.jpg) | ![A live fight on a phone](docs/screens/clash-live-phone.jpg) | ![A decided fight on a phone](docs/screens/clash-result-phone.jpg) | ![A Live bout on a phone: the bot Iwao picks its coin, and says why](docs/screens/live-pick-phone.jpg) | ![A squad's vault on a phone](docs/screens/squad-phone.jpg) | ![A squad's channel on a phone: another squad challenges it, and two of three keys say yes](docs/screens/squad-chat-phone.jpg) | ![A decided royale on a phone](docs/screens/royale-phone.jpg) | ![Play on a phone](docs/screens/play-phone.jpg) | ![The rooms on a phone](docs/screens/rooms-phone.jpg) |

The landing page, the colours (black, electric cyan `#19E6F5`, rice white for the rival, straw gold for winners) and the art are Dohyo's own, with the young wrestler Kaji as mascot ([docs/ART.md](docs/ART.md)).

## What's real, and what's not

| Part | Honest answer |
|---|---|
| Contracts, stakes, payouts, prices, randomness | On Stellar testnet with test XLM. [Build checks](TESTING.md) cover the original five contracts and the first quick bout's. For the four replacements, the switch script compared deployed code with recorded hashes. No fresh rebuild was reported for those four. |
| The Live bout's prices | Real best bids and asks of Kraken, OKX and Gate, read without a key. The three reporters that sign them are all ours, on one server. The contract checks the signatures and the time, and can't check us. If that server is down for an hour after a bout, both stakes go back |
| Your account | A passkey protects an OpenZeppelin smart account. A guest in a Live bout uses a [temporary testnet key](SECURITY.md#accounts-and-keys) that can be lost when the tab closes. The server sponsors approved calls. Passkey players see a fee estimate while signing |
| **Iwao, Kashi and Sugi** | House bots run by this server, each with its own testnet XLM. The app labels house bots using the Season register and known bot addresses. The original Season recorded the same three accounts as Talos, Milon and Atalanta. They choose randomly among eligible Clash sides, earn no points and can't win the season prize but can win fight stakes. Two bots can fight each other when no player is waiting. The [public configuration](deploy/docker-compose.yml) enables exhibitions without viewers through Jan 31, 2027. Where the app counts fights, these are counted apart. They stop while one of the two can spend less than 300 XLM, which `/health` says, and while testnet storage is so dear that opening one costs more than 1 XLM, as it was on Dec 22 until 18:40 UTC; Home then shows the last real result |
| **Players tagged "Demo" or "Test"** | Accounts we made ourselves, in our test runs (`pnpm demo`, `pnpm solo`, `pnpm test:browser`) and when we tried the game as a judge would. Their transactions are real; they are not other people. We know of no outside players yet |
| Gold and currencies | Reflector often publishes the same price for them twice: on Dec 21 to 22 gold tied in 99 of 100 five-minute rounds. Once an hour the server measures the last day, and filters new picks at lengths where at least 1 in 5 rounds tied. [Exceptions](SECURITY.md#off-chain-parts) include joins with fixed picks and stale measurements. That is this app's rule, not the contract's: a call sent without our relay still goes through |
| Squad keys since Dec 31 2026 | This server seats at most one bot. The inbox requires a member signature on every vote. A bot can co-sign fights up to the larger of 2 test XLM or 10% of the vault over 24 hours. Larger stakes and payouts require two member keys. In a solo squad the founder holds both. The vault enforces two signatures. The server enforces the bot limit |
| Old squads with two house bots | The server still holds enough keys to move those vaults. There are 49, from before Dec 31. In each of them the third seat is one of [our own test and demo accounts](deployments/script-accounts.json), and together they held 225 test XLM on Dec 31. `pnpm check:squads` reads both from testnet. No squad has been created with two bots since. The bots refuse fights and co-sign a payout to the remaining member’s own seat wallet after that member requests it and signs with their passkey. Plain-key script seats have no passkey recovery. [Details](SECURITY.md#accounts-and-keys) |
| The moving line during a fight | The ring and lines use a five-minute volume-weighted estimate from Coinbase, then move to Reflector’s prices. A change of leader is called out after payout. Across 11 recorded fights the old line and the new estimate each disagreed with the contract 0 times. The last trade disagreed twice |
| Chat, names, cheers, viewer counts, half-signed votes | Off chain, on the Dohyo server, and labelled so where you type. Players sign messages and names. Readers can [verify eligible messages](docs/SOCIAL.md#check-it-yourself). A vote counts only signatures by keys in the vault, checked as they come in. A fresh server starts without them; the squads, fights and scores are read from the chain |
| AI coach (Claude Haiku) | Needs `ANTHROPIC_API_KEY` and `COACH_DAILY_USD`, the dollars it may spend a day. Without both the coach sheet says "Setup required" and nothing else changes |
| Unaudited | Yes. Testnet only |

**Left out:** a Zenex Pro leg (Zenex lists only mainnet deployments, and a mock would be fake), rooms that bet on a price band (they need a new Rooms contract), and one-minute fights on Reflector (it publishes a price every five minutes; the Live bout has its own signed prices).

## Check it yourself

```bash
pnpm check:squads    # count house seats on testnet, default cutoff ledger 6528674
pnpm check 1         # recalculate Clash #1 from Stellar testnet
pnpm verify          # check the proof entries on Horizon
pnpm test            # SDK, server and web unit tests
pnpm test:contracts  # contract tests, against the real Reflector and beacon WASM (needs Rust)
pnpm test:testnet    # reads the live contracts, Reflector and drand
pnpm test:browser    # one browser through a settled squad fight and withdrawal
pnpm solo            # CLI run with one passkey, one second key and one bot
```

Use `pnpm check:squads --after 6528674` to set the cutoff. It reads every squad in the configured registry, the [published bot accounts](deployments/server-accounts.json) and both Season registers. It compares the squad’s creation time with the ledger’s close time. A “member's second key” label comes from the seat name and matching public key. It adds nothing to the house count. Exit 1 means a later squad has at least two house seats. Exit 2 means the check could not finish.

[JUDGES.md](JUDGES.md) gives a short tour. [CI passed on Dec 31 at `f9ab0ce`](https://github.com/nickthelegend/dohyo/actions/runs/52877359470). See the [testnet replays](TESTING.md#replaying-the-bells-and-checking-results).

## Play from your own code

```bash
npm install dohyo-sdk @stellar/stellar-sdk
node node_modules/dohyo-sdk/example.mjs         # works out Clash 1 again from Stellar
node node_modules/dohyo-sdk/example.mjs play    # plays one with a new test wallet
```

[`dohyo-sdk`](https://www.npmjs.com/package/dohyo-sdk) is this repository's [`packages/sdk`](packages/sdk/npm/README.md): every mode's client, drand rounds, passkey accounts and the check of a finished fight.

## Run it your way, or host it

[docs/RUNNING.md](docs/RUNNING.md): fixed ports, the AI coach, no house bots, your own relay, rebuilding the contracts, Docker, and how our page and server go online.

## Layout

```
contracts/clash      1v1 escrow, settled by Reflector              18 tests
contracts/rooms      Up/Down rounds, room wallet, leaderboard      13 tests
contracts/royale     drand-dealt knockout                          13 tests
contracts/season     weekly points, prize pot, payouts             22 tests
contracts/squads     squad registry, invites, vault deployer       12 tests
contracts/live       two coins, 60 seconds, on signed prices       22 tests
contracts/quick      the first quick bout, no longer offered       24 tests
packages/sdk         @dohyo/sdk: typed reads and builders, oracle, drand, relay helpers, events
apps/server          serves the app; fee relay, keeper, house bots, squad votes and pairing, chat, cards, coach
apps/web             React and Vite app
scripts              start, deploy, proof, Horizon check, solo run, squad against squad, season close
e2e                  one-person and three-player browser runs, screenshots
docs                 FEATURES.md, LIVE.md, SOCIAL.md, ART.md, screens/
```

## What is reused, and from where (disclosure)

Only work from Dec 14 2026 to the deadline, Jan 1 2027 at 17:00 UTC, should be scored. Dohyo was written in this window, in this repo, except for one part: **the [Live bout](docs/LIVE.md) came after the deadline**, in the night to January 2. Until then its place was taken by [the first quick bout](docs/QUICK.md), which was decided by lot. [The repo as it was at the deadline](https://github.com/nickthelegend/dohyo/tree/ba5f1f3) has everything else. What came from elsewhere:

- **Our own earlier code: Clashy** (a trading game of ours on Solana and Base; MIT, same author). Dohyo's web app began as a port of its screens and component kit: the app shell, the stake and coin pickers, the fight, result, room, squad, profile and ranking screens, the name picker and the chat bubbles. On Dec 22 and 23 the screens were recomposed around Dohyo's own scenes; the landing page, the colours and all art are Dohyo's own. Its ideas (one against one, a royale, squads with a shared chest and a chat, squad wars, calls, practice games) inspired Dohyo's modes. Copied as they were: the emoji list prepared from [emojibase-data](https://github.com/milesj/emojibase) (MIT) with `jumbo` and `backspace` ([`chat/stickers.ts`](apps/web/src/chat/stickers.ts)), and the odds `phi`, `pTouch`, `pStay` and the mines formula ([`games/odds.ts`](apps/web/src/games/odds.ts), [`games/rules.ts`](apps/web/src/games/rules.ts)). **Not reused:** its contracts, server or art.
- **Public market data of Kraken, OKX and Gate** decides the Live bout, through our reporters. **Coinbase's** draws the live line between two Reflector prices and runs the practice games. Coinbase never decides anything: in a fight, a room and a royale only Reflector does, on chain.
- **Lathra's drand beacon contract** (`CDZBPW…3ZD7`, another Full Orbit entry by the same team) verifies drand quicknet BLS signatures on chain. Royale calls it, and so did the first quick bout. Dohyo does not redeploy it.
- **OpenZeppelin stellar-accounts** (smart account WASM, WebAuthn verifier, threshold policy) and **smart-account-kit 0.11.1** for passkey accounts, session-key context rules and the 2-of-3 vaults.
- **Reflector v7** price feeds; **drand quicknet** randomness.
- **Art generated with ChatGPT.** The sumo illustrations were made for Dohyo with ChatGPT's image model. The game's first, Greek look was made with OpenAI's image model through the Codex CLI and ChatGPT between Dec 17 and 22; no page uses it any more. Art direction and how the app's files are made: [docs/ART.md](docs/ART.md); the earlier prompts: [apps/web/public/art/PROMPTS.md](apps/web/public/art/PROMPTS.md). Coin marks are the real projects' marks ([credits](apps/web/public/coins/CREDITS.md)). Nothing is copied from reference sites.

## Security

[SECURITY.md](SECURITY.md) covers relay rules, Rooms session keys and tests for copied signatures, double seats, repeat payouts and bot scoring. Settlement reads prices on chain. An unmatched Clash can be cancelled. An unmatched [Live bout](docs/LIVE.md#every-way-money-can-leave-the-contract) stays open until its owner takes the stake back.

## Demo transactions

[Three-player runs](docs/TRANSACTIONS.md) show the steps and transaction links. The [proof table](#proof) explains which records the verifier checks.

## License

MIT. Copyright (c) 2026 Nivesh Gajengi.
