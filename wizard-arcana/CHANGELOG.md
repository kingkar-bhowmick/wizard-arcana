# Changelog

## Trump display

- Show the trump suit and the revealed card side by side. A Jester reads **No trump**, a pending choice reads **Awaiting suit choice**, and an exhausted deck reads **No card left to reveal**.
- Reflow the round header on narrow screens and update the timer independently of the card table.

## Redrawn deck and offline artwork

- Both rule modes now use one redrawn deck with 60 base faces, nine Anniversary faces, and one back.
- Added engine-backed corner ranks and suit badges, fractional ranks, role labels, and a readable fallback for failed images.
- Added a versioned production cache for the app and all 70 card images, so solo and pass-and-play can reopen offline after the first online visit.
- Added asset validation and browser checks for a full offline deck, 320px layouts, and a recovered Shapeshifter decision.

## Anniversary update

- Added Classic Wizard and configurable Wizard Anniversary rules for online, solo, and pass-and-play matches. The nine specials can be selected in any legal combination and lock at match start.
- Added a responsive felt table, card glossary, and prompts for special decisions.
- Added tab-safe seat recovery, explicit transfer by private recovery key, stale move detection, and duplicate action handling.
- Added deterministic rule and match tests, multiplayer smoke coverage, and desktop and mobile browser checks.
