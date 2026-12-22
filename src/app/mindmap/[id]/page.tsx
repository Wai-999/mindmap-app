import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { getOwnedMindmap } from "@/lib/permissions";
import { decodeContent, MindmapContentTooNewError } from "@/lib/mindmap/content-codec";
import { Button } from "@/components/ui/button";
import { isLiveblocksConfigured } from "@/lib/liveblocks/config";
import { MindmapEditorShell } from "@/components/editor/mindmap-editor-shell";

interface MindmapPageProps {
  params: Promise<{ id: string }>;
}

export default async function MindmapPage({ params }: MindmapPageProps) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { id } = await params;
  const mindmap = await getOwnedMindmap(session.user.id, id);
  if (!mindmap) notFound();

  let content;
  try {
    content = decodeContent(mindmap.content);
  } catch (err) {
    // Saved by a newer version of the app: say so (production hides thrown
    // messages from the error page). Nothing is loaded, so nothing can be saved
    // over it. Any other unreadable content still goes to error.tsx.
    if (err instanceof MindmapContentTooNewError) return <MadeByNewerVersion title={mindmap.title} />;
    throw err;
  }

  return (
    <MindmapEditorShell
      mindmap={{
        id: mindmap.id,
        title: mindmap.title,
        content,
        updatedAt: mindmap.updatedAt.toISOString(),
      }}
      liveblocksEnabled={isLiveblocksConfigured()}
      // Shown to everyone in the map's room — share-link visitors too — so never the email (3w-4).
      userName={session.user.name?.trim() || "Owner"}
      localOnly={process.env.LOCAL_NO_AUTH === "true"}
    />
  );
}

function MadeByNewerVersion({ title }: { title: string }) {
  return (
    <div className="flex h-svh flex-col items-center justify-center gap-4 px-6 text-center">
      <div>
        <p className="font-medium">“{title}” was made by a newer version of Mindmap</p>
        <p className="text-muted-foreground text-sm">Update the app to open it. It hasn’t been changed.</p>
      </div>
      <Button asChild>
        <Link href="/dashboard">Back to dashboard</Link>
      </Button>
    </div>
  );
}
