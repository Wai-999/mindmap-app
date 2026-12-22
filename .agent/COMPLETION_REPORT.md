# Completion report — Wave 2 (power features)

**Status: COMPLETED_WITH_NONCRITICAL_LIMITATIONS. Released on your approval (2026-12-21) as 0.2.0** — see
"Release" at the end of this section.

- Branch `wave-2-power`, from `main` @ 7a1f463 (the Wave 1 release + records).
- Spec: `docs/research/freeform-power-upgrade-report.md` §4 Wave 2 (2a-1…2a-13, 2b-1…2b-20), with
  the report's defaults D1–D8.
- 33 slices, one commit each, plus 2 record commits and 1 end-of-wave fix (36 commits). Each slice
  has its own tests and a mutation check. Each also got a browser check on a throwaway desktop
  database (light and dark, a Burmese + English map).

## What changed, in plain words
**Safety and data (2a)**
- The desktop app updates an older library before opening it, with a backup first (2a-1).
- Quitting or closing the window saves first. A crash restarts the local server or reloads the
  page without losing edits. Errors in one panel no longer blank the whole editor (2a-2).
- Undo brings back deleted pictures; files are only cleaned up once nothing (no map, no kept
  version) uses them. Duplicate keeps the folder, tags and files (2a-3).
- Backups run every 6 hours and on quit (7 daily + 4 weekly). Version history is leaner but keeps
  more history. All maps can be exported to, and imported from, one file (2a-4).
- Version history is grouped by day, with Preview (what changed) before Restore (2a-5).
- Undo covers renames and shows what changed (2a-6).
- Tidy knows each card's real size and leaves free items where they are (2a-7).
- Dragging an idea brings its branch. Drop an idea onto another to move it there.
  "Delete, keep its ideas" (2a-8).
- Turn a link into a branch, or detach an idea from its parent (2a-9).
- Outline keyboard: Enter, Tab, Shift+Tab, Alt+arrows, Backspace (2a-10).
- Copy, cut, paste, select all and duplicate anything (2a-11). Paste or drop pictures, files,
  links and lists in. Export a map as a web page (2a-12).
- Recently deleted: a deleted map can be restored for 30 days (2a-13).

**Power features (2b)**
- Links: labels, arrows, colours, solid or dashed (2b-1). Connect mode: press L, then click (2b-2).
  A connections list in the details panel, and Relationships in exports (2b-3).
- Right-click menus everywhere on the canvas (2b-4). Find (⌘F), safe for Burmese (2b-5).
- Notes: tables, task lists, maths ($$ … $$) and a small formatting bar (2b-6).
- Bold and alignment (2b-7). Resizing scales the text; Fit to text (2b-8).
- ⇧1 / ⇧2 zoom, Space to pan, Expand/Collapse all; each map opens where you left it (2b-9).
- Snap to grid; Arrange (align and space out) (2b-10). Copy Style / Paste Style (2b-11).
- Tick tasks on the canvas; done/total on folded branches (2b-12).
- Slides: a colour accent, titles sized to fit, a gentle fade (2b-13).
- Exports are drawn off-screen in the light theme; the screen never jumps. PowerPoint slides are
  tidier (2b-14).
- One Import dialog, with a preview, that opens the import as a new map and repairs broken
  branches (2b-15).
- Dashboard: search inside maps, sort, filter by tag, Manage tags, folder counts (2b-16).
- Desktop menu bar: New Map, Back Up Now, Show Backups, shortcuts, the unsaved-changes dot (2b-17).
- Every write route except file uploads accepts only JSON, so another website can't forge those writes (2b-18).
- Big maps are faster (2000 ideas: card reads 138 → 1 ms). The dashboard thumbnail no longer
  freezes the editor (2b-19).
- Screen readers name each idea. Less motion when the system asks for it. Esc steps out one thing
  at a time (2b-20).

