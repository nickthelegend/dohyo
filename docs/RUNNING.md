# Running Dohyo your way

[Back to the README](../README.md). The short way is `pnpm start`, which installs dependencies.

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
| To rebuild or redeploy the contracts | Rust with the `wasm32v1-none` target and the Stellar CLI (30.1), then `pnpm build:contracts`. To deploy another Clash, Rooms, Royale and Season set, use a funded `agon-deployer` identity and `pnpm deploy:testnet <name>` with an unused lowercase name. [Activation is separate](../scripts/switch-contracts.ts) |

Keep the `run` in `pnpm run server`: plain `pnpm server` is a command of pnpm's own and starts nothing.

`agon`, the old name, stays in the contracts and the tags they check signatures against, in what a browser has saved, and in data files, because changing it there would break what people have signed or saved. Settings called `AGON_…` still work.

## Putting it online

For the guest flow, roll out the server and rebuilt SDK before the page. Forward `POST /relay/guest` under the same API base as `/relay` (normally `/api`). `POST /relay/quick` stays for pages and packages from before. Keep the testnet house and keeper enabled. Check that `/health` reports a ready house.

The [Live bout](LIVE.md) needs the three reporters' keys on exactly one server: a file that only its owner can read, named by `DOHYO_REPORTER_KEYS` (without it `~/.dohyo/reporters.json`). That server signs, and `/health` says `"how":"signs"` under `live`. Every server without the file copies the signed prices from the address in `DOHYO_TICKS` (a server's `/live/ticks`, normally the public one's) and checks their signatures. So `pnpm start` on a fresh clone plays Live bouts without any key. A server decides this once, when it starts, so the file has to be there before. [deploy/docker-compose.yml](../deploy/docker-compose.yml) looks for it at `/data/reporters.json`, in the volume. Lost keys can't be replaced in a contract: new ones need `pnpm deploy:live` and a new address. The proxy must not hold back `GET /live/ticks/stream`, which sends an event every second.

[dohyo-stellar.vercel.app](https://dohyo-stellar.vercel.app) is the page on Vercel, with its server on a small machine of ours. To host your own:

- **Everything in one container:** `docker compose up --build`. It serves the app, the API, the keeper and the bots on port 5190 and keeps its keys and data in the `agon-data` volume. Passkeys need HTTPS on any address other than localhost, so put a TLS proxy in front and set `DOHYO_PROXY=on`.
- **Page and server apart:** `bash deploy/page.sh <new folder> <server address> <page address>` builds the page of the commit that is checked out, looks through it for keys, and says how to upload it. [deploy/docker-compose.yml](../deploy/docker-compose.yml) runs the server alone, behind Traefik. The server has to know the page's address (`DOHYO_ORIGINS`), and passkeys belong to that address for good. `npx tsx e2e/as-online.ts <page folder> -- <test>` runs any browser test at that address before the page is there.
