# Test results — Wave 1

| When | Command | Result |
|---|---|---|
| baseline | typecheck / lint / vitest | pass / pass / 315 pass |
| W1.0 | e2e (SQLite harness) | 7/7 pass; share-link e2e 5/5 after the writer-only election fix (was ~1 in 3 failing) |
| W1.1 | typecheck / lint / vitest | pass / pass / 328 pass |
| W1.2 | vitest; `npm run test:e2e:local` | 352 pass; 7/7 guard checks pass. Control run with the guard removed: cross-site POST → 201 (vulnerable) |
| W1.3 | Chromium keepalive probe | keepalive fetch and sendBeacon reject bodies > 64 KiB (63 KB ok, 65 KB rejected) |
| W1.3 | `tests/e2e/save-trust.spec.ts` before fix | FAIL: stuck on "Saving…" after an app switch mid-edit (live room) |
| W1.3 | `tests/unit/autosave-trust.test.ts` against old autosave | 10/11 fail (the 11th is the "real conflicts still reported" guard) |
| W1.3 | typecheck / lint / vitest / save-trust e2e / e2e:local | pass / pass / 369 pass / pass / 9/9 pass |
| W1.4 | typecheck / lint / vitest; browser (desktop-preview) | pass / pass / 379 pass; Noto Sans Myanmar loaded, `lang=my`, 0 polygon overflows (6 shapes), SVG export embeds the font, Unicode filename kept |
| W1.5 | typecheck / lint / vitest; browser | pass / pass / 390 pass; pasted rich text keeps every word + line break; empty text box removed with working Undo |
| W1.6 | golden compare of Tidy output (old vs new code, default-size fixtures) | LR single- and two-sided: identical; forest LR: later trees +4 px; TB: siblings 90 → 204 px pitch (overlap fixed) |
| W1.6 | guard test: old dominant-side rule on a tidied 4-child fan | >1 exit side (confirms the reported S-curves) |
| W1.6 | typecheck / lint / vitest; browser | pass / pass / 410 pass; Tidy LR on a wide Burmese root: 2 knots, 0 overlaps, equal 80-unit gaps; TB: 1 Bottom knot, 0 overlaps; radial unchanged; `data.layout` persisted |
| W1.7 | node-chrome tests, mutation check | 11 pass; removing the read-only guard or the knot offset fails 6 |
| W1.7 | typecheck / lint / vitest; browser | pass / pass / 421 pass; elementFromPoint on card, diamond, sticky, text, file: 0 overlaps, every control hit-testable, corners = resize; parent-facing "+" puts the child below (no root overlap); 3 px strip drift: no spawn (control at 1 px: spawn); 60 px drag still spawns; hover preview at 0.6 on one node |
| W1.8 | structural-insert tests (19), mutation check | 19 pass; removing the focused-node arrow listener fails 2 (navigate, Cmd+Arrow) |
| W1.8 | typecheck / lint / vitest; browser | pass / pass / 439 pass; "+ below" on a middle child inserts between siblings, 0 overlaps; Tidy keeps Research, Build, Test, Launch; Cmd+↓ inserts after the selection; plain ↓ after a click navigates without moving the node; click → ↓ → Return adds after the arrowed-to node; root "+ above" adds a first child; one Cmd+Z restores count and every position |
| W1.9 | connections unit tests (10) + node-chrome handle tests (3) | 13 pass |
| W1.9 | e2e `tests/e2e/connections.spec.ts` (Chromium, throwaway SQLite) | 2/2 pass: drag "+" onto another idea → one `kind:"link"` edge, 2 nodes, source didn't move; release on own idea → nothing; click "+" → branch child |
| W1.9 | typecheck / lint / vitest; browser | pass / pass / 452 pass; real-mouse drag Launch "+" → Prototype: link, no move; drag back onto Launch: nothing; click "+": child at +240; drop on branch partner: "already connected by their branch" toast; down "+" → empty canvas: linked idea; dashed primary preview line + ring on the hovered idea mid-drag; "+" stays round/24 px/hit-testable as a Handle; 2 selected → pill Connect button + Insert ▸ Connection line → "Connection added" |
| W1.10 | `theme-toggle.test.tsx` (4) + `theme-tokens.test.ts` (5) | 9 pass — exactly Light/Dark/System; the stored choice (System) is the checked one, not the resolved theme; choosing System → `setTheme("system")`; every elev level in :root and .dark; filter level is `drop-shadow(...)`; React Flow vars point at tokens; no `bg-card!` |
| W1.10 | typecheck / lint / vitest; browser (desktop-preview, throwaway SQLite) | pass / pass / 461 pass; dark (System, OS dark): controls bg = card, light text, border = token, controls/minimap/nodes carry the dark elev recipe (inset highlight); minimap mask = muted/70%; dots = muted-fg/70%. Menu shows Light/Dark/System with System ticked; Light → reload → still light (localStorage `theme=light`), controls white; System → `theme=system`, follows OS dark; `--elev-filter` parses as a drop-shadow filter; no console errors |
| W1.11 | `node-style.test.ts` (22) + `node-color-picker.test.tsx` (5) | 27 pass — ratio 21:1/1:1, #rgb = #rrggbb, alpha ignored, NaN for non-hex; all 8 swatches: chosen text has the higher ratio; exactly {Amber, Blue, Emerald, Pink, Red, Teal} get dark; same 8 hexes/order; radiogroup names/checked/check glyph/roving Tab stop; click recolours; arrows+Home/End wrap without recolouring; bulk checks nothing, recolours all |
| W1.11 | typecheck / lint / vitest; browser | pass / pass / 481 pass; picker in app: group "Color", Emerald checked with dark check glyph, only Tab stop; → focuses Blue without recolouring or moving canvas selection; Space applies Blue (dot = rgb(59,130,246)); new sticky set to Emerald → text rgb(31,41,55) on rgb(16,185,129) |