## Bugs fixed along the way (they existed before Wave 2)
- **Live collaboration could empty a map, or undo edits made while joining** (web only; on `main`
  too). Found by the end-of-wave web tests (DECISION_LOG #315–#318). The room was filled before the map had loaded, so
  a second tab could receive an empty map and save it. Also, an edit made while the room was still
  loading was overwritten. Now the room waits for the map, and edits made while it loads are
  merged in. The desktop app has no live collaboration and was never affected.
- Shapes (diamond, ellipse…) exported, and appeared on thumbnails, solid black (#308).
- Word export failed in the installed Wave 1 app (#273, fixed by a browser target list).
- Focus mode could be entered on a view-only map but Esc couldn't leave it (#311). Esc on a focused
  idea dropped the selection as well (#312).
- Others found in browser checks are logged in DECISION_LOG (e.g. #164 the black delete button in
  light mode, #182 Undo closing the details panel).

## Data safety
- Saved map format: `CONTENT_FORMAT_VERSION` is still 1; only optional fields were added.
- Database: one additive change, in both schemas with a migration in each folder — `mindmaps.deletedAt`
  + an index (2a-13). The desktop app applies it itself on first start (2a-1, backup first).
- No feature was removed.
- Your real library was only ever opened read-only (`sqlite3 -readonly`). Every check used a
  throwaway database. The hosted database (Neon) was never touched.
- New dependencies, all free/MIT: remark-gfm, remark-math, rehype-katex, katex (allowed by the
  plan). jszip moved to dependencies. No other packages.

## Verification (at the end-of-wave fix commit)
| Check | Result |
|---|---|
| Baseline (end of Wave 1) | 594 unit tests |
| typecheck / lint | ✓ / ✓ (1 old warning: version-preview.ts unused import) |
| unit (`vitest run`) | **1400 passed / 111 files** |
| e2e desktop-mode (`test:e2e:local`) | **11 passed** |
| e2e web (`test:e2e`, test SQLite + a real Liveblocks room) | **10 passed** (3 failed before the end-of-wave fix). collaboration.spec still fails about 1 run in 5–15: limitation 2 |
| e2e real Electron 43 (`test:e2e:desktop`, bundle rebuilt) | **5 passed** |
| Prisma client restored to Postgres / Electron syntax | ✓ / ✓ |
| Collaboration | two-tab probe 10/10; after the final code, collaboration.spec 4/5 and share-link 5/5 in repeated runs |
| Mutation checks | every slice; see TEST_RESULTS.md |

## Known limitations (none block use)
1. **Held: Zawgyi detection** (convert old-encoding Burmese on paste/import). It needs
   `myanmar-tools` (Apache-2.0, free), which wasn't on Wave 2's allowed list. Waiting for your yes.
2. **Live collaboration, still open (web only, also on `main`; DECISION_LOG #321):** when two tabs
   open a never-before-opened map at nearly the same instant, both fill the new room, and the
   first edit made in one of them can be lost (it shows up as the collaboration test's remaining
   ~1-in-5–15 failure). Proposed fix: fill each room once, from the server. Waiting for your yes.
   Also: the whole map is synced, so if two people edit the same idea at once, the last one wins.
   Edits made while joining are now merged by idea.
3. Screen readers hear React Flow's own name for a line ("Edge from <id> to <id>").
4. Committing a label on a map of ~800 ideas still takes ~150 ms (one re-render).
5. No CI in the repo, so only the local runs above have checked this branch.

## Before release (approved 2026-12-21; done, see Release)
- **Hosted database first:** `npx prisma migrate deploy` against Neon (adds `deletedAt`). Without
  it, the deployed web app's map queries fail. Pushing `main` deploys to Vercel straight away.
- Desktop: wait for "Saved", quit, back up the userData folder, pack mac + win, smoke test. The
  smoke test should cover the library migration, KaTeX fonts in a note, Word export, and the menu
  keystrokes (⌘Z, ⌘N, the unsaved-changes dot, Back Up Now).


## Release (approved by you, 2026-12-21)
- Hosted database (Neon): `prisma migrate deploy` applied `20261221000000_add_recently_deleted`
  (one nullable column + an index; the live Wave 1 app ignores it). `migrate status`: up to date.
- Merged into `main` as 6ec72b2 (a merge commit, so `git revert -m 1 6ec72b2` undoes all of Wave 2);
  `main`'s tree identical to the tested branch; typecheck re-run on main ✓. Version 0.2.0 (afa4727).
- Pushed `wave-2-power` and `main` (`232619f..afa4727`, which also carried the Wave 1 release record).
  Vercel reports "Deployment has completed". The deploy URL is behind Vercel's login, so I couldn't load it.
- Desktop: packed `Mindmap-0.2.0-arm64.dmg` and `Mindmap-0.2.0-win.zip` (in `release/`). You saw
  "Saved" and quit the app. Library backed up first to
  `~/Library/Application Support/Mindmap/manual-backups/pre-wave2-20261221-215414/` (database
  byte-identical, integrity ok, 11 maps, 434 versions, 31 attachments — files identical).
- Smoke test of the packed app on a throwaway copy of that library: version 0.2.0; library upgraded
  (pre-migrate backup made, every map's content unchanged); dashboard 11 maps; a note's $$ maths
  rendered with KaTeX's fonts (200); Word export made a valid .docx; File ▸ Back Up Now → "Backed up";
  File ▸ New Map opened a new map; no console errors; integrity ok after quitting.
- Installed: the 0.1.1 app moved to the Trash (`Mindmap-0.1.1.app`), 0.2.0 copied to /Applications and
  opened on your real library: upgraded (its own `backups/pre-migrate-0.2.0.db` first), integrity ok,
  11 maps / 31 attachments / 434 versions, every map's content identical to the backup (hash).
- Not checked by me (needs a real keyboard on the native menu, SHIP NOTE 2b-17): ⌘Z / ⇧⌘Z on the
  canvas, ⌘Z/⌘C/⌘V/⌘A inside a label, ⌘N, and the close button's dot while typing.

---

# Completion report — Wave 1 (Freeform-style tidy pass)

**Status: COMPLETED_WITH_NONCRITICAL_LIMITATIONS**

- Branch `wave-1-freeform-tidy`, from `main` @ 17f9f56. **Released on your approval (2026-12-20)** — see
  "Release" at the end.
- Spec: `docs/research/freeform-power-upgrade-report.md` §4 Wave 1, with the report's defaults
  D1–D8 assumed as documented (see DECISION_LOG.md header).
- 18 slices (W1.0–W1.17) plus 2 pre-existing bugs found and fixed along the way. Each slice has its
  own commit, its tests, and a browser check on a throwaway desktop database.

## What changed, in plain words
| Slice | What you'll notice |
|---|---|
| W1.0 | Tests can drive the real app end to end on its own throwaway database |
| W1.1 | Shortcuts only act on the canvas (typing in a dialog no longer moves ideas); `?` opens the shortcut list |
| W1.2 | The desktop app's local server only answers the app itself; a stable port; a backup at each launch; no white flash |
| W1.3 | Saving you can trust: no false "conflict", no stuck "Saving…", clear offline/blocked states |
| W1.4 | Burmese text uses Noto Sans Myanmar with room for stacked marks; Unicode file names survive export |
| W1.5 | One shared label editor: pasted text keeps every word; Enter while composing (IME) doesn't end editing |
| W1.6 | Branches dock to one point per side; Tidy knows each idea's real size, so nothing overlaps |
| W1.7 | "+" on every kind of item; the collapse chevron sits on the knot; chrome never overlaps |
| W1.8 | Up/down "+" on idea cards; Tidy keeps your order; new ideas make room; ⌘/Ctrl+Arrow adds in a direction |
| W1.9 | Connections you can see and make: drag a "+", a ring shows where it lands; Connect selected (L) |
| W1.10 | Softer, consistent shadows; dark-mode canvas controls; Light / Dark / System theme |
| W1.11 | Text on coloured ideas picks black or white for contrast; colour swatches have names |
| W1.12 | Freeform-style sticky notes (paper colours, big centred text for short notes) |
| W1.13 | Insert ▸ Shapes (9 shapes incl. circle); maps from a newer version are kept, never damaged |
| W1.14 | A small toolbar floats over the selected idea: colour, real text size (−/+/type a number), shape, icon, … ; ⌥F10 reaches it by keyboard |
| W1.15 | A selected text box shows an outline; corner resizing stays invisible as you asked on 4 Jul |
| W1.16 | The dock is 5 buttons: Undo · Redo │ Tidy · Insert │ More (Export ▸ 7 formats, Import…, Keyboard shortcuts…) |
| W1.17 | A new map shows one faint tip line; the welcome map's text is up to date; the desktop app's first launch gets the welcome map |

Pre-existing bugs fixed (also present on `main`):
- Shift+Enter at the very end of a label lost the line break (from 17f9f56).
- Insert ▸ Text/Idea/Note/Shape lost typing focus as the menu closed. A new empty text box then
  deleted itself, and new items needed a second double-click (998e64e).

## Data safety
- Saved map format unchanged (`CONTENT_FORMAT_VERSION` 1, only optional fields added); no Prisma
  schema changes. Unknown future fields and shapes are kept when an older map is saved again.
- No feature removed: every dock/toolbar action is still reachable (tests assert this). Single-
  selection actions moved from the dock to the floating toolbar.
- Your real databases were never written. Only `sqlite3 -readonly` was used on them. All browser
  checks used a throwaway database, and the hosted database was never touched.
- Your existing desktop user gets no welcome map added (first-creation only, tested).

## Verification
| Check | Result |
|---|---|
| Baseline before changes | typecheck ✓ · lint ✓ · 315 unit tests |
| typecheck (`tsc --noEmit`) | ✓ |
| lint (`eslint src tests`) | ✓ |
| unit (`vitest run`) | **594 passed / 55 files** |
| e2e web (`npm run test:e2e`) | **10 passed** (register/persist, logged-out redirect, live collaboration sync, drag-to-connect ×2, password reset ×2, save trust, share links view/edit + unknown token) |
| e2e desktop (`npm run test:e2e:local`) | **9 passed** (editor end to end behind the guard, unload beacon, 7 local-guard security checks) |
| Browser checks per slice | see TEST_RESULTS.md (each slice row) |
| Mutation checks | forward-compat passthrough, Insert focus fix, local-user race recovery — each test fails without its fix |

## Known limitations (none block use)
1. **Older builds and circles:** a build older than W1.13, such as the desktop app installed now
   (until it's reinstalled), shows an error page for a map that uses the new Circle shape. It never
   overwrites the map. Reinstalling fixes it.
2. Several free-form links on the same side of an idea leave from one shared point (docking is per
   side). This could be refined in Wave 2.
3. **Dev only:** hot reload can reset an open editor tab to an empty "Untitled Mindmap" (reload
   fixes it; no data lost). The editor also shows the store defaults for a moment before the map
   loads (pre-existing). Nothing saves in that window, and the new tip waits for the real map.
4. There's no CI workflow in the repo (`.github/workflows` is absent), so only the local runs above
   have checked this branch.

## Release (approved by you, 2026-12-20)
- Merged into `main` as 232619f (a merge commit, so `git revert -m 1 232619f` undoes all of Wave 1);
  tree identical to the tested branch; typecheck re-run on main ✓.
- Pushed `17f9f56..232619f`. That push triggered Vercel's automatic Production deploy: Vercel reports
  "Deployment has completed". The deploy URL is behind Vercel's login, so I couldn't load it myself. No
  database migrations (nothing under `prisma/` changed).
- Desktop app: built with `npm run electron:pack` (0.1.1, arm64); quit the running app; copied the
  library first to `~/Library/Application Support/Mindmap/manual-backups/pre-wave1-20261220-150815/`
  (byte-identical, integrity ok, 10 maps, 1 user); replaced /Applications/Mindmap.app; launched it.
  The new app made its first launch backup, its server started, all 10 maps are unchanged (title + size
  compared before and after), and the dashboard shows them all.
