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

## More generated art (Dec 18)

Twenty-three more images in the same cel-shaded set, made with the same style line as above (gpt-image via Codex; no text, brands or real people; objects on transparent backgrounds). Each one was checked against the existing art on a contact sheet; an off-style first take of `reflector-shield` (it drew a person) was regenerated as an object only. All are 640² transparent WebP unless noted, under 300 KB each, in `apps/web/public/art/`, wired through the `ART` map in `apps/web/src/components/ui.tsx`. Motion reuses the existing `.float` class, which the reduced-motion rule turns off.

| File | Size | Where it's used | Prompt |
|---|---|---|---|
| `glaux-lost.webp` | 640² transparent | 404 page (replaces the KO pose there) | transparent. Glaux holding a torn blank parchment map upside down, head tilted, one big drop of sweat, confused eyes. Means "page not found". |
| `glaux-draw.webp` | 640² transparent | Clash result: a settled draw | transparent. Glaux standing between two small identical gold trophy cups, wings raised in a shrug, eyebrows raised, a neutral half smile. Means "draw, nobody won". |
| `glaux-refund.webp` | 640² transparent | Clash result: refunded or void fight; the "No rival" expired state | transparent. Glaux bowing slightly and holding out two plain silver coins with both wings, a curved magenta return arrow arcing behind the coins. Means "both stakes refunded". |
| `glaux-think.webp` | 640² transparent | Coach header while it is answering | transparent. Glaux in a thinking pose, one wrapped wing tip at its beak, eyes looking up, three small gold sparkles above its head. Means "the coach is thinking". |
| `glaux-setup.webp` | 640² transparent | Coach: Setup required (server has no Anthropic key) | transparent. Glaux sitting cross-legged holding a gold wrench, an unplugged lavender cable with a magenta plug lying in front of it, calm determined face. Means "setup required". |
| `glaux-storm.webp` | 640² transparent | Coach: Agon server unreachable | transparent. Glaux crouching under a small dark indigo storm cloud with a magenta lightning bolt, holding a round lavender shield above its head. Means "the server could not be reached". |
| `glaux-search.webp` | 640² transparent | "No open challenges", "No clashes yet", and the creator's "Waiting for a rival" card | transparent. Glaux standing on one foot peering through a long brass and gold spyglass to the right, the other wing shading its brow. Means "searching for a rival". |
| `glaux-wait.webp` | 640² transparent | Clash page: matched, waiting for the bell | transparent. Glaux sitting on a small marble block, arms crossed, tapping one foot, a gold hourglass beside it with lavender sand running. Means "waiting for the bell". |
| `glaux-wave.webp` | 640² transparent | Landing footer art grid | transparent. Glaux waving hello with one wrapped wing tip raised high, big friendly confident grin, the other fist on its hip. Means "welcome, sign in". |
| `glaux-cheer.webp` | 640² transparent | "No squad vaults yet" | transparent. Glaux leaping with a magenta squad pennant on a gold spear held high, mouth open in a battle cry, motion lines. Means "your squad is formed". |
| `rank-up.webp` | 640² transparent | Leaderboard: the ladder header | transparent. Glaux holding a lavender rank shield with a gold star high above its head with both wings, a burst of gold rays behind. Means "next rank". |
| `bell.webp` | 640² transparent | Clash page: settling (waiting for the closing price) | transparent. A gold arena bell hung from a short marble frame wrapped in a laurel wreath, a magenta ribbon on the striker, a few impact lines. Means "the bell settles the fight". |
| `sundial.webp` | 640² transparent | Room page: the round-locking card header | transparent. A small round marble sundial with a gold triangular gnomon and lavender hour notches (no numerals), a laurel sprig at its base. Means "round timer". |
| `reflector-shield.webp` | 640² transparent | Clash page: the Settlement card header (Reflector prices) | transparent. An object only, no character and no person: a single round polished gold mirror shield standing upright on a small marble stand, its mirror face reflecting a simple zigzag price line in lavender and magenta, a ring of gold laurel leaves around its rim. Means "the price oracle". |
| `amphora-lots.webp` | 640² transparent | Royale: the drand coin pick and "Waiting for the deal" | transparent. A classical Greek amphora in lavender and white with a gold meander band (pattern only, no letters), tilted so a few round magenta and gold lot tokens spill from its mouth. Means "the bracket is dealt by lot". |
| `escrow-chest.webp` | 640² transparent | Clash page: "Take the other corner" header | transparent. A sturdy wooden treasure chest with gold bands and a gold owl-face clasp, lid slightly open showing silver coins and a soft lavender glow inside. Means "both stakes locked in escrow". |
| `scroll-quill.webp` | 640² transparent | Squad page: "No proposals yet" | transparent. A blank parchment scroll half unrolled with a white owl feather quill resting across it and a small gold ink pot. Means "no proposals yet". |
| `seal-ring.webp` | 640² transparent | Squad page: "Members only" (two passkeys sign) | transparent. A gold signet ring pressing into a magenta wax seal whose relief is a simple owl face, a second lavender wax seal beside it already stamped. Means "two passkeys sign". |
| `empty-ring.webp` | 640² transparent | "No rooms yet" and "No recent rounds" | transparent. A small empty marble colosseum ring seen from three-quarter above, its lavender and magenta banners rolled up and tied, the sand floor bare. Means "no rooms yet". |
| `empty-bracket.webp` | 640² transparent | "No royales yet" | transparent. An upright marble tablet carved with an empty tournament bracket of plain lines (no text), a gold laurel crown resting on its top edge. Means "no royale brackets yet". |
| `laurel-empty.webp` | 640² transparent | "No results yet" (home) and "No settled fights yet" (profile) | transparent. A single gold laurel wreath hanging from a small bronze peg on a short marble column stub, with a magenta ribbon. Means "no settled fights yet". |
| `arena-night.webp` | 1280×853 | Room page: scene banner | Landscape 1536x1024, fully opaque full-bleed scene, NOT transparent. A grand marble colosseum at night seen from inside the sand floor, two corner banners, lavender floodlight on the left and hot magenta floodlight on the right, gold dust in the air, deep indigo sky. Leave the centre third calm and uncluttered. No people. |
| `clash-scene.webp` | 1280×853 | Clash page: scene banner | Landscape 1536x1024, fully opaque full-bleed scene, NOT transparent. Two armoured gauntlet fists, one lavender and one magenta, colliding in the centre of a marble arena with a gold impact starburst, speed lines and halftone shading, deep indigo background. No people, only the gauntlets. |
