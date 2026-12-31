# The social server

Squads as servers, chat, people and direct messages. It is a part of `apps/server`, answers under `/social` (or `/api/social`), and keeps its data in `social.db` next to `agon.json`. The types and the client the app uses are in [`packages/sdk/src/social.ts`](../packages/sdk/src/social.ts), the server in [`apps/server/src/social/`](../apps/server/src/social).

What is on chain stays there: fights, bets, vaults, and who holds a vault's key. The server holds the rest: chat and votes. It can't move anything from a new squad's vault. It holds the bots' keys, so it could in the [old vaults with two bots](../SECURITY.md#accounts-and-keys).

## Who is speaking

1. **One passkey approval.** The browser makes a chat key and asks `GET /social/auth` for a challenge. The answer follows [SEP-45](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0045.md): two Soroban authorization entries for one call to the Stellar Development Foundation's web-auth contract on testnet, `CD3LA6RKF5D2FN2R2L57MWXLBRSEWWENE74YBEFZSSGNJRJGICFGQXMX`. The server has signed one, the player's account signs the other with its passkey. The call names the site, a one-time number, the chat key, what that key may do ("chat") and when it ends.
2. **The account's own contract decides.** `POST /social/auth` simulates the call on testnet. Nothing is sent and nothing is paid. The server also checks the site in the passkey's own record, because the verifier contract doesn't.
3. **Then a token and a chat key.** The token lasts an hour and travels in the `Authorization` header. The chat key lasts seven days and renews the token without a prompt.

Every action is signed by the chat key over the network, the site, the account, the action, its time and a random number. The server refuses it if anything was changed, if its time is more than two minutes off, or if it has been here before. So nobody can speak as somebody else, and a copied message does nothing.

- **The chat key can only talk.** No contract knows it. Whoever steals one can write as you for up to seven days, and can't move XLM. "Sign out everywhere" ends every key of the account at once and closes their streams.
- **If the chat's data can't be opened,** chat answers with a sentence that says so. The fights run in the same process and go on.
- **In the browser** the key is made by WebCrypto as one that can be used but not read out, and is kept in IndexedDB. A browser without Ed25519 keeps a seed instead.
- **The web-auth contract can be upgraded by its owner.** Its code hash is pinned in `WEB_AUTH`. If it changes, sign-in stops with a plain sentence until somebody has read the new code. Reading goes on, and fights don't depend on it.
- **Sites:** `localhost` may always sign people in. Name others in `DOHYO_ORIGINS`, separated by commas: `https://play.example,https://b.example`. Pages at any other address may then only read. The page and the server may have different addresses: the passkey belongs to the page's, and there are no cookies. `e2e/two-addresses.ts` tries that in Chrome and in WebKit.

### Check it yourself

`GET /social/messages/:id/proof` hands out what a message's author signed, to whoever may read the message. `pnpm verify:message <id>` checks it on your own computer:

1. The message shown is the one that was signed.
2. The chat key signed these words, for this channel, account and site.
3. The account's sign-in names that chat key and this site, and still held when the message was signed.
4. A passkey signed that sign-in, on this site.
5. The account's contract on testnet lists that passkey.

`DOHYO_SERVER` names the server, `http://localhost:8787` by default. For a squad's channel or a DM, save the proof as a file and give the file instead of the number. In code it is `verifyProof` in the SDK. Without step 5 a server could make up a passkey, so `checkProof`, the part that works offline, isn't enough.

What a proof can't show: the time is the one the author's app wrote down, and that it was right within two minutes is the server's word. A passkey its owner has taken off the account no longer counts. Deleted messages, the bot's, the coach's, and those from before sign-in existed have no proof.

## A new player's first name

A new player picks a name and fights, without opening the chat, so there is no sign-in yet. Their name still needs their signature, and it gets it without another prompt:

1. The passkey signs the first transaction's authorization entry, and with it the entry's nonce, a number that may be freely chosen. The page takes the first eight bytes of a hash of the network, the account, a random salt and the name (`nameNonce` in [`named.ts`](../packages/sdk/src/named.ts)).
2. The page sends the name and the salt along with the call. If they don't make that nonce, our relay sends nothing.
3. Testnet checks a signature only when the call needs it. An entry that nobody asked for may lie beside it, unsigned, and the call goes through all the same ([one did](https://stellar.expert/explorer/testnet/tx/ae4b07feeb5cd583cfb4f85126bbeda676ec4eec43aa29c5645a609ce5295861)). What a checked signature leaves behind is its nonce, as a new entry in the ledger. So once the call is through, the server reads what this transaction changed (`usedName`), and keeps the name only if the nonce made from it was used up there, by this account. If that can't be read, it keeps none, and the page offers the name again with the next signature.
4. From there the rules are those of the chat, and a name is only kept for an account that hasn't signed for one yet.

No contract knows about it. If somebody else has the name by then, the player keeps none and the page says so.

## What the server can see

**Everything written here is stored as text in one database, and whoever runs the server can read it. That includes direct messages and squad channels.** They are not end-to-end encrypted. The app says so where a DM starts (`DM_NOTE`).

A question to `@coach` leaves this server: its words, the squad's name, the asker's name and address, and what the coach looks up go to Anthropic's API, which answers it. No other message does.

A deleted message loses its words and its signed copy. That there was a message stays.

Messages from before sign-in existed were taken over once from `agon.json`. Nobody signed those, so they have `signed: false` and the app marks them.

## Facts

A card in a message is only a reference, like `{kind: "clash", id: "86"}`. The server reads the rest from testnet and refuses what isn't there. It follows the contracts' events and sends the card again when something changes. A squad's level, balance and record, who holds a key, and "in a fight" come from the chain too. `checkedAt` says when testnet last answered.

A **vote's** card is written from the call the vault would authorise, not from what its proposer wrote.

The **bot** is a member that says only what the contracts say, once, with the transaction: a war called and how it ended in `#wars`, a vault's other fights, what it paid and got, seats and the vault's opening in `#general`, and keyholders' own fights in `#calls`. The house bots' fights are left out.

What a vault paid is read from the XLM contract's own `transfer` events in the transaction, not from the vote. The server looks at the transactions of the vault's fights and of the votes it sent itself. XLM moved in some other way shows in the balance, and the bot doesn't tell of it.

**`@coach`** at the start of a message in a squad channel asks the app's AI coach, Claude Haiku. It answers under the question, with every lookup it made. It can only read; it holds no key. It is told the squad, who asks, and which of their fights are on, all from the contracts, and the names players chose. It is an AI and says so. Its rules: never what to bet, never a prediction, and a name that reads like an order is only a name. `apps/server/test/ask-coach.ts` puts ten questions to it, the nasty ones too; it costs less than half a cent. It keeps to about 35 words, and the server does its sums.

Each question costs whoever runs the server money, so the coach is off until both `ANTHROPIC_API_KEY` and `COACH_DAILY_USD` are set, and says "Setup required" everywhere until then. `COACH_DAILY_USD` is a hard limit in dollars for a day (UTC), and more than 4 counts as 4. Before each call the server sets aside the most it can cost, and refuses it if that no longer fits. Then the tokens the API reports decide what it did cost. A call that broke off counts at its most. All of it is kept in `social.db`, so a restart doesn't start the day again. A player also has 10 questions an hour and 40 a day, a squad 80 a day, a network address 30 an hour and 120 a day, and all of them 1,000, counted when asked. The address is kept only as a keyed hash, until the next day. The limits are one server's: give the key to one.

On its very first start the server reads all of testnet's squads and fights, 25 at a time, and testnet takes about half a second for each 25: 15 seconds on Dec 23, an estimated 45 for about 2,300 fights. Until then it says so instead of answering with zeros. Later starts read what it kept, and ask testnet only for what is new.

A **keyholder** has a seat on the Squads contract. A **friend** has a seat only on this server: they can read and write in the squad's channels, and have no key to the vault. The captain is the squad's founder on chain, and can invite and remove friends, but not keyholders.

## Actions: `POST /social/act`

The body is `{type, body, key, at, nonce, sig}`. Types are in `SocialActions`.

| Action | Who | Notes |
|---|---|---|
| `message.send` | whoever may read the channel, signed in | text up to 1,000 characters, a sticker, a card, a reply, up to 10 mentions |
| `message.delete` | its author, or the captain | |
| `message.react` | readers | one emoji, up to 20 different ones on a message |
| `profile.edit`, `settings.edit` | yourself | a name belongs to whoever signs for it first, keeps to one alphabet, and can't look like a house bot, the app or a captain |
| `play.limits {fights?, xlm?}` | yourself | the most fights and test XLM (in stroops) this app starts for you a day; `null` for none |
| `play.break {days}` | yourself | 1, 7 or 30 days without new fights; 0 ends it 24 hours later |
| `person.follow`, `follow.answer` | | a private profile is asked |
| `person.block`, `person.mute`, `channel.mute` | | a block also ends follows both ways |
| `dm.answer` | who got the request | somebody you don't follow can write three messages until you answer |
| `post.send`, `post.like`, `post.delete` | | a call carries a fight or bet of its author's own, or none; an answer carries none |
| `taunt.throw` | signed in | only while the fight is on; seen by whoever watches it |
| `goal.done {goal}` | signed in | one of today's goals, see [below](#three-goals-a-day) |
| `report` | | `pnpm --filter @dohyo/server run reports` lists them |
| `squad.edit`, `channel.add`, `channel.edit`, `channel.remove` | captain | five channels more than `#general`, `#calls` and `#wars` |
| `invite.make`, `invite.revoke`, `friend.remove` | captain | only a hash of a code is kept; a removed friend needs a newer invite |
| `squad.join`, `squad.leave` | friends | |
| `party.open {channel}` | a squad's people | sets up a table of [Closest](#a-game-from-the-channel); one at a time in each channel |
| `session.end` | yourself | this chat key, or all of them |

If a connection breaks, send the same signed action again. The second one gets `REPLAYED` with what the first one did.

## Reads

| Path | What |
|---|---|
| `GET /me` | yourself, your squads, DMs, requests, and `seq`, where the stream goes on |
| `GET /goals` | today's three goals and which of them you did; works without an account |
| `GET /limits` | your own play limits, and what you have used of them today |
| `GET /channels/:id/messages?before=&around=&limit=` | one page, oldest first |
| `GET /messages/:id/proof` | what its author signed, for `verifyProof` |
| `GET /squads/:id`, `/members`, `/invites` | channels only for members, invites only for the captain |
| `GET /discover`, `GET /podium` | squads, best results first; the three with most wins this week |
| `GET /posts?before=&of=&following=`, `GET /posts/:id` | the calls feed; one post with its answers |
| `GET /bouts/:id` | a fight's ring and how it was won, see [below](#how-a-fight-was-won) |
| `GET /search?q=` | players, squads, coins, and fights that are on |
| `GET /people/:address`, `/followers`, `/following`; `POST /people` | |
| `GET /name?q=` | why a name can't be yours, and a free one like it; the app asks before it makes your account |
| `GET /requests`, `GET /notices?before=` | |
| `GET /party/:id` | a party game's table, for whoever reads its channel |
| `POST /party/:id {join \| leave \| ready \| start \| price}` | one move at the table; it needs a token but no signature |
| `POST /invited {code}` | the squad behind an invite |
| `POST /coach {question, context}` | the coach's answer about a fight or a room, for signed-in players |
| `POST /card {ref}` | a card's facts, before sending it |
| `POST /look`, `/typing`, `/read`, `/notices/read` | small things nobody could quote you on, so they need a token but no signature |

Channel ids: `squad:3:general`, `dm:<address>~<address>`, `room:1`, `clash:86`, `royale:4`. Rooms, clashes and royales are open to read. Writing always needs a sign-in.

## How a fight was won

Six names from sumo say how a fight went: `technique()` in [`bout.ts`](../packages/sdk/src/bout.ts) reads them from the path of the lead between the two bells. The server works each one out once and keeps it, so everybody reads the same ([`bouts.ts`](../apps/server/src/social/bouts.ts)).

- **Who won comes from the contract**, and so do both scores. The path between the bells comes from Coinbase's public one-minute prices and is brought to those scores. No XLM depends on it.
- Gold and currencies have no minutes there. Such a win is called "Pushed out" and doesn't count for the collection on the profile.
- While Coinbase doesn't answer, `technique` is null and the server asks again later. It never guesses.
- `pull` is how far apart two sides like these usually end, from the last day of Reflector's prices. It is fixed the first time anybody asks.
- `counted` is what the Season contract said when it scored the fight, read from its own event. The card of fifteen on the profile holds this week's counted fights and nothing else.

Whoever has the fight open gets all of it again in a `bout` event when something in it changes.

## Three goals a day

Three small things, the same for everybody, new at 00:00 UTC (`goalsOf(day)` in the SDK). None needs XLM, a missed day costs nothing, and all they
change is how somebody's wrestler looks, in three steps at 3, 10 and 25 finished goals. `GET /bouts/:id` says at which step each corner is (`looks`).

Something said in a squad's chat is counted by the server. A finished practice fight, a cheer, a Down in practice and a fight watched to its end are
only seen by the page, so for those the server takes the app's word. Somebody could claim them without having done them. That is why nothing else
hangs on them, and why the app doesn't show other people's as an achievement.

The app shows the three on Home and on your own profile: grey until they are done, then in colour with a star. When one is reached somewhere else, a star
lands on the "You" tab and stays until you have seen the card. The three steps are the salt your wrestler throws before a fight: white at first, then pink, blue, and
both at once. The page reports a goal only while your chat is open, and never asks for a passkey because of one. A cheer and a watched fight count in other people's fights
only, so nobody has a reason to stake for them.

## Play limits

A player can set the most fights and the most test XLM they stake in a day (UTC), and take a break of 1, 7 or 30 days. The relay then doesn't pay for a fight above that: "This app won't start more fights today." Opening or joining a clash or a quick bout, making or joining a royale and betting in a room count. Settling, cancelling, withdrawing and sending never do, so no XLM gets stuck behind a limit.

- A stricter limit counts at once. A looser one, or the end of a break, counts 24 hours after it was asked for.
- The limits belong to the account, so a second browser meets the same ones. They outlast a restart.
- What counts is the fight that the call itself starts, for the player it names. An entry for somebody else lying beside it counts for nobody.
- The relay counts first and sends then, in one step of the database, so two requests at the same moment can't both be the last. It takes the count back only if the call surely failed. If nobody knows, it asks Stellar for the transaction, and the count stays until there is an answer.
- If the database can't be read, whoever set a limit or a break is refused, and everybody else plays on. Who that is stands in `play-limits.json` next to the database, addresses only. Without that file too, nobody is refused and the log says `PLAY LIMITS ARE OFF`.
- It isn't a lock on the account. See [SECURITY.md](../SECURITY.md).

`playRefusal(limits, stake, timeZone)` in the SDK gives the sentence before the passkey prompt, with the player's own time.

## A game from the channel

"Closest" is for 2 to 8 people of a squad: five rounds, points only, never XLM, and nothing of it touches a contract.

1. Somebody opens a table. The bot's message carries its card, which stays live and ends as the result.
2. It starts five seconds after everybody at the table is ready, or when the host starts with those who are.
3. Each round has another coin. Everybody sees the same chart and draws a line where they think the price will be. After 12 seconds the lines lock, and only then does anybody learn where the others' are.
4. 15 seconds later the last trade on Coinbase at or before that moment decides, read by the server, so it is one price for all. The closest line gets 3 points, the second 2, the third 1. Equally close lines share the better points: 3, 3, 1.

If Coinbase doesn't answer, the round doesn't count and says so. A table lives in memory: when the server starts again, its game is called off. The times are in `PARTY` in the SDK. The `party` event brings the whole table after every change and isn't kept, so read it again after a break.

## A squad's votes

These routes of the game server ask for the same token. In the client they are `social.game(method, path, body)`.

| Route | What it does |
|---|---|
| `GET /squads/:id/proposals` | the votes, for everybody |
| `POST /squads/:id/proposals {func, auth}` | a member proposes a fight, or XLM out of the vault. The server writes what it does |
| `POST /squads/:id/proposals/:vote {auth}` | a member adds a signature with their own key. The second one sends it |
| `GET /squads/:id/match` | the search for a rival. Asked by a member, it also says that the squad is still here |
| `POST /squads/:id/match {symbol, up, stake}` or `{leave: true}` | a member looks for a rival, or stops |

Since Dec 31 2026 the house seats at most one bot. A squad with two old house seats cannot look for a rival or fight here. Its remaining member can propose a payout to their own seat wallet and sign with their passkey.

Votes expire within an hour. A fight vote can end sooner at its [entry deadline](../apps/server/src/inbox.ts#L57). In a new squad with one house bot, the bot follows a member into fights for a tenth of the vault a day, or 2 XLM if that is more. Above that limit or for a payout, two member keys sign. In a solo squad the founder posts the verified passkey signature, then explicitly adds the second key’s signature on the same vote in another request. The two seat addresses appear in `signers`. Squad summaries expose the optional `secondKey` address and exclude it from the member count. A fight above that limit carries `needsTwo`, a sentence for the screen. What is checked before one counts is in [SECURITY.md](../SECURITY.md).

## The stream: `GET /social/events`

One connection of server-sent events, read with `fetch` so that the token stays out of the address. The types are in `SocialEvent`.

- An event with an `id` is kept for a day. Send the last one as `Last-Event-ID` and you get what you missed. If that is too much, `reset` says to load again.
- Each event is checked and written for each reader when it is sent. Somebody who was removed a second ago gets nothing more, also from the past.
- Presence, typing, and how many people watch a fight have no `id`: the next one replaces them. Presence goes only to squadmates, to your followers, and to people you talk with.

## Refusals

`{error, code, retryAfter?, result?}`. `error` is a sentence for the player. The codes are in `SocialErrorCode`; `SLOW_DOWN` (429) says in `retryAfter` how many seconds to wait. The limits are in [`limits.ts`](../apps/server/src/social/limits.ts).

## Tests

- `pnpm test` runs the app's client against this server over HTTP: posting as somebody else, replays, old tokens, closed channels, removed friends on an open stream, blocked DMs, flooding, script in text, a restart, and the old data. What the chain says there is a recording of testnet (`test/social/testnet.json`, `moves.json`), so these tests claim nothing about the live network.
- `pnpm --filter @dohyo/server run test:testnet` uses the live testnet: it starts `main.ts`, makes a real smart account, signs in with its passkey, has a message's proof checked with `pnpm verify:message` and a made-up one refused, asks for a fight that doesn't exist, and compares the podium and a profile with the contracts. With `DOHYO_FOUND_SQUAD=1` it also founds a squad, fills its seats and attacks its vote: a stranger proposes, rubbish instead of a signature, a member's own key for another call, somebody else's good signature. Then the vote pays 1.25 XLM out of the vault, which the bot has to tell. In this test, two member keys sign the payout and a member and a bot sign the fight. That squad stays on testnet.
