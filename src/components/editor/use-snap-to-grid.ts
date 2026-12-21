"use client";

import { useSyncExternalStore } from "react";

// Snap to grid (2b-10): ideas being moved or resized land on the canvas's dots. One
// setting per device (like the remembered view), shared by every map and window.

/** The canvas's dot spacing — snapping lands ideas on the dots you see. */
export const SNAP_GRID: [number, number] = [20, 20];

const KEY = "mindmap:snap-to-grid";
const listeners = new Set<() => void>();
// Used only when storage is blocked: the setting then lasts until the page closes.
let unstored = false;

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return unstored;
  }
}

export function setSnapToGrid(on: boolean): void {
  unstored = on;
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Blocked storage: `unstored` carries it for now.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another window of the app turned it on or off.
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSnapToGrid(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
