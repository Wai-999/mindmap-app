# Execution state — Wave 1 (Freeform-style tidy pass)

- Branch: `wave-1-freeform-tidy` (from `main` @ 17f9f56)
- Spec: `docs/research/freeform-power-upgrade-report.md` §4 Wave 1 + §7 build prompt
- Constraints from the user (2026-12-19): preserve maps/features/data; separate branch; run tests;
  **no push, release, deploy or reinstall without explicit approval**; report defaults D1–D8 as assumed.

## Baseline (before any change)
- typecheck: pass · lint: pass · vitest: 35 files / 315 tests pass

## Slices
| Slice | Status | Commit |
|---|---|---|
| W1.0 test harness | done | bf244fe |
| W1.1 keyboard scope | done | 6aaf106 |
| W1.2 desktop guards/port/backup/first paint | done | e40f0b8 |
| W1.3 save pipeline | done | 87501e6 |
| W1.4 Burmese typography | done | 0a0b134 |
| W1.5 EditableLabel | done | 3ae295b |
| W1.6 branch-side docking + size-aware Tidy | done | e309ab4 |
| W1.7 node chrome | done | c9d78de |
| W1.8 structural up/down | done | d32b87a |
| W1.9 connections | done | accfc0f |
| W1.10 tokens/dark/theme | done | 2b50ffe |
| W1.11 contrast/swatches | done | d03df6e |
| W1.12 stickies | done | 2b1b56a |
| W1.13 shapes/forward-compat | done | 9100c5e |
| W1.14 mini-toolbar | done | 1a0af3b (+ fix 998e64e) |
| W1.15 selection/cursors | done | 0212a2b |
| W1.16 dock diet | done | 62a409e + tooltip hints |
| W1.17 hint/welcome | done | 88e4747 |

## Next executable task
Wave 1 RELEASED (user approved 2026-12-20): merged to main (232619f, --no-ff), pushed; Vercel auto-deployed Production (reported success); desktop app rebuilt (0.1.1) and reinstalled. Wave 2 not started.

## Verification environment
`desktop-preview` launch config → `scripts/preview-desktop.sh`: throwaway SQLite at
`tests/e2e-local/.tmp/preview/`, LOCAL_NO_AUTH, port 3400, Liveblocks off. Never `preview_start dev`
(its DATABASE_URL is the hosted database). The preview generates the SQLite Prisma client: run
`npx prisma generate` (or an e2e teardown) afterwards to restore the Postgres client.

---

# Execution state — Wave 2 (power features)

- Branch: `wave-2-power` (from `main` @ the Wave 1 release + records commit)
- User instruction 2026-12-20: "continue next waves". Same constraints as Wave 1 (no push/merge/release/
  reinstall without approval). Wave 3 + web-only items: ask at the end of Wave 2.

