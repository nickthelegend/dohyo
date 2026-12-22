# Agon art direction

Agon's app layout is ported from Clashy (see the README). Its art and, since Dec 19, its colours are its own: no
indigo clay fighter, no LASER rival, no clay or 3D renders, and no lavender or pink. Each Full Orbit entry also needs a
look of its own (Daka coral, Lathra electric pink, Pasu ember orange, Juno lilac and lime, Mochlos ultramarine on
porcelain, Orak copper on sage, Pumasi pure mono). So Agon is drawn, not rendered, and it is the only one in
**black, electric cyan and laurel gold**.

## The four lines

- **Style:** original cel-shaded anime fighting-game art, like premium character-select splash art. Crisp
  near-black teal ink outlines with varied line weight, flat two-tone cel shading (one hard shadow tone and one sharp
  white highlight), and a few halftone dots in shadows only. Poses are confident and shapes are clean. It is strictly
  2D hand-inked: no 3D, clay, plasticine, plush, glossy render, chibi blobs, sticker borders or white halos.
- **Palette (v2, Dec 19):** the app's own tokens (`apps/web/src/styles.css`).

  | Role | Name | Hex | In the app |
  |---|---|---|---|
  | Your corner, every action | electric cyan | `#19E6F5` | buttons, active tabs and nav, focus rings, live pills, chat |
  | Cloth and shadows of cyan | deep aqua | `#0B8FA0` | wing wraps, banners |
  | The rival's corner | marble | `#E4DCC6` (art: `#F2EEE4`) | rival rings, health bar, "join" button |
  | Winners, pots, trophies | laurel gold | `#D4AF37` | trophies, pots, 1st place, Royale |
  | Ink and shadows | near-black teal | `#04181C` / `#123038` | outlines; app ground `#000507` |

  Green and red appear only as price up and down arrows.
- **Subject vocabulary:** the arena as a classical games ground, at night under cyan floodlights.
  - Laurel wreaths, a marble stadium track with lane lines, a marble colosseum ring with Up and Down banners, a laurel
    crown on a toppled column, shields and a pennant for squads, and a temple with a feather banner for a squad's home.
  - A trophy cup, a radar scope for "searching for a rival", two gauntlet fists meeting for a clash (cyan against
    marble), a balance scale for equal stakes, a lighthouse with a gold mirror for the price oracle, a victory podium.
  - Fighters: the eight player avatars are original anime brawlers in cyan, aqua, marble and gold gear.
- **Banned:** real brands, logos, people and readable text. Coin marks in the UI are the real projects' marks (see
  `apps/web/public/coins/CREDITS.md`), never generated. No Dribbble or Lapa images, and no reference uploads.

## How v2 was made (Dec 19)

Nick asked for new colours ("black + other colors that is good") so Agon stops reading like Clashy. Every image in the
set was regenerated with OpenAI's image model through the Codex CLI image tool (`gpt-6.2-astra`, headless). For the 57
existing pieces the tool **edited our own v1 image** of the same name: same subject, character, pose and framing,
recoloured to the palette above (lavender became cyan, magenta became deep aqua, gold stayed gold, indigo ink became
near-black teal). Four new pieces were drawn for the new landing page, with the recoloured Glaux as the character
reference. Each image was checked on a contact sheet next to its v1 version. The shared style line and every prompt are
in [`apps/web/public/art/PROMPTS.md`](../apps/web/public/art/PROMPTS.md) (v2 section at the end). Files are trimmed,
resized and converted to WebP, each under 300 KB.

## The arena scenes (Dec 22)

Art generated with ChatGPT. Eight full scenes in the same style, so a page has one large picture in place of several
small ones. Glaux's own artwork was the character reference and `stadium.webp` the style reference. The house rival got
a body: **Talos**, an automaton boxer of cracked white marble and laurel gold, named after the bronze guard of Crete.

## Mascot: Glaux

Glaux is a small, brave anime owl brawler: the owl of Athena, which fits a Greek word like *agon* ("contest").

- Snow-white feathers with cyan-tipped wings, and big glowing cyan eyes.
- A gold laurel wreath worn like a crown, and deep aqua cloth wraps on the wing tips, raised like fists.
- Three poses: ready (`mascot`), victory with a trophy (`mascot-win`), and knocked out with swirly eyes and three
  stars (`mascot-ko`).
- The logo mark (`mark`) is Glaux's face in a gold laurel ring.

Clashy's mascot is an indigo clay fighter with a pink headband. Glaux shares nothing with it: different species,
medium, palette and silhouette.

## Asset list (`apps/web/public/art/`)

