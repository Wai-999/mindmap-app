"use client";

import { useState } from "react";
import { Play } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PresentationOverlay } from "@/components/editor/presentation/presentation-overlay";
import { SectionBoundary } from "@/components/error/section-boundary";

interface PresentButtonProps {
  endpoint: string;
}

// Shared by EditorHeader (owner) and SharedViewBanner (share-link visitor, any
// permission) — presentation is a viewing feature, so it's available even read-only.
export function PresentButton({ endpoint }: PresentButtonProps) {
  const [isPresenting, setIsPresenting] = useState(false);

  return (
    <>
      <Button
        variant="ghost"
        size="icon-lg"
        onClick={() => setIsPresenting(true)}
        aria-label="Present"
        title="Present"
      >
        <Play className="size-4" />
      </Button>
      {isPresenting && (
        <SectionBoundary
          name="The presentation"
          fallbackClassName="fixed inset-0 z-50"
          onDismiss={() => setIsPresenting(false)}
        >
          <PresentationOverlay endpoint={endpoint} onClose={() => setIsPresenting(false)} />
        </SectionBoundary>
      )}
    </>
  );
}
