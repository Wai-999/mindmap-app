# Implementation plan — Wave 1

Source of truth: `docs/research/freeform-power-upgrade-report.md` §4 (Wave 1) and the §7 "Wave 1 (full)"
build prompt. Slices run in order, one commit each (`W1.n: …`), with typecheck, lint and vitest after each
and browser checks for UI slices. Hard rules: delete no feature; content changes are additive optional
fields only (CONTENT_FORMAT_VERSION stays 1); no Prisma schema changes; no new runtime dependencies;
no new permanent toolbar buttons or settings screens; never touch the hosted DB or a SQLite file a running
app has open; no push/merge/release/reinstall without the user's approval.

| Slice | Scope (short) | Verification |
|---|---|---|
| W1.0 | Runnable e2e harness (SQLite), writer-only saver election | full e2e |
| W1.1 | Shortcuts scoped to canvas, layout-safe letters, `?` | unit matrix |
| W1.2 | Local-server guard, stable port, launch backups, first paint, window state | unit + desktop-mode e2e |
| W1.3 | Save pipeline trust (visibility, 409 adoption, blocked/offline, cycle guards) | unit + real-browser e2e |
| W1.4 | Burmese typography (font stack, line height, no clipping) | browser check |
| W1.5 | EditableLabel (one shared inline editor) | unit + browser |
| W1.6 | Branch-side docking | unit |
| W1.7 | Node chrome ("+" on 4 sides) | unit + browser |
| W1.8 | Structural up/down, order-stable Tidy, make room, Cmd/Ctrl+Arrow | unit |
| W1.9 | Connections (handles, Connect selected, key L) | unit + browser |
| W1.10 | Elevation tokens, dark canvas, System theme | browser (light/dark) |
| W1.11 | Contrast-picked text, named swatches | unit |
| W1.12 | Freeform stickies | unit + browser |
| W1.13 | Insert ▸ Shapes, ellipse, forward-compat passthrough | unit |
| W1.14 | Floating mini-toolbar | browser |
| W1.15 | Selection outline + resize cursors (handles stay invisible, D2) | browser |
| W1.16 | Dock diet + More menu (nothing removed, only regrouped) | browser |
| W1.17 | Empty-canvas hint, welcome copy, desktop welcome map | browser |
| End | Full e2e + e2e:local, completion report, ask approval to merge/push/reinstall | — |

---

# Implementation plan — Wave 2 ("power features")

Source: report §4 Wave 2 + §7 "Wave 2 (self-contained)" prompt. Branch `wave-2-power` from main after the
Wave 1 release (232619f + records). Same hard rules as Wave 1, plus: Prisma table changes ONLY after 2a-1 and
always in BOTH schemas with migrations in both folders; allowed new deps only remark-gfm, remark-math,
rehype-katex, katex (cmdk only after confirming MIT); jszip may move to dependencies. Web-only items (W-1..W-3)
wait for the user to confirm the web build is in use (D1). Wave 3 items each need the user's explicit go-ahead.
One commit per slice (`W2a.n:` / `W2b.n:`), tests + typecheck + lint + vitest, browser check for UI slices on
the throwaway `desktop-preview` DB.

| Slice | Scope (short) |
|---|---|
| 2a-1 | Desktop DB migrations on upgrade (pre-migrate backup, refuse unknown, rollback) + schema parity test |
| 2a-2 | Flush before quit, error boundaries, crash/server restart, async first run |
| 2a-3 | Undo-safe attachment cleanup (lazy purge); complete duplicate (folder, tags, files) |
| 2a-4 | Automatic backups, version thinning/dedupe, export-all zip + import as new maps |
| 2a-5 | Version history: grouping, title, preview diff, restore title |
| 2a-6 | Undo UX: title in history, select/pan to changes, keep collapse, no-op task commits |
| 2a-7 | Size-aware Tidy rest: gaps in px, free items stay, branch tidy, balanced, satellites |
| 2a-8 | Children follow parent, drag-to-reparent, delete node only |
| 2a-9 | Link → branch, detach from parent |
| 2a-10 | Outline view keyboard outlining |
| 2a-11 | Clipboard: copy/cut/paste, Select All, duplicate any kind |
| 2a-12 | Drop/paste files, URLs, outlines; sources; HTML viewer export |
| 2a-13 | Recently Deleted (deletedAt, restore, purge) |
| 2b-1…20 | Links styling, connect mode, connections list, right-click, Find, KaTeX/GFM, bold/align, resize semantics, navigation, snap/align, copy style, task ticks, slides, export fidelity, import, dashboard/tags, desktop menu, JSON content-type, performance, a11y/Zawgyi |
