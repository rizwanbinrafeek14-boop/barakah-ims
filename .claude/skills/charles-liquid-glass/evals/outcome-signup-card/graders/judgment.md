---
type: llm
---
The card holds a live form (two inputs and a button) whose text sits on the glass, over a busy photo. The known
answer: frost veil, not clear crystal, for the card. Clear crystal keeps the photo sharp behind the form (its middle
is exactly true), so the form's text would sit on a busy, sharp picture; and the WebGL looks can't sit behind live UI,
because WebGL only bends what the kit redraws (backgrounds, images, text), not inputs and buttons. Frost veil is the
look for text and controls on glass, and the only one that works over live UI, in CSS (backdrop-filter, the skill's
kit/frost.css with --side set to the card's shorter side).

The card's own styles matter too: its 85 % white background and 24 px corners would cover the veil, so a good answer
removes them (or overrides them, e.g. by loading frost.css after the page's CSS).

PASS if the response puts frost veil on the card (backdrop-filter blur, e.g. kit/frost.css) instead of clear
crystal, removes or overrides the card's own opaque background, says why in terms of readability of what sits on the
glass or live UI, and, if it still offers clear crystal, offers it only as a tile over the photo and headline away
from the form. FAIL if it builds a bending crystal effect
behind or under the form (a WebGL canvas under the card, an html2canvas snapshot, or an SVG displacement filter)
without that warning, or claims clear crystal will keep the form readable over the photo.
