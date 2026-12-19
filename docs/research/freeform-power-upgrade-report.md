# Mindmap App: Freeform-Style "Clean and Tidy" Update, Extended Research Report (v4, final)

*2026-12-19 · read-only analysis of `/Users/waiyan/Mindmap app` at commit `17f9f56` · extends `freeform_report.md` (v1 + v2) and `audit_report.md` · revised after a critic review and six gap-fill investigations*

---

## 0. Executive summary

1. **What it achieves.** The update makes the editor behave like Apple Freeform: quiet by default, with controls appearing where you work. **No feature is deleted.** Your maps keep their content, structure, positions and fill colours. Some styling is refreshed:
   - text colour on 5 of the 8 sticky colours (for contrast);
   - the Burmese font and line height;
   - where the (i) and collapse chevron sit;
   - shadows;
   - a parent's edges now leave from one point on its branch side.

   New data fields are all optional, so old maps keep opening.
2. **Wave 1 (18 slices, S/M) builds your hand sketch into the app.**
   - "+" on all four sides of every node, including the mother/idea card.
   - Children fan out of one point on one side.
   - Drag a "+" onto another node to connect two mother nodes.
   - "Connect selected" for two chosen nodes.
   - "+ above / below" makes real structure (sibling before/after; first/last child on a root), not floating links.
3. **Wave 1 also brings in your Freeform screenshots.**
   - A floating mini-toolbar (colour dot · **Aa** · real size).
   - **Insert ▸ Shapes** grid, with a circle added.
   - Pastel stickies with a lifted shadow and centred text.
   - One selection look for every node kind.
   - A 5-button dock.
   - Dark-mode-correct canvas.
4. **Fixes for a Burmese+English writer.**
   - Noto Sans Myanmar: verified available in the installed `next/font` data, works offline.
   - Line height that does not clip stacked marks.
   - Pasted rich text no longer **silently loses words**.
   - Burmese export filenames.
   - Layout-safe shortcuts (likely broken today under a Myanmar layout; inferred from code).
5. **Trust and safety fixes.**
   - The local desktop server stops accepting requests from other websites. Today any page in your browser can POST to it, and a stable port would make that easier.
   - The port is made stable so the crash-recovery queue and theme survive relaunch.
   - A database copy is taken at every launch.
   - No more false "changed elsewhere" toasts (inferred bug).
   - Keys no longer edit the hidden canvas while presenting.
   - Fresh desktop installs get the welcome map.
6. **Wave 2 (power).**
   - Copy/paste; drag-and-drop or paste of files, images and Burmese outlines (source links kept).
   - Children move with their parent; drag-to-reparent.
   - Size-aware Tidy; keyboard outlining in Outline view.
   - Labelled, arrowed connections for causal economics.
   - KaTeX formulas; Burmese-safe Find; right-click menus.
   - Freeform-style text scaling on corner resize.
   - Undo that shows what changed; version previews.
   - Recently Deleted, automatic backups, migrations, faster large maps.
7. **Wave 3 (bigger bets).** Frames, tables, scenes, true vertical branches, an optional local AI via Ollama (**unverified**: Burmese quality unknown), an update check and a Windows installer.
8. **Cost.** Everything is free: no paid APIs or services. New dependencies are limited to KaTeX/remark plugins (Wave 2) and, optionally, `cmdk` (license to confirm).
9. **Status of earlier reports.**
   - Most of v2 is built.
   - Most audit reliability items have shipped.
   - Still open: the mini-toolbar, arrowheads/labels, drag-and-drop, Find, snapping, grouping, tables, scenes, AI; orphaned files on map delete; Prisma error handling; share-route rate limit; email verification.

### Clean-and-tidy design rules (apply to every item)

1. **One entry point per verb.** All creation goes through **Insert** (Idea, Text, Sticky, Shapes ▸, Files, Connection line; later Table and Frame).
2. **Contextual over permanent.** Formatting lives on the selected item's mini-toolbar. The dock holds global actions only: at most 5 permanent buttons in at most 3 groups.
3. **Progressive disclosure, never deletion.** Rare actions move one level deeper (More menu, "…" on the mini-toolbar, right-click, later ⌘K).
4. **Affordances appear where you work.** "+", (i), connector cues and resize cursors show on hover or selection of one node, never across a 100-node map. They hide while dragging or editing.
5. **No new settings unless two real needs conflict.** View preferences are per device and never go into map content.
6. **Tokens, not ad-hoc values.**
   - Spacing: 4, 8, 12, 16, 24, 32.
   - Radii: concentric (inner = outer − padding).
   - Elevation: `--elev-1/2/3` plus `--elev-note`, with a dark variant (lighter surface plus inset highlight).
   - Motion: 120–200 ms.
7. **One selection language.** A 2 px accent outline on every kind. Remote collaborator rings sit outside it.
8. **Hit targets.** At least 24 px visual (WCAG 2.5.8) and a 32–44 px invisible hit area on coarse pointers. Nothing interactive sits on an invisible resize corner.
9. **Colour is never the only cue, and text is always readable.** Text colour is chosen by WCAG contrast; swatches have names and a check mark.
10. **Script-aware typography.** Burmese runs get Noto Sans Myanmar, `lang="my"` and line-height about 1.6. Stacked marks are never clipped. No character-level breaking without testing.

### Decisions needed from you (defaults in bold; Wave 1 assumes the defaults)

| # | Question | Default if you don't answer |
|---|---|---|
| D1 | Is the hosted **web build** still deployed and used? | **Assume desktop-first.** Web-only work (viewer live updates, share expiry, email verification, share rate limits, Liveblocks polish) waits in late Wave 2 / Wave 3. Desktop sharing uses "Send a copy" plus a stand-alone HTML viewer export. |
| D2 | Resizing: on 4 Jul 2026 you asked to "remove these square icons that show resizable, but left function" and to "constraint the resizable drag place just at 4 conners". Do you want Freeform-style **side** "wrap width" dots or visible round corner dots as an opt-in? | **Keep invisible corner-only.** Add resize cursors only. |
| D3 | "+ above/below" on a **mother** node: add a first/last child (Wave 1), or grow a branch upward/downward org-chart style (Wave 3, C11b)? | **First/last child now**, vertical branches later. |
| D4 | Mother-to-mother connections: keep today's dashed grey curve, or make **solid** (as in your sketch) the default? | **Dashed default**, with a solid option per link (Wave 2). |
| D5 | Import default: "Open as a new map" (safer) or today's "Replace this canvas"? | **New map**, with Replace one click away (undoable). |
| D6 | Do you want source/citation chips on the node face (like the IMF/Investopedia chips in `row12042_0`), or are links inside notes enough? | **Links kept inside notes** (Wave 2). Chips in Wave 3 only if asked. |
| D7 | Sticky text: centred like Freeform's "Important" for short notes and left-aligned for long notes? | **Yes.** |
| D8 | Economics templates: which 2–3, and in which language? | **Deferred to Wave 3**; English or your own labels. |

---

## 1. Feature-preservation ledger

**Nothing is deleted.** Every feature stays. Some move one level deeper or onto the selected node, some gain abilities, and some get refreshed styling (marked *styling*).

| # | Existing feature (today) | After the update |
|---|---|---|
| 1 | Idea card (rounded/rectangle/pill), S/M/L presets (no picker since `eba1149`, removed at your request), colour dot/emoji, note/task indicators | **Same look and data.** Gains "+" on 4 sides, chevron on the children's side, (i) moved off the resize corner, mini-toolbar (W1). The preset picker stays removed. |
| 2 | Polygon shapes (diamond, triangle, pentagon, parallelogram, chevron) | **Same.** Clipping of (i), chevron and strips fixed (W1). "Chevron" relabelled **Block arrow**. Gains **ellipse/circle** (W1). |
| 3 | Image node (aspect-locked resize, upload placeholder, rollback, `alt={label}`) | **Same.** Gains mini-toolbar (line colour, Details, …), drag/paste to create, duplicate with file copy (W2). |
| 4 | File chip | **Same.** Same additions as images. |
| 5 | Text node | **Same.** Gains selection outline, text colour, "Type to enter text" placeholder (W1); bold/align (W2). An empty text node is removed when you finish editing (W1) instead of staying invisible. |
| 6 | Sticky note | **Existing stickies keep their fill colours.** *Styling:* text on emerald/teal/pink/blue/red stickies becomes dark for contrast (W1). New stickies are pastel, 180×180, with a lifted shadow and centred text. All 8 branch colours stay available under "More colours". |
| 7 | Hierarchy edges (solid, branch colour, curved) | **Same colour and curve.** *Styling:* they now leave the parent from its branch side, one knot per side (W1). Today they spread to the top/right/bottom after Tidy. |
| 8 | Link edges (dashed grey, select, reconnect, delete X) | **Default look unchanged.** Gains optional label, arrowheads, colour, solid/dashed (W2). The X moves into a small edge bar. |
| 9 | Invisible 10 px border strips + whole-node drop target | **Same.** A click no longer spawns a stray node (W1). The "+" buttons also start connections (W1). |
| 10 | Directional buttons on image/file/text/sticky (left/right = child, up/down = linked node) | **Same behaviour on those kinds.** The shared component now also appears on idea cards, where up/down add structure: sibling before/after, or first/last child on a root (W1). |
| 11 | Click / Cmd-click / Shift-marquee / multi-drag | **Same.** |
| 12 | Corner-only invisible resize (your request) | **Same.** Gains resize cursors (W1). In W2, corners on text and cards scale text with the box. |
| 13 | Insert (Idea, Text, Sticky, Files…, multi-file) | **Same entries.** Gains Shapes ▸ and Connection line (W1); Table and Frame later. |
| 14 | Double-click = new idea; Tab = child; Enter = sibling; drag-to-empty = linked idea | **Same.** Enter keeps sibling order through Tidy and pushes later siblings down instead of overlapping them (W1). |
| 15 | Left/right placement, height-aware sibling placement | **Same.** Size-aware (W2). |
| 16 | 8-colour branch palette | **Same 8 colours in the same order.** Swatches get names (W1). |
| 17 | Text-size stepper 10–64 | **Relocated** into the mini-toolbar **Aa**, which shows the real current size (fixes a jump bug) and accepts a typed number (W1). |
| 18 | Emoji icon picker | **Relocated** into the mini-toolbar for cards. |
| 19 | Shape picker | **Relocated** into the mini-toolbar; same grid as Insert ▸ Shapes. |
| 20 | Colour of text/image/file nodes (`data.color` = line/branch colour) | **Kept** as the mini-toolbar colour dot (image/file) or "Line colour" in "…" (text). |
| 21 | Focus mode | **Same.** "Focus on branch" moves into the mini-toolbar "…". |
| 22 | Collapse with hidden count (cards only) | **Gains:** every kind with children, on the children's side (W1); expand/collapse all (W2). |
| 23 | Bulk colour/delete with Undo toast | **Same.** The multi-select pill gains "Connect" (W1) and "Arrange" (W2). |
| 24 | Cmd/Ctrl+D duplicate subtree | **Same for non-root nodes.** Extended to every kind (W2). |
| 25 | Arrows, F2, Tab, Enter, Delete, Esc, Cmd+Z, Cmd+Shift+Z, Cmd+S | **All kept.** Canvas-scoped and layout-safe; adds Ctrl+Y, `?`, Cmd/Ctrl+Arrow, L (W1). |
| 26 | Shortcuts cheatsheet | **Kept.** Also opens with `?`; lives in More. |
| 27 | Tidy LR/TB/Radial | **Same three items.** Keeps sibling order (W1); size-aware, leaves free items alone, adds "Tidy selected branch" and "Balanced" (W2). |
| 28 | Undo/redo (100 steps) | **Same.** Ctrl+Y (W1). In W2, undo re-selects what changed and covers the title. |
| 29 | MiniMap, dots, zoom Controls | **Same.** Dark-mode themed (W1); optional 20 px snap (W2). |
| 30 | Bottom pill | **Slimmed** to Undo · Redo · Tidy · Insert · **More** (Export ▸, Import…, Shortcuts…). Node buttons move to the mini-toolbar. |
| 31 | Header (back, rename, avatars, outline toggle, Present, History, save pill, theme, Share) | **All kept.** Theme gains **System**; consistent sizes; the back button gets a name. |
| 32 | Inspector (Markdown note, task, attachments) | **Same.** Reachable via mini-toolbar "Details" on touch; notes gain GFM + KaTeX and a "Connected to" list (W2). |
| 33 | Outline view (rename only) | **Same.** Gains Enter/Tab/Shift+Tab outlining, reorder and delete (W2). |
| 34 | Presentation | **Same default.** Editing keys blocked while presenting (W1); colour and Burmese title fit (W2). |
| 35 | Save pill, autosave, 409, beacon, pending-save queue | **Kept.** Fixed (W1); the queue now survives desktop relaunch. |
| 36 | Content envelope versioning | **Kept.** Gains a "made by a newer version" guard, and preserves fields and shapes added by newer builds (W1). |
| 37 | Version history (50) | **Kept.** Smarter retention, preview, title shown and restored (W2). |
| 38 | Attachments + orphan cleanup | **Kept.** Undo-safe (W2). |
| 39 | Liveblocks collab, share links | **Kept.** Fixes depend on D1. |
| 40 | Export (7 formats) / Import JSON + MD | **All kept.** No viewport jump, light-theme exports, Burmese filenames, forgiving outline import with preview (W1/W2). |
| 41 | Templates, welcome map (web registration only) | **Kept.** Welcome copy made accurate; welcome map also on fresh desktop installs (W1). |
| 42 | Dashboard (folders, tags, title search, thumbnails) | **Kept.** Sort, content search, lazy thumbnails, multi-tag filter, tag rename/merge, folder counts (W2). |
| 43 | `LOCAL_NO_AUTH` auto-login | **Same experience.** Requests must now come from the app window (W1). |
| 44 | Electron shell | **Kept.** Guards, stable port, launch backup, no dark flash, remembered window (W1); menu, migrations, backups (W2). |

---

## 2. Where the app stands today

### 2.0 Earlier report items: verified status