| File | Size | Where it's used |
|---|---|---|
| `arena-faceoff.webp` | 1536×1024 | **Dec 22.** Landing hero, Home, a clash against the house, the signed-out profile, Play's Clash slant |
| `arena-faceoff-tall.webp` | 1080×1500 | **Dec 22.** The landing hero and the signed-out profile on a phone. No new drawing: the arena from `arena-faceoff`, with `talos` and `mascot` placed in it |
| `talos.webp`, `talos-face.webp` | 900², 320² | **Dec 22.** The house rival: `talos-face` is his avatar everywhere; the full body is part of `arena-faceoff-tall` |
| `bell-strike.webp` | 1536×1024 | **Dec 22.** The bell between rounds and at the end of a fight |
| `season-pot.webp` | 1536×1024 | **Dec 22.** The "Add to the pot" sheet on the leaderboard |
| `squad-vault.webp` | 1536×1024 | **Dec 22.** Squads page and Play's Squads slant |
| `royale-ring.webp` | 1536×1024 | **Dec 22.** Royale page and Play's Royale slant |
| `lost-tunnel.webp` | 1536×1024 | **Dec 22.** 404 page |
| `stadium.webp` | 1600×1067 | The landing's last call |
| `stakes-scale.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `oracle-lighthouse.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `podium.webp` | 640² transparent | Leaderboard: a week with nobody on it yet |
| `mascot.webp` | 640² transparent | The coach; part of `arena-faceoff-tall` |
| `mascot-win.webp` | 640² | In the set, not on a screen since the Dec 22 recomposition |
| `mascot-ko.webp` | 640² | In the set, not on a screen since the Dec 22 recomposition |
| `mark.webp`, `mark-512.png`, `icon-64.png` | 512² / 64² | Wordmark, favicon, touch icon |
| `og.jpg` | 1200×800 | Social card (Glaux in a fighting stance) |
| `banner.webp` | 1400 wide | Profile and player pages: a trophy shelf |
| `tile-clash.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `tile-rooms.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `tile-royale.webp` | 640² transparent | Side nav, Royale |
| `tile-squads.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `trophy.webp` | 640² transparent | Side nav, the leaderboard's pot, the season line on Play |
| `crest.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `radar.webp` | 640² transparent | Clash setup: "They choose" (an open corner) |
| `empty.webp` | 640² transparent | Home: no contract events in the last day |
| `av-1.webp` … `av-8.webp` | 256² | Player avatars, picked from the address hash (art only, not real people) |
| `av-*-gold`, `-marble`, `-sea`, `-stone` | 256² | The six player avatars in three colours on three grounds, made from the drawn ones by `scripts/portrait-colours.py`, so 54 looks |
| `rank-bronze/silver/gold/platinum/obsidian/diamond.webp` | 512² transparent | Rank badges by on-chain wins |
| `tab-home/rooms/play/squads/you.webp` | 160² transparent | Phone tab bar and desktop sidebar icons |
| `glaux-lost.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `glaux-draw.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `glaux-refund.webp` | 640² transparent | A called-off clash: the stake went back |
| `glaux-think.webp` | 640² transparent | Coach header while it is answering |
| `glaux-setup.webp` | 640² transparent | Coach: Setup required (server has no Anthropic key) |
| `glaux-storm.webp` | 640² transparent | Coach: Agon server unreachable |
| `glaux-search.webp` | 640² transparent | A clash no rival joined |
| `glaux-wait.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `glaux-wave.webp` | 640² transparent | The "Pick your name" sheet, the coach, an empty room chat |
| `glaux-cheer.webp` | 640² transparent | A squad that still has open seats |
| `rank-up.webp` | 640² transparent | The ranks sheet on a profile |
| `bell.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `sundial.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `reflector-shield.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `amphora-lots.webp` | 640² transparent | Royale: "Waiting for the deal" and the drand pick |
| `escrow-chest.webp` | 640² transparent | A squad's vault, and the "Take the corner" sheet |
| `scroll-quill.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `seal-ring.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `empty-ring.webp` | 640² transparent | Rooms: nothing matches the filter; a room with no settled rounds |
| `empty-bracket.webp` | 640² transparent | In the set, not on a screen since the Dec 22 recomposition |
| `laurel-empty.webp` | 640² transparent | Profile: no transactions from this browser yet |
| `arena-night.webp` | 1280×853 | Rooms page and Play's Rooms slant |
| `clash-scene.webp` | 1280×853 | A clash between two players, landing |

Avatars are illustrations given out by address, and the app always shows the player's on-chain address or chosen name
next to them, so no art stands in for a real person.
