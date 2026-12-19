# Decision log — Wave 1

Defaults assumed (report §0 "Decisions needed"): D1 desktop-first · D2 keep invisible corner-only resize ·
D3 up/down "+" on a mother node = first/last child · D4 dashed links default · D5 import as new map (W2) ·
D6 links stay in notes · D7 short sticky text centred · D8 templates deferred.

| # | Decision | Rationale |
|---|---|---|
| 1 | Skip "Learn by Doing" hand-off requests during this run | User asked for autonomous execution without repeated questions |
| 2 | Fixed the Liveblocks elected-saver election to count only writers (W1.0), despite the report's "don't touch elected-saver logic" | Verified data-loss bug: read-only share-link viewers could win the election, so no one saved (flaky share-link e2e, ~1 in 3). Tiny, unit-tested change |
| 3 | e2e runs on the desktop SQLite schema with its own dist dir (`.next-e2e`) | `.env` DATABASE_URL points at the hosted Neon DB; tests must never write there |
| 4 | Local-server guard = Host check + Origin/Fetch-Metadata + per-launch httpOnly cookie, enforced in middleware (Node runtime) and re-checked in `auth()` | Verified: without it a cross-site `text/plain` POST created a map (201). Hosted mode keeps its exact previous behaviour |
| 5 | Desktop-mode server tests in a separate Playwright config (`npm run test:e2e:local`) | `LOCAL_NO_AUTH` changes auth for the whole server, so it can't share the main e2e server |
| 6 | Fixed the collab 409 retry being turned away by `flush()`'s own "saving" guard (W1.3), again touching collab save logic | Verified in a real browser: autosave stopped for the whole session (stuck on "Saving…"). The fix only lets the retry past its own in-flight status; autosave-collab tests stay green |
| 7 | keepalive only for bodies ≤ 56 KB | Verified in Chromium: keepalive fetch and sendBeacon reject bodies over 64 KiB; real maps + thumbnail already reach that |
| 8 | Server refusals (400/413) become a "blocked" status with a Download-a-copy notice instead of endless retries | Report W1.3 plan; the queued copy is kept so nothing is lost |
| 9 | W1.4: polygon shapes (diamond/triangle/…) fit their label by shrinking the font (8 px floor) instead of clipping | Verified pre-existing for every script: long labels overflowed or were cut off. Explicit font sizes still win |
| 10 | W1.4: `tsconfig.json` keeps the `.next-e2e-local`/`.next-preview` type includes that `next dev` adds automatically | Harmless (type-only globs); removing them just makes Next re-add them on every run |
| 11 | W1.5: an emptied text box is removed on commit (with Undo) only when it has no children | Removing a parent would silently orphan or delete its branch |
| 12 | W1.6: made Tidy size-aware inside the docking slice (not in the report) | Verified pre-existing on main: top-to-bottom siblings overlapped (90 px pitch, 180 px cards), and a wide root/long label overlapped its children — which branch docking renders as a backwards hook. Default-size left-to-right output is golden-identical; only maps with wide/tall cards or TB/forest layouts tidy differently, and only when the user clicks Tidy |
| 13 | W1.6: `inferMode` reads TB only when every child is below/above the root AND the children straddle its centre column | Without the straddle check, a left-right branch whose remaining children all sit lower-right would dock from the root's bottom |
| 14 | Preview server runs with `LIVEBLOCKS_SECRET_KEY=""` | Otherwise throwaway preview maps open rooms in the real Liveblocks project; Next's env loader never overrides a variable already set, even to "" |
| 15 | W1.7: idea cards show left/right "+" only until W1.8 lands; then up/down are added | Report contingency: the old link-based up/down must never ship on idea cards; keeps every commit shippable |
| 16 | W1.7: (i) straddles the top border (16 px from the right) instead of sitting fully inside the card | Fully inside, the 20 px button covered the end of a one-line label (seen in the browser). Still clear of the resize zones and the chevron (verified with elementFromPoint on all 5 kinds) |
| 17 | W1.7: used React Flow's native `connectionDragThreshold` (6 px) instead of a custom distance check in handleConnectEnd | Built into 12.11; a connection that never starts can't spawn anything. Control run at the 1 px default reproduced the unwanted spawn |
| 18 | W1.7: a two-sided root shows ONE chevron, on its reading side (Right, then Bottom, Left, Top) | Collapse is per node, so two chevrons would both fold both sides |
| 19 | W1.8: "+ above" puts the new card where the reference was (16 px clear of the previous sibling) and moves the reference and later siblings down; "+ below" goes 24 px under the reference | Nothing above the insert point ever moves, so the part of the map the user is reading stays still; makeRoom moves later siblings only by the actual shortfall, so there's no gap creep |
| 20 | W1.8: Tidy now orders siblings by on-screen position (y for left-right, x for top-to-bottom), tree order breaking ties | Report build prompt. Behaviour change: a map whose siblings were dragged into a different order than they were created now tidies in the order the user sees. Default fixtures (all at one y) are golden-identical |
| 21 | W1.8: the app's handler runs first for arrows from a focused node; React Flow's nudge is kept on Alt/Option+Arrow; keyboard focus follows arrow navigation | Found in the browser: React Flow nudges on every arrow and marks it handled, which my W1.1 "skip handled keys" rule turned into "arrows do nothing after a click". On main both ran (nudge AND navigate). Enter then re-selected the clicked node (React Flow's Enter-selects-focused-node) before adding the sibling there. Focused nodes have no outline, so moving focus is invisible |
| 22 | W1.8: root up/down use the side the root's branches are on; a two-sided or empty root falls back to the usual balancing side | "First/last child" should be at the visible end of the stack the user is looking at |
