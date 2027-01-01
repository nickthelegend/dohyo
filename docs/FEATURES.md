# Features and how to check them

Start the app with `pnpm start`. Paths are the app's own addresses. Run unit tests with `pnpm test`. Browser checks include Chrome and WebKit. Some use testnet accounts and others simulate responses.
What each run did, and when, is in [TESTING.md](../TESTING.md). "By hand" means somebody tried it and no test repeats it.

## Squads

| Feature | Where | Proof |
|---|---|---|
| Your squads in a rail with unread badges, Discover, Start a squad | `/squads/<id>`, `/play/squads` | `e2e/talk.ts`; the badge: `e2e/captain.ts` |
| Header with crest, level, vault balance, members, who is online or in a fight | `/squads/<id>` | `e2e/talk.ts`; `people.test.ts`: "squadmates see each other come, go and watch a fight; strangers don't" |
| `#general`, `#calls`, `#wars` and up to five more, for members only | `/squads/<id>/general` | `chat.test.ts`: "a squad's channels are closed to everybody else, in every way there is to read them" |
| Levels from chain facts: fights and wars won, vault size | the squad's header, `/play/squads` | `posts.test.ts`: "Discover puts the best results first" |
| Captain: invite with an end date, remove a friend, delete a message, slow mode, channels | the three dots in the squad's header | `e2e/captain.ts`; `people.test.ts`: "an invite stops working when it is used up, ended or out of time" |
| Play alone with a second browser key and one bot | **Fill the seats** then **Seat one house bot** and **Play alone** | `e2e/alone.ts`, `pnpm solo`, `squad.test.ts` and `squads.test.ts` |
| Who holds a key (on chain) and who is a friend (not on chain) | the members' list | `bot.test.ts`: "a seat taken and a vault opened on chain are said" |

## Chat

