import { useEditorStore } from "@/store/editor-store";
import { captureThumbnail } from "@/lib/mindmap/capture-thumbnail";
import { roomActiveRef, isElectedSaverRef } from "@/lib/liveblocks/collab-state";
import { canonicalContent, sameContent } from "@/lib/mindmap/canonical-content";
import type { MindmapContent } from "@/types/mindmap";

// A save that fails outright (network error, or a non-2xx/409 response) is queued
// here so it isn't lost if the tab closes before a retry succeeds — recovered by
// initAutosave the next time this exact mindmap is opened (see recoverPendingSave
// below). Keyed by endpoint since the owner route and a share-link route are
// different mindmaps as far as this cache is concerned.
interface PendingSave {
  content: MindmapContent;
  title: string;
  clientUpdatedAt: string | null;
}

function pendingSaveKey(endpoint: string): string {
  return `mindmap:pending-save:${endpoint}`;
}

function readPendingSave(endpoint: string): PendingSave | null {
  try {
    const raw = localStorage.getItem(pendingSaveKey(endpoint));
    return raw ? (JSON.parse(raw) as PendingSave) : null;
  } catch {
    return null;
  }
}

function writePendingSave(endpoint: string, save: PendingSave) {
  try {
    localStorage.setItem(pendingSaveKey(endpoint), JSON.stringify(save));
  } catch {
    // Quota errors or private-browsing storage restrictions — losing this safety
    // net silently is no worse than not having built it in the first place.
  }
}

function clearPendingSave(endpoint: string) {
  try {
    localStorage.removeItem(pendingSaveKey(endpoint));
  } catch {
    // see writePendingSave
  }
}

// Recovers a save that never made it to the server into the just-loaded editor
// state, but ONLY if nothing else has touched this mindmap since — i.e. the
// queued save's clientUpdatedAt still matches what the server just reported as
// current. If it doesn't match, some other save (a collaborator's, or this same
// browser's own later successful retry) has already superseded it, and forcing
// the stale queued content back in would itself be a data-loss bug of exactly
// the kind this is meant to prevent — so it's discarded instead.
function recoverPendingSave(endpoint: string) {
  const pending = readPendingSave(endpoint);
  if (!pending) return;

  const state = useEditorStore.getState();
  if (pending.clientUpdatedAt !== state.lastSyncedUpdatedAt) {
    clearPendingSave(endpoint);
    return;
  }

  state.applyRemoteContent(pending.content.nodes, pending.content.edges);
  if (pending.title !== state.title) state.setTitle(pending.title, { undoable: false });
  clearPendingSave(endpoint);
}

const DEBOUNCE_MS = 800;
const FALLBACK_INTERVAL_MS = 10_000;

// Chromium refuses a keepalive request outright (TypeError "Failed to fetch") once the
// in-flight keepalive bodies exceed 64 KiB — verified in Chromium for this app, and real
// maps plus a dashboard thumbnail already reach that. keepalive only matters if the page
// dies mid-request, so it's used only below a safe margin; larger saves use a plain
// fetch, and the pending-save queue (written before every send) covers a dying page.
const KEEPALIVE_BODY_LIMIT = 56_000;

// The autosave session currently mounted (one editor at a time). Lets work that
// finishes later — a save completing, a retry from the status pill — reach the right
// endpoint, and never a map the user has since navigated away from.
let activeSession: { endpoint: string; scheduleFlush: () => void } | null = null;

// This tab left a save to the room's saving tab (see flush) since it last saved itself.
// If it becomes the saving tab — that one left, say because its share link was turned
// off and every save it sent was refused — those edits may never have reached the
// database, so it saves them now (3w-3). Before this, they waited for the next edit.
let heldBackForSaver = false;

export function saveHeldBackEdits() {
  if (!heldBackForSaver || !activeSession) return;
  heldBackForSaver = false;
  useEditorStore.setState({ dirty: true });
  activeSession.scheduleFlush();
}

// Set when the server refused content as invalid/too large (400/413): re-sending the
// same content can't succeed, so autosave stays quiet until the next edit.
let blockedAtRevision: number | null = null;

// The last few contents this tab sent, so a 409 can tell "the server holds something
// *we* wrote" (an unload beacon that landed while the page lived on, a request whose
// response was lost) apart from a real edit made elsewhere. Snapshots are the store's
// own immutable arrays, so keeping a handful costs little.
const RECENT_SENDS = 5;
const recentSends = new Map<string, MindmapContent[]>();

function rememberSent(endpoint: string, content: MindmapContent) {
  const list = recentSends.get(endpoint) ?? [];
  list.push(content);
  if (list.length > RECENT_SENDS) list.shift();
  recentSends.set(endpoint, list);
}

