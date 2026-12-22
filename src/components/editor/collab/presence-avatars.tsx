"use client";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useLiveblocksStore } from "@/store/liveblocks-store";
import { colorOf, initialOf, isWideInitial } from "@/lib/liveblocks/collaborator";

const MAX_VISIBLE = 4;

// Renders nothing when solo (others.length === 0) or when Liveblocks isn't mounted at
// all for this session — this component only ever appears inside LiveblocksRoomProvider.
export function PresenceAvatars() {
  const others = useLiveblocksStore((s) => s.liveblocks.others);
  if (others.length === 0) return null;

  const visible = others.slice(0, MAX_VISIBLE);
  const overflow = others.length - visible.length;
  // Overlapping circles hide each one's right edge — nothing of a centred "G", but the end
  // of a Burmese syllable (3w-4): with one of those, side by side.
  const sideBySide = visible.some((other) => isWideInitial(initialOf(other.presence.name || "Guest")));

  return (
    <div className={sideBySide ? "flex gap-0.5" : "flex -space-x-2"} data-testid="presence-avatars">
      {visible.map((other) => {
        const name = other.presence.name || "Guest";
        const initial = initialOf(name);
        return (
          <Avatar
            key={other.connectionId}
            className="ring-background size-7 ring-2"
            title={name}
          >
            <AvatarFallback
              className={`${isWideInitial(initial) ? "text-[9px]" : "text-[11px]"} text-white`}
              style={{ backgroundColor: colorOf(other) }}
            >
              {initial}
            </AvatarFallback>
          </Avatar>
        );
      })}
      {overflow > 0 && (
        <Avatar className="ring-background size-7 ring-2">
          <AvatarFallback className="text-[11px]">+{overflow}</AvatarFallback>
        </Avatar>
      )}
    </div>
  );
}