| Feature | Where | Proof |
|---|---|---|
| Replies that jump, reactions, mentions, typing, read ticks in direct messages, delete your own | any channel, `/chats` | mentions and typing: `e2e/captain.ts`; read ticks: `e2e/people.ts`; `chat.test.ts`: "a squad talks: say, answer, react, delete, and everybody sees it live" |
| [Signed player messages](SOCIAL.md#check-it-yourself) with a proof available to readers | Message menu or `pnpm verify:message <id>`. For private channels use a saved proof file | `chat.test.ts`: "nobody can post as somebody else, and nothing unsigned gets in"; `proof.test.ts` |
| Emoji and sticker keyboard with search, recents and favourites; one-tap fire reaction in an empty channel | the composer | search, favourites and a big emoji: `e2e/calls.ts`; the one-tap fire reaction by hand |
| Challenge, Sticker, Call, My fights and Closest from the + menu | the composer | Challenge: `e2e/talk.ts`; Closest: `e2e/closest.ts`; Sticker: `e2e/talk.ts`; Call and My fights by hand |
| Cards that follow the chain: a challenge, a vault's vote, a result, a war | any channel | `bot.test.ts`: "a war is called and won in both squads' #wars, each once, and the card follows it" |
| BOT says only what happened on chain | `#general`, `#wars` | `bot.test.ts`: "the bot tells what a vault paid and got from the transactions themselves" |
| `@coach` with its lookups in sight | a squad's channel | `coach.test.ts`. Without a key it says "Setup required" |

## People

| Feature | Where | Proof |
|---|---|---|
| Profiles with picture, bio, rank, record, last fights, squads; edit yours | `/u/<address>`, `/me` | `e2e/people.ts` |
| Follow, ask to follow a private profile, block, mute, report | a profile's menu | follow and block: `e2e/people.ts`; report: `people.test.ts`: "a report reaches whoever runs the server"; mute by hand |
| Direct messages, as a request from somebody you don't follow | `/chats` | `e2e/people.ts`; `people.test.ts`: "a stranger's DM is a request" |
| Notifications | `/notices` | `e2e/people.ts`; `apps/web/test/people.test.ts` |
| Search for players, squads, coins and live fights | `/search` | `e2e/people.ts`; `bot.test.ts`: "search finds players, squads, coins and fights that are on" |
| A taken name says why, with a free one like it | "Pick your name" | `names.test.ts`: "nor is a captain's, for anybody else" |
| Everybody reads a new player's name from the first bout on, without a further prompt | "Pick your name", then **Fight** | `e2e/named.ts`: two players and a stranger; `named.test.ts` |

## Calls and wars

| Feature | Where | Proof |
|---|---|---|
| Short posts that carry a real fight; likes, replies, share; Fight it and Same call | `/calls` | `e2e/calls.ts`; `posts.test.ts`: "a call carries a fight of its author's own, read from the chain, and follows it" |
| Call a squad out, accept it with two of three keys, a page for the war | `/play/squads`, `/clash/109` | `e2e/callout.ts` |
| Squads ranked by real results, the week's three best | `/play/squads`, `/leaderboard` | `posts.test.ts`: "the podium waits for testnet rather than guess" |

## Fights

| Feature | Where | Proof |
|---|---|---|
| The live chart next to every Up and Down, without scrolling | Home, Play, Rooms, Royale, a challenge in the chat | `e2e/charts.ts`, as a visitor and as a member (`--members`) |
| Five-minute volume-weighted lines and ring, then Reflector’s prices and a winner after payout | `/clash/<id>` | `vwap.test.ts`, `settle.test.ts`, `scripts/compare-lines.ts`, `e2e/fight.ts` |
| Check it yourself from four prices on Stellar | Finished Clash and Live details, `pnpm check <id>` or `pnpm check <opener>:<number>` (old quick bouts: `quick:` in front) | `check.test.ts` changes each price. [82 matched, 0 mismatches](../TESTING.md#replaying-the-bells-and-checking-results) |
| Play Live as a guest, then save test XLM with a passkey | `/play/live` with the house ready | `relay.test.ts`, `pnpm live:bout` and [the payouts on testnet](../TESTING.md#the-live-bout). `e2e/one-tap.ts` plays it in Chrome on a phone screen: two fights, then the passkey |
| Two wrestlers who push as the prices move; the contract's result decides who is thrown | `/clash/<id>` | `apps/web/test/engine.test.ts`: "throws out whoever the caller says, not whoever the score favours" |
| Three small goals a day; finished ones colour the salt your wrestler throws before a fight, and do nothing else | Home, `/me` | `e2e/goals.ts`; `goals.test.ts`, one for the server and one for the page |
| A friend has at least four minutes to take the corner; whoever is late reads why and challenges back | `/play/clash`, `/clash/<id>` | `friend.test.ts`: "has its first bell at least 8:40 away and leaves the friend four whole minutes before a bot may come" |
| Stickers as taunts, cheers, rematch, share | `/clash/<id>` | rematch: `e2e/alone.ts`; taunts: `posts.test.ts`: "a sticker flies from the thrower's corner, to those who watch, while the fight is on" |
| The Live bout: your pick, the rival's pick, 60 seconds on live prices in the ring, the payment's link; every other end has a screen | `/play/live`, `/live/<account>/<number>` | `e2e/live.ts`, `e2e/live-ends.ts`; `live.test.ts`: "goes from the open corner over the bot's pick to the payment, by the clock of the contract" |
| The first quick bouts, to look up only | `/quick/<account>/<number>` | `e2e/live-ends.ts --part=past`, `quick.test.ts` |
| Open challenges and live fights to watch | `/play` | `e2e/charts.ts` |

## Practice, for points only

| Feature | Where | Proof |
|---|---|---|
| Tap Grid, Draw the Line, Rewind, Candle Call, Path Pick, More or Less, Rocket, Safe Zone, Hot Streak, Mines, Coin Race, using Coinbase price data | `/practice` | `e2e/practice.ts` plays each to its end; the rules: `apps/web/test/games.test.ts` |
| Closest: a whole squad plays from its channel | the + menu, `/party/<id>` | `e2e/closest.ts`; `party.test.ts`: "three play five rounds, and the recorded price decides each one" |

## Around it

| Feature | Where | Proof |
|---|---|---|
| A tour of every tab and tile, again from Settings | the first visit, `/settings` | `e2e/tour.ts` |
| Sound, haptics, notifications, private profile, blocked people | `/settings` | private profile and blocked people: `e2e/people.ts`; the others by hand |
| Play limits: a daily limit and a break, enforced by the relay | `/settings` | `play.test.ts`: "above the most fights or test XLM a day the relay won't start one, in any browser of the account" |
| The banzuke (ranks) as one sheet, best on top, larger names higher up | `/leaderboard` | the order comes from the Season contract, 22 contract tests |
