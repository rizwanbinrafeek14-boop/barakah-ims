# charles-liquid-glass

![The four glasses on four landing pages: prism warp folding the word prism into rainbow fringes over a black gallery wall, deep dome blurring the words deep dome over a jellyfish while its rim bends them, clear crystal bending the word crystal over a shadow full of blue light, and frost veil blurring the word frost over frost ferns](examples/four-looks.jpg)

Puts a glass tile on your landing page that bends your real photo and headline, in the four looks from my reel,
with the code for all four.

```bash
npx skills add LemonFace0309/charles-skills --skill charles-liquid-glass
```

Add `-g` to install it for every project, or copy this folder into `~/.claude/skills/` (Claude Code) or
`~/.agents/skills/` (Codex).

## What it does

- Picks the look that fits your page, then puts the glass on your hero over your own photo and headline
- The glass presses in, lifts and tilts as you drag it, and squashes when you let go
- Sized for phone screens and drags with a finger, and shows a plain frosted tile in browsers without WebGL 2
- Checks at desktop and phone size that the glass shows your real page before it hands it back

![Prism warp moving: the glass is pressed, lifts, glides once round the words prism warp bending them into rainbow fringes, tilts as it moves, and lands where it started](examples/prism-moving.webp)

## The four looks

**Prism warp.** It splits the light at the edges into a rainbow, just like a real prism, and the middle stays clear.
Pick it when the glass is the show: big bold type on a dark page.

![Prism warp up close: the middle of the glass shows the letters as they are, and the edges fold them inward with red, yellow and blue fringes](examples/prism.jpg)

**Deep dome.** Everything under it goes blurry, but the edges still bend like a lens, so the glass looks super
thick. Pick it for a soft, heavy object when nobody needs to read what's under it, and only over very bold, very big
type: thinner letters melt into the blur and it turns into a plain block. Otherwise use frost veil or prism warp.

![Deep dome up close: the letter d of deep bends sharply along the glass's right edge and turns into a soft glow in its blurred middle, over dark water](examples/dome.jpg)

**Clear crystal.** The edges bend really hard, but the middle stays clear, so you can still read through it. Pick it
when people need to read what's under the glass. Give it dark ground behind light type, or it disappears.

![Clear crystal up close: the letters c and r read clearly in the middle, while the y bends at the edge and the stone squeezes into streaks along the rim](examples/crystal.jpg)

**Frost veil.** It blurs whatever's behind it, so text and buttons on it stay easy to read. Pick it when they sit on
the glass. It's the most useful one, and the only one that also works over live parts of a page, like a sign-up form.

![Frost veil up close: the letters under the glass blur evenly, with no bend at the edges](examples/frost.jpg)

## Try it

```text
/charles-liquid-glass put clear crystal on my landing page hero
/charles-liquid-glass which glass look fits my portfolio's headline?
/charles-liquid-glass add frost veil behind the sign-up card in app/page.tsx
```

On a computer you can try all four first: serve the `kit` folder (for example `npx serve kit`), open
`demo/prism.html`, `demo/dome.html`, `demo/crystal.html` or `demo/frost.html`, and drag the glass.

## Needs

Nothing beyond your agent to add it. The glass needs WebGL 2 in the browser; without it you get the frosted tile. I
tested it in Chrome and in Playwright's builds of Firefox and WebKit (Safari's engine) on a Mac, and touch in Chrome's
phone mode. Not yet on a real iPhone or Android phone. The check needs Node 18 or newer and Google Chrome:
run `npm install --prefix scripts` once from this folder.

## Pairs with

[charles-ux-animation](../../design/charles-ux-animation/) if you want the glass to move differently, and
[charles-polish](../../design/charles-polish/) for a last pass on the page around it.

## Credits

The four looks are inspired by Divan Raj's [post on X](https://x.com/desdivj/status/2124447391416033354)
([@divan_raj](https://www.instagram.com/divan_raj/) on Instagram). I measured his clips frame by frame and rebuilt
each look; the code is my own. The demo photographs are mine, made for the reel, and the fonts come from Google Fonts
(Open Font License).