function wasSentByThisTab(endpoint: string, serverContent: unknown): boolean {
  const target = canonicalContent(serverContent);
  if (target === null) return false;
  return (recentSends.get(endpoint) ?? []).some((sent) => canonicalContent(sent) === target);
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

export interface SaveBlockedDetail {
  status: number;
}
// Rasterizing the whole canvas (html-to-image cloning every node's DOM) is the one
// genuinely expensive part of a save — cheap enough to not notice once in a while,
// but doing it on every single debounced save (as often as every 800ms while
// actively editing) was visibly janky. The dashboard thumbnail doesn't need to be
// that fresh, so it's throttled independently of the content save itself.
const THUMBNAIL_MIN_INTERVAL_MS = 30_000;
let lastThumbnailAt = 0;

// Runs the capture during browser idle time rather than synchronously in the middle
// of a debounce callback, so its cost lands when nothing else is competing for the
// main thread. Safari has no requestIdleCallback at all, hence the setTimeout fallback.
function captureThumbnailWhenIdle(): Promise<string | null> {
  return new Promise((resolve) => {
    const run = () => void captureThumbnail().then(resolve, () => resolve(null));
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(run, { timeout: 2000 });
    } else {
      setTimeout(run, 0);
    }
  });
}

export interface ConflictDetail {
  content: MindmapContent;
  updatedAt: string;
}

// endpoint is the full PATCH URL — either the owner route (/api/mindmaps/[id]) or the
// public share-link route (/api/shared/[token]) when editing through a shared link.
// includeThumbnail is skipped when the page is being hidden, where the priority is
// getting the content save out, not spending extra time rasterizing a preview image.
// isRetry is set only by the 409 retry-once paths below — never by a normal caller.
async function flush(endpoint: string, includeThumbnail = true, isRetry = false) {
  const state = useEditorStore.getState();
  if (!state.dirty) return;
  // A retry runs from inside the in-flight save, so it must not be turned away by that
  // save's own "saving" status (it used to be — which silently stopped all saving).
  if (state.saveStatus === "saving" && !isRetry) return;
  if (state.saveStatus === "blocked" && state.revision === blockedAtRevision) return;

  // While a Liveblocks room is live, only the elected saver actually PATCHes the DB —
  // everyone else already has every edit via Storage sync, so their UI is never stale,
  // they just don't independently write (see lib/liveblocks/elect-saver.ts). Solo mode
  // (roomActiveRef.current === false) is completely unaffected: isElectedSaverRef
  // defaults to "always true" so this check is a no-op then.
  //
  // Still clear this tab's own dirty flag before returning — otherwise a non-elected
  // tab's save-status indicator gets stuck on "Unsaved changes" forever, even once the
  // elected saver has actually persisted the exact same content (a real bug caught by
  // testing against two genuinely connected clients, not just mocks).
  if (roomActiveRef.current && !isElectedSaverRef.current() && !isRetry) {
    heldBackForSaver = true;
    useEditorStore.setState({ dirty: false, saveStatus: "saved" });
    return;
  }
  heldBackForSaver = false; // this save carries them

  const revisionAtFlushStart = state.revision;
  const mindmapAtFlushStart = state.mindmapId;
  const content: MindmapContent = { nodes: state.nodes, edges: state.edges };
  const pending: PendingSave = { content, title: state.title, clientUpdatedAt: state.lastSyncedUpdatedAt };

  // Queued BEFORE sending: if the tab dies mid-request, the next open recovers this —
  // or discards it as stale if the request did land (see recoverPendingSave).
  writePendingSave(endpoint, pending);

  if (isOffline()) {
    useEditorStore.setState({ saveStatus: "offline" });
    return;
  }

  useEditorStore.getState().markSaving();

  // null here just means "leave the dashboard thumbnail as whatever it already is" —
  // the update route only touches the stored thumbnail when it's given a real value
  // (see applyMindmapUpdate), so skipping the capture entirely on most saves is safe.
  const shouldCaptureThumbnail = includeThumbnail && Date.now() - lastThumbnailAt >= THUMBNAIL_MIN_INTERVAL_MS;
  if (shouldCaptureThumbnail) lastThumbnailAt = Date.now();
  const thumbnail = shouldCaptureThumbnail ? await captureThumbnailWhenIdle() : null;

  const body = JSON.stringify({ ...pending, thumbnail });
  rememberSent(endpoint, content);

  try {
    const res = await fetch(endpoint, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      keepalive: byteLength(body) <= KEEPALIVE_BODY_LIMIT,
      body,
    });

    // The user opened a different map while this was in flight — its result says
    // nothing about the map now in the store.
    if (useEditorStore.getState().mindmapId !== mindmapAtFlushStart) return;

    if (res.status === 409) {
      const conflict = (await res.json().catch(() => null)) as ConflictDetail | null;

      // The server's copy is one this tab wrote itself — not someone else's edit.
      // Adopt its timestamp: done if it's exactly what we just tried to save,
      // otherwise send the newer content once on top of it.
      if (conflict && wasSentByThisTab(endpoint, conflict.content)) {
        useEditorStore.setState({ lastSyncedUpdatedAt: conflict.updatedAt });
        if (sameContent(content, conflict.content)) {
          useEditorStore.getState().markSaved(conflict.updatedAt, revisionAtFlushStart);
          clearPendingSave(endpoint);
          rescheduleIfStillDirty(endpoint);
          return;
        }
        if (!isRetry) {
          await flush(endpoint, includeThumbnail, true);
          return;
        }
      }

      // While a room is live, this client's content is already the CRDT-merged result
      // everyone in the room agrees on — a 409 here means some *other*, non-room
      // writer's save raced with ours, not a real edit conflict with what's on screen.
      // Retrying once against the server's own updatedAt is correct (not a silent
      // data-loss risk) specifically because the content being saved already reflects
      // every room member's edits, unlike the conflicting writer's content.
      if (roomActiveRef.current && !isRetry && conflict) {
        useEditorStore.setState({ lastSyncedUpdatedAt: conflict.updatedAt });
        await flush(endpoint, includeThumbnail, true);
        return;
      }

      useEditorStore.getState().markSaveError();
      // A 409 means the server has already moved past clientUpdatedAt — any queued
      // save from an earlier failed attempt is now provably stale (see
      // recoverPendingSave's own staleness check), so there's nothing left to keep.
      clearPendingSave(endpoint);
      if (conflict) {
        window.dispatchEvent(new CustomEvent<ConflictDetail>("mindmap:conflict", { detail: conflict }));
      }
      return;
    }

    if (res.status === 400 || res.status === 413) {
      // The content itself was refused; the queued copy stays so nothing is lost.
      blockedAtRevision = revisionAtFlushStart;
      useEditorStore.setState({ saveStatus: "blocked" });
      window.dispatchEvent(new CustomEvent<SaveBlockedDetail>("mindmap:save-blocked", { detail: { status: res.status } }));
      return;
    }

    if (!res.ok) {
      // A share-link visitor who may no longer save here — the link turned off, expired,
      // or made view-only (3w-3). They never will, so nothing is kept to retry; the page
      // is told (use-share-access-watch.ts reloads it into what the link allows now).
      if (endpoint.startsWith("/api/shared/") && [403, 404, 410].includes(res.status)) {
        clearPendingSave(endpoint);
        window.dispatchEvent(new CustomEvent("mindmap:access-lost", { detail: { status: res.status } }));
      }
      useEditorStore.getState().markSaveError();
      return;
    }

    const saved = (await res.json()) as { updatedAt: string };
    useEditorStore.getState().markSaved(saved.updatedAt, revisionAtFlushStart);
    clearPendingSave(endpoint);
    rescheduleIfStillDirty(endpoint);
  } catch {
    if (useEditorStore.getState().mindmapId !== mindmapAtFlushStart) return;
    if (isOffline()) {
      useEditorStore.setState({ saveStatus: "offline" });
    } else {
      useEditorStore.getState().markSaveError();
    }
  }
}

