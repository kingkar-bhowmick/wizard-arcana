# Wizard Arcana application

Read the [player guide](docs/how-to-play.md) before changing rules and the [architecture guide](docs/architecture.md) before changing rooms or saves.

- Use `src/shared/engine.ts` for rules and legal actions across all modes.
- Pass `view(state, seat)` to the online client and bots. Send each recipient their own hand and public game data. Keep seat tokens private.
- Keep older local saves and Redis rooms readable. A missing mode means Classic Wizard and a missing format means a full match. Keep existing numeric card IDs stable. Use the supplied rulebook linked in the player guide for Anniversary rules.
- Keep the hand out of the rendered UI until the next pass-and-play player reveals it. Check handoff on a narrow screen.
- Keep rank, suit labels, turn feedback, and scoring readable with sound muted and without relying on color. Use the shared card and back renderers and match image IDs to the manifest. The production build versions and precaches the deck.

Run `npm ci`, `npm test`, `npm run typecheck`, and `npm run build` from this directory. With `npm start` running, use `node tests/smoke.mjs` to verify room creation, privacy, settings, reconnection, and seating. Run the browser checks from the README when modifying the table, handoff, or recovery UI.
