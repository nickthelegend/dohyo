# The Live bout

You pick a coin. Your rival, a house bot or a friend through your link, picks another one, and you see which. Then both coins race for 60 seconds on live exchange prices, and the two wrestlers push with every one of them. The coin that did better wins both stakes, paid by the contract.

*Added after the event's deadline, on January 2, 2027. [The repo at the deadline](https://github.com/nickthelegend/dohyo/tree/ba5f1f3) has the first quick bout in its place.*

There is no random number in it. The contract is [`contracts/live`](../contracts/live/src/lib.rs). It took the place of the first quick bout, whose five past minutes were drawn by lot. Nothing offers that one any more, and its old links still open.

## From the press to the payment

| When | What happens |
|---|---|
| You press **Fight** | Your coin and your stake go to the contract. Without an account the tab makes a test key, which gets free test XLM from Friendbot |
| A few seconds later | A bot picks. The screen says it at once, for example "Iwao picks DOT" and "Best of the rest, last 60 s: +0.204%", and then the bot's own stake follows |
| The bot's stake is in | Both picks are locked. The contract sets the start 10 to 12 seconds later by the ledger's time |
| The start | The first price that counts is signed now, after both picks |
| 60 seconds | Every second a new signed price moves both lines, both percentages and the ring |
| The end | Our server brings the prices of the first and the last second to the contract, which pays in the same call |

A whole bout takes about a minute and a half. [The runs on testnet](../TESTING.md#the-live-bout) have the seconds.

## Where the price comes from

Reflector's testnet feed has one price every five minutes, which can't decide 60 seconds. So this contract takes signed prices:

1. Three reporters each watch one exchange: **Kraken** (against the dollar), **OKX** and **Gate** (against USDT). Each reads the public order book, without a key, and takes the middle between the best bid and the best ask.
2. Every second each of them signs what its exchange shows for all ten coins: ed25519 over `("dohyo_tick", network, contract, second, prices)`. So a price can't be used for another second, another contract or another network.
3. Nothing of that is sent to Stellar. Whoever finishes a bout brings the signed prices of its first and its last second. The contract checks every signature and that the seconds are the right ones.
4. A coin's move is worked out on each exchange by itself, never across two of them. Of three exchanges the middle one counts, and with two it is halfway between them.

The page gets the same signed prices and does the same sum, so its lines end where the contract decides. **Details** shows what each exchange said, and **Check it yourself** reads the bout from Stellar and works it out again. In a terminal: `pnpm check <opener>:<number>`.

**We run all three reporters.** Their keys are ours, and they run on our server. The contract keeps a single wrong exchange from deciding a bout, and keeps anybody else from making up a price. It doesn't protect you from us: whoever holds two of the three keys can sign what they like. That is fit for test XLM. For real money the reporters would have to belong to different people.

## What a pick is worth

Both picks are on Stellar before the first price that counts exists. The one who joins sees the other's pick, and can't take the same coin. Everybody knows the same past.

A bot takes the coin that rose most in the last minute, and never yours. That sounds clever and isn't: on 15 minutes of recorded prices of ten coins (January 1, 1,500 overlapping tries) that rule won 49.2%. The same recording had 0.53% of pairs ending exactly alike, and all three exchanges named the same winner in 80.8% of them. It is one quiet quarter of an hour, so read it as that.

Dohyo takes no fee. A bout counts for no season and no rank.

## Every way money can leave the contract

| What happened | Where the money goes |
|---|---|
| One coin did better | Both stakes to the winner, in the call that brings the prices |
| Both did exactly alike | Each stake back |
| Nobody joined | The opener takes the stake back whenever they want. Nobody else can |
| Fewer than two exchanges had both coins at both ends, and all three reporters say so | Each stake back |
| Nobody could finish it for an hour after the end | Each stake back, by a call that anybody can make (`call_off`) |

Nobody can change the contract, its reporters or its coins, and there is no owner who could take anything out.

**Who can finish a bout:** anybody. In the first minute after the end all three reports are needed, so nobody can leave out the one that is bad for them. After that two are enough, in case a reporter is gone. From then on a caller could choose which two to bring. Our server finishes within seconds of the end, so that has to happen while it is down.

**When something is missing:**

- An exchange is silent for 7 seconds, hasn't moved for two minutes, or its bid and ask are more than 0.5% apart: its reporter leaves that coin out. Two exchanges are enough.
- Fewer than two have a coin: it can't be picked, and the server opens and joins no bout with it. A bout that already runs goes back.
- Our server restarts during a race: the signed prices are kept on disk, and it goes on. In one of the runs on testnet it was restarted in the middle of the race and paid 3 seconds after the end.
- Our server doesn't answer after the end: 15 seconds later the page itself brings the prices, if it can still get them.
- Our server is gone for more than an hour: both stakes go back.
- A player's account can't receive: the rest is paid, what is owed stays noted in the bout, and `call_off` tries again.

## A friend through a link

**Challenge a friend** opens the bout and keeps our bots out of it for an hour. Your friend opens the link, sees your coin, picks another one and puts in the same stake. Then it goes on as above, on both screens.

## Without an account

The tab makes a temporary testnet key, asks Friendbot for test XLM, signs the call and asks our relay to pay its fee. Reloading the tab brings the bout back. After it, **Save it with a passkey** makes an OpenZeppelin smart account and moves the available test XLM there. Until then the key lives in that tab only. [SECURITY.md](../SECURITY.md#accounts-and-keys) says what that means.

## Running it

- `GET /live`: the bouts, which coins have a price now, and what a bot picked.
- `GET /live/ticks?from=<second>&to=<second>`: signed prices of the last 70 minutes, ten minutes at a time. `GET /live/ticks/stream` sends each new second.
- `GET /health` has `live.how`: `signs` where the reporters' keys are, `copies` where a server takes the prices from another one and checks their signatures.

The reporters' keys are in a file outside the repository that only its owner can read. `DOHYO_REPORTER_KEYS` is the path to it. Only one server may sign at a time: two would sign two different prices for the same second. Every other server leaves the variable out and copies.
