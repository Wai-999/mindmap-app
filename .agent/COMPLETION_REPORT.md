# Completion report — 0.3.2 (easier Mac install)

Approved by you and released 2026-12-22 (local time).

- **What changed:** the whole Mac app is now signed (free, no Apple account), so a downloaded copy should no longer be
  called "damaged". One line in Terminal installs or updates Mindmap (`scripts/install-mac.sh`). No change to the app's
  features, the database or the map format.
- **GitHub Release v0.3.2:** published, https://github.com/Wai-999/mindmap-app/releases/tag/v0.3.2 (tag a649f12, latest).
  All three files are identical (SHA-256) to the packages tested here and download without signing in. The app is built
  from 2f4c1ed; the tag adds only the build workflow, README and records. The 0.3.0 and 0.3.1 pages now send Mac users
  to 0.3.2.
- **This Mac:** 0.3.2 installed 2026-12-23 at your request. All 12 maps identical to the backup by hash, 356 versions, 31
  attachments, integrity ok. Backup: `manual-backups/pre-0.3.2-20261223-003115`; 0.3.1 is in the Trash.
- **Not checked:** the first-launch dialogs on another Mac; the Windows builds on a real PC; the GitHub Mac build
  workflow, which never got a machine (DECISION_LOG #389).

---

# Completion report — 0.3.1 (black)

Approved by you and released 2026-12-22.

- **What changed:** Black is a colour choice for every idea (under More colors on notes). Existing maps aren't
  recoloured, and new branches keep the same 8 automatic colours. In the dark theme black lines, dots, outlines and
  text show near-white; a black note stays black. No change to the database or the map format.
- **Web:** main b8a5b20; Vercel reports the deployment completed. Not opened by me (it's behind Vercel's login).
- **This Mac:** 0.3.1 installed. All 12 maps identical to the backup by hash, 391 versions, 31 attachments, integrity
  ok. Backup: `manual-backups/pre-0.3.1-20261222-165129`; 0.3.0 is in the Trash.
- **GitHub Release v0.3.1:** published, https://github.com/Wai-999/mindmap-app/releases/tag/v0.3.1 (tag at b8a5b20,
  latest). All three files' SHA-256 match the local packages and download without signing in; the update rules offer
  0.3.1 to 0.3.0 on Mac and Windows, and nothing to 0.3.1. 20 upload attempts broke off before all three were in.
- **Not checked:** the Windows builds on a real PC; a black idea in the other export formats (a PNG exported
  from the dark theme was checked: black lines, dots, text and note, on white).

---

# Completion report — Wave 3 + web follow-ups

**Status: COMPLETED_WITH_NONCRITICAL_LIMITATIONS. Released on your approval (2026-12-22) as 0.3.0 — web, this
Mac and GitHub (see "Release").**

- Branch `wave-3`, from `main` @ 2da6880 (the Wave 2 release + records). Merged into `main` as c15f075;
  version 0.3.0 is 3612d65.

## What changed, in plain words
**On the canvas**
- **Frames** (3-3): put a frame around ideas (⌥⌘G, or right-click ▸ Frame around selection) and move them
  together; ⌥-drag moves a frame without its ideas.
- **Lock, and front or back** (3-1): right-click ▸ Lock keeps an idea in place — Tidy, dragging and every
  delete leave it alone; Bring to front / Send to back choose which idea sits on top where they overlap.
- **Branches up and down** (3-4): the main idea grows branches above and below as well as to the sides,
  org-chart style (⌘↑ / ⌘↓ on the main idea, or drag a branch above or below it); ⇧⌘↑ / ⇧⌘↓ still add a
  first or last branch to the list.
- **Zawgyi becomes Unicode** (3z): Burmese pasted or imported in Zawgyi is converted, with an Undo.

**Sharing and working together (web)** — 3w-1 … 3w-5c
- Two tabs opening a new map at once can no longer lose an edit (the server fills each live room once).
- View-only visitors see edits live; renames reach every tab and are saved; collaborators' images show.
- Share links you can manage (retry, expiry, the full link, permission in place, revoke); open tabs follow
  their link; saving never stops without saying so.
- Two tabs changing the same thing at once: the second gets a clear answer, not an error.
- A live room holding an older copy no longer undoes work saved without it.
- Each person keeps their own colour and a readable initial (Burmese names start with their first
  syllable); visitors see who else is there.
- Share links are protected against floods; a refused upload says so once.
- Where the server can send mail, new accounts confirm their email first (existing accounts count as
  confirmed).

**Desktop**
- **Update check** (3-2): Help ▸ Check for Updates… asks GitHub now; once a day it asks by itself (Help ▸
  Check for Updates Automatically turns that off). Download opens the installer for this computer.
- **Windows installer** (3-2): `Mindmap-Setup-0.3.0.exe` (one click, your account only, no admin rights),
  alongside the portable .zip.
