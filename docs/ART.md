# Dohyo's art

A dohyo is the ring sumo is fought in: raised clay inside straw rope. Since Dec 23, 2026 the game looks like its name.
The sumo artwork was drawn for Dohyo with ChatGPT's image model, one at a time, and looked at in full size before it went
in. Nothing is taken from other games or from real wrestlers. No reference pictures were uploaded, except for two icons of
Jan 1, 2027, Squads and Chats: they were drawn through the Codex CLI next to four of our own, so that the menu is one set.

## The style

Bold ink outlines, flat cel shading with one soft highlight, large clean shapes. No 3D, no clay, no text in a picture.

| Role | Colour | In the app |
|---|---|---|
| Your corner, every action | electric cyan `#19E6F5` | buttons, active tabs, focus rings, chat |
| Shadows of cyan | deep aqua `#0B8FA0` | cloth, banners |
| The other corner | rice white `#E4DCC6` | the rival's ring and line |
| Winners and pots | straw gold `#D4AF37` | cups, first place, royale |
| Ground and ink | near-black teal `#000507`, `#04181C` | the page, the outlines |

Green and red only ever mean a price going up or down.

## Respect

The fighters are strong, calm and likeable. No joke is made about anybody's weight. There are no shrine gates, priests or
sacred paper, no mock Japanese and no real wrestlers. The menu speaks plain English; the Japanese is in the name and the
drawings.

## Who is who

- **Kaji** is the mascot, a young wrestler with a round topknot and a cyan belt. Sixteen pictures
  of him, all of them stickers too.
- **Hana, Goro, Mimi, Old Sen, Leo and Taku** are the six a player can choose from. Everybody has their own outline, so
  they can be told apart in solid black.
- **Iwao, Kashi and Sugi** are the house bots: wooden training dummies, one dark, one pale, one red, so nobody
  takes them for people.

A drawing is never presented as a real person: the player's name or address is always next to it.

## Where the files come from

The full drawings are not in the repo. Two scripts make the app's files from them:

| Files in `apps/web/public/art/` | Script | What it does |
|---|---|---|
| `fighters/<name>-<pose>[-gold\|-white].webp` | [`scripts/fighter-belts.py`](../scripts/fighter-belts.py) | Ten fighters, five poses (ready, push, win, lost, sit), all to one scale, each in a cyan, a gold and a white belt. The belt says which side is which |
| `fighters/<name>-face….webp` | the same | The round pictures: three belts on three grounds |
| `kaji-<mood>.webp` | [`scripts/web-art.py`](../scripts/web-art.py) | The mascot's moods |
| `ring-mark*`, `ring-icon-64`, `share-card` | the same | The name's mark (the ring from above: straw rope, two starting lines), the browser icon, the card of a shared link |
| `tab-*`, `rank-*`, `tile-*` and other things | the same, by name | The tab icons, the six belts of the ranks, objects. They keep the file names of the first set |
| `ring-*`, `push-*`, `nose-to-nose`, `bell-strike`, `pot-night`, `squad-house`, `royale-ring`, `royale-floor`, `royale-floor-tall`, `tunnel`, `winner`, `training` | the same | The scenes, edge to edge, under 400 KB each |

The server draws the picture of each shared fight, squad and room itself. [`scripts/picture-art.py`](../scripts/picture-art.py)
makes small copies for that from the files above, and the letters as outlines, in `apps/server/art/`. Run it again when one of
them is drawn anew.

[`apps/web/src/art.ts`](../apps/web/src/art.ts) lists the main illustrations. [Coin marks](../apps/web/public/coins/CREDITS.md) have separate credits.
No other file in the app names a picture, except the page's head ([`head.ts`](../apps/web/src/head.ts)).

## Before Dec 23

The game was called Agon and looked Greek, with an owl named Glaux as its mascot. Those pictures were made with OpenAI's
image model through the Codex CLI (Dec 17 to 19, prompts in [`PROMPTS.md`](../apps/web/public/art/PROMPTS.md)) and with
ChatGPT (Dec 22). Old files may still lie in the folder, but no page loads them.