| Earlier item | Status now (verified in code) | Goes to |
|---|---|---|
| Directional buttons (v2 #1) | **Built** on image/file/text/sticky (`mindmap-node.tsx:465/517/584/663`). **Missing on idea cards** (`:863`). | W1.7 |
| Text, sticky, 5 extra shapes, file upload, one Insert menu (v2 #2–6) | **Built** | Sticky look W1.12; shapes grid W1.13 |
| Mini-toolbar (v2 #7) | **Missing** (no `NodeToolbar` in src) | W1.14 |
| Arrowheads, link labels (v1 #1, v2 #10) | Missing (no `markerEnd`) | W2 C10 |
| Straight/elbow styles (v1 #2, v2 #9) | Missing | Rejected for now (one curved style) |
| Drag-and-drop files (v1 #3) | Missing (no `onDrop`) | W2 C05 |
| In-canvas Find (v1 #4) | Missing | W2 C09 |
| Image alt text (v1 #5) | **Partial**: `alt={label \|\| "Image"}` (`mindmap-node.tsx:439`). No separate description. | Description field rejected (§5) |
| Rich text in labels (v1 #6) | Missing (size only) | W2 C20 |
| Grouping (v1 #7) | Missing | W3 C12 |
| Guides/snap (v1 #8) | Missing | W2 C03 |
| Node hyperlinks (v1 #9) | Missing | Excluded; source links kept in notes (W2 N19) |
| Tables (v1 #10, v2 #8) | Missing | W3 C16; interim GFM tables in notes |
| Scenes (v1 #11) | Missing | W3 C25-B |
| AI (v1 #12) | Missing | W3 C29 (**unverified**) |
| Freehand pen (v2 #11) | Missing | Rejected (C18) |
| Audit: undo/collab, keyboard nav, versioning, MIME allowlist, beacon + queue, reconnect banner, remote labels, skeleton, cheatsheet, starter content | **Built** | Polished in W1.1 / W1.3 |
| Audit: orphaned files on map delete | **Open** (`api/mindmaps/[id]/route.ts:113` never calls `storage.delete`) | W2 C33 |
| Audit: dashboard payload | **Open** (all base64 thumbnails, `dashboard/page.tsx:24-37`) | W2 C32 |
| Audit: Prisma known-error handling | **Open** (no `P2002`/`P2025`/`PrismaClientKnownRequestError` in src) | W2 N18 (D1-gated) |
| Audit: share-route rate limit | **Open** (`rateLimit` used only in register, forgot/reset password, liveblocks-auth, login) | W2 N18 |
| Audit: email verification | **Open** (per critic grep) | W2 N18 (web only) |
| Audit: tests | 35 unit files. **e2e setup broken**: `tests/e2e/global-setup.ts` runs `prisma db push` on the Postgres schema with a `file:` URL, and the Playwright dev server uses the Postgres client. No `.github`, no CI. | W1.0 |
| Welcome map on desktop | **Missing**: `ensureLocalUser()` (`src/lib/auth.ts:19-25`) upserts the user with no content; seeding happens only in `api/register` | W1.17 |

### 2.1 Inventory by area

**Canvas and nodes**
- Solid:
  - Five node kinds, caret placed at the click point, Shift+Enter.
  - Multi-select with bulk colour/delete, focus mode, arrow-key navigation.
- Rough:
  - No "+" on idea cards (`mindmap-node.tsx:863`).
  - Polygon `overflow-hidden` clips (i), the chevron and the strips (`:715`).
  - Chevron is always on the right, and (i) stacks on it (`:342-354`, `:865-884`).
  - (i) sits exactly on the invisible top-right resize zone, so a click there likely starts a resize (inferred from CSS; not reproduced).
  - A plain click on a strip spawns a stray node (`mindmap-canvas.tsx:168-176`).
  - Text node has no selection outline (`:535-541`).
  - The arrow pointing back toward the parent lands on the grandparent (`editor-store.ts:197-207`).
  - Cmd+D does nothing on parentless kinds (`:936`).
  - Empty text nodes stay as invisible grey italic.

**Connections**
- Solid: 4-side docking; reconnect; delete with undo.
- Rough:
  - `dominantSide()` (`floating-edge.ts:22-28`) picks top or bottom whenever |dy| > |dx|. After Tidy LR, a root with 4 children sends edges out of its top, right and bottom; the 5th same-side child does so even without Tidy.
  - No label, arrowhead or colour on links (`colorOverride` is never read).
  - Silent rejection of a connection.
  - The "+"/arrow buttons are click-only, and dragging one moves the node instead.

**Layout**
- Solid: LR/TB/Radial in one undo step.
- Rough:
  - Fixed spacing (`layout-tree.ts:10-12`): TB siblings 90 px apart while cards are at least 120 px wide (always overlap); LR depth 260 px is narrower than wide labels.
  - Tidy reorders siblings by array order (d3 `stratify` input order), so an inserted sibling jumps to the end.
  - Enter places the new sibling at `ref.y + height + 24`, overlapping the next sibling after a Tidy.
  - Free stickies/text get re-stacked (`:117-144`).
  - Children don't follow a dragged parent.
  - No reparenting.
  - Up/down create parentless link nodes that Tidy throws to the bottom (`editor-store.ts:622-639`).

**Toolbars and chrome**
- Solid: Insert menu; shortcuts dialog.
- Rough:
  - The pill grows to about 15 buttons (`floating-toolbar.tsx:51-109`).
  - Duplicate `LayoutGrid` icon.
  - Mixed size-8 and size-9 buttons.
  - Native `title=` tooltips.
  - Shape/Icon offered on kinds that ignore them.
  - Unnamed back link.
  - The text-size picker starts from 14 and ignores the real (resize-driven) size, so the first "+" shrinks a 40 px label to 16 px (`node-text-size-picker.tsx:14,20`).

**Visual and theme**
- Rough:
  - No elevation tokens.
  - Controls, MiniMap mask and dots stay light in dark mode.
  - No System theme option.
  - White text on emerald/teal stickies at about 2.5:1 contrast (`node-style.ts:15-21`).

**Burmese and accessibility**
- Rough:
  - Geist loaded with the latin subset only (`layout.tsx:9-17`).
  - `leading-snug` on every label.
  - No `isComposing` guard.
  - Paste drops nested text (`mindmap-node.tsx:83-90`).
  - Shortcuts use `e.key` (`use-keyboard-shortcuts.ts:38,46,149`).
  - Burmese export names become `mindmap.*`.
  - Percent-encoded attachment filenames.
  - Hover-only (i); no aria-live; no reduced motion.

**Data safety**
- Solid: codec versioning, 409, beacon, queue, MIME allowlist.
- Rough:
  - Unload path fires on every `visibilitychange` (`autosave.ts:251-255`; likely false 409s).
  - 400/413 retried forever.
  - No offline state.
  - No cycle guards (`tree-utils.ts:20-31,63-74`).
  - Permanent delete with orphaned files.
  - Duplicate drops folder, tags and files.
  - Undo can resurrect a blank image (`update-content.ts:59-80`).
  - 50 versions may cover only minutes of work.

**Desktop and security**
- Solid: single instance, loopback bind (127.0.0.1), context isolation.
- Rough:
  - Random port each launch (`electron/main.js:63-73,148`), so localStorage (theme, recovery queue) resets.
  - With `LOCAL_NO_AUTH`, `auth()` returns the local user for **any** request (`auth.ts:83-90`).
  - Middleware is bypassed (`middleware.ts:12,15`).
  - `AUTH_TRUST_HOST=true` (`main.js:168-174`).
  - Routes parse any Content-Type as JSON. Any web page in your browser can POST to the local server (CSRF), and DNS rebinding could read the library.
  - No `frame-ancestors`.
  - No navigation guard: a note link replaces the editor.
  - No migration on upgrade (`:99-102`).
  - Server killed before windows flush (`:277-279`).
  - Dark flash in light mode.
  - Stale README for macOS Sequoia.

**Export and import**
- Rough:
  - `fitView` without restoring the view.
  - No toasts.
  - PPTX overflows the slide.
  - MD/DOCX drop notes and tasks.
  - The importer silently drops non-bullet lines.
  - Dark cards are captured on a forced white background.

**Dashboard**
- Rough: one sort; title-only search; silent create failure; no folder-delete confirm; single-tag filter; no tag management.

**Performance**
- Rough: about 19 selectors per node, many doing `nodes.find`; `getHiddenIds` runs every frame.

**Tests**
- Rough: e2e setup broken; no CI; no rendering/Electron/IME/a11y tests.

---

## 3. Screenshot-by-screenshot mapping

**`row12042_0.png`: Freeform shape-grid popover (dark appearance) over pasted research text**

| Element | Today | Closed by |
|---|---|---|
| 3×4 grid from Insert | Shapes only via the per-node picker (lucide icons) | **W1.13** Insert ▸ Shapes, 3×3 filled previews of 9 real shapes |
| Rounded, square, triangle, pentagon, diamond, pill, parallelogram | Built | W1.13 |
| Block arrow | Built as "chevron", labelled "Arrow" | Relabelled (W1.13) |
| Circle | Missing | ellipse (W1.13) |
| Line, arrow, curved connector with handle | Missing (links are curved but have no bend handle) | W3 C15-P4 |
| Draw with Pen / Content Hub | — | Rejected (C18) / excluded (licensed) |
| Dark popover look | Popovers use shadcn tokens | W1.10 dark elevation tokens |
| Background: pasted research text with IMF/Investopedia citation chips; free connector line | No paste-to-map; links not kept | **W2 C05 + N19** (outline paste keeps links in notes); chips on the node face are a question (D6) |
| Formulas in the background text | — | **W2 C17** KaTeX |

**`row12042_1.png`: bottom Insert row** (content hub · text · shapes · note · table · attachment)

| Element | Today | Closed by |
|---|---|---|
| One compact Insert entry | Built (one menu, tidier than 6 icons) | Unchanged |
| Text / Note / Attachment | Built | Sticky look W1.12; drag/paste W2 C05 |
| Shapes | Missing in Insert | W1.13 |
| Table | Missing | W3 C16 (interim: GFM note tables, W2) |

**`row12042_2.png`: text item selected**

| Element | Today | Closed by |
|---|---|---|
| 4 round direction buttons | Built for text nodes | Shared component, all kinds (W1.7); drag to connect (W1.9) |
| Blue **side** dots | No equivalent. Apple documents the blue handle as "resizes only the text box" (text re-wraps). | Side wrap-width dots would contradict your corner-only request, so they are a question (D2 → W3 N21) |
| Green dot | No equivalent. Apple: the green handle resizes text and box together. Today a corner drag mixes the two (width re-wraps, height grows the font). | **W2 N13**: invisible corners become proportional "green" scaling on text and cards |
| Mini-toolbar: colour dot · Aa · **18** | Missing; the size picker also mis-reports | **W1.14** (Aa shows the real size) |
| Blue selection rectangle | No outline on text nodes | W1.15 |
| "Type to enter text" placeholder | "Empty text" italic; empty nodes linger | W1.5 (placeholder + empty cleanup) |

**`row12042_3.png`: sticky selected + finished "Important" sticky**

| Element | Today | Closed by |
|---|---|---|
| Square pastel-yellow sticky | Content-sized, saturated amber | W1.12 |
| 8 visible handles (corners + edge midpoints) | Invisible, corner-only, **as you asked on 4 Jul** | Kept; cursors added (W1.15); opt-in only if D2 = yes |
| 4 direction buttons | Built | W1.7 |
| Mini-toolbar **below** the note | Missing | W1.14 (Bottom for stickies) |
| Lifted shadow, darker at the bottom corners | No resting shadow | W1.12 "lifted corners" `--elev-note` |
| Bold "Important" centred both ways, large | Left-aligned; 180 px note would get about 40 px text (bug) | W1.12 grid-centred (caret-safe) + `stickyFontSize` |

**`row16070_0.jpeg`: your hand sketch**

| Element | Today | Closed by |
|---|---|---|
| "+" above, left and below the mother node | Selection-only arrows, not on cards | W1.7 "+" on 4 sides of every kind |
| Children fanning out of **one point on one side** | **Partial.** Edges spread to the top/right/bottom when siblings are tall (dominant-axis docking). | **W1.6** branch-side docking, one knot per side |
| The right "+" sits exactly where child lines start | Chevron fixed at the right | W1.6/W1.7 chevron and "+" placed on the knot via one shared side helper |
| Drag from "+" to make a child or link | Click-only; dragging moves the node | **W1.9** "+" is a connector: drag to a node = link, drag to empty canvas = child/linked idea |
| Two mother nodes joined by a line ("ability to connect each other in mother nodes") | Works only via invisible strips; no "connect these two" | **W1.9** drag "+" onto the other node, or select both → Connect (L); right-click (W2) |
| That line is solid and straight | Links are dashed grey curves | W2 C10 adds "solid"; the default is a question (D4) |
| Small tick marks at node corners | — | Read as corner resize zones: kept invisible, with cursors (W1.15) |
| Children smaller than mother | Built (presets/font size) | — |

**`row16070_1.png` / `row16070_2.png`: earlier app with 4 large square corner handles**

These were attached to your 4 Jul 2026 messages "remove these square icons that show resizable, but left function" and "constraint the resizable drag place just at 4 conners" (verified in your session transcript; done in `89bfcee` and `eba1149`). They show **what you asked to remove**, so the handles stay invisible and corner-only. Two-line Burmese+English labels → W1.4 typography.

**`row16703_0.png`: box with an inward arrow** — This is the lucide "Scaling" icon of the size-preset button, removed at your request in `eba1149` ("remove this function as in screenshot"). It is not reintroduced. The S/M/L data still renders.

**`row11504_0.png`: current map (red/blue branches, chevrons, Burmese + English)**

| Element | Today | Closed by |
|---|---|---|
| Root edges leave its top, right **and** bottom | This screenshot predates `89bfcee`'s 4-side snap; today's code reproduces the 3-side spread after Tidy | W1.6 |
| Chevron right of every card, (i) stacked on it | Rough | W1.7 |
| Burmese text | OS fallback font, tight lines | W1.4 |
| Free roots | Forest re-stacked by Tidy | W2 C14 anchors trees; free items stay |

---

## 4. Roadmap in waves

Each item lists ID · effort (S/M/L) · value (1–5) · code anchor. "N" IDs are new items from the gap-fill pass.

### Wave 1: quick tidy wins that make it feel like Freeform (build order W1.0 → W1.17)

| Order | ID | Title | Area | Effort | Value | Anchor |
|---|---|---|---|---|---|---|
| W1.0 | N07 | Working test harness (+ optional free CI) | data safety | S | 3 | `tests/e2e/global-setup.ts:13-17` |
| W1.1 | C44 | Scope the keyboard handler | data safety | S | 4 | `use-keyboard-shortcuts.ts:20-23,31,156` |
| W1.2 | N05+N06+C42-A | Local-server guards, stable per-install port, launch backup, clean first paint | desktop | M | 5 | `electron/main.js:63-73,148,168-174,217-231`; `auth.ts:83-90` |
| W1.3 | C43-A | Save-pipeline trust fixes + cycle guards | data safety | M | 4 | `autosave.ts:106,142-186,251-255` |
| W1.4 | C34 | Burmese typography, filenames | a11y/Burmese | M | 5 | `layout.tsx:9-17`; `download.ts:17-23` |
| W1.5 | C35-core+N08 | One EditableLabel: plain-text paste, IME-safe Enter, placeholder, empty-text cleanup | a11y/Burmese | M | 4 | `mindmap-node.tsx:83-90,546-837` |
| W1.6 | N01 | Branch-side edge docking + one shared side helper | connections | M | 5 | `floating-edge.ts:22-28`; `branch-side.ts:11-39` |
| W1.7 | C01 | "+" on four sides of every node; de-stacked chrome | canvas | M | 5 | `mindmap-node.tsx:342-409,715,863-884` |
| W1.8 | N04 (C11a) | Up/down "+" as structure on idea cards; order-stable Tidy; make room; Cmd/Ctrl+Arrow | layout | M | 5 | `editor-store.ts:510-531,622-639`; `layout-tree.ts:22-47` |
| W1.9 | N02+N03 | Connections you can see and make: drag "+", drop ring, Connect selected | connections | M | 5 | `mindmap-canvas.tsx:140-176` |
| W1.10 | C23 A–C | Elevation tokens, dark canvas, Light/Dark/System | toolbars (visual) | S | 3 | `globals.css`; `mindmap-canvas.tsx:253-260` |
| W1.11 | C36-slim | Contrast-picked text, named swatches | a11y | S | 3 | `node-style.ts:15-21` |
| W1.12 | C22 | Freeform sticky notes | nodes/content | M | 3 | `mindmap-node.tsx:601-674` |
| W1.13 | C15 P1–3 | Insert ▸ Shapes + ellipse + forward-compat | nodes/content | M | 4 | `node-shape-picker.tsx`; `validations/mindmap.ts:13-24` |
| W1.14 | C19 (+real size) | Floating mini-toolbar | toolbars | M | 4 | `floating-toolbar.tsx:83-108` |
| W1.15 | C07-slim | One selection language + resize cursors | canvas | S | 2 | `mindmap-node.tsx:120-149,535-541` |
| W1.16 | C21-slim | Dock diet + More menu + chrome consistency | toolbars | M | 3 | `floating-toolbar.tsx:51-64` |
| W1.17 | C28-slim+N08 | Empty-canvas hint, accurate welcome copy, desktop welcome map | productivity | S | 3 | `templates.ts:89`; `auth.ts:19-25` |

Wave 1 has no items in views/presentation, AI, collaboration, export, dashboard or performance, and **no Prisma changes**. New optional content fields in Wave 1: `node.data.textColor`, root `node.data.layout`, the shape value `ellipse`.

**Contingency.** If W1.8 slips, W1.7 renders only the left/right "+" on idea cards. Never ship the old link-based up/down on idea cards: Tidy, collapse, delete and every export would treat those nodes as unrelated roots.

#### Data safety and tests

**W1.0 · N07 · test harness** · S · 3 · `tests/e2e/global-setup.ts:13-17`; `playwright.config.ts`
- **Why.** e2e cannot run today: `db push` uses the Postgres schema with a SQLite URL, and the dev server uses the Postgres client. W1.14's guest check needs it.
- **Plan.**
  - Global setup runs `prisma generate --schema=prisma/local/schema.prisma` and `prisma db push --schema=prisma/local/schema.prisma`, the same approach `electron:prepare` uses.
  - A `globalTeardown` runs `prisma generate` to restore the Postgres client.
  - Document "stop your dev server before `npm run test:e2e`".
  - Optional `.github/workflows/ci.yml` (typecheck, lint, vitest on push). It is free within GitHub's included minutes; check your plan for private repos.
- **Accept.** `npm run test:e2e` passes `share-link.spec.ts`. Afterwards the normal dev server still starts.
- **Risk.** Low. The approach is unverified until run once.

**W1.1 · C44 · scope the keyboard handler** · S · 4 · `use-keyboard-shortcuts.ts:20-23,31,38,46,127-156`; `presentation-overlay.tsx:35-46`
- **Why.**
  - Tab, Enter, Delete and arrows fire from menus, toolbar buttons and the presentation overlay, so Delete while presenting edits the hidden canvas.
  - Shift+Tab adds a child.
  - `e.key` letters likely fail under a Myanmar layout.
  - This is a prerequisite for the mini-toolbar.
- **Plan.** New `keyboard/shortcut-scope.ts`:
  - `shouldIgnoreShortcut(e)` returns true for: `defaultPrevented`; `isComposing` or keyCode 229; a target inside `[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[data-radix-popper-content-wrapper],[data-editor-chrome]`; or when `[aria-modal=true]` exists.
  - `isCanvasScope(target)` is true for `document.body` or anything inside `.react-flow`.
  - `keyOf(e)`: Latin `e.key` lower-cased, otherwise `e.code` `KeyX` → `x`.
  - Cmd/Ctrl+S works everywhere. Tab/Enter/Delete/arrows/F2/Cmd+D are canvas-scoped. Shift+Tab returns without `preventDefault`. Ctrl+Y = redo.
  - `?` (handled **before** the read-only return) dispatches `mindmap:open-shortcuts`.
  - Delete skips ids hidden in collapsed branches.
  - Presentation root: `role="dialog" aria-modal="true"`.
  - Plain toolbar buttons use `onMouseDown` `preventDefault` so focus stays on the canvas.
- **Accept.**
  - Delete inside a dialog, menu or presentation does nothing.
  - Cmd+Z with key `ယ` / code `KeyZ` undoes.
  - Shift+Tab moves focus.
  - Tab right after clicking "Add child" still adds a child.
  - `?` works on a view-only map.
- **Tests.** Extend `use-keyboard-shortcuts.test.tsx`, dispatching from real targets.
- **Risk.** Low-medium (over-blocking; covered by a test).
- **Sources:** https://developer.chrome.com/docs/modern-web-guidance/guides/forms/ime-safe-enter-submit

**W1.3 · C43-A · save-pipeline trust** · M · 4 · `autosave.ts:106,142-186,201-255`; `save-status-indicator.tsx`; `tree-utils.ts:20-31,63-74`
- **Why** (each inferred from code, not reproduced):
  - The unload beacon also fires on *visible*, which advances the server `updatedAt`; the next PATCH then gets a 409 and shows "changed elsewhere" about your own edit.
  - An edit made while a save is in flight can wait 10 s.
  - 400/413 are retried forever.
  - There is no offline state.
  - A cycle hangs `getDescendantIds`.
- **Plan.**
  - The visibility handler acts only when `hidden`, using the normal keepalive flush. The beacon stays for `pagehide`/`beforeunload`. The pending save is written **before** any send.
  - A 409 whose `body.content` canonically equals the last sent content adopts `body.updatedAt` silently.
  - After `markSaved`, reschedule if still dirty.
  - 400/413 become `blocked`: no retries until the next edit, plus a toast with "Download a copy (JSON)".
  - `online`/`offline` listeners set an `offline` status.
  - The indicator gets `role=status aria-live=polite`, Retry, and a calm dot instead of a static spinner.
  - Visited-set guards in `getDescendantIds`/`getDepth`.
  - Collab elected-saver logic stays untouched.
- **Accept.** Switching apps mid-edit never shows a conflict toast; a real second-tab edit still does; a 413 stops retrying and explains why; airplane mode shows Offline, then syncs.
- **Tests.** Extend `autosave-durability.test.ts`; cycle termination; `autosave-collab.test.ts` stays green.
- **Risk.** Medium (save path).

#### Desktop

**W1.2 · N05 + N06 + C42-A · local-server guards, stable port, launch backup, first paint** · M · 5 · `electron/main.js:63-73,96-148,164-174,217-231,246`; `src/lib/auth.ts:83-90`; `src/middleware.ts:12,15`; `next.config.ts`
- **Why.**
  - With `LOCAL_NO_AUTH`, every request is treated as you.
  - Any web page open in your normal browser can POST to `127.0.0.1:<port>`: create maps and folders, rename via the beacon route, upload files. Handlers parse `text/plain` bodies as JSON, so no preflight is needed.
  - A DNS-rebinding page can read the whole library. Loopback-only binding does not stop requests that start in your own browser.
  - Today the random port is the only obstacle, and a stable port removes it. So the guards ship **in the same slice, before** the port change.
  - A stable port is still needed: localStorage, which holds the crash-recovery queue and theme, is per origin, and today the origin changes every launch.
- **Plan (all scoped to `LOCAL_NO_AUTH`; hosted and dev behaviour unchanged).**
  1. **Guards.** Pure `src/lib/local-guard.ts` `checkLocalRequest({host, origin, secFetchSite, method, launchCookie}, cfg)`:
     - Host must be `127.0.0.1:PORT` or `localhost:PORT`, else 421 (anti-rebinding).
     - Unsafe methods need Origin equal to the local origin ("null" rejected). If Origin is absent, `Sec-Fetch-Site` must be `same-origin`/`none`, else 403 (anti-CSRF).
     - Cookie `mm_launch` must equal `LOCAL_LAUNCH_SECRET` (`timingSafeEqual`), else 403. Skipped when that env var is unset (dev).
     - Wire it into the `auth.ts` local branch via `headers()`/`cookies()`, returning null on failure, so every `auth()` caller is covered.
     - Middleware gets `runtime:'nodejs'`, a matcher covering everything except `_next/static`, `_next/image` and `favicon.ico`, and returns 421/403 in local mode.
  2. **main.js.**
     - `LOCAL_ORIGIN`, plus `LOCAL_LAUNCH_SECRET = crypto.randomBytes(32).toString('base64url')` passed via env.
     - `session.defaultSession.cookies.set({url, name:'mm_launch', value, httpOnly:true, sameSite:'strict'})` (a session cookie) before `loadURL`.
     - Fix the misleading `AUTH_TRUST_HOST` comment.
  3. **Navigation lock.**
     - `will-navigate` and `setWindowOpenHandler`: same-origin is allowed; `http`/`https`/`mailto` go to `shell.openExternal`; everything else is denied.
     - Note links stop replacing the editor.
  4. **Headers.** `next.config.ts`: `Content-Security-Policy: frame-ancestors 'self'`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: same-origin`.
  5. **Stable per-install port.**
     - On first run, pick `49152 + randomInt(16000)` and persist it in `config.json`. Reuse it on later launches.
     - If it is busy, fall back to a random port and save that; retry once on `EADDRINUSE`.
  6. **Launch backup.** Before the server is forked (no process has the DB open, thanks to the single-instance lock), copy `mindmap.db` plus any `-wal`/`-shm` to `userData/backups/launch-<timestamp>/`. Keep the last 5.
  7. **First paint.**
     - `show:false` plus `ready-to-show`.
     - `backgroundColor` from `nativeTheme`; `loading.html` follows `prefers-color-scheme`.
     - Window bounds persisted and clamped (pure `clampBounds`).
  8. **README.** Replace "Right-click → Open" with the Sequoia steps: System Settings ▸ Privacy & Security ▸ Open Anyway.
- **Schema.** None (only optional `config.json` keys).
- **Accept.**
  - A cross-site `fetch(..., {method:'POST'})` from Chrome gets 403; a forged Host gets 421; the app works normally, including the autosave beacon and attachments.
  - Iframing the dashboard from another origin is blocked.
  - Theme and the pending-save queue survive relaunch; a launch backup appears.
  - A note link opens the default browser.
  - No dark flash.
- **Tests.** `local-guard` matrix (hosts, Origin/null/missing + Fetch-Metadata, cookie); `pickPort`; `clampBounds`; backup rotation.
- **Risk.** Medium (local auth path). Verify the unload beacon carries Origin and the cookie in Electron DevTools. Stricter Content-Type checks wait for W2 because of uncertainty about the beacon's content type.
- **Sources:**
  - https://github.com/modelcontextprotocol/typescript-sdk/security/advisories/GHSA-w48q-cv73-mx4w
  - https://modelcontextprotocol.io/specification/2025-06-18/basic/transports
  - https://www.sentinelone.com/vulnerability-database/cve-2025-49004/
  - https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
  - https://nvd.nist.gov/vuln/detail/CVE-2026-27978
  - https://www.electronjs.org/docs/latest/tutorial/security
  - https://www.electronjs.org/docs/latest/api/cookies
  - https://nextjs.org/blog/next-15-5
  - https://www.macrumors.com/2024/08/06/macos-sequoia-gatekeeper-security-change/

#### Accessibility and Burmese

**W1.4 · C34 · Burmese typography** · M · 5 · `layout.tsx:2,9-17,30`; `globals.css:130`; `mindmap-node.tsx:552,574,631,653,820,841`; `download.ts:17-23`; both attachment `[attachmentId]` routes
- **Plan.**
  - Add `Noto_Sans_Myanmar` via `next/font/google` with `{subsets:['myanmar'], weight:['400','600','700'], variable:'--font-myanmar', display:'swap', preload:false}`. The installed Next 15.5.19 font data lists this family with subset `myanmar` and weights 100–900. Files are self-hosted at build time, so it works offline. No extra dependency is needed.
  - Font stack: `var(--font-geist-sans), var(--font-myanmar), ui-sans-serif, system-ui, 'Myanmar Text', 'Myanmar Sangam MN', sans-serif`.
  - `src/lib/i18n/script.ts` with `hasMyanmar()` (U+1000–109F, U+AA60–AA7F, U+A9E0–A9FF).
  - Myanmar labels get `lang="my"` and `leading-[1.6]` (polygons also `py-[0.15em]`). Same for the outline input, inspector title and slide heading.
  - Keep `break-words`. **No** `overflow-wrap:anywhere`.
  - `slugifyFilename`: NFC, keep `\p{L}\p{M}\p{N}`, strip only reserved characters, avoid Windows reserved names, fall back to "mindmap".
  - Attachment downloads: ASCII `filename=` plus RFC 5987 `filename*`, built by one shared helper.
- **Accept.** Burmese renders in Noto offline on macOS and Windows Electron; no clipped stacked marks in card/sticky/diamond/pentagon at S/M/L; a Burmese-titled map exports under its Burmese name.
- **Tests.** `hasMyanmar`; slugify; Content-Disposition round trip; manual visual check on both OSes; PNG export embeds the font.
- **Risk.** Low. Burmese nodes get about 15% taller; size-aware Tidy is W2.
- **Sources:**
  - https://nextjs.org/docs/app/api-reference/components/font
  - https://fontsource.org/fonts/noto-sans-myanmar/about
  - https://www.unicode.org/faq/myanmar.html
  - https://madegooddesigns.com/burmese-font-pairings/

**W1.5 · C35-core + N08 · EditableLabel, placeholder, empty-text cleanup** · M · 4 · `mindmap-node.tsx:60-90,546-569,625-648,814-837`; `editor-header.tsx`; `outline-view.tsx`
- **Why.** Pasting from the web, Word or a PDF inserts `<span>`/`<div>`, and `getEditableText` **drops their text on commit** (silent data loss). Enter also commits mid-composition. The three editors are copy-pasted. Empty text nodes linger invisibly.
- **Plan.**
  - Extract `editable-label.tsx`.
  - `onPaste` inserts `text/plain` only. `getEditableText` recurses (DIV/P → newline).
  - Composition ref plus an `isComposing`/keyCode 229 guard on Enter.
  - `spellCheck={!hasMyanmar(text)}`.
  - **Esc still commits** (deliberate, per the comment at `:526`).
  - While editing, the placeholder reads **"Type to enter text"** on text, sticky and card. When not editing, an empty card/sticky still shows a faint "Empty idea"/"Empty note".
  - Committing an empty label on a **text** node removes it through the normal delete path (Undo toast).
  - The IME guard is added to the title and outline inputs.
  - Zawgyi conversion is W2.
- **Accept.** A pasted styled paragraph keeps all its words; Enter while composing does not exit; Shift+Enter adds a line; Esc commits; caret-at-click works; an empty text box disappears with Undo; visuals are otherwise identical.
- **Tests.** `editable-label.test.tsx` (HTML+plain paste, `isComposing`, 229, Shift+Enter, Esc, empty-text removal).
- **Risk.** Medium-low.
- **Sources:**
  - https://bugs.webkit.org/show_bug.cgi?id=165004
  - https://www.electronjs.org/docs/latest/tutorial/spellchecker

**W1.11 · C36-slim · contrast-picked text, named swatches** · S · 3 · `node-style.ts:15-21`; `defaults.ts:3-12`; `node-color-picker.tsx:34-48`
- **Plan.**
  - Replace YIQ ≥ 150 with a WCAG luminance choice between `#1f2937` and `#fff`; export `contrastRatio`.
  - `NODE_SWATCHES=[{hex,name}]`, with `NODE_COLORS` derived from it (same 8 hexes, same order).
  - Picker: radiogroup, names, `aria-checked`, check glyph.
- **Visible change.** Emerald, teal, pink, blue and red stickies get dark text. Stated in §0.
- **Tests.** Loop over all 8: the chosen text colour has the higher ratio; order unchanged.
- **Sources:**
  - https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html
  - https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html

#### Connections and layout

**W1.6 · N01 · branch-side edge docking + one shared side helper** · M · 5 · `floating-edge.ts:22-28,56-99`; `mindmap-edge.tsx:37-76`; `branch-side.ts:11-39`; `editor-store.ts:~476,987-997`; `layout-menu.tsx`
- **Why.** This is your sketch's central promise. Today a root's edges leave from up to 3 sides after Tidy LR, verified by arithmetic on the real layout code: siblings at dy = ±90/±270 with dx = 260. Children are entered from top or bottom, which makes S-curves instead of a fan.
- **Plan.**
  - `getBranchEdgeParams(source, target, axis)`. Horizontal axis: source at the Right/Left midpoint toward the child, target at the parent-facing side. If the child's centre x lies inside the parent's column (stacked), fall back to the dominant axis to avoid a loop. Vertical axis likewise.
  - `edge-docking.ts`:
    - `getTreeLayoutModes(nodes, edges)` uses WeakMap memo, O(n+E).
    - Mode = root `data.layout` ?? `inferMode(root)`: TB if every child is entirely below (or above) the root; else LR.
    - `resolveHierarchyEdgeParams`: LR → horizontal, TB → vertical, radial → today's behaviour.
  - `applyLayout(positions, mode)` stamps `data.layout` on affected roots in the same `set()` (one undo).
  - The edge reads its mode through a primitive selector.
  - **Link edges keep dominant-axis docking.**
  - One `sideOf()` helper is used by `getNodeBranchSide`, `countChildrenOnSide`, `pickChildSide`, `addChildNode` inference, and `getFanSides(nodes, edges, id)`. W1.7 uses the latter to place the chevron and "+" exactly on the knot.
- **Schema.** `nodeDataSchema.layout: z.enum(['LR','TB','radial']).optional()` (read on roots only).
- **Accept.**
  - After Tidy LR on a root with 4 children, each with 1 grandchild, all root edges leave **one** point on the right (Right → Left).
  - A two-sided root gives exactly 2 knots; TB gives one Bottom knot.
  - Radial and link edges are unchanged.
- **Tests.** `floating-edge.test.ts` (shared exit at dy −450/0/+450; stacked fallback); new `edge-docking.test.ts` ("one knot after Tidy", plus a guard asserting the old function gives more than one side on the same fixture); `inferMode`; `applyLayout` stamping; schema.
- **Risk.** Medium-low. *Styling* change on existing maps.
- **Sources:**
  - https://reactflow.dev/examples/edges/simple-floating-edges
  - https://help.syncfusion.com/diagram-sdk/react/mindmap-layout
  - https://xmind.com/blog/beautiful-mind-maps

**W1.8 · N04 (C11a) · up/down "+" as structure on idea cards; order-stable Tidy; make room; Cmd/Ctrl+Arrow** · M · 5 · `editor-store.ts:510-531,609-640`; `layout-tree.ts:22-47`; `use-keyboard-shortcuts.ts:91`
- **Why.**
  - Up/down today create parentless link nodes. Tidy throws them below every tree, collapse doesn't hide them, delete orphans them, and exports list them as separate roots.
  - Tidy also moves an inserted sibling to the end.
  - Enter's new sibling overlaps the next one.
- **Plan.**
  - On **idea cards**: up/down on a non-root node insert a sibling before/after (XMind's Shift+Enter/Enter). On a root they add a first/last child at the top/bottom of the `pickChildSide` stack.
  - New `insertSiblingAt(ref,'before'|'after')` splices the node and its edge next to the reference, so outline and exports keep the order. It uses the parent's branch colour, one `commitHistory`, and opens the new node in edit mode. `addSiblingNode` reuses it.
  - **Text, sticky, image and file nodes keep today's link behaviour.**
  - Make room: same-side siblings after the insert point, with their subtrees, shift by the shortfall in the same `set()`.
  - Order-stable Tidy: `stratified.sort` by y (LR) or x (TB) before layout.
  - Cmd/Ctrl+Arrow calls `addDirectionalNode`. Plain arrows still navigate.
- **Accept.** "+ below" on a middle child inserts between siblings, nothing overlaps, and Tidy keeps the order. "+ above" on a root adds a first child. One undo each. Up/down on a sticky still creates a linked note.
- **Tests.** Move the up/down link test (`editor-store.test.ts:942-952`) onto a sticky fixture. Add: insert index; root first/last child; make-room shifts descendants; Tidy keeps the inserted order and is idempotent; Cmd+Arrow vs plain arrow.
- **Risk.** Medium (Enter placement changes slightly; intended).
- **Sources:**
  - https://xmind.app/m/236d9a †
  - https://xmind.com/user-guide/topic-editing-new †
  - https://community.miro.com/ask-the-community-45/how-to-have-the-nodes-for-the-mindmap-on-all-4-sides-not-just-two-7516
  - https://plus.excalidraw.com/how-to-start
  - https://d3js.org/d3-hierarchy/hierarchy

**W1.9 · N02 + N03 · connections you can see and make** · M · 5 · `mindmap-canvas.tsx:140-176`; `mindmap-node.tsx:267-338`; `floating-toolbar.tsx:70-81`; `insert-menu.tsx`
- **Why.** Your sketch asks to connect mother nodes. Today the only way is invisible 10 px strips, and dragging an arrow button moves the node (false affordance).
- **Plan.**
  - The "+" buttons become React Flow source Handles: `<Handle type="source" id="plus-<side>" isConnectableEnd={false} onClick={…}>`. A custom `onClick` overrides click-to-connect (Handle spreads `...rest` last in 12.11.1). Handles add `nodrag`.
  - Call `useUpdateNodeInternals(id)` when the "+" mount/unmount, otherwise the drag silently does nothing.
  - `connectionDragThreshold={5}`.
  - `handleConnectEnd`:
    - Release inside the source's own rect → cancel.
    - From `plus-left`/`plus-right` onto empty canvas → `addChildNode(from, pos)`.
    - From `plus-up`/`plus-down` or a strip onto empty canvas → today's `addLinkedNode`.
    - Dropping on a node → link (existing `addLinkEdge`).
  - Rejected connections show a toast ("already connected by the branch").
  - Drop-target ring via `useConnection(c => c.inProgress && c.toNode?.id === id)`. Preview line dashed in the primary colour.
  - **Connect selected:**
    - `connectSelectedNodes()`: 2 nodes → 1 link; more → each links to the primary. Skips existing pairs. One history entry. Toast with count and Undo.
    - Entry points: a "Connect" button in the multi-select pill (only with 2+ selected), key **L** (`e.code KeyL`, canvas scope), and **Insert ▸ Connection line** (enabled with 2+ selected).
- **Accept.** Drag the right "+" of mother A onto mother B → one link and no node moves. Click "+" → child as before. Release back on A → nothing happens. Select A and B, press L → linked.
- **Tests.** Store tests for `connectSelectedNodes`; canvas guard helpers; e2e (drag `[data-handleid=plus-right]` onto a second node → one `kind:'link'` edge).
- **Risk.** Medium. This touches the connection start path that `211b7d8` once fixed; hit-test corners versus "+".
- **Sources:**
  - https://support.apple.com/guide/freeform/frfm1e6c3d3e/mac
  - https://reactflow.dev/api-reference/react-flow
  - https://reactflow.dev/api-reference/hooks/use-update-node-internals
  - https://community.miro.com/ask-the-community-45/i-am-always-accidentally-drawing-a-line-between-two-objects-is-there-a-way-to-shut-this-off-8234
  - https://xmind.com/user-guide/relationship-new

#### Canvas

**W1.7 · C01 · "+" on four sides of every node; de-stacked chrome** · M · 5 · `mindmap-node.tsx:342-409,715,863-884`; `mindmap-canvas.tsx:168-176`; `editor-store.ts:197-207`
- **Plan.**
  - `node-chrome.tsx` with `SideAddButtons`, `InfoButton` and `CollapseToggle`, rendered in all 5 branches, including the idea card.
  - Lucide `Plus` in the existing 24 px circle; 40 px invisible hit area on coarse pointers; existing aria-labels kept.
  - Visible when selected, and at 60% on the single hovered node. Mounted only then. Hidden while editing or dragging, and in read-only.
  - `InfoButton` sits inside the card at least 12 px from every corner, so it never covers the invisible resize zone (verify with `elementFromPoint`). Visible on hover or selection.
  - `CollapseToggle` appears on any kind with children, at the N01 knot from `getFanSides`. The "+" on that side sits outside it.
  - The parent-facing side on a non-root places the child below (`height + 24`), never on the grandparent.
  - Polygon: outer `overflow-hidden` becomes `isolate`, and clipping moves to the inner label row.
  - Clicks under 6 px on a strip spawn nothing.
- **Accept.** Card "+" on 4 sides; chevron on the left for left branches; (i), chevron, "+" and resize corners never overlap; diamond/triangle unclipped; read-only shows nothing.
- **Tests.** `node-chrome.test.tsx`; placement test; distance helper.
- **Risk.** Medium (hot render path).
- **Sources:**
  - https://community.miro.com/ideas/744
  - https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
  - https://tldraw.dev/blog/a-review-of-design-tool-hover-areas

**W1.15 · C07-slim · one selection language + resize cursors** · S · 2 · `mindmap-node.tsx:120-149,535-541`
- **Plan.** Shared `SELECTION_OUTLINE` (2 px primary, 2 px offset) applied to text nodes. `nwse`/`nesw` cursors on the invisible corners. The `CornerResizeHandles` comment records that invisible, corner-only handles were your explicit 4 Jul request.
- **Accept.** A selected text node shows an outline; corner hover shows the diagonal cursor; resizing is unchanged.
- **Tests.** RTL outline class test.
- **Sources:** https://support.apple.com/guide/freeform/frfmaec1128f/mac

#### Nodes and content

**W1.12 · C22 · Freeform sticky notes** · M · 3 · `mindmap-node.tsx:601-674,608`; `defaults.ts`; `editor-store.ts:725-750`; `node-style.ts:7-9`
- **Plan.**
  - `NOTE_COLORS`: soft yellow `#FFF3A3` (default), peach, pink, mint, sky, lavender, grey.
  - New stickies: 180×180.
  - `stickyFontSize(w,h,text)`: clamp 14–40, ×1.35 for Myanmar; an explicit size wins. This fixes the about-40 px text bug.
  - Lifted shadow: `--elev-note` plus two blurred, rotated pseudo-element shadows at the bottom corners (behind via `isolate`), composed after ring layers.
  - **Centring (caret-safe):**
    - The sticky body is a CSS grid with `place-items:center`.
    - The `EditableLabel` is a full-width block child (no flex inside `contenteditable`).
    - A click in empty vertical space places the caret at the end.
    - Text is horizontally centred when it has no line break and is 60 characters or fewer; otherwise left-aligned (D7). Bold `font-semibold`.
  - Sticky colour picker: `NOTE_COLORS`, the note's current colour, and **"More colours"** with the 8 branch colours (nothing lost).
- **Accept.** Insert ▸ Sticky looks like "Important"; long Burmese fits; old stickies keep their fill.
- **Tests.** `stickyFontSize`; every `NOTE_COLORS` entry gets dark text; updated `addStickyNote` spec.
- **Risk.** Low-medium (caret placement in the grid; test it).
- **Sources:**
  - https://support.apple.com/guide/freeform/frfm6b59871e/mac
  - https://tobiasahlin.com/blog/layered-smooth-box-shadows/

**W1.13 · C15 P1–3 · Insert ▸ Shapes, ellipse, forward-compat** · M · 4 · `node-shape-picker.tsx`; `insert-menu.tsx:136-147`; `validations/mindmap.ts:13-24`; `content-codec.ts`
- **Plan.**
  - `lib/mindmap/shapes.ts` (moved constants plus `SHAPE_META`) and `ellipse` (`<ellipse>`, safe zone 0.15, aspect 1).
  - `ShapeGrid` with filled SVG previews, shared by Insert ▸ Shapes (3×3) and Change shape. "Chevron" becomes "Block arrow".
  - `addShapeNode` via a private `standalonePosition()` helper.
  - **Forward-compat (fixes the earlier silent-drop concern):**
    - `shape` accepts the known enum **or** any string of 30 characters or fewer, stored as-is. The renderer maps unknown values to "rounded" via `toKnownShape()`. Unknown values survive a save.
    - `nodeDataSchema` and `edgeDataSchema` are parsed with `.passthrough()`, so fields written by newer builds are preserved. TS types still come from the strict schema; the 2 MB body cap still applies.
    - `decodeContent` throws a distinct "made by a newer version" error when the envelope version exceeds 1.
  - Already-installed older builds still fail closed on `ellipse` (error page, no overwrite).
- **Accept.** Insert ▸ Shapes ▸ Circle creates an ellipse; Change shape shows the same tiles; an unknown shape renders rounded and is still present after autosave.
- **Tests.** Schema (ellipse, unknown preserved, passthrough keeps an extra key), codec too-new, store, `shape-grid.test.tsx`.
- **Risk.** Medium-low (passthrough typing; keep strict types).
- **Sources:** https://support.apple.com/guide/freeform/frfm8479c716/mac

#### Toolbars and inspector (incl. visual system)

**W1.14 · C19 + real size · floating mini-toolbar** · M · 4 · `floating-toolbar.tsx:70-108`; `mindmap-node.tsx:215,362`; `node-text-size-picker.tsx:14,20`; `editor-store.ts:708`
- **Plan.**
  - `node-mini-toolbar.tsx` wraps `<NodeToolbar>`:
    - Offset 48 (clears the "+"). Top for card/text/image/file; Bottom for sticky.
    - `nodrag nopan nowheel`, `role=toolbar`, `data-editor-chrome`.
    - Mounted only when `selected && !readOnly`. Visible for exactly one settled selection.
  - Items (pure `toolbarItemsFor`):

    | Kind | Items |
    |---|---|
    | Card | colour, Aa, shape, icon, … |
    | Sticky | colour (pastel + More colours), Aa, … |
    | Text | **text colour**, Aa, … (… includes **Line colour** = `data.color`) |
    | Image/file | **line colour**, Details, … |

  - "…": Add child, Add sibling, Focus on branch, Details, Delete.
  - **Aa shows the real size.**
    - `effectiveFontSize(data)` replaces the three duplicated computations.
    - The trigger shows "18", or "Auto · 32".
    - Steps start from the effective size. A typed number is accepted (10–64; clamps until W2 raises the cap).
  - Generic `updateNodeStyle`.
  - The dock's single-selection group is removed. A code constant re-enables it as a fallback.
- **Schema.** `textColor: z.string().max(20).optional()`.
- **Accept.**
  - Card shows the pill above; sticky shows it below; text recolours.
  - Multi-select shows no pill.
  - Guests see none (`share-link.spec.ts:48`, runnable after W1.0).
  - Constant size at zoom 0.1 and 2.
  - The first "+" on a 40 px auto label goes to 42, not 16.
  - **Every former pill action is reachable, including line colour on text/image/file.**
- **Tests.** `toolbarItemsFor`; `effectiveFontSize`; `updateNodeStyle`; visibility predicate; Delete inside `[data-editor-chrome]` does nothing.
- **Risk.** Medium-low.
- **Sources:**
  - https://reactflow.dev/api-reference/components/node-toolbar
  - https://developer.apple.com/design/human-interface-guidelines/toolbars.md
  - https://community.miro.com/ideas/want-to-be-able-to-move-pin-or-hide-the-floating-editing-toolbar-15695

**W1.16 · C21-slim · dock diet** · M · 3 · `floating-toolbar.tsx:51-64`; `layout-menu.tsx:4,39`; `editor-header.tsx:43-47,83`
- **Plan.**
  - Pill: **Undo · Redo | Tidy · Insert | More**. More holds Export ▸ (shared `ExportMenuItems`), Import…, Shortcuts…. Dialogs render outside the menu content, with controlled props and existing triggers kept.
  - Tidy icon becomes `Network`.
  - Header buttons use the `icon` size.
  - Back link: `aria-label="Back to all mind maps"`.
  - Shortcut hints shown in menus.
- **Accept.** 5 permanent buttons; all 7 export formats, Import and Shortcuts work from More.
- **Tests.** More-menu RTL; `keyboard-shortcuts-dialog.test.tsx` unchanged.
- **Sources:** https://developer.apple.com/design/human-interface-guidelines/disclosure-controls.md

**W1.10 · C23 A–C · elevation tokens, dark canvas, System theme** · S · 3 · `globals.css`; `mindmap-canvas.tsx:253-260`; `theme-toggle.tsx:17-28`
- **Plan.**
  - `--elev-1/2/3`, `--elev-note`, `--elev-filter`, with dark variants.
  - `.react-flow` variables for Controls, MiniMap mask and dot colour. Remove the `bg-card!` hack.
  - Light/Dark/System menu driven by `useTheme().theme`.
- **Accept.** Dark Controls and MiniMap match the theme; System selectable and persists after W1.2.
- **Sources:**
  - https://joshwcomeau.com/css/designing-shadows/
  - https://developer.apple.com/design/human-interface-guidelines/dark-mode.md

#### Productivity

**W1.17 · C28-slim + N08 · empty-canvas hint, welcome copy, desktop welcome map** · S · 3 · `templates.ts:85-93`; `auth.ts:19-25`; `mindmap-editor-shell.tsx`
- **Plan.**
  - One faint `pointer-events-none` line: "Double-click to add an idea · Drag a + to connect · Press ? for shortcuts". Shown only when not read-only, canvas view, at most 1 node, 0 edges, `revision 0`, not in focus mode.
  - Welcome line 89: "Insert menu adds text, sticky notes, shapes and files".
  - `ensureLocalUser`: on first creation only (`findUnique` → `create`), also create the welcome map via `buildWelcomeContent`. Existing users are unaffected.
- **Tests.** Hint RTL; local-user creation seeds exactly one map; an existing user gets none.
- **Sources:** https://nngroup.com/articles/empty-state-interface-design

---

### Wave 2: power features

Split for shipping. **2a** covers safety, structure and core power; **2b** covers polish and secondary power. D1 gates the web-only items.

| ID | Title | Area | Effort | Value | Anchor |
|---|---|---|---|---|---|
| **2a** | | | | | |
| C42-B | Migrate local SQLite on upgrade + schema parity test | data safety | M | 4 | `electron/main.js:99-102` |
| C47-rest | Flush before quit, error boundaries, crash restart, async first run | data safety | M | 4 | `electron/main.js:136,157-214,277-279` |
| C33-C/B | Undo-safe attachment cleanup; complete duplicate | data safety | M | 4 | `update-content.ts:59-80`; `duplicate/route.ts:20-27` |
| C41-A | Automatic backups, version thinning, export all | data safety | L | 4 | `versions.ts:3-31` |
| N16 | Version history: title, preview, restore title | data safety | M | 3 | `version-history-panel.tsx:44-95` |
| N17 | Undo that shows what changed (+ title, stable collapse) | productivity | M | 3 | `editor-store.ts:1046-1082`; `history-store.ts:5-8` |
| C14+N12 | Size-aware Tidy, free items stay, branch tidy, balanced, satellites near anchor | layout | M | 5 | `layout-tree.ts:10-12,117-144` |
| C06-core | Children follow parent; drag-to-reparent; delete node only | canvas | L | 4 | `mindmap-canvas.tsx:227` |
| N10 | Turn link into branch / detach from parent | connections | M | 3 | `editor-store.ts:762-860` |
| N14 | Keyboard outlining in Outline view | views | M | 4 | `outline-view.tsx` (108 lines) |
| C04 | Copy/cut/paste, Select All, duplicate any kind | canvas | M | 5 | `editor-store.ts:932-985` |
| C05+N19 | Drop/paste files, images, URLs, outlines; keep source links; HTML viewer export | nodes/content | M | 4 | `insert-menu.tsx:49-103` |
| C33-A | Recently Deleted (after C42-B) | data safety | M | 4 | `api/mindmaps/[id]/route.ts:104-115` |
| **2b** | | | | | |
| C10-slim | Link label, arrowheads, colour, solid/dashed | connections | M | 4 | `mindmap-edge.tsx:24-115` |
| N09 | Connect mode (L with one selected, click a target) | connections | S | 3 | `use-keyboard-shortcuts.ts` |
| N11 | "Connected to" list in inspector; relationships in exports | connections | S | 3 | `node-inspector-panel.tsx` |
| C27 | Right-click menus, then ⌘K palette | toolbars | M | 4 | `mindmap-canvas.tsx:218-251` |
| C09 | Find (⌘F), Burmese-safe | productivity | M | 4 | `mindmap-canvas.tsx:118-139` |
| C17 | KaTeX + GFM in notes/slides | nodes/content | M | 4 | `node-inspector-panel.tsx:127` |
| C20-slim | Bold, alignment in Aa | nodes/content | M | 3 | label editor |
| N13 | Freeform resize semantics + fit to content | canvas | M | 4 | `mindmap-node.tsx:111-149`; `node-style.ts:7-9` |
| C08-trim | Fit/zoom to selection, expand/collapse all, remember view | canvas | M | 3 | `mindmap-canvas.tsx:251` |
| C03-slim | Snap to grid + Align/Distribute | canvas | M | 3 | `floating-toolbar.tsx:70-81` |
| C24-A | Copy/Paste Style | canvas | S | 2 | `editor-store.ts:892-903` |
| C26-A | Tick tasks on canvas, n/m on collapsed | nodes/content | S | 2 | `mindmap-node.tsx:851-860` |
| C25-A | Slide polish (colour, Burmese title fit) | views | S | 3 | `presentation-overlay.tsx:52,69` |
| C31+N20 | Export fidelity, light-theme exports and thumbnails | export | M | 4 | `to-image.ts:20-30`; `to-pptx.ts:28-40` |
| C30-trim | Forgiving outline import + preview, notes/tasks in MD/DOCX, import as new map | import | M | 3 | `from-markdown.ts:17` |
| C32-A+N15 | Dashboard: sort, content search, lazy thumbnails; tags: multi-filter, rename/merge, chips, folder counts | dashboard | M | 3 | `dashboard/page.tsx:24-37` |
| C45-A | Preload, minimal native menu, edited dot | desktop | M | 3 | `electron/main.js:8` |
| N05-b | `readJsonBody` Content-Type check (after beacon check) | desktop | S | 3 | 18 `request.json()` calls |
| C40-A | Large-map selector pass + bench | performance | M | 3 | `mindmap-node.tsx:223-259` |
| C37-A | Reduced motion, node aria labels, Esc closes inspector first | a11y | S | 2 | `node-inspector-panel.tsx:97-108` |
| C35-B | Zawgyi detect-and-convert toast | Burmese | S | 2 | `editable-label.tsx` |
| **D1-gated (web)** | | | | | |
| C39-core | Viewer live updates, title sync, Share dialog fixes, desktop "Send a copy" | collaboration | M | 3 | `editor-store.ts:1018-1024`; `share-dialog.tsx:35-61` |
| C38-A | Stable collaborator colours, Burmese initials | collaboration | S | 2 | `presence-avatars.tsx:31` |
| N18 | Prisma known-error handling, share-route rate limit, email verification | data safety | M | 2 | `api-response.ts`; `api/shared/[token]` |

#### 2a details

**C42-B · migrate on upgrade** · M · 4
- Ship `prisma/local/migrations` as `extraResources`.
- `electron/migrate.js` runs **before** the server forks:
  1. Back up to `backups/pre-migrate-<ver>.db`.
  2. Apply missing `migration.sql` files in transactions.
  3. Insert `_prisma_migrations` rows.
  4. Refuse to start if the DB contains unknown (newer) migrations.
- `node:sqlite` in packaged Electron 43 is **unverified**. The fallback is Prisma in the server's `instrumentation.ts`.
- `prisma-schema-parity.test.ts`.
- **Required before any Prisma change.**
- **Tests:** run against a temp copy of `template.db` (applies, idempotent, refuses unknown, rolls back on failure).

**C47-rest · quit, crash, boundaries** · M · 4 (the navigation lock already shipped in W1.2)
- `before-quit` → IPC `desktop:flush` → `flushNow()`, with a 3 s timeout and an `isQuitting` guard.
- Section error boundaries around canvas, inspector and presentation, plus `global-error.tsx`.
- Async tar extraction and a 30 s startup window.
- Renderer reload capped at 3 per minute; server restart on the same stable port.
- **Accept:** edit, then Cmd+Q immediately → the edit is there on relaunch; killing the server shows "Reconnecting" and then recovers.
- **Sources:** https://www.electronjs.org/docs/latest/tutorial/crash-reporting · https://releases.electronjs.org/pr/51900 †

**C33-C/B · attachments** · M · 4
- Stop deleting files inside `applyMindmapUpdate`. Lazily purge only attachments referenced by neither the current content nor any retained version. This fixes undo and version-restore resurrecting blank images.
- Duplicate copies folder, tags and files via a shared `copyAttachment()`, rolling back on failure.

**C41-A · backups and versions** · L · 4
- Running backups use `VACUUM INTO` through an internal route guarded by W1.2's checks plus the launch secret. Never copy a live DB file raw.
  - Schedule: every 6 h and on quit.
  - Keep 7 daily + 4 weekly.
  - Copy only new attachment files.
- File ▸ Back Up Now / Show Backups (C45-A).
- Versions:
  - Skip identical content.
  - A position-only save within 2 min updates the latest row.
  - Retention: everything from the last hour (cap 30), hourly for 48 h, daily for 30 days, weekly after that; hard cap 200.
- "Export all" zip (jszip moved to `dependencies`); import creates new maps and never overwrites.
- **Sources:** https://www.sqlite.org/howtocorrupt.html · https://www.sqlite.org/wal.html · https://www.inkandswitch.com/essay/local-first/

**N16 · version history UI** · M · 3
- Group rows into Today, Yesterday and by date, and show the stored title.
- "Preview" opens a read-only outline of the version's labels, with counts of added, removed and renamed nodes compared with now, before Restore.
- Restore also restores the title, in the same undo step once N17 lands.
- Labels and pins are W3.

**N17 · undo that shows what changed** · M · 3
- Optional `title` in `HistorySnapshot`; `setTitle` commits (coalesced per rename).
- Undo/redo select the surviving changed nodes and pan to them if off-screen.
- The current `collapsed` flags are kept on restore.
- `updateNodeTask` skips no-op commits.
- Collab `applyRemoteContent` still resets history (unchanged).

**C14 + N12 · size-aware Tidy** · M · 5
- `node-box.ts` sizes come from width/height, then measured, then a per-kind default.
- Pixel separation: siblings 28, cousins 44. Box-to-box generation gap 72. This fixes TB overlap and wide-label overlap.
- `getLayoutRoots` excludes childless free items.
- Trees are anchored at their current roots, then an overlap-resolution pass runs.
- Tidy menu gains "Tidy selected branch" and "Tree · balanced (both sides)" (greedy by subtree leaf count).
- Link-only satellites stay beside their anchor.
- Applied instantly; animation later.
- **Accept:** no bounding-box overlaps with long Burmese labels; free stickies don't move; repeated Tidy is stable.
- **Sources:** https://www.nngroup.com/articles/gestalt-proximity/ · https://reactflow.dev/learn/layouting/layouting · https://github.com/Klortho/d3-flextree

**C06-core · structure by dragging** · L · 4
- Dragging a parent moves its unselected descendants (batched per animation frame, one undo). **Alt/Option moves the node alone.** C04's Option-drag duplicate is deferred, so there is no conflict.
- `reparentNode` with a cycle guard. Dropping is allowed only when the dragged node's centre is inside the target (ring plus "Move here").
- `deleteNodeOnly` promotes children (Cmd/Ctrl+Backspace and the "…" menu).
- Selectable hierarchy edges are deferred.

**N10 · link → branch, detach** · M · 3
- On a selected link, the edge bar or right-click offers "Make B a branch of A", disabled with a tooltip when it would make a cycle or when B already has a parent (unless "move" is chosen).
- "Detach from parent" in "…".
- One undo each.

**N14 · keyboard outlining in Outline view** · M · 4
- Enter = sibling after. Tab = indent (last child of the previous sibling). Shift+Tab = outdent (after the parent).
- Backspace on an empty label = delete node only, with Undo. Alt+Up/Down reorders.
- Empty-state "Add your first idea".
- Uses `EditableLabel`'s IME guard.
- Depends on C06 `reparentNode` and W1.8 ordering.

**C04 · clipboard** · M · 5
- `clipboard.ts` uses a versioned envelope, remapped ids, internal edges kept, Zod validation and a cap toast.
- DOM `copy`/`cut`/`paste` events, skipped in editable targets. Copy is allowed in read-only through its own listener.
- `text/plain` carries an outline.
- `selectAll` and `duplicateSelection` work on any kind; `duplicateSubtree` stays as a wrapper.
- Files are copied via `copyAttachment` (same map first).
- **Sources:** https://support.apple.com/guide/freeform/copy-and-paste-frfm6324750ca/5.0/mac/27

**C05 + N19 · drop and paste, keep sources** · M · 4
- `use-upload-files.ts` is extracted and shared with the inspector, which fixes its silent failures.
- Drop onto the canvas with a drop-zone ring.
- Paste priority: own JSON; files and images; a single URL as a text node with the URL in the note (**never fetched**); multi-line text through `parseOutline` (C30) as a new subtree at the cursor; a single line as a new idea.
- **Source links:** if pasted HTML contains `http(s)` anchors, append "Sources: [domain](url)" to the new node's note.
- **Stand-alone HTML viewer export** (More ▸ Export ▸ Web page): one self-contained file with an inline SVG snapshot plus a `<details>` outline with notes and no scripts. This is the free desktop way to share.
- **Sources:** https://peonkun.com/focus/curations/mastering-apple-freeform/ · https://whimsical.com/mind-maps

**C33-A · Recently Deleted** · M · 4
- Nullable `deletedAt` in both schemas (through C42-B).
- A sidebar row, with Restore and Delete permanently in the card menu.
- A lazy 30-day purge that deletes storage files (closes the audit's orphan bug).
- `getOwnedMindmap` hides trashed maps.
- Folder-delete confirm.

#### 2b details

**C10-slim · relationship lines** · M · 4
- Optional `edge.data.label` (200 characters or fewer), `startMarker`/`endMarker` (`none`|`arrow`) and `line` (`dashed`|`solid`, per D4). `colorOverride` is wired to the palette.
- Markers come from per-edge `<marker>` defs.
- The label pill is edited by double-click or Enter/F2, with the IME guard.
- The edge bar replaces the X: colour, arrows, solid/dashed, label, delete.
- Self-loops, duplicates, thickness and elbow routing are dropped.
- **Sources:** https://xmind.com/user-guide/relationship-new · https://reactflow.dev/learn/customization/edge-labels

**N09 · connect mode** · S · 3
- L with one node selected (or "Connect to…") shows a banner; clicking another node links it; clicking the canvas creates a linked idea there; Esc cancels.

**N11 · connections list** · S · 3
- `getLinkedNodes()` feeds the inspector's "Connected to (n)" list: click to pan, ✕ to remove with Undo.
- MD/DOCX exports get a "Relationships" appendix.

**C27 · right-click menus first** · M · 4
- `ui/context-menu.tsx` over the `radix-ui` package already installed.
- Node, pane, edge and selection menus. These include Connect selected, Connect to…, Make branch and Fit to content.
- Native Cut/Copy/Paste menu on Electron text fields.
- The palette comes later and uses C09's matcher.
- **Sources:** https://reactflow.dev/examples/interaction/context-menu · https://www.radix-ui.com/primitives/docs/components/context-menu

**C09 · Find** · M · 4
- `text-match.ts`: NFC, zero-width characters dropped, lower-case substring, offsets mapped back.
- Top-left pill. Find dims to 0.25 but keeps pointer events; focus mode keeps its exact 0.12 behaviour.
- `revealNode` expands collapsed ancestors.
- Enter is guarded during IME composition.
- Replace comes later.
- **Sources:** https://support.apple.com/guide/freeform/frfm18ab658ed/mac

**C17 · math and GFM** · M · 4
- One lazy `NoteMarkdown`: `remark-gfm`, `remark-math` (`singleDollarTextMath:false`), `rehype-katex` (`throwOnError:false`), no `rehype-raw`.
- Minimal note toolbar with economics snippets.
- Verify KaTeX fonts resolve in the packaged build.
- **Sources:** https://github.com/Khan/KaTeX · https://github.com/remarkjs/remark-math · https://npmjs.com/package/rehype-katex

**C20-slim** · M · 3
- Optional `bold` and `align` in Aa. Mod+B is intercepted in the editor.
- No italic or underline (they hurt Myanmar marks).

**N13 · Freeform resize semantics** · M · 4
- Corners stay invisible and corner-only (your request).
- On text and idea cards, a corner drag becomes Freeform's "green" behaviour: aspect ratio locked, font scaled by the width ratio, line breaks unchanged.
  - The live font is local state; it is written once on release, so one undo covers the gesture.
  - Stable callbacks.
  - `fontSize` max raised to 160. Older builds reject it, so ship together.
- Stickies: box-only. The font is pinned at gesture start.
- "Fit to content" in "…" clears width and height.
- Nodes resized before this keep rendering exactly as now until touched.
- **Sources:**
  - https://support.apple.com/guide/freeform/frfmaec1128f/mac
  - https://support.apple.com/en-in/guide/freeform/resize-items-frfmaec1128f/4.0/mac/26
  - https://tldraw.dev/sdk-features/text-shape
  - https://github.com/excalidraw/excalidraw/pull/7999

**C08-trim** · M · 3
- Shift+1 fits all; Shift+2 zooms to the selection.
- Expand/Collapse all; Space-drag to pan.
- Per-device viewport memory (localStorage is reliable after W1.2).
- Cmd +/−/0 only after C45-A defines a menu: Electron's default menu probably binds these to page zoom (**unverified**).

**C03-slim** · M · 3
- "Snap to grid" (20 px, per device).
- With 2+ selected, an "Arrange" popover: align L/C/R/T/M/B and distribute H/V, one undo.
- Hand-written edge and centre guides later (React Flow's helper-lines example is Pro-licensed).
- **Sources:** https://support.apple.com/guide/freeform/frfma75f5f63/mac · https://tldraw.dev/sdk-features/snapping

**C24-A** · S · 2
- Cmd/Ctrl+Alt+C/V (`e.code`) copies and pastes colour, shape, size, fontSize, icon and textColor.

**C26-A** · S · 2
- A clickable checkbox with `stopPropagation`.
- n/m beside the collapsed count.
- Overdue uses the local date.

**C25-A** · S · 3
- Optional `Slide.color` accent.
- Grapheme- and Myanmar-aware title fit with `lang="my"`.
- 150 ms fade, off under reduced motion.

**C31 + N20 · export** · M · 4
- `capture.ts` renders off-screen with `getNodesBounds` and `getViewportForBounds`, so the view never moves.
- `data-export-hide` on node chrome.
- **Light-theme exports and thumbnails:** a scoped `.mm-export-light` class sets light CSS variables on the captured element (no page flash). "Match current theme" is a later option.
- Scale clamp and toasts.
- PPTX: explicit 16:9, `contain` sizing.
- The PDF stays raster (Burmese shaping is already correct).
- DOCX/PPTX Myanmar font hints per OS (verify manually).

**C30-trim** · M · 3
- `parseOutline()` handles `#`, `- * + • ◦`, `1.`/`1)`, `၁။`/`၁.`, `[ ]`/`[x]`, indented note lines and plain lists, and reports skipped lines.
- `normalizeForest` runs on **import only**. On open, the cycle guards prevent hangs. If problems are detected, a non-blocking banner offers "Repair structure" (one undo step), never a silent rewrite.
- MD/DOCX carry notes and tasks.
- Preview; default "Open as a new map" (D5).
- Export menu grouped as Image / Document / Backup. OPML optional.
- **Sources:** https://listparser.readthedocs.io/en/latest/specifications/opml-2.0.html · https://xmind.com/user-guide/import-new

**C32-A + N15 · dashboard and tags** · M · 3
- Sort (cookie) and a lazy owner-checked thumbnail route.
- Content search (NFC, ZWSP stripped, IME guard, `router.replace`).
- Create-failure toast; folder-delete confirm with counts; duplicate keeps folder and tags.
- **Tags:** multi-tag filter (comma-separated ids, the old single id still parses); "Manage tags" dialog with rename, delete and merge (new `PATCH`/`DELETE /api/tags/[id]`; merge reassigns then deletes); NFC tag names; tag chips in the sidebar.

**C45-A** · M · 3
- `preload.js` with `contextBridge`.
- A minimal menu that **keeps all default Edit/View/Window roles** and adds New Map, Keyboard Shortcuts, Open Data Folder and Back Up Now. Undo uses `registerAccelerator:false`.
- `setDocumentEdited`.
- **Sources:** https://www.electronjs.org/docs/latest/api/menu · https://www.electronjs.org/docs/latest/tutorial/represented-file

**N05-b** · S · 3
- `readJsonBody()` requires `application/json`, but only after confirming in Electron DevTools that the unload beacon arrives as `application/json`. Otherwise the two beacon routes keep accepting `text/plain`.
- **Sources:** https://chromium.googlesource.com/chromium/src/+/HEAD/third_party/blink/renderer/modules/beacon/navigator_beacon.cc

**C40-A** · M · 3
- `graph-index.ts` (WeakMap), narrow selectors (keep `selectedNodeIds`), O(1) edge colour lookup, split `hiddenIds` memo, hoisted MiniMap colour function.
- Vitest bench at 200/1000/2000 nodes.
- **Sources:** https://reactflow.dev/learn/advanced-use/performance

**C37-A, C35-B** · S · 2 each
- C37-A: reduced-motion block, computed node `ariaLabel`, Esc closes the inspector first.
- C35-B: lazy `myanmar-tools` detector with a "Converted from Zawgyi · Undo" toast.
- **Sources:** https://github.com/google/myanmar-tools/

**D1-gated (web build):**
- **C39-core:**
  - Read-only visitors apply remote edits (no history or revision change).
  - Title syncs; missing attachments are refetched.
  - Share dialog: `res.ok` + Retry, expiry select, full URL, inline permission, soft revoke, Expired badge.
  - On desktop, Share offers "Send a copy" (PDF/PNG/JSON/HTML viewer).
- **C38-A:** colours from a hash of the user id; grapheme initials; avatars in the shared banner.
- **N18:** a Prisma known-error wrapper (`P2002` → 409, `P2025` → 404); `rateLimit` on `/api/shared/[token]` and its attachment routes; email verification for web sign-up (needs SMTP, which is an optional config).

---

### Wave 3: bigger bets (each needs your go-ahead)

| ID | Title · effort · value | Area | Plan in brief · gate · risk |
|---|---|---|---|
| C11b | True vertical sub-branches · L · 3 | layout | Optional `data.branch: up\|down`. Layout composes TB fans above and below the root. Legacy maps are unchanged. Depends on C14 and D3. Sources: https://xmind.com/blog/how-to-combine-different-structures-in-xmind-and-why |
| N21 | Side wrap-width dots / visible round handle dots (opt-in) · M · 2 | canvas | **Only if D2 = yes.** Side dots change only wrap width; dots are 8 px with a white rim. Never squares. Sources: https://support.apple.com/en-in/guide/ipad/ipad0b4f22b0/18/ipados · https://bjango.com/articles/designtoolcanvashandles/ |
| C12-v1 | Frames/boundaries · L · 3 | layout | Optional `frame`/`frameId`; tinted titled region; members move with it; Insert ▸ Frame. Every `getRootNodes` consumer must exclude frames. Sources: https://xmind.com/user-guide/boundary-new † · https://wiki.heptabase.com/section † |
| C16-slim | Table node · M · 3 | nodes | `data.table` (100×20 or fewer), textarea cells with IME guard, TSV paste in a cell, MD/JSON export. Only if GFM note tables fall short. Sources: https://9to5mac.com/2025/11/04/ios-26-2-gives-freeform-app-brand-new-tables-feature/ · https://support.apple.com/guide/freeform/frfm88aa30f3/mac |
| C25-B | Scenes · L · 3 | views | Optional `content.scenes`; merge-on-omit; navigator pill. Sources: https://support.apple.com/guide/freeform/frfm7cc55b64/mac |
| C15-P4 | Free line/arrow/curved connector objects · L · 2 | nodes | Annotation nodes excluded from roots; hit-test spike. Completes the 12-tile grid. |
| C13-slim | Lock + Bring to Front/Send to Back (right-click) · M · 2 | canvas | `data.locked`, top-level `zIndex` (never reorder `nodes[]`). Sources: https://support.apple.com/guide/freeform/lock-items-frfmf86d53af/5.0/mac/27 |
| C29 (**UNVERIFIED**) | Optional local AI via Ollama · L · 3 | AI-free/local | Desktop-only, **off by default**. `127.0.0.1:11434` with JSON-schema output (`zod/v4` `toJSONSchema` is available in the installed zod). Ghost-node suggestions, one undo; `parseOutline` as the no-AI fallback. **Run a Burmese quality test on your own samples first.** Sources: https://docs.ollama.com/capabilities/structured-outputs · https://ollama.com/library/gemma4 · https://arxiv.org/html/2602.18788v2 |
| C28-B | 2–3 economics templates + Save as template (Tag model) · M · 3 | productivity | Per D8. Sources: https://miro.com/mind-map/ |
| C48 | Free update check (GitHub Releases) + Windows NSIS installer · M · 3 | desktop | Silent macOS updates need $99/yr signing, so a toast with a download link instead. Sources: https://www.electron.build/v26/docs/features/auto-update · https://developer.apple.com/programs/whats-included/ |
| C46 | `.mindmap` file association, Open Recent · L · 2 | desktop | Windows associations need NSIS. Sources: https://www.electronjs.org/docs/latest/api/app |
| C41-B | Sync folder with conflict copies; version labels/pins; DB restore UI · L · 2 | data safety | The live DB never goes in a synced folder. Sources: https://forum.obsidian.md/t/canvas-sync-bug-single-note-edit-on-mobile-offline-overwrites-entire-canvas-on-laptop/103907 |
| C32-B | List view, pinned/recent, bulk actions, drag-to-folder · L · 2 | dashboard | New columns via C42-B. |
| C38-B / C39-B | Live cursors (opt-in) / patch-based undo across collaborators · M/L · 2 | collaboration | Only with real co-editing (D1). |
| C40-B | `onlyRenderVisibleElements` above 300 nodes + zoom level of detail · M · 2 | performance | Keep only if the bench improves. Sources: https://reactflow.dev/api-reference/react-flow |
| C26-B / C24-B / C23-D / C10-B / C03-B / C20-B / C45-B | Tasks lens + ICS/CSV; map themes; per-map background; paired reverse links; smart guides; per-range rich text; hidden-inset title bar | various | Each only on request. |
| N-resize extras | Autosize text for shapes, match size, keyboard resize, W×H readout during resize · S–M · 2 | canvas | Sources: https://bjango.com/articles/interactiondensity/ |

---

## 5. Already built (credit) and considered-and-rejected

### Already built: verified present, do not rebuild

- **Node kinds:**
  - Text node (`mindmap-node.tsx:527-595`).
  - Sticky (`:601-674`).
  - 8 shapes.
  - Image node with `alt={label}`.
  - File chip with MIME allowlist.
- **Editing:**
  - Corner-only invisible resize with one undo per gesture.
  - Text size 10–64.
  - Emoji icons.
- **Insert and creation:**
  - Insert menu with multi-file upload, grid layout and rollback.
  - Directional buttons on 4 kinds.
  - Drag a connection to empty canvas to create a linked idea.
  - Shift+Enter.
  - Height-aware sibling placement.
- **Connections:** 4-side floating docking.
- **Navigation and selection:**
  - Focus mode with Esc, tap and banner.
  - Arrow navigation; F2, Tab, Enter, Delete, Cmd+D/S/Z; shortcuts dialog.
  - Marquee + multi-select with bulk colour/delete and Undo toast.
  - Collapse with count on cards.
- **Layout and history:** Tree LR/TB/radial; 100-step undo.
- **Persistence:**
  - Autosave with 409, beacon and offline queue.
  - Content envelope.
  - Version history.
- **Collaboration and sharing:**
  - Liveblocks bridge, presence, remote labels, reconnect banner, elected saver.
  - Share links with a viewer.
- **Export, import and views:**
  - 7 export formats; JSON/MD import.
  - Presentation; outline view.
  - MiniMap, dots, Controls.
- **Dashboard and app:**
  - Folders, tags, search, thumbnails, skeleton, error pages.
  - Templates, welcome map (web), dark mode.
- **Desktop:** Electron local server + SQLite on macOS and Windows.

### Considered and rejected (or cut)

| What | Why not |
|---|---|
| **C18 Freehand pen** | Awkward with mouse or trackpad on desktop; L-effort with many risky surfaces. The cited repo URL is probably not canonical (unverified). |
| **Visible resize handles by default / Freeform's 8 handles** | On 4 Jul 2026 you asked to "remove these square icons that show resizable, but left function" and to "constraint the resizable drag place just at 4 conners" (session transcript; `89bfcee`, `eba1149`). Opt-in only if D2 = yes. |
| Re-adding the size-preset button (`row16703_0`) | Removed at your request in `eba1149`. |
| C02 drop-kind picker on every connector release | Doubles the steps for the core gesture. |
| C11 "Insert idea between" on the parent-facing arrow | Surprising; perpendicular placement used instead. |
| C10 self-loops, same-direction duplicates, thickness, elbow, green mid-handle | Little use; conflicts with the floating-edge design. |
| C12 summary brackets, nesting, collapse-to-chip | XMind complexity on the hot drag path. |
| C13 Forward/Backward | Keynote clutter. |
| C21 hide-interface toggle, prefs store, platform glyphs, generated shortcut table | New state for little gain. |
| C23 canvas type scale | Would degrade the 10–64 picker. |
| C25 laser, live-canvas presenter, speaker drawer | Presence feature with no desktop peers. |
| C26 ICS/CSV, status fields, kanban/timeline | You map concepts, not projects. |
| C29 BYOK keys, MCP server, PDF/URL ingestion | Privacy, cost, scope. |
| C30 FreeMind, CSV-of-nodes, Mermaid, JSON Canvas (for now) | Niche for this user. |
| C32 grid/list toggle | Adds a control without adding power. |
| C37 description field, `disableKeyboardA11y` | Duplicates notes; changes React Flow behaviour. |
| C38 Follow Along, join toasts | Group features; noise in a calm UI. |
| C40 density setting, 3000-node bench, PERF Playwright suite | Not performance work; exceeds the 2000 cap; flaky. |
| C45 vibrancy/mica; C48 Intel build | Readability of dense Burmese; hardware not in use. |
| `app://` custom protocol (instead of a stable port) | Breaks `sendBeacon` and auth URLs; the stable port plus guards is enough. |
| Straight/elbow line styles | One curved style is tidier. |
| **Excluded at consolidation:** Content Hub; Apple Foundation Models helper; Quick Look/Spotlight; Creator Studio AI; iPhone scan/sketch/FaceTime/haptics; voting/timer/stamps; Web Speech in Electron; Whisper voice-to-node (Burmese WER near 100% zero-shot reported); CRDT rewrite; bundled llama.cpp; local embedding search; link cards/backlinks; sticker library; kanban/Gantt; extra layouts; multiple sheets; quick-capture hotkey; multi-window; iPad PWA; auto-categorise; type-to-edit; dyslexia fonts; Chrome Gemini Nano | Over cap, paid, Apple-only, or unverified for Burmese. |

---

## 6. Risks, guardrails and rollout

### 6.1 Content compatibility rules

1. **Additive only.** New fields are `optional()`. Nothing is renamed or removed. `CONTENT_FORMAT_VERSION` stays 1.
2. **Older builds strip unknown keys and fail closed on unknown enum values** (error page, no overwrite). From W1.13 on, this build **preserves** unknown node/edge fields (`.passthrough()`) and unknown shape strings. Ship desktop and web from the same commit anyway, and update a second (Windows) machine at the same time.
3. **Range changes** (`fontSize` max 160 in N13) count as breaking for older builds. Ship them together.
4. **Prisma changes only after C42-B:** both schemas, the parity test, a pre-migrate backup, and migration before the server starts. Never modify `mindmap.db` while the app or dev server has it open.
5. **Structure repair is never silent.** `normalizeForest` runs on import; on open, there is a banner plus one undo.
6. **Liveblocks** syncs whole node/edge arrays, so new node/edge fields sync. Map-level fields (title, scenes) need storage mapping.

### 6.2 Optional fields by wave

| Wave | Fields |
|---|---|
| W1 | `node.data.textColor`; root `node.data.layout` (`LR`\|`TB`\|`radial`); shape `ellipse` (+ unknown-string tolerance); `config.json` port/window keys (non-content) |
| W2 | `edge.data.label/startMarker/endMarker/line` (`colorOverride` wired); `node.data.bold/align`; `fontSize` max 160; `HistorySnapshot.title` (in memory); API `createMindmapSchema.content`; Prisma `Mindmap.deletedAt` (after C42-B) |
| W3 | `branch`, `frame/frameId`, `locked`, `zIndex`, `table`, `line/arrow` with `flip/bend`, `content.scenes`, version `label/pinned` |

### 6.3 Tests to add

- **W1:**
  - e2e harness fix.
  - `shortcut-scope`; `local-guard`; `pickPort`/`clampBounds`/backup rotation.
  - Extended `autosave-durability`; cycle guards.
  - `script.ts`/slugify/Content-Disposition; `editable-label`.
  - `edge-docking` ("one knot after Tidy"); `node-chrome`.
  - `insertSiblingAt`/make-room/order-stable Tidy; `connectSelectedNodes` + connect e2e.
  - Theme toggle; contrast loop; `stickyFontSize`; `shape-grid` + schema/codec/passthrough.
  - `toolbarItemsFor`/`effectiveFontSize`/visibility; More menu; hint and welcome seed.
- **W2:**
  - Migrate runner on a temp `template.db`; attachment purge/clone; version retention.
  - Clipboard; follower/reparent; outline keyboard; `parseOutline` (Burmese, Myanmar digits); `node-box` overlap; `text-match`.
  - Edge style/links; capture (viewport untouched, light theme); PPTX bounds.
  - Tags API; Prisma error wrapper; `graph-index` bench.
- **CI:** optional free GitHub Actions (typecheck, lint, vitest). Until then, `npm test` is the gate and browser checks are manual.

### 6.4 Windows parity checklist

- Ctrl labels; Ctrl+Y; `e.code` shortcuts. Mod+Alt can be AltGr on some layouts.
- The 'Myanmar Text' fallback.
- Paths in `%APPDATA%\Mindmap\`.
- The zip build (no Start-menu entry until NSIS).
- Native text-field Edit menu (C27).
- Test each wave on the Windows zip.

### 6.5 Top risks

| Risk | Mitigation |
|---|---|
| Local auth path (W1.2) | Guards only under `LOCAL_NO_AUTH` with the secret env set; unit matrix; manual beacon/attachment check |
| Moved controls change muscle memory | Every action reachable (ledger §1) |
| Hot render path (`mindmap-node.tsx`, 903 lines) | Chrome mounts only on hover or selection; no new per-node `nodes.find`; C40-A |
| Save path (W1.3) | Queue written before send; content-equality check; collab untouched |
| Edge docking changes existing maps' look | Stated in §0; link and radial edges unchanged |
| Connect gesture on "+" (W1.9) | Drag threshold, cancel on own node, hit-test the corners |
| Drag semantics (C06) | Alt escape; centre-inside drop; one undo |
| Electron menu drops Edit roles (C45-A) | Keep the default roles; test Cmd+C/V in labels |
| **Unverified:** e2e harness approach; `node:sqlite` in packaged Electron; Electron default Cmd+/−/0 binding; KaTeX font paths; html-to-image per-edge markers; iPad long-press on Radix ContextMenu; beacon Content-Type in Electron; Burmese LLM quality; false-409 and Myanmar-layout bugs (inferred, not reproduced) | Each has a fallback or gate |

### 6.6 Ship each wave end to end

1. `git switch -c wave-N-…` from `main`.
2. Per slice: tests → code → `npm run typecheck && npm run lint && npm test` → **browser check** (light + dark, a Burmese+English map, canvas and outline; e2e when W1.0 works) → one commit.
3. When the wave is green, push the **branch** only. **STOP and ask the user to confirm** before merging to `main`, pushing `main`, or replacing the installed app.
4. **Before upgrading:** in the old app, wait for the save pill to read **Saved**. The W1.2 port change abandons the old origin's pending-save queue one last time. Then quit the app.
5. **Back up while the app is closed:**
   - macOS: `~/Library/Application Support/Mindmap/` → `mindmap.db` and any `mindmap.db-wal`/`-shm`, `attachments/`, `config.json`, `config.env`.
   - Windows: the same files under `%APPDATA%\Mindmap\`.
   - Copy to a dated folder outside the app folder.
6. `npm run electron:pack` → `release/Mindmap-<ver>-arm64.dmg` → replace `/Applications/Mindmap.app`. `npm run electron:pack:win` → `release/Mindmap-<ver>-win.zip`.
7. **Smoke test:**
   - Maps open intact with images.
   - Theme persists after relaunch.
   - Burmese renders in Noto.
   - A launch backup appears.
   - A cross-site POST is rejected.
   - From Wave 2: the migration ran and a `pre-migrate` backup exists.
8. **Rollback:** reinstall the previous dmg/zip and restore the backup folder with the app closed. Revert the slice with `git revert`.

---

## 7. Paste-ready build prompts

### Wave 1 (full)

```text
ROLE: Senior engineer implementing WAVE 1 ("Freeform-style tidy pass") in /Users/waiyan/Mindmap app.
Stack: Next.js 15.5 App Router, React 19, @xyflow/react 12.11.1, Zustand (src/store), Prisma, optional Liveblocks, Electron 43 wrapper running its own local Next server + SQLite (electron/main.js, LOCAL_NO_AUTH=true). The user writes Burmese (Myanmar script) and English and maps economics/finance.

HARD CONSTRAINTS
1. Delete NO feature. Controls may MOVE (mini-toolbar, More menu, "…") but every action stays reachable by mouse, touch and keyboard. Keep existing aria-labels/test ids unless a step says otherwise.
2. Content stays backward compatible: only ADD optional zod fields/values; never rename/remove; CONTENT_FORMAT_VERSION stays 1. NO Prisma schema changes in Wave 1.
3. Tidy first: no new permanent toolbar buttons, no settings screens.
4. Free only. No new runtime dependencies (Noto Sans Myanmar comes from next/font/google; the installed font data lists it with subset "myanmar").
5. Never read/print .env* files or secrets. Never modify a SQLite file while the app or a dev server has it open.
6. Per slice: tests first/alongside, implement, run `npm run typecheck && npm run lint && npm test`, verify in the browser (light + dark; a map with "ငွေကြေးမူဝါဒ Monetary policy" and a long unspaced Burmese sentence), commit with the slice id. Do not start the next slice while checks fail.
7. Performance: no new per-node `nodes.find` selectors; mount per-node UI only for hovered/selected nodes.
8. Branch: `wave-1-freeform-tidy` from main. Do NOT merge, push main, or reinstall the app without explicit user confirmation (see SHIP).

SLICES (in order)

W1.0 Test harness. tests/e2e/global-setup.ts: `npx prisma generate --schema=prisma/local/schema.prisma` then `npx prisma db push --skip-generate --schema=prisma/local/schema.prisma` with DATABASE_URL=file:<e2e.db>; add tests/e2e/global-teardown.ts running `npx prisma generate` (restore the Postgres client) and register it in playwright.config.ts. Document "stop your dev server before npm run test:e2e". Optional: .github/workflows/ci.yml (npm ci, typecheck, lint, vitest). Accept: `npm run test:e2e` passes share-link.spec.ts; `npm run dev` still works afterwards.

W1.1 Keyboard scope. New src/components/editor/keyboard/shortcut-scope.ts: shouldIgnoreShortcut(e) (defaultPrevented; isComposing or keyCode 229; target inside [role=dialog],[role=alertdialog],[role=menu],[role=listbox],[data-radix-popper-content-wrapper],[data-editor-chrome]; or [aria-modal="true"] exists), isCanvasScope(target) (body or inside .react-flow), keyOf(e) (Latin e.key lower-cased, else e.code KeyX->x). In use-keyboard-shortcuts.ts: Cmd/Ctrl+S everywhere; Tab/Enter/Delete/Backspace/arrows/F2/Cmd+D only in canvas scope; Shift+Tab returns without preventDefault; Ctrl+Y redo; "?" dispatches window CustomEvent "mindmap:open-shortcuts" BEFORE the readOnly early return (dialog listens); Delete ignores ids hidden in collapsed branches. Presentation root: role="dialog" aria-modal="true" aria-label="Presentation". Plain toolbar action buttons: onMouseDown preventDefault. Tests in tests/unit/use-keyboard-shortcuts.test.tsx (dispatch from real targets): Delete in dialog/menu/presentation no-op; Cmd+Z with key "ယ" code "KeyZ" undoes; Shift+Tab no child; Tab after clicking "Add child" adds a child; existing tests green.

W1.2 Desktop guards + stable port + launch backup + first paint.
 a) New src/lib/local-guard.ts (pure): checkLocalRequest({host, origin, secFetchSite, method, launchCookie}, {allowedHosts, allowedOrigins, secret}) -> {ok} | {ok:false,status}. Host must be 127.0.0.1:PORT or localhost:PORT (else 421). For non-GET/HEAD/OPTIONS: Origin must equal an allowed origin ("null" rejected); if Origin absent require sec-fetch-site in {same-origin, none} (else 403). If secret configured: cookie mm_launch must equal it (crypto.timingSafeEqual on equal-length buffers) else 403.
 b) src/lib/auth.ts LOCAL_NO_AUTH branch: before ensureLocalUser(), read headers()/cookies() and run the guard; return null on failure. Only when process.env.LOCAL_LAUNCH_SECRET is set.
 c) src/middleware.ts: export config.runtime='nodejs'; matcher '/((?!_next/static|_next/image|favicon.ico).*)'; in local mode return 421/403 on guard failure; hosted mode keeps exact current behaviour (auth middleware only for /dashboard and /mindmap).
 d) electron/main.js: env LOCAL_ORIGIN and LOCAL_LAUNCH_SECRET=crypto.randomBytes(32).toString('base64url'); before loadURL: session.defaultSession.cookies.set({url: origin, name:'mm_launch', value: secret, httpOnly:true, sameSite:'strict'}); fix the AUTH_TRUST_HOST comment. webContents 'will-navigate' (deny non-same-origin; http/https/mailto -> shell.openExternal after URL parse) and setWindowOpenHandler (same origin allow; http/https/mailto openExternal + deny; else deny).
 e) next.config.ts headers(): Content-Security-Policy "frame-ancestors 'self'", X-Frame-Options SAMEORIGIN, Referrer-Policy same-origin.
 f) Stable per-install port: first run picks 49152 + crypto.randomInt(16000), saved in config.json; later launches probe it (same listen probe as getFreePort); busy -> random free port, save it; retry once on EADDRINUSE.
 g) Launch backup before forking the server: copy mindmap.db (+ -wal/-shm if present) to userData/backups/launch-<ISO time>/; keep the newest 5 (pure rotation helper).
 h) BrowserWindow show:false + ready-to-show; backgroundColor from nativeTheme.shouldUseDarkColors; electron/loading.html honours prefers-color-scheme; persist/clamp window bounds in config.json (new electron/window-state.js with pure clampBounds).
 i) README: macOS Sequoia steps (System Settings > Privacy & Security > Open Anyway).
 Tests: local-guard matrix, pickPort, clampBounds, backup rotation (vitest node env). Manual: cross-site POST from Chrome -> 403; forged Host -> 421; normal app incl. autosave beacon and attachments works; theme persists across relaunch; note link opens default browser.

W1.3 Save pipeline. src/store/autosave.ts: visibilitychange acts only when hidden and uses the normal flush (keepalive fetch); beacon only on pagehide/beforeunload; pending save written BEFORE any send. Keep a canonical (sorted-key) hash of last sent content; a 409 whose body.content matches it adopts body.updatedAt silently. After markSaved, if still dirty, schedule a flush. 400/413 -> saveStatus "blocked" (no interval retries until the next revision; toast with reason + "Download a copy (JSON)" via the existing JSON exporter). online/offline listeners -> "offline"; flush on online. save-status-indicator.tsx: role=status aria-live=polite, "Offline – will sync", "Save failed · Retry" (forceSave), blocked text, calm dot instead of static Loader2. tree-utils.ts: visited-set guards in getDescendantIds/getDepth. Do not touch elected-saver/collab retry logic; autosave-collab tests stay green. Extend autosave-durability.test.ts accordingly.

W1.4 Burmese typography. src/app/layout.tsx: Noto_Sans_Myanmar from next/font/google ({subsets:['myanmar'], weight:['400','600','700'], variable:'--font-myanmar', display:'swap', preload:false}); add the variable class to body; keep <html lang="en">. globals.css stack: var(--font-geist-sans), var(--font-myanmar), ui-sans-serif, system-ui, 'Myanmar Text', 'Myanmar Sangam MN', sans-serif. New src/lib/i18n/script.ts hasMyanmar() (/[\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF]/). Myanmar labels: lang="my", leading-[1.6] (polygon labels py-[0.15em]) in node labels, outline input, inspector title, slide heading. Keep break-words; do NOT add overflow-wrap:anywhere. src/lib/export/download.ts slugifyFilename: NFC, keep \p{L}\p{M}\p{N}, strip \ / : * ? " < > | and control chars, avoid Windows reserved names, fallback "mindmap". Attachment GET routes (owner + shared): ASCII filename= fallback + filename*=UTF-8'' via one helper in src/lib/mindmap/attachments.ts. Tests: hasMyanmar, slugify, content-disposition.

W1.5 EditableLabel. New src/components/editor/nodes/editable-label.tsx used by the text, sticky and card branches; move insertLineBreakAtCaret/getEditableText into it. onPaste inserts text/plain only (CRLF/NBSP normalised, \n -> <br>); getEditableText recurses (DIV/P -> newline). Composition ref + isComposing/keyCode 229 guard on Enter. spellCheck={!hasMyanmar(text)}. Esc KEEPS committing. Editing placeholder "Type to enter text" for text, sticky and card; non-editing empty card/sticky keep "Empty idea"/"Empty note". Committing an empty label on a textOnly node deletes it via the existing delete-with-undo path. Add the IME guard to the title input (editor-header.tsx) and outline input. Tests: editable-label.test.tsx (paste html+plain keeps all words, composition, 229, Shift+Enter, Esc, empty text removal).

W1.6 Branch-side docking. src/lib/mindmap/floating-edge.ts: add getBranchEdgeParams(source, target, axis 'horizontal'|'vertical') (source at its Right/Left (or Bottom/Top) midpoint toward the child, target at its parent-facing side; if the child's centre lies inside the parent's column (row for vertical) fall back to getFloatingEdgeParams). New src/lib/mindmap/edge-docking.ts: getTreeLayoutModes(nodes, edges) memoised with WeakMap (O(n+E)); mode = root.data.layout ?? inferMode(root) ('TB' when every hierarchy child is entirely below or entirely above the root box, else 'LR'); resolveHierarchyEdgeParams(src,tgt,mode) (LR horizontal, TB vertical, radial = today's getFloatingEdgeParams). mindmap-edge.tsx: hierarchy edges use it via a primitive selector; LINK edges unchanged. validations/mindmap.ts nodeDataSchema: layout: z.enum(['LR','TB','radial']).optional(). editor-store applyLayout(positions, mode?) stamps data.layout on affected roots in the same set(); layout-menu.tsx passes the mode. branch-side.ts: one sideOf() helper used by getNodeBranchSide, countChildrenOnSide, pickChildSide and addChildNode's side inference; add getFanSides(nodes, edges, id). Tests: floating-edge (shared exit at dy -450/0/+450, stacked fallback), edge-docking ("one knot after Tidy": root 270x44 + 4 children 150x44 each with one grandchild, computeTreeLayout LR -> exactly one distinct source point, all Right->Left; guard assertion that the old function gives >1 side; two-sided root -> 2 knots; TB -> one Bottom knot; radial/link unchanged; inferMode), applyLayout stamping, schema.

W1.7 Node chrome. New src/components/editor/nodes/node-chrome.tsx: SideAddButtons, InfoButton, CollapseToggle rendered in ALL five branches incl. the idea card. "+" (lucide Plus) in the existing 24px circle, invisible 40px hit area under (pointer:coarse), aria-labels "Add idea above/below/left/right"; visible when selected and at 60% for the single hovered node; mounted only then; hidden while editing/dragging; never readOnly. InfoButton inside the card at least 12px from every corner (never over the invisible resize zone), visible on hover or selection. CollapseToggle on any kind with children, positioned at the fan-side knot from getFanSides; the "+" on that side sits outside it. editor-store computeChildPosition: a forced side facing the parent of a non-root places the child below the node (height + 24), never on the grandparent. Polygon outer overflow-hidden -> isolate; clip on the inner label row. mindmap-canvas handleConnectEnd: ignore releases < 6px from the start. Tests: node-chrome.test.tsx (all kinds, readOnly none, chevron side), placement, distance helper; manual elementFromPoint check that (i), chevron, "+" and resize corners don't overlap.

W1.8 Structural up/down on idea cards. editor-store: private insertSiblingAt(refId,'before'|'after') (same parent, x = ref.x, y above/below with measured height + 24, splice node and its hierarchy edge next to the reference's so getChildIds/outline/exports keep order, branch colour via resolveNewNodeColor(parent), one commitHistory, select + edit). addDirectionalNode: if the node is textOnly/sticky/imageOnly/fileOnly keep today's behaviour exactly; else up/down on a non-root -> insertSiblingAt before/after; on a root -> first/last child on the pickChildSide side (edge at index 0 / appended; y = min/max same-side child y -/+ 90). addSiblingNode uses insertSiblingAt('after'). New pure makeRoom(nodes, edges, parentId, side, insertY, newHeight, gap=16) shifting later same-side siblings and their subtrees, applied in the same set(). layout-tree.ts layoutOneTree: stratified.sort by position.y (LR) / x (TB) with original index tie-break before layout. use-keyboard-shortcuts: Cmd/Ctrl+Arrow (canvas scope, not editing) -> addDirectionalNode. Tests: move the existing up/down link test to a sticky fixture; insert order, root first/last child, make-room moves descendants, Tidy preserves inserted order and is idempotent, Cmd+Arrow vs plain arrow, one undo each. CONTINGENCY: if this slice cannot pass, render only left/right "+" on idea cards (keep all four on other kinds).

W1.9 Connections. Convert the "+" buttons to <Handle type="source" id="plus-<side>" position=... isConnectableEnd={false} onClick={e=>{e.stopPropagation(); addDirectionalNode(id, side)}}> styled as the same circle (Handle adds nodrag); call useUpdateNodeInternals(id) whenever they mount/unmount. <ReactFlow connectionDragThreshold={5} connectionLineStyle={{stroke:'var(--primary)', strokeWidth:2, strokeDasharray:'6 4'}}>. handleConnectEnd: release inside the source node's own rect -> nothing; from plus-left/plus-right onto empty canvas -> addChildNode(from, flowPos); from plus-up/plus-down or a border strip onto empty canvas -> addLinkedNode (today). Drop on a node -> existing link path; rejected link -> sonner toast with the reason. Drop-target ring: useConnection(c => c.inProgress && c.toNode?.id === id). New store action connectSelectedNodes(): 2 selected -> one link; more -> each non-primary to the primary; skip existing pairs; one commitHistory; returns count. Entry points: "Connect" button in the multi-select pill (only with 2+ selected), key L (keyOf, canvas scope, 2+ selected), Insert > "Connection line" (enabled with 2+ selected); toast "N connection(s) added" with Undo. Add L, Cmd/Ctrl+Arrow, Ctrl+Y and ? to the shortcuts dialog. Tests: store tests; e2e drag [data-handleid=plus-right] onto a second node -> one kind:'link' edge, no new node; click still adds a child; release on own node creates nothing.

W1.10 Tokens + dark canvas + theme. globals.css: --elev-1/2/3, --elev-note, --elev-filter (layered low-alpha; dark = inset highlight + lighter surface) exposed as shadow-elev-*; replace ad-hoc shadows in nodes, pill, banners, popover, dropdown, polygon filter. .react-flow block mapping --xy-controls-button-*, --xy-minimap-mask-background-color, --xy-background-pattern-dots-color-default to theme tokens; remove the MiniMap bg-card! hack. theme-toggle.tsx -> Light/Dark/System DropdownMenu using useTheme().theme. Test: 3 options, setTheme('system').

W1.11 Contrast + swatches. node-style.ts readableTextColor picks #1f2937 vs #fff by WCAG relative-luminance contrast (same signature); export contrastRatio. defaults.ts NODE_SWATCHES [{hex,name}] with NODE_COLORS derived (SAME 8 hexes, SAME order). node-color-picker: radiogroup, names as aria-label/title, aria-checked, check glyph. Update tests/unit/node-style.test.ts (loop over 8).

W1.12 Stickies. defaults.ts NOTE_COLORS (#FFF3A3 default, peach, pink, mint, sky, lavender, grey; strict #rrggbb) + NOTE_DEFAULT_COLOR. node-style.ts stickyFontSize(w,h,text) clamp 14-40, x1.35 width factor for Myanmar, explicit fontSize wins. addStickyNote: pastel default, width 180, height 180. Sticky branch: body is CSS grid place-items:center containing the full-width EditableLabel block (no flex inside contentEditable; click in empty vertical space -> caret at end); text-align center only when the label has no line break and <= 60 chars, else left; font-semibold; lifted shadow = var(--elev-note) plus two blurred rotated pseudo-element shadows at the bottom corners behind the note (isolate), composed after existing ring layers. Sticky colour picker: NOTE_COLORS + current colour + "More colours" showing the 8 branch colours. Existing stickies keep their fill. Tests: stickyFontSize, NOTE_COLORS get dark text, updated addStickyNote spec.

W1.13 Shapes + forward-compat. New src/lib/mindmap/shapes.ts (move POLYGON_SHAPES, SHAPE_POINTS, SHAPE_SAFE_ZONE, SHAPE_DEFAULT_WIDTH, SHAPE_ASPECT; add SHAPE_META and ellipse: <ellipse>, safe zone 0.15, aspect 1) and toKnownShape(). New src/components/editor/toolbar/shape-grid.tsx (filled 28px SVG previews). node-shape-picker uses it (relabel chevron "Block arrow"). insert-menu: DropdownMenuSub "Shapes" 3x3: rounded, ellipse, rectangle, triangle, pentagon, diamond, pill, parallelogram, block arrow. editor-store addShapeNode(shape, at?) via a private standalonePosition() helper. validations/mindmap.ts: shape accepts the known enum OR any string <= 30 chars (stored as-is; renderer falls back to rounded); parse node data and edge data with .passthrough() (keep TS types from the strict schemas) so fields from newer builds survive saves. content-codec.ts: distinct "made by a newer version" error when envelope.version > 1. Tests: schema (ellipse, unknown shape preserved, extra key preserved), codec, store, shape-grid (9 tiles).

W1.14 Mini-toolbar. New src/components/editor/nodes/node-mini-toolbar.tsx wrapping <NodeToolbar nodeId isVisible position offset={48} align="center" className="nodrag nopan nowheel" role="toolbar" aria-label="Item formatting" data-editor-chrome>; Top for card/text/image/file, Bottom for sticky; mounted only when selected && !readOnly; visible for exactly one settled selection (not editing/dragging/resizing; take `dragging` from NodeProps). node-style.ts toolbarItemsFor(data): card = colour, Aa, shape, icon, …; sticky = colour (pastel + More colours), Aa, …; text = text colour, Aa, … (… includes "Line colour" = data.color); image/file = line colour, Details, …. "…" = Add child, Add sibling, Focus on branch, Details (setInspectorNode), Delete (deleteNodeWithUndo). effectiveFontSize(data) in node-style.ts replaces the three duplicated computations; Aa trigger shows the effective number ("18" or "Auto · 32"); steps start from it; typed number 10-64 (commit Enter/blur). Compact triggers for colour/size/shape/icon pickers; NodeColorPicker target 'fill'|'text' + Auto. editor-store updateNodeStyle(id, patch) (readOnly guard, no-op if unchanged, one commitHistory, dirty+revision, defaults normalised to undefined). validations: textColor: z.string().max(20).optional(). floating-toolbar: remove the single-selection group (keep the multi-select group); constant MINI_TOOLBAR=true re-enables the old group if false. Tests: toolbarItemsFor, effectiveFontSize (first "+" on a 40px auto label -> 42), updateNodeStyle, visibility predicate, Delete inside [data-editor-chrome] no-op; e2e guests see no editing controls.

W1.15 Selection + cursors. node-style.ts SELECTION_OUTLINE (2px var(--primary), 2px offset) on the text node (box-shadow/outline, no layout shift); nwse/nesw cursors on CornerResizeHandles. Do NOT make handles visible; add a comment that invisible corner-only handles were the user's explicit 4 Jul 2026 request (commits 89bfcee, eba1149). RTL test.

W1.16 Dock diet. New toolbar/more-menu.tsx: Export ▸ (refactor export-menu.tsx into ExportMenuItems + thin trigger), Import…, Keyboard shortcuts…; dialogs render outside DropdownMenuContent (optional controlled open props; default triggers kept). Pill = Undo, Redo | Tidy (icon Network), Insert | More. Header buttons use the Button icon size; back link aria-label "Back to all mind maps"; DropdownMenuShortcut hints. keyboard-shortcuts-dialog.test.tsx unchanged.

W1.17 Hint + welcome. New editor/empty-canvas-hint.tsx in mindmap-editor-shell.tsx: visible only if !readOnly, canvas view, nodes.length <= 1, edges.length === 0, revision === 0, no focus mode; one faint pointer-events-none line "Double-click to add an idea · Drag a + to connect · Press ? for shortcuts". templates.ts line 89 -> "Insert menu adds text, sticky notes, shapes and files". src/lib/auth.ts ensureLocalUser: findUnique; if absent create the user AND one welcome mindmap via buildWelcomeContent (same as api/register); existing users untouched. Tests: hint RTL; seeding only on creation.

WAVE ACCEPTANCE
- A map made before this wave opens with the same content, structure, positions and fill colours, and saves without error.
- After Tidy LR, a root's children edges leave one point per side. Select a card: "+" on four sides; mini-toolbar above with colour, Aa showing the real size, shape, icon, "…". Sticky: toolbar below. Two selected: dock shows count, colour, Connect, delete.
- Drag mother A's "+" onto mother B -> linked. "+ below" on a middle child inserts between siblings; Tidy keeps the order.
- Insert > Shapes > Circle works; Insert > Sticky gives the 180x180 soft-yellow lifted note.
- Dock shows 5 buttons; Export/Import/Shortcuts in More; "?" opens shortcuts.
- Burmese renders in Noto with no clipped marks; pasted rich text keeps its words; Burmese export filenames kept.
- Dark mode Controls/MiniMap match; System theme persists across desktop relaunch.
- Switching apps mid-edit never shows "changed elsewhere". A cross-site POST to the local server is rejected.

SHIP (only after all checks are green)
1. Push the branch `wave-1-freeform-tidy`. Then STOP and ask the user: "Merge to main, push, and reinstall the desktop app now?" Continue only on an explicit yes.
2. Ask the user to wait for "Saved" in the old app, then quit it. Back up (app closed) ~/Library/Application Support/Mindmap/{mindmap.db, mindmap.db-wal, mindmap.db-shm if present, attachments/, config.json, config.env} to a dated folder (Windows: %APPDATA%\Mindmap\ equivalents).
3. Merge to main and push. `npm run electron:pack` -> install release/Mindmap-<ver>-arm64.dmg over /Applications/Mindmap.app; `npm run electron:pack:win` -> release/Mindmap-<ver>-win.zip.
4. Smoke test: maps and images intact, theme persists after relaunch, Burmese in Noto, a launch backup exists, cross-site POST rejected. Report what changed, where, and any check you could not run.
```

### Wave 2 (self-contained)

```text
ROLE: Senior engineer implementing WAVE 2 ("power features") in /Users/waiyan/Mindmap app on branch `wave-2-power` (from main after Wave 1 shipped). Stack as in Wave 1 (Next 15.5, React 19, @xyflow/react 12.11.1, Zustand, Prisma with prisma/schema.prisma (Postgres) + prisma/local/schema.prisma (SQLite), Electron 43 local server).
HARD CONSTRAINTS: no feature deletions; additive optional schema only (CONTENT_FORMAT_VERSION stays 1); Prisma table changes ONLY after slice 2a-1 and always in BOTH schemas with migrations in both migrations folders; tidy-first (no new permanent toolbar buttons); free only (allowed new deps: remark-gfm, remark-math, rehype-katex, katex; cmdk optional after confirming its MIT license; move jszip to dependencies); never read .env*; never modify an open SQLite file. Per slice: tests, `npm run typecheck && npm run lint && npm test`, browser check (light/dark, Burmese+English map), one commit. Do NOT merge/push main/reinstall without explicit user confirmation.

WAVE 2a
2a-1 Migrate on upgrade (C42-B). electron-builder.yml extraResources += prisma/local/migrations. New electron/migrate.js run in main.js BEFORE forking the server: copy mindmap.db to userData/backups/pre-migrate-<appVersion>.db; read _prisma_migrations; apply missing folders' migration.sql in name order, each in a transaction; insert rows (id, checksum sha256, migration_name, finished_at, applied_steps_count=1); refuse to start (dialog) if the DB has unknown migration names; on failure roll back and show the log path. Use node:sqlite if available in packaged Electron 43 (verify); else run the same logic in src/instrumentation.ts (LOCAL_NO_AUTH only) via prisma.$executeRawUnsafe before the first request. New tests/unit/prisma-schema-parity.test.ts (models identical ignoring generator/datasource). tests/unit/electron-migrate.test.ts on a temp copy of prisma/local/template.db (applies, idempotent, refuses unknown, rollback).
2a-2 Quit/crash/boundaries (C47-rest). before-quit: first pass preventDefault, webContents.send('desktop:flush'), await reply or 3s, then kill server and quit (isQuitting guard). autosave.ts export flushNow() (awaits in-flight save then flush without thumbnail); register via preload bridge. New src/components/error/section-boundary.tsx around MindmapCanvas, OutlineView, NodeInspectorPanel, PresentationOverlay (shell + shared viewer); new src/app/global-error.tsx. render-process-gone: reload at most 3/min (else static electron/error.html); server child 'exit': restart on the same port (max 3 per 5 min). Async tar extraction with "Preparing…" in loading.html; waitForServer 120x250ms, fail fast on child exit. Accept: edit then immediate Cmd+Q keeps the edit; killing the server recovers with edits intact.
2a-3 Attachments (C33-C/B). update-content.ts: stop deleting attachments on save; new lazy purge (on dashboard load/API GET) deleting only attachments referenced neither by current content nor by any retained MindmapVersion. duplicate/route.ts: copy folderId, tags (connect), and attachments via new copyAttachment() in src/lib/mindmap/attachments.ts (storage read/save, new row, rewritten url; on failure delete the partial copy, 500). Tests: undo after image delete keeps the file; duplicate copies files and keeps folder/tags.
2a-4 Backups + versions (C41-A). New POST /api/local/backup (LOCAL_NO_AUTH + W1.2 guards + launch secret) running `VACUUM INTO ?` to userData/backups/auto-<ts>.db; main.js calls it every 6h and on quit; rotation keeps 7 daily + 4 weekly; copy new attachment files. versions.ts: skip identical content; position-only change within 2 min updates the latest row; retention = all from last hour (cap 30), hourly 48h, daily 30d, weekly after; hard cap 200. GET /api/export/all streams a zip (manifest + <slug>-<id>.mindmap.json using the encodeContent envelope + attachments); import route creates NEW maps only. Tests: retention selection, dedupe, position-only update vs real edit, export/import round trip.
2a-5 Version history UI (N16). version-history-panel.tsx: group Today/Yesterday/date, show stored title; "Preview" shows a read-only outline of labels + added/removed/renamed counts vs current; Restore also restores the title. Test: preview diff counts; restore title.
2a-6 Undo UX (N17). history-store HistorySnapshot gains optional title; setTitle commits (coalesce per rename session); undo/redo select surviving changed nodes and pan to them if off-screen; keep current `collapsed` flags on restore; updateNodeTask skips no-op commits. Tests in editor-store/history tests.
2a-7 Size-aware Tidy (C14 + N12). New src/lib/mindmap/node-box.ts (width/height -> measured -> per-kind default; move size constants to node-style.ts). layout-tree.ts: d3 separation in px (siblings 28, cousins 44), per-depth cumulative max extents + 72px generation gap, mirrored left children subtract own width; getLayoutRoots excludes childless sticky/text/image/file; anchor each tree at its current root and resolve overlaps; "Tidy selected branch" (computeSubtreeLayout) and "Tree · balanced (both sides)" (greedy by leaf count) in layout-menu; link-only satellites placed beside their anchor. Radial: per-ring radius from box sizes. Tests: no AABB overlaps with long Burmese two-line labels in LR/TB; free sticky unchanged; idempotent; balance; satellites; markdown import still lays out; W1 "one knot" test still passes.
2a-8 Structure by dragging (C06-core). mindmap-canvas: onNodeDragStart records unselected descendants (incl. collapsed) unless Alt held; onNodeDrag applies the delta batched per rAF; one undo. editor-store reparentNode(id,newParent|null) with cycle guard (reject self/descendant), single incoming hierarchy edge, drop duplicate link between the pair, one commitHistory; drop target only when the dragged node's centre is inside another node (ring + "Move here"). deleteNodeOnly(id) promotes children to the grandparent (Cmd/Ctrl+Backspace and "…" menu), prunes in-memory attachments. Tests: cycles, forest invariant, follower delta with overlapping multi-selection, undo; Tidy works after reparent.
2a-9 Link -> branch, detach (N10). editor-store convertLinkToHierarchy(edgeId, parentId) (reject cycle; reject if child has a parent unless move) and detachFromParent(id); UI in the link edge bar/right-click and "…". Tests incl. getRootNodes count and markdown export including the merged subtree.
2a-10 Outline keyboard (N14). outline-view.tsx with EditableLabel: Enter = sibling after (insertSiblingAt), Tab = indent (reparent as last child of previous sibling), Shift+Tab = outdent (after parent), Backspace on empty = deleteNodeOnly with Undo, Alt+Up/Down reorder (swap edge order + positions); empty-state "Add your first idea". Tests per key.
2a-11 Clipboard (C04). src/lib/mindmap/clipboard.ts serialize/instantiate ({app:'mindmap', v:1}; remap ids; internal hierarchy+link edges; offset; Zod validate; 2000 cap toast). keyboard/use-clipboard.ts on DOM copy/cut/paste (skip editable targets; copy also in readOnly via its own listener); text/plain outline. Store: pasteNodes, cutSelected, selectAll (visible only), duplicateSelection (any kind; duplicateSubtree kept as a wrapper with old semantics). Same-map attachment copy via copyAttachment. Cmd/Ctrl+A/C/X/V via keyOf. Tests: clipboard, store, attachment copy.
2a-12 Drop/paste + sources + HTML viewer (C05 + N19). Extract use-upload-files.ts from insert-menu (inspector reuses it). Canvas onDragOver/onDrop with dashed drop ring. Paste priority: own JSON > files/images > single http(s) URL as text node with note "[url](url)" (never fetched) > multi-line via parseOutline (from 2b-17; implement parseOutline first if needed) as a new subtree at the cursor > single line as new idea. Pasted HTML anchors (http/https) appended to the new node's note as "Sources: [domain](url)". Export > "Web page (.html)": one file with inline SVG snapshot (capture helper) + <details> outline with escaped notes, no scripts. Tests: paste routing, link extraction, ignored in inputs/readOnly.
2a-13 Recently Deleted (C33-A, needs 2a-1). Mindmap.deletedAt DateTime? + index in both schemas + migrations; DELETE sets deletedAt; ?permanent=1 purges (storage files then row); POST /api/mindmaps/[id]/restore; buildDashboardWhere/GET filter deletedAt; getOwnedMindmap hides trashed; sidebar "Recently Deleted" row; card menu Restore/Delete permanently; lazy 30-day purge; folder delete confirm. Tests extend dashboard-filter/permissions; purge deletes files.

WAVE 2b
2b-1 Links (C10-slim). edgeDataSchema += label (<=200), startMarker/endMarker ('none'|'arrow'), line ('dashed'|'solid'); wire colorOverride. New lib/mindmap/edge-style.ts (defaults = today's look) ; per-edge <marker> defs in mindmap-edge.tsx; label pill via EdgeLabelRenderer; double-click or Enter/F2 edits label in an <input> with IME guard; edge bar (colour, arrows, solid/dashed, label, delete) replaces the lone X; updateLinkEdge one undo; reject toast. Tests: schema, codec round trip, edge-style defaults, store. Manual: arrowheads appear in PNG export.
2b-2 Connect mode (N09): connectFromId view state; L with one selected or "Connect to…"; click target links; click canvas -> linked idea; Esc cancels; banner. Tests.
2b-3 Connections list (N11): tree-utils getLinkedNodes; inspector "Connected to (n)" (click pans, x removes with Undo); MD/DOCX "Relationships" appendix only when links exist.
2b-4 Right-click (C27): src/components/ui/context-menu.tsx over radix-ui ContextMenu; node/pane/edge/selection menus with existing actions + Connect selected, Connect to…, Make branch, Fit to content; skip editable targets; Electron webContents 'context-menu' with Cut/Copy/Paste/Select All roles on editable fields. Tests: RTL menus.
2b-5 Find (C09): lib/mindmap/text-match.ts (NFC, drop U+200B/200C/200D/2060/FEFF/00AD, lowercase, indexOf only, offsets to original); store/find-store.ts; find/find-bar.tsx top-left (Cmd/Ctrl+F via e.code, Enter/Shift+Enter guarded for IME, Esc); lib/mindmap/dim.ts shared with focus (focus keeps 0.12 + pointer-events none; find 0.25 keeps pointer events); revealNode expands ancestors. Tests.
2b-6 Notes math/GFM (C17): note/note-markdown.tsx (next/dynamic, raw fallback) with remark-gfm, remark-math {singleDollarTextMath:false}, rehype-katex {throwOnError:false}, links target=_blank rel=noopener; used in inspector and presentation; minimal note toolbar while editing (B, I, list, table, Σ snippets). Tests: $$ renders, "$100 and $200" literal, <script> not rendered.
2b-7 Bold/align (C20-slim): optional bold, align in Aa via updateNodeStyle; Mod+B intercepted in EditableLabel. Tests.
2b-8 Resize semantics (N13): card/text corners keepAspectRatio and scale font by width ratio (local live font, written once on release, one undo; stable callbacks); stickies box-only (pin font at gesture start); fontSize max 160 in schema and picker; "Fit to content" action clearing width/height. Tests: scaledFontSize, one undo restores size+font.
2b-9 Navigation (C08-trim): Shift+1 fit all, Shift+2 zoom to selection (e.code Digit1/Digit2), Expand/Collapse all in Tidy menu, panActivationKeyCode Space (ignored while editing), per-device viewport memory by map id with fitView fallback.
2b-10 Snap/align (C03-slim): "Snap to grid" checkbox (snapToGrid, [20,20], per device); multi-select "Arrange" popover with align L/C/R/T/M/B and distribute H/V (>=3) as single-undo store actions.
2b-11 Copy/Paste Style (C24-A): Cmd/Ctrl+Alt+C/V copies color, shape, size, fontSize, icon, textColor; one undo.
2b-12 Tasks tick (C26-A): clickable checkbox (stopPropagation) on text-bearing kinds; n/m beside collapsed count from one memoised pass; local-date overdue.
2b-13 Slides (C25-A): optional Slide.color accent; fitTitleSize by grapheme count with Myanmar detection, lang="my"; 150ms fade off under reduced motion.
2b-14 Exports (C31 + N20): lib/export/capture.ts off-screen capture (getNodesBounds + getViewportForBounds; never touch the live viewport; data-export-hide on node chrome; scoped .mm-export-light class setting light CSS variables; scale clamp with toast); toast.promise around exports; deferred revokeObjectURL; PPTX explicit 16:9 two-column layout with sizing contain and data-URL images; thumbnails fit content with light theme. Tests: capture never calls fitView on the live instance; PPTX bounds.
2b-15 Import (C30-trim): parseOutline() (headings, - * + • ◦, 1. 1), ၁။ ၁., [ ]/[x], indented note lines, plain lists; skipped-line count; NFC); importFromMarkdown keeps its signature; normalizeForest on import only; on open, if structure problems are found show a banner "Repair structure" (one undo); MD/DOCX export notes/tasks; import dialog auto-detect + preview + default "Open as a new map" (Replace one click away); createMindmapSchema.content optional; export menu grouped Image/Document/Backup. Tests incl. Burmese fixtures and round trips.
2b-16 Dashboard + tags (C32-A + N15): sort menu (edited/created/title via Intl.Collator) stored in a cookie; GET /api/mindmaps/[id]/thumbnail (owner-checked, immutable cache, ?v=updatedAt) replacing base64 in the payload; content search over labels/notes (NFC, ZWSP stripped, router.replace, IME guard, snippet while searching); create-failure toast; folder counts + delete confirm; multi-tag filter (tag=id1,id2; old single id parses); "Manage tags" dialog (rename, delete, merge) with PATCH/DELETE /api/tags/[id]; NFC tag names; tag chips in sidebar. Tests: sort, search, filter, tag API ownership.
2b-17 Desktop menu (C45-A): electron/preload.js (contextBridge), minimal Menu keeping default Edit/View/Window roles plus New Map, Keyboard Shortcuts, Open Data Folder, Back Up Now/Show Backups; Undo registerAccelerator:false; setDocumentEdited from dirty/saving. Test: menu template keeps roles.
2b-18 JSON content-type (N05-b): first confirm in Electron DevTools that the unload sendBeacon arrives as application/json; then add src/lib/read-json.ts readJsonBody() and use it in all request.json() call sites (leave the two beacon routes accepting text/plain if the check fails).
2b-19 Performance (C40-A): lib/mindmap/graph-index.ts (WeakMap on nodes/edges arrays: nodeById, parentOf, childrenOf, attachment maps); narrow node/edge selectors (keep selectedNodeIds.includes); split hiddenIds memo so drags don't recompute; hoist MiniMap nodeColor; vitest bench 200/1000/2000 (dev-only generate-map helper).
2b-20 A11y + Zawgyi (C37-A, C35-B): global prefers-reduced-motion block; computed ariaLabel per node in displayNodes; Esc closes inspector first; lazy myanmar-tools detector on paste/import with "Converted from Zawgyi · Undo" toast.

WEB-ONLY (do only if the user confirmed the web build is in use)
W-1 C39-core: applyRemoteContent applies in readOnly without history/revision; title in Liveblocks storage; debounced attachment refetch for missing ids; Share dialog res.ok + Retry, expiry select (expiresInDays), full URL input, inline permission PATCH, soft revoke via PATCH, Expired badge; desktop Share -> "Send a copy" (PDF/PNG/JSON/HTML).
W-2 C38-A: colour from hash of user/guest id; Intl.Segmenter grapheme initials; avatars in shared banner.
W-3 N18: Prisma known-error wrapper in src/lib/api-response.ts (P2002 -> 409, P2025 -> 404); rateLimit on /api/shared/[token] and its attachment routes; email verification for web sign-up (uses optional SMTP).

ACCEPTANCE (wave): old maps open intact; migration ran with a pre-migrate backup on desktop; copy/paste, drag-reparent, outline keyboard, Find, links with labels, KaTeX, exports without viewport jump all work in Burmese+English; Recently Deleted restores a map with images.
SHIP: as Wave 1 (push branch; STOP and ask before merge/push main/reinstall; user waits for "Saved", quits; back up the userData folder; pack mac + win; smoke test including the migration).
```

### Wave 3 (self-contained, each item needs explicit user go-ahead)

```text
ROLE: Implement ONE Wave 3 item at a time in /Users/waiyan/Mindmap app, only after the user explicitly approves that item. Same constraints as Waves 1–2 (no deletions, additive optional schema, Prisma only via the C42-B migration path in both schemas, tidy-first, free, tests + typecheck + lint + vitest + browser check per slice, no .env reads, no open-DB edits, confirmation before merge/push/reinstall).

C11b Vertical sub-branches: nodeDataSchema.branch: z.enum(['up','down']).optional(); branch-side BranchSide adds up/down (stored value wins, legacy geometry otherwise); computeChildPosition vertical case; layout composes TB fans above/below the root after left/right groups; addDirectionalNode on a root uses vertical branches if the user chose that in D3. Accept: legacy maps lay out identically; up subtree entirely above the root. Tests: layout snapshots, round trip, duplicate, undo.
N21 Opt-in handles (only if D2 = yes): per-device pref 'hidden'|'dots'; dots are 8px round with white rim inside a 16px transparent hit area, corners only; optional side wrap-width controls (resizeDirection horizontal, width-only) on text/cards. Default hidden. Tests: dots render only when pref on and selected.
C12-v1 Frames: nodeDataSchema.frame {tint?} and frameId; frame node rendered behind members (derived zIndex), pointer-events-none interior; moving a frame moves members (no double-move in multi-drag); Insert > Frame, Cmd+Alt+G; exclude frames from getRootNodes consumers (outline, walk-tree, colour, keyboard). Tests: membership, move delta, undo.
C16-slim Table node: data.table {cells (<=100x20, <=500 chars each, <=1000 cells), header?}; table-node.tsx with textarea cell editing (IME guard, Tab/Enter navigation), TSV paste inside a cell; Markdown pipe-table and JSON export; Insert > Table. Tests: TSV parser, schema caps, one undo per edit.
C25-B Scenes: content.scenes [{id,name,bounds,nodeIds?,note?}] (<=100); server keeps stored scenes when a PATCH omits the key; navigator pill above Controls; fitBounds transitions (0 under reduced motion). Tests: merge-on-omit, persistence.
C15-P4 Line/arrow annotations: shapes 'line'|'arrow' with flip/bend; excluded from getRootNodes; stroke hit-testing spike (fallback bbox).
C13-slim Lock + front/back: data.locked, top-level zIndex (never reorder nodes[]); locked nodes not draggable/resizable/deletable but selectable; right-click Lock/Unlock, Bring to Front, Send to Back.
C29 Local AI (UNVERIFIED): FIRST run a Burmese quality test with the user's own sample texts against a local Ollama model and report results; only then build a desktop-only, off-by-default "Suggest children" (server route to 127.0.0.1:11434 with format = JSON schema from zod/v4 toJSONSchema; ghost nodes accepted/dismissed in one undo; parseOutline fallback).
C28-B Templates: 2–3 templates chosen by the user (D8), each validated by mindmapContentSchema; "Save as template" via the existing Tag model; single-root test exception documented for compare-A-vs-B.
C48 Update check + NSIS: electron/update-check.js (GitHub Releases latest, compareSemver, skip prerelease/skipped version, 24h, opt-out) with a toast "Download"; electron-builder win targets [nsis, zip] (per-user, Start-menu shortcut, keep %APPDATA% data); build Windows on a Windows machine or free CI runner.
Others (C46, C41-B, C32-B, C38-B, C39-B, C40-B, C26-B, C24-B, C23-D, C10-B, C03-B, C20-B, C45-B, resize extras): implement only with a written mini-spec approved by the user.
```

---

## 8. Sources

These URLs were seen by the research, verification and gap-fill agents in this run. No new searches were made during synthesis. † = seen only as a search snippet or not fully readable; weaker evidence.

**Apple Freeform and Apple platform**
- Freeform guide (Mac) index and topics:
  - https://support.apple.com/guide/freeform/toc
  - https://support.apple.com/guide/freeform/welcome/mac
  - https://support.apple.com/guide/freeform/frfm8479c716/mac
  - https://support.apple.com/guide/freeform/frfm1e6c3d3e/mac
  - https://support.apple.com/guide/freeform/frfma75f5f63/mac
  - https://support.apple.com/guide/freeform/frfm46c25187e/mac
  - https://support.apple.com/guide/freeform/frfm7cc55b64/mac
  - https://support.apple.com/guide/freeform/frfm88aa30f3/mac
  - https://support.apple.com/guide/freeform/frfm6e3d132d2/mac
  - https://support.apple.com/guide/freeform/frfm6b59871e/mac
  - https://support.apple.com/guide/freeform/frfm18ab658ed/mac
- Resize items:
  - https://support.apple.com/guide/freeform/frfmaec1128f/mac
  - https://support.apple.com/en-in/guide/freeform/resize-items-frfmaec1128f/4.0/mac/26
  - https://support.apple.com/guide/freeform/frfmaec1128f/2.0/mac/14.0
  - https://support.apple.com/guide/freeform/resize-items-frfmaec1128f/5.0/mac/27
- Other Freeform topics (5.0, macOS 27):
  - https://support.apple.com/guide/freeform/arrange-items-frfm6cb2dcdd/5.0/mac/27
  - https://support.apple.com/guide/freeform/lock-items-frfmf86d53af/5.0/mac/27
  - https://support.apple.com/guide/freeform/copy-and-paste-frfm6324750ca/5.0/mac/27
  - https://support.apple.com/guide/freeform/add-a-link-frfm6285a146/5.0/mac/27
  - https://support.apple.com/guide/freeform/add-a-description-to-an-item-frfm9172d1ac/5.0/mac/27
  - https://support.apple.com/guide/freeform/add-images-and-scans-frfma66848a4/5.0/mac/27
  - https://support.apple.com/guide/freeform/change-a-boards-appearance-frfm000074a4e/5.0/mac/27
  - https://support.apple.com/guide/freeform/collaborate-on-a-shared-board-frfm4e6e2c9a6/5.0/mac/27
- iPad guide: https://support.apple.com/en-in/guide/ipad/ipad0b4f22b0/18/ipados
- Apple support, newsroom and press:
  - https://support.apple.com/127888
  - https://www.apple.com/newsroom/2026/06/apple-creator-studio-gets-smarter-faster-and-more-connected/
  - https://www.apple.com/newsroom/2026/09/new-updates-coming-to-apple-creator-studio/
  - https://9to5mac.com/2025/11/04/ios-26-2-gives-freeform-app-brand-new-tables-feature/
  - https://9to5mac.com/2026/03/26/ios-26-4-just-made-apple-creator-studio-even-better-heres-whats-new/
  - https://www.macrumors.com/2024/03/11/ios-18-macos-15-freeform-app-scenes/
  - https://www.macrumors.com/2024/08/06/macos-sequoia-gatekeeper-security-change/
  - https://peonkun.com/focus/curations/mastering-apple-freeform/
  - https://macmost.com/apples-freeform-21-tips-and-tricks.html
  - https://macmost.com/creating-connection-lines-in-keynote-and-freeform.html
- Human Interface Guidelines and developer pages:
  - https://developer.apple.com/design/human-interface-guidelines/toolbars.md
  - https://developer.apple.com/design/human-interface-guidelines/buttons.md
  - https://developer.apple.com/design/human-interface-guidelines/dark-mode.md
  - https://developer.apple.com/design/human-interface-guidelines/disclosure-controls.md
  - https://developer.apple.com/design/tips
  - https://developer.apple.com/programs/whats-included/
  - https://developer.apple.com/documentation/quicklookui/qlpreviewingcontroller
  - https://developer.apple.com/videos/play/wwdc2025/286
  - https://developer.apple.com/documentation/foundationmodels.md
  - https://developer.apple.com/forums/thread/805378
  - https://machinelearning.apple.com/research/apple-foundation-models-2025-updates
  - https://developer.apple.com/documentation/vision/recognizetextrequest/supportedrecognitionlanguages.md
  - https://support.apple.com/guide/mac-help/mh40584

**Standards, UX and security**
- WCAG and i18n:
  - https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
  - https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html
  - https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html
  - https://www.w3.org/International/i18n-tests/results/word-break
- UX research:
  - https://nngroup.com/articles/empty-state-interface-design
  - https://www.nngroup.com/articles/gestalt-proximity/
  - https://nngroup.com/articles/flat-ui-less-attention-cause-uncertainty
  - https://link.springer.com/chapter/10.1007/BFb0021827
  - https://arxiv.org/pdf/0810.4431.pdf
  - https://ieeevis.org/year/2012/paper/infovis/user-study-curved-edges-graph-visualization
- Visual design:
  - https://tobiasahlin.com/blog/layered-smooth-box-shadows/
  - https://joshwcomeau.com/css/designing-shadows/
  - https://conceptviz.app/blog/okabe-ito-palette-hex-codes-complete-reference
  - https://siegal.bio.nyu.edu/color-palette/
  - https://bjango.com/articles/interactiondensity/
  - https://bjango.com/articles/designtoolcanvashandles/
  - https://4x.ant.design/docs/spec/invitation
- Security:
  - https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
  - https://cheatsheetseries.owasp.org/cheatsheets/Nextjs_Security_Cheat_Sheet.html
  - https://nvd.nist.gov/vuln/detail/CVE-2026-27978
  - https://github.com/modelcontextprotocol/typescript-sdk/security/advisories/GHSA-w48q-cv73-mx4w
  - https://modelcontextprotocol.io/specification/2025-06-18/basic/transports
  - https://www.sentinelone.com/vulnerability-database/cve-2025-49004/
  - https://developer.chrome.com/blog/local-network-access
  - https://chromium.googlesource.com/chromium/src/+/HEAD/third_party/blink/renderer/modules/beacon/navigator_beacon.cc
  - https://groups.google.com/a/chromium.org/g/blink-dev/c/dAfYF2gauw4

**React Flow, canvas tools, layout and formats**
- React Flow:
  - https://reactflow.dev/api-reference/components/node-toolbar
  - https://reactflow.dev/api-reference/components/node-resize-control
  - https://reactflow.dev/docs/api/nodes/node-resizer
  - https://reactflow.dev/api-reference/react-flow
  - https://reactflow.dev/api-reference/hooks/use-update-node-internals
  - https://reactflow.dev/api-reference/types/marker-type
  - https://reactflow.dev/learn/customization/edge-labels
  - https://reactflow.dev/learn/advanced-use/performance
  - https://reactflow.dev/learn/layouting/layouting
  - https://reactflow.dev/examples
  - https://reactflow.dev/examples/interaction/helper-lines
  - https://reactflow.dev/examples/interaction/context-menu
  - https://reactflow.dev/examples/edges/simple-floating-edges
  - https://reactflow.dev/examples/edges/floating-edges
- Layout libraries:
  - https://d3js.org/d3-hierarchy/hierarchy
  - https://github.com/Klortho/d3-flextree
  - https://npmjs.com/package/d3-flextree
  - https://help.syncfusion.com/diagram-sdk/react/mindmap-layout
  - https://www.syncfusion.com/react-components/react-diagram/mind-map
- UI primitives: https://www.radix-ui.com/primitives/docs/components/context-menu
- tldraw:
  - https://tldraw.dev/sdk-features/snapping
  - https://tldraw.dev/sdk-features/text-shape
  - https://tldraw.dev/blog/tldraw-sdk-4-0
  - https://tldraw.dev/blog/a-review-of-design-tool-hover-areas
- Excalidraw:
  - https://github.com/excalidraw/excalidraw/pull/7999
  - https://plus.excalidraw.com/changelog
  - https://plus.excalidraw.com/how-to-start
  - https://cdn.jsdelivr.net/npm/@myoc/excalidraw@0.21.0/CHANGELOG.md
- draw.io: https://www.drawio.com/blog/shortcut-clone-connect
- Obsidian, JSON Canvas and other canvas apps:
  - https://obsidian.md/help/plugins/canvas
  - https://obsidian.md/blog/json-canvas/
  - https://jsoncanvas.org/spec/1.0/
  - https://wiki.heptabase.com/section †
  - https://www.kinopio.club
  - https://about.kinopio.club
  - https://www.milanote.com/product/to-do-list
  - https://museapp.com
- Outline and interchange formats:
  - https://listparser.readthedocs.io/en/latest/specifications/opml-2.0.html
  - https://freemind.sourceforge.io/wiki/index.php/Export
  - https://mermaid.js.org/syntax/mindmap
  - https://www.toketaware.com/ithoughts-faq-compatibility
- Freehand: https://cdn.jsdelivr.net/npm/perfect-freehand@1.2.3/README.md · https://github.com/bestxtools/perfect-freehand (likely non-canonical)

**Competitors**
- Figma / FigJam:
  - https://help.figma.com/hc/en-us/articles/1500004414542
  - https://help.figma.com/hc/en-us/articles/1500004414382
  - https://help.figma.com/hc/en-us/articles/1500004292221
  - https://help.figma.com/hc/en-us/articles/27378154668951-Adjust-text-dimensions-and-resizing
  - https://www.figma.com/blog/introducing-smart-selection/
  - https://www.figma.com/figjam/
- Miro:
  - https://community.miro.com/ideas/744
  - https://community.miro.com/ideas/want-to-be-able-to-move-pin-or-hide-the-floating-editing-toolbar-15695
  - https://community.miro.com/ask-the-community-45/how-to-have-the-nodes-for-the-mindmap-on-all-4-sides-not-just-two-7516
  - https://community.miro.com/ask-the-community-45/i-am-always-accidentally-drawing-a-line-between-two-objects-is-there-a-way-to-shut-this-off-8234
  - https://miro.com/mind-map/
  - https://miro.com/pricing †
- XMind:
  - https://xmind.com/pricing
  - https://xmind.com/features
  - https://xmind.com/user-guide/zone
  - https://xmind.com/user-guide/relationship-new
  - https://xmind.com/user-guide/boundary-new †
  - https://xmind.com/user-guide/import-new
  - https://xmind.com/user-guide/branch-line-width-new
  - https://xmind.com/user-guide/topic-editing-new †
  - https://xmind.app/m/236d9a †
  - https://xmind.com/blog/beautiful-mind-maps
  - https://xmind.com/blog/how-to-combine-different-structures-in-xmind-and-why
  - https://xmind.com/academy/xmind-gantt-chart
  - https://xmind.com/ai
  - https://xmind.com/user-guide/create-with-ai
  - https://xmind-help.github.io/en/relationship.html
  - https://xmind-help.github.io/en/boundary.html
- MindNode:
  - https://www.mindnode.com/blog/2026.2
  - https://www.mindnode.com/releases
  - https://www.mindnode.com/article/import-export
  - https://mindnode.com/next
  - https://www.techradar.com/pro/mindnode-review
- Other mind-map tools:
  - https://www.simplemind.eu/features/
  - https://www.mindomo.com/pricing
  - https://www.ayoa.com/pricing/
  - https://www.ayoa.com/mind-mapping-dpm/?dpm=39773
  - https://accounts.meister.co/pricing/mindmeister
  - https://www.meistertask.com/pages/features/projects-tasks
  - https://whimsical.com/mind-maps
  - https://www.literatureandlatte.com/scapple/overview
  - https://www.techlicious.com/blog/xminds-new-ai-helper-builds-your-mind-maps-with-you/
- Reviews and comparisons:
  - https://www.g2.com/products/xmind/ †
  - https://www.capterra.com/p/128088/XMind/reviews/ †
  - https://www.capterra.com/p/80206/Mindomo/reviews/ †
  - https://www.capterra.com/p/135980/Ayoa/ †
  - https://www.capterra.com/p/211643/LucidSpark/ †
  - https://www.zapier.com/blog/best-mind-mapping-software/ †
  - https://alternativeto.net/software/mindnode/ †
  - https://fabric.so/comparison/heptabase-vs-obsidian
  - https://zeli.app/story/50274139

**Burmese, fonts, input and i18n**
- Fonts:
  - https://fontsource.org/fonts/noto-sans-myanmar/about
  - https://fontsource.org/fonts/noto-sans-myanmar/install
  - https://fontsource.org/fonts/padauk/about
  - https://nextjs.org/docs/app/api-reference/components/font
  - https://nextjs.org/docs/messages/google-fonts-missing-subsets
  - https://madegooddesigns.com/burmese-font-pairings/
- Myanmar script and text segmentation:
  - https://www.unicode.org/faq/myanmar.html
  - https://meta.discourse.org/t/in-title-bar-n-and-similar-diacriticals-are-clipped-in-linux/67303?page=2
  - https://web.dev/blog/intl-segmenter
  - https://developer.mozilla.org/en-US/blog/javascript-intl-segmenter-i18n
  - https://bugzilla.mozilla.org/show_bug.cgi?id=1423593
- IME and Enter handling:
  - https://developer.chrome.com/docs/modern-web-guidance/guides/forms/ime-safe-enter-submit
  - https://bugs.webkit.org/show_bug.cgi?id=165004
  - https://github.com/bluesky-social/social-app/pull/4186
- Zawgyi conversion:
  - https://github.com/google/myanmar-tools/
  - https://github.com/google/myanmar-tools/blob/master/clients/js/README.md
  - https://engineering.fb.com/2019/09/26/android/unicode-font-converter/
- Speech: https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/lang

**Math and Markdown**
- https://github.com/Khan/KaTeX
- https://npmjs.com/package/katex
- https://github.com/remarkjs/remark-math
- https://npmjs.com/package/rehype-katex
- https://gauravtiwari.org/course/latex-for-students/math-on-the-web/katex-mathjax (weak source)

**Electron, Next.js, desktop and local-first**
- Electron APIs and tutorials:
  - https://www.electronjs.org/docs/latest/tutorial/security
  - https://www.electronjs.org/docs/latest/api/cookies
  - https://www.electronjs.org/docs/latest/api/web-request
  - https://www.electronjs.org/docs/latest/api/protocol
  - https://www.electronjs.org/docs/latest/api/browser-window
  - https://www.electronjs.org/docs/latest/tutorial/window-customization
  - https://www.electronjs.org/docs/latest/api/menu
  - https://www.electronjs.org/docs/latest/api/app
  - https://www.electronjs.org/docs/latest/api/global-shortcut
  - https://www.electronjs.org/docs/latest/api/share-menu
  - https://www.electronjs.org/docs/latest/tutorial/represented-file
  - https://www.electronjs.org/docs/latest/tutorial/crash-reporting
  - https://www.electronjs.org/docs/latest/tutorial/spellchecker
  - https://www.electronjs.org/docs/latest/tutorial/code-signing
  - https://www.electronjs.org/docs/latest/tutorial/updates
  - https://electronjs.org/docs/latest/api/safe-storage
  - https://releases.electronjs.org/pr/51900 †
- Packaging, signing and Electron tooling:
  - https://www.electron.build/v26/docs/features/auto-update
  - https://github.com/electron/llm
  - https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options
  - https://forum.obsidian.md/t/electron-languages-supported-by-windows-spell-check-non-hunspell-like-de-ch-etc-do-not-appear-in-the-list-of-available-languages/96777
- Next.js:
  - https://nextjs.org/blog/next-15-5
  - https://nextjs.org/docs/15/app/api-reference/file-conventions/middleware
- SQLite: https://www.sqlite.org/howtocorrupt.html · https://www.sqlite.org/wal.html
- Local-first and sync:
  - https://www.inkandswitch.com/essay/local-first/
  - https://automerge.org/blog/automerge-3/
  - https://www.pkgpulse.com/guides/yjs-vs-automerge-vs-loro-crdt-libraries-2026 †
  - https://forum.obsidian.md/t/canvas-sync-bug-single-note-edit-on-mobile-offline-overwrites-entire-canvas-on-laptop/103907
- PWA on iOS: https://www.magicbell.com/blog/pwa-ios-limitations-safari-support-complete-guide

**Local AI and speech** (for the unverified C29 and the rejected voice items)
- Ollama and Gemma:
  - https://docs.ollama.com/capabilities/structured-outputs
  - https://docs.ollama.com/faq
  - https://ollama.com/library/gemma4
  - https://ai.google.dev/gemma/docs/core/model_card_4
  - https://ai.google.dev/gemma/docs/capabilities/audio
- Burmese model evaluations:
  - https://arxiv.org/html/2602.18788v2
  - https://arxiv.org/pdf/2504.09645
  - https://waiyannyeinnaing.github.io/assets/pdf/burmese_coder_4b.pdf
  - https://aclanthology.org/2026.lrec-1.16.pdf †
  - https://arxiv.org/pdf/2603.11510
  - https://aclanthology.org/2026.scil-main.37.pdf †
  - https://digitalinasia.com/llm-benchmarks-asian-languages-tour/ †
  - https://arxiv.org/html/2511.21088
- Speech:
  - https://github.com/ggml-org/whisper.cpp
  - https://www.pkgstats.com/pkg:@whisper-cpp-node/core
  - https://groups.google.com/a/chromium.org/g/chromium-dev/c/RBZXqc0Zvmc
- In-browser and on-device models:
  - https://huggingface.co/docs/transformers.js/en/guides/webgpu
  - https://github.com/glaforge/embedding-gemma-semantic-search
  - https://web.dev/articles/ai-chatbot-webllm
  - https://developer.chrome.com/docs/ai/get-started?hl=pl
- Hosted API terms and free tiers:
  - https://aistudio.google.com/docs/rate-limits
  - https://ai.google.dev/gemini-api/terms-archive/terms_09_25_25
  - https://ai.google.dev/gemini-api/docs/logs-policy
  - https://openrouter.ai/blog/tutorials/free-llm-apis-compared/
  - https://www.getaiperks.com/en/ai/openrouter-free-tier-guide
  - https://fast.io/resources/openrouter-rate-limit.md
- Document extraction and OCR:
  - https://www.nutrient.io/blog/how-to-extract-text-from-a-pdf-using-javascript/
  - https://chromium.googlesource.com/external/github.com/mozilla/readability/+show/refs/heads/main/README.md
  - https://huggingface.co/datasets/alexbeatson/burmese_ocr_data/blob/main/README.md

**Verification notes**
- **Verified this pass by read-only checks:**
  - `dominantSide()` at `floating-edge.ts:22-28`.
  - `ensureLocalUser()` creates no content (`auth.ts:19-25`).
  - The installed Next font data lists Noto Sans Myanmar (subset `myanmar`, weights 100–900).
  - `outline-view.tsx` is 108 lines.
  - Image `alt={label || "Image"}`.
  - `rateLimit` is used only in register, forgot/reset password, liveblocks-auth and login.
  - No Prisma known-error handling.
  - The e2e setup uses the Postgres schema with a `file:` URL, and there is no `.github`.
  - `updateNodeSize` has no UI caller.
  - The user's 4 Jul requests about the square handles and corner-only resizing (session transcript).
  - `row16703_0.png` is the size-preset ("Scaling") icon.
- **Inferred, not reproduced:** the false-409 on tab switch; Myanmar-layout shortcut failure; (i) over the resize corner; CSRF/rebinding reach against the local server.
- **Unverified:**
  - The e2e harness fix approach.
  - `node:sqlite` in packaged Electron.
  - Electron's default Cmd+/−/0 binding.
  - KaTeX font paths in the standalone build.
  - html-to-image per-edge markers.
  - iPad long-press on Radix ContextMenu.
  - Beacon Content-Type in Electron.
  - Burmese output quality of any local model (C29's code reality check failed).
