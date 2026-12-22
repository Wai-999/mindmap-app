"use client";

import { useRouter, useSearchParams } from "next/navigation";

import { parseTagIds, toggleTagId } from "@/lib/mindmap/dashboard-search";

/**
 * The dashboard's tag filter, kept in the address (`?tag=a,b` — maps with all of
 * them; an old single `?tag=a` still reads). Shared by the Tags menu, the sidebar's
 * tag chips and Manage tags (a deleted tag leaves the filter).
 */
export function useTagFilter() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const active = parseTagIds(searchParams.get("tag"));

  function go(next: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("view"); // tags don't apply in Recently deleted
    if (next) params.set("tag", next);
    else params.delete("tag");
    router.push(`/dashboard?${params.toString()}`);
  }

  return {
    active,
    toggle: (id: string) => go(toggleTagId(active, id)),
    clear: () => go(null),
    /** Take a tag out of the filter, if it's in it (it was deleted or merged away). */
    drop: (id: string) => {
      if (active.includes(id)) go(toggleTagId(active, id));
    },
  };
}
