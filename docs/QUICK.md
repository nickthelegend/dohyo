# The quick bout

Pick a coin. Somebody else, or a house bot, puts in the same stake on another coin. Only then does a public random number draw five real minutes of the last day, and whether the bigger **rise** or the bigger **fall** wins them. Both coins' prices come from Reflector, and the winner is paid in the same call.

It is luck, 50:50, and ties refund both stakes. Quick counts for no season, no rank and no streak. The contract is [`contracts/quick`](../contracts/quick/src/lib.rs).

## A guest bout

Press **Fight** when the house is ready. The tab makes a temporary testnet account, asks Friendbot for test XLM, signs the Quick call and asks the relay to pay its fee. Reloading the tab brings back the bout. Keep it open until you save. If nobody joins, you can take your stake back.

After the bout, **Save it with a passkey** creates an OpenZeppelin smart account and moves the available test XLM there. Fees and a reserve stay out of the transfer. The local activity entry links back to the original bout. Its player on Stellar stays the same. **Again** starts the next bout with the same test key. A challenge for a friend uses the passkey flow.

In **Details**, **Check it yourself** reads the Quick contract from Stellar. A fall reverses both price moves. A tie returns both stakes. Without four prices there is no score to verify. [See the testnet runs and commands.](../TESTING.md#quick-as-a-guest)

## Why you pick only a coin

The past day is public. If only the minutes were drawn, whoever studies yesterday's prices would pick better than whoever doesn't. `pnpm quick-edge` measures that with Reflector's own prices, no key needed. On Dec 24 2026 it read 2,015 bells in a row, Dec 17 to 24, for eight coins, and asked once an hour how often the best pick would have won if the five minutes came from the 20 hours before:

| Rule | Best pick wins, median | At worst |
|---|---|---|
| One coin, up against down | 55.0% | 61.3% |
| Two coins, both up | 56.7% | 61.3% |
| Any two sides | 57.5% | 62.5% |
| Any two sides, best of three pieces | 61.2% | 68.4% |
| Any two sides, best of five pieces | 63.9% | 72.5% |
| Picks hidden, against a random one | 53.3% | 56.1% |
| **Coin against coin, the number draws rise or fall as well** | **50%** | **50%** |

The last row isn't a measurement, it follows from the rule: turning "rise" into "fall" turns the sign of both scores, so the same five minutes are won once by each player unless the moves tie. Knowing the prices doesn't help. A test runs all 240 pieces of a real day in both directions, for every pair of four coins, and checks that the winner reverses or both outcomes tie.

## Which number, and which bits of it

- `join` fixes the drand round, from the ledger's own time and never from the caller: the fourth after the current one, which drand publishes 10 to 12 seconds later. `join` also fixes the 20-hour window of the 240 pieces of five minutes up to the bell before the last one.
- The round goes through [Lathra's beacon](https://stellar.expert/explorer/testnet/contract/CDZBPWVZRELKP7FWRLJAD7G7XQXWTVUVPYEFRIFI4RSJWWXUSOOU3ZD7), which checks drand's signature on chain and keeps the result. A round that is there already is used as it is.
- The bout's number is `sha256("dohyo-quick" ‖ this contract ‖ who opened it ‖ that player's count ‖ the round's randomness)`, so bouts sharing a round have separate inputs. They can still draw the same interval and direction.
- Bytes 0 to 7 choose the piece (modulo 240). The lowest bit of byte 31 chooses rise or fall. They share no bit.
- 2^64 isn't a multiple of 240, so each of the 16 newest pieces has one number more than each of the others, one in 7 · 10^16. That can't favour a player, because in every single piece the direction decides between the two.

### Are 10 to 12 seconds enough?

Whoever knows the number while joining could pick the coin that wins. For that, the ledger's time would have to be more than 9 seconds behind the real time when the join goes in. A ledger's time is set by the validator that proposes it, together with the list of transactions in it, so a call can't slip into a ledger that was already proposed. On Dec 24, from 15:27 to 15:57 UTC, testnet's 360 ledgers were there 0.8 seconds after their own time in the median, 1.1 in 99 of 100 cases and 1.2 at the longest. drand's rounds were there 0.2 to 0.4 seconds after theirs, in a smaller sample.

At the edge: with a ledger 10 seconds behind, one join in three could be made knowing the number, and from 12 seconds on every one. A test holds that margin. The contract can't see the real time, so it can't notice a slow clock by itself; that is why the margin is several times what testnet shows.

## Every way money can leave the contract

A bout holds its two stakes and nothing else. There is no fee, no owner, no function that changes the code, and the token, the price feed, the beacon and the list of coins are fixed when the contract is made.

| When | Who gets what | Who can call it |
|---|---|---|
| The number is there and one coin went further | The winner gets both stakes | Anybody, with `finish` |
| Both coins moved exactly alike | Both get their own stake back | Anybody, with `finish` |
| An hour after the join Reflector still has no price for one end of the drawn minutes. Until then `finish` says that the price is late and changes nothing | Both get their own stake back | Anybody, with `finish` |
| Nobody brought the number for an hour after the join, and the beacon knows no round as late as ours | Both get their own stake back | Anybody, with `finish` |
| Nobody finished the bout for a day | Both get their own stake back | Anybody, with `finish` |
| Nobody has joined | The owner gets the stake back, at any time | Only the owner, with `take_back` |

Whoever calls `finish` chooses nothing: the number, the minutes, the prices and the receivers are all fixed.

**If an account can't receive** (it was closed, for example):

- When both stakes go back, the other player still gets theirs, and `finish` can be called again later for the rest.
- When it is the winner who can't receive, `finish` fails for everybody until the winner can again. The loser can't be paid in the winner's place. After a day the bout ends like any other that nobody finished: both stakes go back, the loser's too, and the winner's waits until that account can receive.

## What is left to trust, and what a loser can try

- **Waiting for the refund.** After an hour without a number both stakes go back. If the beacon knows the round, `finish` settles normally even without a signature. If it only knows a later round, drand did run, and `finish` asks for the number instead of paying back. So a loser gets the stake back only if the winner, the keeper and everybody else leave the bout alone for an hour, and nobody brings a later round to the beacon either. A `finish` that finds a price missing changes nothing, so the number it brought isn't kept. That is why our keeper then puts the round on the beacon by itself: if the price comes at the very end of the hour, even a loser who calls first pays the winner.
- **Waiting for the prices to go.** Reflector keeps its last 256 prices, which is 21 hours and 20 minutes. The oldest piece is 20 hours old at the join, so it can be read for 70 to 75 minutes after it, and every newer piece longer. So a bout that nobody finishes for over an hour can end with "no price", and both stakes go back, the loser's too. Normally nobody gets that far: on testnet a bout was finished and paid 14 to 15 seconds after the join, and our keeper, both players' pages and anybody else can do it.
- **Being quicker than Reflector.** If one of the prices isn't there yet, nobody can end the bout with that. It waits for the price for up to an hour, and if it comes, the one who won is paid. A bell that Reflector skipped never comes, because Reflector takes no older price once it has a newer one. Then both get their stake back after the hour.
- **drand, Reflector and the beacon** themselves, as in the battle royale.
- **The coins can't change.** The contract is made with a list of coins and keeps it for its whole life. If Reflector stops quoting one of them, a bout with it ends with "no price" after an hour and both stakes go back. A longer list needs a new contract.

## What happened on testnet, and what only tests have seen

**On testnet, with real transactions:** the winner is paid, the open bout is taken back, and a bout is finished without a signature because its round is on the beacon already. Every refusal a player can run into was asked of testnet too, finishing before the number is out among them.

**Only in tests, because testnet can't be made to do it at will:** both coins moved exactly alike, the price is late and is waited for, a price never comes, the number is late, the number never comes, and nobody finishes for a day. The contract's part of each runs in its own tests, on real prices of Reflector and real rounds of drand ([`contracts/quick/src/test.rs`](../contracts/quick/src/test.rs)). For the screens, a browser test changes the contract's answer on its way to the page ([`e2e/quick-ends.ts`](../e2e/quick-ends.ts)). It changes nothing on chain.

## An open bout that nobody joins

It stays open until its owner takes it back. A player has one open bout at a time and it is always the player's last one, so it can't be forgotten in a list: `take_back(player)` needs no number. Its storage is paid for 30 days. After that the network archives it, which deletes nothing: taking it back is the same call and the same button, and its fee then includes bringing the entry back.

## Many at the same moment

A Stellar transaction says beforehand which entries it writes, and fails if it turns out to write another one. A running number shared by all players would let only one new bout into each ledger. So a bout is named by who opened it and that player's own count, `(opener, n)`, and the contract writes nothing that two bouts share, except its own XLM balance, which every call names anyway. A `finish` that brings a new round also writes to the beacon: the round, and the beacon's note of the latest one. That note is there already, so two bouts can end in the same ledger. There is no list of all bouts on chain: the events say who opened one, and `bouts_of(player)` gives a player's own.
