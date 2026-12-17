# Agon art direction

Agon's UI is ported from Clashy (see the README). Its art is its own: no indigo clay fighter, no LASER
rival, no clay or 3D renders. Each Full Orbit entry also needs a look of its own (Lathra is black glass and chrome,
Juno glossy pastel and chrome, Orak black and gold, Daka frosted glass, Mochlos aluminium, Pitayon brass, Pumasi
porcelain). So Agon is drawn, not rendered.

## The four lines

- **Style:** original cel-shaded anime fighting-game art, like premium character-select splash art. Crisp
  deep-indigo ink outlines with varied line weight, flat two-tone cel shading (one hard shadow tone and one sharp
  white highlight), and a few halftone dots in shadows only. Poses are confident and shapes are clean. It is
  strictly 2D hand-inked: no 3D, clay, plasticine, plush, glossy render, chibi blobs, sticker borders or white
  halos.
- **Palette:** the app's own tokens.

  | Role | Name | Hex |
  |---|---|---|
  | Corner A | lavender | `#AB9FF2` |
  | Corner B | hot magenta | `#F0468C` |
  | Prizes | gold | `#FFC94A` |
  | Light | cool white | `#F7F7F8` |
  | Ink | deep indigo | `#160F33` |
  | Shadows | indigo | `#2A2350` |

  Green and red appear only as up and down arrows.
- **Subject vocabulary:** the arena as a classical games ground.
  - Laurel wreaths, a marble colosseum ring with Up and Down banners, a laurel crown on a toppled column, shields
    and a pennant for squads, and a temple with a feather banner for a squad's home.
  - A trophy cup, a radar scope for "searching for a rival", and two gauntlet fists meeting for a clash.
  - Fighters: the eight player avatars are original anime brawlers in lavender, magenta and gold gear.
- **Banned:** real brands, logos, people and readable text. Coin marks in the UI are the real projects' marks (see
  `apps/web/public/coins/CREDITS.md`), never generated. No Dribbble or Lapa images, and no reference uploads.

The style line is in `assets-gen/agon-clashy/style.txt` in the grokbot workspace, and every prompt is in
[`apps/web/public/art/PROMPTS.md`](../apps/web/public/art/PROMPTS.md). Each prompt ends with the same style
line, so the set stays consistent.

## Mascot: Glaux

Glaux is a small, brave anime owl brawler: the owl of Athena, which fits a Greek word like *agon* ("contest").

- Snow-white feathers with lavender-tipped wings, and big lavender eyes.
- A gold laurel wreath worn like a crown, and magenta cloth wraps on the wing tips, raised like fists.
- Three poses: ready (`mascot`), victory with a trophy (`mascot-win`), and knocked out with swirly eyes and three
  stars (`mascot-ko`).
- The logo mark (`mark`) is Glaux's face in a gold ring.

Clashy's mascot is an indigo clay fighter with a pink headband. Glaux shares nothing with it: different species,
medium, palette and silhouette.

## Asset list (`apps/web/public/art/`)

| File | Size | Where it's used |
|---|---|---|
| `mascot.webp` | 640² transparent | Home clash hero, coach, landing headline tile, footer |
| `mascot-win.webp` | 640² | Clash result when you win |
| `mascot-ko.webp` | 640² | Clash result when you lose; the 404 page |
| `mark.webp`, `mark-512.png`, `icon-64.png` | 512² / 64² | Wordmark, favicon, touch icon |
| `hero.webp` | 1300×1237 | Landing hero card: two anime fighters bump fists over a price line |
| `og.jpg` | 1200×800 | Social card (Glaux in a fighting stance) |
| `banner.webp` | 1400 wide | Profile banner: a trophy shelf |
| `tile-clash.webp` | 640² transparent | Clash mode: gauntlet fists meeting |
| `tile-rooms.webp` | 640² transparent | Rooms mode: a colosseum ring with Up/Down banners |
| `tile-royale.webp` | 640² transparent | Royale mode and podium crowns: a laurel crown on a column |
| `tile-squads.webp` | 640² transparent | Squads mode: three shields and a pennant |
| `trophy.webp` | 640² transparent | Leaderboard, pot cards, the "settled" step |
| `crest.webp` | 640² transparent | Squads screen: a temple with a feather banner |
| `radar.webp` | 640² transparent | Empty and "searching" states, open corner |
| `empty.webp` | 640² transparent | Generic empty state: Glaux on a pedestal with an hourglass |
| `av-1.webp` … `av-8.webp` | 256² | Player avatars, picked from the address hash (art only, not real people) |
| `rank-bronze/silver/gold/platinum/obsidian/diamond.webp` | 512² transparent | Rank badges by on-chain wins |
| `tab-home/rooms/play/squads/you.webp` | 160² transparent | Phone tab bar and desktop sidebar icons |

Every file is under 400 KB. Avatars are illustrations given out by address, and the app always shows the
player's on-chain address or chosen name next to them, so no art stands in for a real person.
