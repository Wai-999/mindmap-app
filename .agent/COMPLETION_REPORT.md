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