// Edits made while a save was in flight used to wait for the 10 s fallback tick (the
// debounce fired mid-save and was turned away). Pick them up at debounce speed instead.
function rescheduleIfStillDirty(endpoint: string) {
  if (!useEditorStore.getState().dirty) return;
  if (activeSession?.endpoint === endpoint) activeSession.scheduleFlush();
}

// Used only when the page is actually going away (pagehide / beforeunload), where
// the full flush() can't finish. navigator.sendBeacon is built for exactly this — the
// browser delivers it even after the page has unloaded. It shares keepalive's 64 KiB
// cap (sendBeacon just returns false above it), so the pending-save queue is written
// first, unconditionally, and left for initAutosave's clientUpdatedAt check on next
// load to decide whether it was needed: if the beacon landed, the server's updatedAt
// has moved on and the queued copy is correctly recognized as stale and discarded.
//
// Page *hidden* (app switch, tab switch) is NOT this path: the page usually lives on,
// and a beacon's response can't be read — the server's updatedAt would move without
// this tab knowing, and the next save would report its own edit as "changed
// elsewhere". The hidden case uses the normal flush instead (see initAutosave).
function flushOnUnload(endpoint: string) {
  const state = useEditorStore.getState();
  if (!state.dirty) return;
  if (roomActiveRef.current && !isElectedSaverRef.current()) {
    useEditorStore.setState({ dirty: false, saveStatus: "saved" });
    return;
  }

  const content: MindmapContent = { nodes: state.nodes, edges: state.edges };
  writePendingSave(endpoint, { content, title: state.title, clientUpdatedAt: state.lastSyncedUpdatedAt });

  // An in-flight save already carries this tab's base timestamp; a second write racing
  // it would only collide. The queue above holds the newest content either way.
  if (state.saveStatus === "saving") return;
  if (state.saveStatus === "blocked" && state.revision === blockedAtRevision) return;

  const payload = JSON.stringify({
    title: state.title,
    content,
    clientUpdatedAt: state.lastSyncedUpdatedAt,
    thumbnail: null,
  });
  rememberSent(endpoint, content);

  if (typeof navigator.sendBeacon === "function") {
    navigator.sendBeacon(endpoint, new Blob([payload], { type: "application/json" }));
  } else {
    // Only reachable on a browser old enough to lack sendBeacon entirely.
    void fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: payload,
    });
  }
}