- The desktop app keeps everything on the computer: it no longer picks up the web app's settings, so it
  doesn't connect to the live-collaboration service (the "Liveblocks" badge some desktop maps showed is
  gone) or try to send mail (#384, below).

## Found and fixed before release
- **The desktop package carried the project's `.env` and the local development database** (#384). `next
  build` copies `.env` into its standalone output, and file tracing swept in `prisma/dev.db` (14 test
  accounts, 21 maps; Turbopack ignores the tracing excludes). The desktop server unpacked both into the
  library folder. Fixed in the build (electron:prepare deletes them before archiving), and
  `scripts/standalone-check.mjs` now fails the build if the archive holds any environment file, database or
  key file — it flagged all three in the old archive and passes on every 0.3.0 package (Mac app, Windows
  folder, Windows .zip). Installing 0.3.0 deletes the old unpacked copy (main.js re-extracts into a fresh
  folder). The 0.1.1 and 0.2.0 packages were never uploaded anywhere (there was no GitHub Release), so as
  far as I can tell nothing was exposed — but **if you ever copied an earlier Mindmap .dmg or .zip to
  another computer or person, that copy contains the web app's keys; tell me and we'll change them.**

## Data safety
- Map content format unchanged (CONTENT_FORMAT_VERSION 1; only optional fields added: `locked`, `zIndex`,
  frames, `branch`). Every existing map opens unchanged (checked by hash on your real library).
- Database change: one nullable column, `users.emailVerified`, in both schemas with a migration in both
  folders; the migration marks every existing account confirmed, so nobody is locked out.
- The hosted database got the column before `main` was pushed; it holds no accounts or maps (it has been
  empty since the data recovery — your maps were never there).

## Verification
- End-of-wave gate on dc43728 (TEST_RESULTS "Wave 3 end"): desktop suite 6, e2e-local 11, full web suite
  11 (real Liveblocks), vitest 1834, typecheck, lint (1 earlier warning).
- After the #384 fix (2de061e): vitest 1837 (146 files), typecheck, lint, desktop suite 6 on a bundle without
  `.env`, e2e-local 11. `main`'s tree identical to the tested branch; typecheck on `main` after the version bump.
- Packed 0.3.0 on a copy of your library (below).

## Known limitations (none block use)
1. A revoked share link: an honest page leaves within about a second; a tampered or offline one keeps its
   live view until it reloads (#332 — you chose to leave it, #385).
2. Rate limits count per server copy, so on Vercel they slow a flood rather than cap it exactly (#347; an
   exact shared counter isn't free).
3. Rooms filled before 3w-2 hold no title; a view-only visitor there logs one console error until a writer
   joins (#326).
4. Burmese initials use the first syllable rather than one letter (#335, deliberate).
5. myanmar-tools is pinned at 1.1.3 because 1.2.0's package is broken (#354).
6. Frames: Tidy leaves frames where they are; frames don't appear in the outline, exports or presentation;
   no "fit frame to its ideas" (#377).
7. The builds aren't code-signed: macOS asks once (Privacy & Security ▸ Open Anyway), Windows SmartScreen
   once (More info ▸ Run anyway). Mac builds are Apple-silicon only.
8. Older notes still open: the dashboard logs a hydration warning (mindmap-card.tsx:56); the minimap can sit
   over a sticky note.
9. No CI in the repo, so only the local runs above have checked this release.

## Release (approved by you, 2026-12-22)
- Hosted database (Neon): `prisma migrate deploy` applied `20261222000000_add_email_verified`; `migrate
  status`: up to date; 0 accounts without the date (0 accounts in all).
- Merged into `main` as c15f075 (a merge commit, so `git revert -m 1 c15f075` undoes all of Wave 3);
  tree identical to the tested branch. Version 0.3.0 (3612d65).
- Pushed `main` (`afa4727..3612d65`, which also carried the Wave 2 release record) and `wave-3`. Vercel
  reports the Production deployment "Deployment has completed". Its address is behind Vercel's login, so I
  couldn't load it.
- Desktop: packed `Mindmap-0.3.0-arm64.dmg`, `Mindmap-Setup-0.3.0.exe` and `Mindmap-0.3.0-win.zip`
  (`release/`; the first Windows installer build downloaded the NSIS toolchain, as approved). All
  unsigned, as planned (#369).
- Smoke test of the packed app on a read-only snapshot of your library (11 maps, 397 versions, 31
  attachments): version 0.3.0; library upgraded (its own pre-migrate backup first, every map's content
  unchanged, every account confirmed); no environment file, database or key in the unpacked server; dashboard
  11 maps; a note's $$ maths rendered with KaTeX's fonts (200); Zawgyi pasted onto the canvas arrived as 2
  Unicode ideas with "Converted from Zawgyi"; More ▸ Export ▸ Word made a valid .docx; File ▸ Back Up Now →
  "Backed up"; Help ▸ Check for Updates… → "Mindmap is up to date"; File ▸ New Map; no console errors; no
  live-collaboration requests; integrity ok after quitting.
- You quit the app. Library backed up first to
  `~/Library/Application Support/Mindmap/manual-backups/pre-wave3-20261222-143253/` (database
  byte-identical, attachments and config identical, integrity ok, 11 maps, 397 versions, 31 attachments,
  1 account).
- Installed: the 0.2.0 app moved to the Trash (`Mindmap-0.2.0.app`), 0.3.0 copied to /Applications and
  opened on your real library: upgraded (its own `backups/pre-migrate-0.3.0.db` first), integrity ok,
  11 maps / 397 versions / 31 attachments, every map's content identical to the backup (hash), no `.env` or
  database in its server folder. Left running.
- GitHub Release: **published 2026-12-22**, https://github.com/Wai-999/mindmap-app/releases/tag/v0.3.0 (tag at
  3612d65, latest, not a draft or prerelease). All three files' SHA-256 match the local packages and download
  without signing in (200, full sizes); the app's update rules offer 0.3.0 to 0.2.0 on Mac and Windows, and nothing
  to 0.3.0. Uploads from this network to GitHub's upload server often break part-way ("bad record MAC" / "broken
  pipe"; cause not proven — GitHub's status was clean and Cloudflare uploads worked): retry each file over
  HTTP/1.1 at full speed; they went in on attempts 9, 4 and 5 of their successful runs.
- Not checked by me: the Windows installer and .zip on a real Windows PC (there's none here); the native
  menu keystrokes on a real keyboard (SHIP NOTE 2b-17).

---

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
