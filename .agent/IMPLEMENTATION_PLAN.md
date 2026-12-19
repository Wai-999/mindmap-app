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
