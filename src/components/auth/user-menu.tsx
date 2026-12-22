"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { Download, LogOut, Upload } from "lucide-react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { initialOf, isWideInitial } from "@/lib/liveblocks/collaborator";

interface UserMenuProps {
  user: {
    name?: string | null;
    email?: string | null;
  };
  // True only for the local Electron build (see LOCAL_NO_AUTH in src/lib/auth.ts)
  // — there's no real session there to sign out of, so signOut() would just
  // bounce straight back to this same auto-logged-in dashboard.
  hideSignOut?: boolean;
}

interface ImportResult {
  imported: { id: string; title: string }[];
  failed: { title: string; reason: string }[];
}

function exportAll() {
  // Same-origin download: the server streams the zip with Content-Disposition.
  const a = document.createElement("a");
  a.href = "/api/export/all";
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function UserMenu({ user, hideSignOut }: UserMenuProps) {
  const initial = initialOf(user.name ?? user.email ?? "?");
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);

  async function importArchive(file: File) {
    const id = toast.loading(`Importing ${file.name}…`);
    const body = new FormData();
    body.append("file", file);
    try {
      const res = await fetch("/api/import/all", { method: "POST", body });
      const data = (await res.json().catch(() => ({}))) as Partial<ImportResult> & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Import failed");
      const imported = data.imported?.length ?? 0;
      const failed = data.failed ?? [];
      const message = `Imported ${imported} ${imported === 1 ? "map" : "maps"} as new`;
      if (failed.length > 0) {
        toast.warning(`${message}; ${failed.length} couldn't be imported`, {
          id,
          description: failed.map((f) => `${f.title}: ${f.reason}`).join("\n"),
        });
      } else {
        toast.success(message, { id });
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Import failed", { id });
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-9 rounded-full">
          <Avatar className="size-8">
            <AvatarFallback className={isWideInitial(initial) ? "text-[10px]" : undefined}>{initial}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex flex-col">
          <span className="font-medium">{user.name ?? "Your account"}</span>
          <span className="text-muted-foreground truncate text-xs font-normal">
            {user.email}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={exportAll}>
          <Download />
          Export all maps (.zip)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => fileInput.current?.click()}>
          <Upload />
          Import maps from .zip…
        </DropdownMenuItem>
        {!hideSignOut && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => signOut({ callbackUrl: "/" })}>
              <LogOut />
              Sign out
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
      <input
        ref={fileInput}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void importArchive(file);
        }}
      />
    </DropdownMenu>
  );
}
