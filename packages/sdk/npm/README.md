# dohyo-sdk

Read, check and play [Dohyo](https://dohyo-stellar.vercel.app)'s fights on Stellar testnet. Two players each pick a coin and stake the same amount, and a contract pays whoever did better: after five minutes on Reflector's prices (Clash), or after 60 seconds on signed exchange prices (Live).

```bash
npm install dohyo-sdk @stellar/stellar-sdk
```

## Check a fight yourself

```js
import { checkBout, readBout } from "dohyo-sdk";

const { ok, lines } = checkBout(await readBout("1")); // Clash 1, read from Stellar
console.log(lines.join("\n"));
```

`ok` is true when the prices in the contract give the winner that the contract paid. A Live bout is named by its opener and number: `readBout("G...:3")`, and an old quick bout has `quick:` in front of that.

## Play one

[example.mjs](https://github.com/nickthelegend/dohyo/blob/main/packages/sdk/npm/example.mjs) makes a new test wallet, stakes 2 test XLM on Bitcoin in a Live bout, shows which coin the house bot picks, and checks the result. It takes about a minute and a half:

```bash
node node_modules/dohyo-sdk/example.mjs play
```

Your key stays on your computer. Our server only pays the network fee.

## What else is in it

- `new Agon()`: clients for Clash, Rooms, Royale, Live and Squads. Agon was the game's first name; the contracts still carry it.
- drand rounds, passkey accounts, and the averages that decide a live fight.

## What is not real yet

Testnet only, no audit. House bots and most accounts are ours. The three reporters that sign the Live bout's prices are all ours too.

[Source, tests and proofs](https://github.com/nickthelegend/dohyo). MIT.
