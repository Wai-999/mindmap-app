"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import type { SharePermission } from "@/types/share";

// The longest a timer can wait (about 24.8 days); a later expiry is caught by the
// come-back-to-the-tab check instead.
const MAX_TIMER_MS = 2_147_483_647;
const RELOAD_KEY = "mindmap:share-access-reload";
const RELOAD_GAP_MS = 10_000;

// The page reload, kept in one place a test can stand in for (jsdom can't reload).
export const reloadPage = { current: () => window.location.reload() };

/**
 * A share-link visitor's open tab follows its link (3w-3). When the owner turns it off or
 * changes what it allows, or its time runs out, the page reloads and the server shows
 * what the link allows now: "This link has expired", or the map view-only. Reloading
 * also leaves the live room, so the visitor stops seeing (and sending) changes — and an
 * edit-link tab that was the one saving hands that over to a tab that still can.
 *
 * Asks when: the map's room says its links changed, the link's time is up, the visitor
 * comes back to the tab. A save the server refused for access reasons is its own answer.
 */
export function useShareAccessWatch(token: string, permission: SharePermission, expiresAt: string | null) {
  useEffect(() => {
    let active = true;
    let checking = false;

    async function check() {
      if (checking) return;
      checking = true;
      try {
        const res = await fetch(`/api/shared/${token}/access`, { cache: "no-store" });
        if (!active) return;
        if (res.ok) {
          const now = ((await res.json()) as { permission?: unknown }).permission;
          if (!active || now === permission) return;
        } else if (res.status !== 404 && res.status !== 410) {
          return; // a hiccup (busy, a server error), not an answer: the next signal asks again
        }
        reloadForNewAccess();
      } catch {
        // offline: the next signal asks again
      } finally {
        checking = false;
      }
    }

    const onChanged = () => void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    window.addEventListener("mindmap:share-links-changed", onChanged);
    window.addEventListener("mindmap:access-lost", reloadForNewAccess);
    document.addEventListener("visibilitychange", onVisible);

    const wait = expiresAt ? Date.parse(expiresAt) - Date.now() + 1000 : NaN;
    const timer = wait <= MAX_TIMER_MS ? setTimeout(onChanged, Math.max(0, wait)) : undefined;

    return () => {
      active = false;
      window.removeEventListener("mindmap:share-links-changed", onChanged);
      window.removeEventListener("mindmap:access-lost", reloadForNewAccess);
      document.removeEventListener("visibilitychange", onVisible);
      clearTimeout(timer);
    };
  }, [token, permission, expiresAt]);
}

// Once: a second change within seconds asks instead, so a link the owner keeps flipping
// can never put the page in a reload loop.
function reloadForNewAccess() {
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // storage blocked: still reload; the server's answer is what matters
  }
  if (Date.now() - last < RELOAD_GAP_MS) {
    toast("This link changed", {
      id: "share-access-changed",
      description: "Reload to see what it allows now.",
      action: { label: "Reload", onClick: () => reloadPage.current() },
      duration: Infinity,
    });
    return;
  }
  reloadPage.current();
}
