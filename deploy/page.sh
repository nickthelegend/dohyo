#!/usr/bin/env bash
# Builds the page of the commit that is checked out here, for the hosted server, into a new folder, and looks through it
# for keys and this computer's paths. It uploads nothing: the last line says how.
#   bash deploy/page.sh <new folder> [server address] [page address]
set -euo pipefail
to=${1:?a new folder for the page}
server=${2:-https://dohyo-api.201-18-198-162.sslip.io}
page=${3:-https://dohyo-stellar.vercel.app}
cd "$(dirname "$0")/.."
[ ! -e "$to" ] || { echo "$to exists already. Name a new one."; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "There are changes here that no commit has."; exit 1; }
commit=$(git rev-parse HEAD)
pnpm --filter @dohyo/sdk run build
VITE_DOHYO_SERVER=$server pnpm --filter @dohyo/web run build
mkdir -p "$to"
cp -R apps/web/dist/. "$to/"
# X and most chats only show the picture of a shared link when they get its full address.
sed "s|\(property=\"og:image\" content=\"\)/|\1$page/|" apps/web/dist/index.html > "$to/index.html"
picture=$(sed -n "s|.*property=\"og:image\" content=\"$page/\([^\"]*\)\".*|\1|p" "$to/index.html")
[ -n "$picture" ] && [ -f "$to/$picture" ] || { echo "The share picture isn't there, or not at its full address."; exit 1; }
# Chats that read a shared link get its title and picture from the server.
sed "s|https://dohyo-api.201-18-198-162.sslip.io/|$server/|" deploy/vercel.json > "$to/vercel.json"
echo "$commit" > "$to/commit.txt"
grep -rq "$server" "$to/assets" || { echo "The page doesn't know its server."; exit 1; }
if grep -rlE 'sk-ant-|PRIVATE KEY|(^|[^A-Z2-7])S[A-Z2-7]{55}([^A-Z2-7]|$)|/Users/|/Volumes/' "$to"; then echo "Look at the files above first."; exit 1; fi
if find "$to" -name '*.map' -o -name '.env*' | grep .; then echo "These don't belong online."; exit 1; fi
echo "Ready: $commit in $to"
echo "  cd $to && vercel deploy --prod --yes --project dohyo-stellar"
echo "  The first upload of a new project is public at once, with --target=preview too."
