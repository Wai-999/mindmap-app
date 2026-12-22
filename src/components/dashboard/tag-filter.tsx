"use client";

import { Tags } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTagFilter } from "@/components/dashboard/use-tag-filter";
import type { TagSummary } from "@/types/mindmap";

/** Filter by one or more tags (maps with all of them), and the way to Manage tags. */
export function TagFilter({ tags, onManageTags }: { tags: TagSummary[]; onManageTags: () => void }) {
  const { active, toggle, clear } = useTagFilter();
  if (tags.length === 0) return null;

  const chosen = tags.filter((t) => active.includes(t.id));
  const label = chosen.length === 0 ? "All tags" : chosen.length === 1 ? chosen[0].name : `${chosen.length} tags`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="max-w-48" aria-label={`Tags: ${label}`}>
          <Tags className="size-4" />
          <span className="truncate">{label}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-56 overflow-y-auto">
        {tags.map((tag) => (
          <DropdownMenuCheckboxItem
            key={tag.id}
            checked={active.includes(tag.id)}
            // Stays open, so more than one tag can be picked.
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={() => toggle(tag.id)}
          >
            <span className="truncate">{tag.name}</span>
            {tag.count !== undefined && (
              <span className="text-muted-foreground ml-auto pl-2 text-xs tabular-nums">{tag.count}</span>
            )}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        {active.length > 0 && <DropdownMenuItem onSelect={clear}>Show all maps</DropdownMenuItem>}
        <DropdownMenuItem onSelect={onManageTags}>Manage tags…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