export function initAutosave(endpoint: string): () => void {
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  blockedAtRevision = null;

  function scheduleFlush() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => void flush(endpoint), DEBOUNCE_MS);
  }
  const session = { endpoint, scheduleFlush };
  activeSession = session;

  // loadMindmap has already run by this point (mindmap-editor-shell and
  // shared-mindmap-viewer both call it in an effect declared before this one, and
  // React runs same-render effects in declaration order) — lastSyncedUpdatedAt
  // already reflects the freshly-loaded server state, so it's safe to check here.
  recoverPendingSave(endpoint);

  const unsubscribe = useEditorStore.subscribe((s) => s.revision, scheduleFlush);

  const fallback = setInterval(() => void flush(endpoint), FALLBACK_INTERVAL_MS);

  function handleVisibilityChange() {
    if (document.visibilityState !== "hidden") return;
    if (debounceTimer) clearTimeout(debounceTimer);
    void flush(endpoint, false);
  }

  // pagehide and beforeunload can both fire for one unload — send one beacon per edit state.
  let beaconRevision: number | null = null;
  function handlePageLeave() {
    const { revision } = useEditorStore.getState();
    if (revision === beaconRevision) return;
    beaconRevision = revision;
    flushOnUnload(endpoint);
  }

  function handleOffline() {
    if (useEditorStore.getState().saveStatus !== "saving") {
      useEditorStore.setState({ saveStatus: "offline" });
    }
  }
  function handleOnline() {
    const { saveStatus, dirty } = useEditorStore.getState();
    if (saveStatus === "offline") useEditorStore.setState({ saveStatus: dirty ? "idle" : "saved" });
    void flush(endpoint);
  }

  // Desktop app only (see electron/preload.js): it asks for this before quitting.
  window.mindmapDesktop?.setFlushHandler(flushNow);
  // …and shows unsaved changes as the dot in macOS's close button (dirty stays set
  // until the server has the save, so a save on its way counts).
  const stopEditedDot = useEditorStore.subscribe(
    (s) => s.dirty,
    (edited) => window.mindmapDesktop?.setDocumentEdited?.(edited),
    { fireImmediately: true },
  );

  window.addEventListener("pagehide", handlePageLeave);
  window.addEventListener("beforeunload", handlePageLeave);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("offline", handleOffline);
  window.addEventListener("online", handleOnline);
  if (isOffline()) handleOffline();

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    clearInterval(fallback);
    window.removeEventListener("pagehide", handlePageLeave);
    window.removeEventListener("beforeunload", handlePageLeave);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    window.removeEventListener("offline", handleOffline);
    window.removeEventListener("online", handleOnline);
    stopEditedDot();
    if (activeSession === session) {
      activeSession = null;
      window.mindmapDesktop?.setFlushHandler(null);
      window.mindmapDesktop?.setDocumentEdited?.(false);
    }
    unsubscribe();
  };
}

function waitWhileSaving(): Promise<void> {
  if (useEditorStore.getState().saveStatus !== "saving") return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = useEditorStore.subscribe(
      (s) => s.saveStatus,
      (status) => {
        if (status === "saving") return;
        unsubscribe();
        resolve();
      },
    );
  });
}

/**
 * Save everything now and resolve once it's on the server (or it couldn't be). Used
 * by the desktop app right before it quits or closes the window, when the debounce
 * and the unload beacon can't be relied on (the local server stops with the app).
 * Commits a label that's still being typed first, then waits for a save already in
 * flight, then saves what's left (no thumbnail: speed matters here).
 */
export async function flushNow(): Promise<void> {
  const session = activeSession;
  if (!session) return;
  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (active instanceof HTMLElement && active.isContentEditable) active.blur();
  await waitWhileSaving();
  if (useEditorStore.getState().dirty) await flush(session.endpoint, false);
  await waitWhileSaving();
}

export function forceSave(endpoint: string): Promise<void> {
  return flush(endpoint);
}

/** "Retry" from the save-status pill: saves the open map now. */
export function retrySave(): Promise<void> {
  return activeSession ? flush(activeSession.endpoint) : Promise.resolve();
}