## Slices
| Slice | Status | Commit |
|---|---|---|
| 2a-1 migrate on upgrade | done | 209da71 |
| 2a-2 quit/crash/boundaries | done | 4665610 |
| 2a-3 attachments | done | 9d5de82 |
| 2a-4 backups + versions | done | 200befd |
| 2a-5 version history UI | done | 67d0713 |
| 2a-6 undo UX | done | 3184f22 |
| 2a-7 size-aware Tidy | done | 1d0f7e6 |
| 2a-8 structure by dragging | done | 1d4f5d6 |
| 2a-9 link ↔ branch | done | 373d544 |
| 2a-10 outline keyboard | done | 666a377 |
| 2a-11 clipboard | done | f70dc07 |
| 2a-12 drop/paste + HTML export | done | 2c62fc0 |
| 2a-13 Recently Deleted | done | 4b0c6c0 |
| 2b-1 links: label, arrows, line, colour | done | 0fda632 |
| 2b-2 connect mode | done | f69fa68 |
| 2b-3 connections list + Relationships appendix | done | 24324eb |
| 2b-4 right-click menus | done | 936ed0f |
| 2b-5 find (⌘F) | done | 754ae6a |
| 2b-6 notes maths + tables | done | 7b38b5d |
| 2b-7 bold + alignment | done | 250c961 |
| 2b-8 resize semantics + Fit to text | done | 27e2878 |
| 2b-9 navigation | done | a2af7fd |
| 2b-10 snap to grid + Arrange | done | bb56642 |
| 2b-11 Copy/Paste Style | done | 122a4c6 |
| 2b-12 tick tasks on the canvas | done | a418d44 |
| 2b-13 slide polish | done | 123ae2d |
| 2b-14 exports | done | 4af6e5d |
| 2b-15 import | done | f232740 |
| 2b-16 dashboard + tags | done | 05cb9a8 |
| 2b-17 desktop menu | done | dd36620 |
| 2b-18 JSON-only bodies | done | 50beb7f |
| 2b-19 performance (+ thumbnail sketch, shape export fix) | done | fdb87fe |
| 2b-20 a11y (reduced motion, idea labels, Esc order) — Zawgyi HELD | done | c6395e4 |
| W2 end: live collaboration no longer empties a map or undoes edits made while joining (pre-existing; #321 still open); connections e2e fixed for remembered view | done | (this commit) |

## Next executable task (Wave 2)
Wave 2 RELEASED (user approved 2026-12-21: "Desktop and web"): Neon migrated; merged to main (6ec72b2, --no-ff), 0.2.0 (afa4727), pushed; Vercel reports success; desktop 0.2.0 packed (mac dmg + win zip), library backed up (manual-backups/pre-wave2-20261221-215414), smoke-tested on a copy, installed and verified on the real library. User also approved (2026-12-21): add myanmar-tools for the Zawgyi detector; Wave 3 items Frames (C12-v1), Lock + layering (C13-slim), Update check + Windows installer (C48), Vertical branches (C11b); web: fix the collaboration race #321 and build W-1..W-3. Each later release needs approval again. Questions as asked: (1) merge / push / reinstall — needs the Neon `prisma migrate deploy` first (SHIP NOTE 2a-13), userData backup, mac + win pack, smoke test incl. the migration and the SHIP NOTES below; (2) add myanmar-tools (Apache-2.0) for the held Zawgyi detector (2b-20, C35-B); (3) which Wave 3 items; (4) whether the web build is in use (W-1..W-3).

SHIP NOTE (W2 end): the collaboration fix (#315–#318) matters for the web deploy: the deployed web app with Liveblocks can empty or revert a map today (also on main). The desktop app has no Liveblocks and is unaffected. Still open: #321 (two tabs first-opening a brand-new room at the same instant can lose the first edit); proposed server-side seeding needs approval.

SHIP NOTE (2a-13): the hosted Postgres (Neon) is not migrated by the Vercel build. Before main is pushed, `npx prisma migrate deploy` must run against it (adds mindmaps.deletedAt + index; additive). Needs the user's approval; otherwise the deployed web app's map queries fail.

SHIP NOTE (2b-6): in the packed app, open a note with $$ maths and confirm KaTeX's fonts load (report C17: "verify KaTeX fonts resolve in the packaged build"); the dev build loads them (woff2 200).

SHIP NOTE (2b-15): Word export is broken in the installed Wave 1 app (its docx chunk fails to parse: SWC rewrote `super` under Next's default browserslist). Fixed on this branch by package.json browserslist (#273). In the packed app, export a map to Word and open it.

SHIP NOTE (2b-17): real keystrokes can't be driven through the native menu in tests. In the packed app on macOS: ⌘Z / ⇧⌘Z on the canvas undo/redo once; ⌘Z, ⌘C, ⌘V, ⌘A inside a label act on the text; ⌘N makes a new map; the close button shows the dot while a label is being typed and clears after “Saved”; File ▸ Back Up Now shows “Backed up”. On Windows: Ctrl+Z / Ctrl+Y on the canvas and in a label, and the menu bar shows File/Edit/View/Window/Help.

# Execution state — Wave 3 + web follow-ups

- Branch: `wave-3` (from `main` @ 2da6880, the Wave 2 release + records).
- Approved by the user 2026-12-21 (end-of-Wave-2 questions): web build is in use → fix the
  collaboration race (DECISION_LOG #321) and build W-1..W-3; add myanmar-tools (Apache-2.0, 1.2.0,
  no dependencies) for the held Zawgyi detector; Wave 3 items Frames (C12-v1), Lock + layering
  (C13-slim), Update check + Windows installer (C48), Vertical branches (C11b; D3 → up/down branches
  from the main idea, first/last child kept reachable).
- Same constraints as Waves 1–2 (no feature deleted; only optional fields; CONTENT_FORMAT_VERSION 1;
  Prisma changes in both schemas with migrations in both folders; tidy-first; free; never read .env*;
  never modify an open SQLite file; per slice tests + typecheck + lint + vitest + browser check
  (light/dark, Burmese + English) + one commit). Release (merge / push main / reinstall / publishing
  a GitHub release) needs the user's approval again.

## Slices
| Slice | Status | Commit |
|---|---|---|
| 3w-1 collaboration: the server fills each new room once (#321) | done | df982e5 |
| 3w-2 W-1a live view-only updates, title in the room, attachment refetch | done | f58d529 |
| 3w-3 W-1b Share dialog (Retry, expiry, full URL, inline permission, soft revoke, Expired); desktop “Send a copy”; open tabs follow their link; saving hand-over | done | 49d00e8 |
| 3w-4 W-2 collaborator colours, grapheme initials, avatars in the shared banner | done | 432514d |
| 3w-5a W-3 Prisma known errors → 409/404 on every write route | done | d5b6a7f |
| 3w-1b a room behind the saved map no longer undoes it (found by the full web e2e) | done | b73d24d |
| 3w-5b W-3 rate limits on the shared routes | done | 47760db |
| 3w-5c W-3 sign-up email verification (only with SMTP set up) | done | 5887a77 |
| 3z Zawgyi detector on paste/import (myanmar-tools 1.1.3, lazy) | done | fe77732 |
| 3-1 C13-slim Lock + Bring to Front / Send to Back | done | bb98952 |
| 3-2 C48 update check (GitHub Releases) + Windows installer (NSIS) | done | 427034e |
| 3-3 C12-v1 Frames | done | 522503c |
| 3-4 C11b vertical branches | done | dc43728 |
| release prep: the desktop package leaves `.env` and the dev database out (#384) | done | 2de061e |

## Next executable task (Wave 3)
Wave 3 RELEASED (user approved 2026-12-22: "Desktop + web", "Both" — Windows installer + GitHub Release; #332
left as is): Neon migrated (emailVerified); merged to main (c15f075, --no-ff), 0.3.0 (3612d65), pushed; Vercel
reports success; desktop 0.3.0 packed (mac dmg + win NSIS installer + win zip) with the #384 bundle check;
smoke-tested on a read-only snapshot of the library; library backed up (manual-backups/pre-wave3-20261222-143253);
installed and verified on the real library. GitHub Release v0.3.0
published with its three files, checksums verified. Any other release needs approval again.

0.3.1 = "Black" as a colour choice for every idea (DECISION_LOG #386), released on the user's approval (2026-12-22):
merged and pushed to main (b8a5b20), Vercel reports the deployment completed, installed and verified on the real
library (backup manual-backups/pre-0.3.1-20261222-165129). GitHub Release v0.3.1: published with its
three files, checksums verified. Nothing is in progress. Any other release needs approval again.

0.3.2 = easier Mac install (DECISION_LOG #387-#389), released on the user's approval: main pushed, GitHub Release
v0.3.2 published and verified. Installed on this Mac 2026-12-23. Nothing is in progress; any other release needs approval.
