# Architecture

| Entry point | Responsibility |
| --- | --- |
| `src/shared/engine.ts` | Deck, deals, turn validation, scoring, seat-specific views |
| `src/shared/bot.ts` | Bot actions based on one seat’s view and legal moves |
| `src/client/App.tsx` | Mode selection, navigation, and the in-game rules |
| `src/client/Game.tsx` | Shared table, hand, turn controls, results, and scorecard |
| `src/client/Online.tsx` | Room entry, lobby, invitations, seat resume, Socket.IO commands |
| `src/client/Local.tsx` | Pass-and-play privacy, local saves, solo bot turns |
| `src/client/Card.tsx`, `src/client/style.css` | Card faces, suit indicators, layout, and responsive styles |
| `src/client/sound.ts` | Browser-generated cues for selections, bids, plays, and results |
| `src/client/sw.js`, `vite.config.ts` | Production app shell and deck versioning and precaching |
| `server/index.ts` | Static serving, room membership, authoritative online actions, optional Redis |

## Actions and visibility

The engine validates the acting seat, decision phase, and action payload before mutating the game. Classic and Anniversary use the same code for dealing, bidding, trick play, and scoring. Match length and rule mode are independent options. A missing mode or length in an old snapshot defaults to Classic and a full match.

A play retains its physical card ID. The engine records its effective rank, suit, role, and effect separately when declared or copied. Deferred decisions stay in the authoritative state until committed. Juggler selections and the unrevealed stock are server-only. Only the submitted flags and the viewer's own pass selection appear in `view(state, seat)`.

Each Socket.IO connection binds to a stable player ID and a private room channel. The seat token lives in tab session storage. Automatic resume cannot take over an active socket. Explicit recovery requires the private key, and replaces the previous connection for that seat. Match IDs, revisions, and scoped action receipts reject stale commands and make duplicate submissions idempotent. Simultaneous pass actions also carry an exchange ID so they can commit from the same initial snapshot.

Local modes use the same rules. Pass & play hides hands during handoffs. For a Juggler exchange it uses the next pending seat as the handoff target. Solo bots operate on the same per-seat view as a human. Local snapshots live under `wa:off` and `wa:solo`, including pending effects and secret pass commitments.

## Verify changes

Run the checks from the [README](../README.md). For gameplay changes, run the full simulated matches for both rule modes, verify the scorecard, and check pending effects after reconnect. For room changes, exercise create, invite, leave, reconnect, and rematch. For UI changes, check a narrow viewport with all six seats, a hand that scrolls, keyboard card selection, and the sound toggle.

## Artwork and audio

The game uses a single redrawn deck. [The 70-entry manifest](../cards-manifest.json) maps every physical card and the back to `/assets/cards/<asset-id>.webp`. All runtime WebPs are 340 × 500 with transparency. `Card` renders the same assets in the hand, trick, trump, lobby, pending decisions, and glossary. `CardBack` uses the same back for the deck and concealed hands. Scorecards display bid and trick counts.

Artwork came from the supplied `references_02` pack. Its contact sheets, six AI master sheets, original photographs, and white-background JPEGs are working references. In that pack, the manifest's `white_reference` entries refer to files under `references/white-background/`, and `source_sheet` names files under `references/ai-master-sheets/`. The production app serves the WebPs and the observatory backdrop.

Corner rank badges and accessible names come from engine data. The generated art uses similar decorative symbols across cards, the Juggler has no printed 7½, and the Shapeshifter illustration has one upright orientation. The UI labels both fractional ranks and displays the Shapeshifter's chosen role on the original face. A failed image leaves a usable card label in place.

| Engine identity | Asset ID |
| --- | --- |
| 0–51 | Blue, Green, Red, Yellow in blocks of 13, as `<suit>-<rank>` |
| 52–55 | `wizard-0` through `wizard-3` |
| 56–59 | `jester-0` through `jester-3` |
| 60–68 | Stable entries in `SPECIALS` in `src/shared/cards.ts` |
| Face down | `card-back` |

The production build emits `sw.js` with a content fingerprint based on the worker, client build, and deck. The worker precaches the app shell and 70 images on the first online visit, then serves them for offline local play. A new build downloads its assets before activation and replaces the previous Wizard Arcana cache. Online WebSocket traffic and `/health` bypass offline caching. Vite dev mode skips service worker registration.

Web Audio synthesizes cues in the browser. Card images and sounds require no third-party requests during play.
