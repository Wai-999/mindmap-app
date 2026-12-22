"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";

type State = "idle" | "sending" | "sent" | "limited" | "failed";

const SAY: Record<State, string> = {
  idle: "",
  sending: "",
  sent: "A new link is on its way. If it isn't in your inbox, look in spam.",
  limited: "Too many attempts. Please try again later.",
  failed: "Couldn't send it. Please try again.",
};

/** "Send the link again" for an address waiting to be confirmed (3w-5c). */
export function ResendConfirmation({ email }: { email: string }) {
  const [state, setState] = useState<State>("idle");

  async function resend() {
    setState("sending");
    try {
      const res = await fetch("/api/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      setState(res.ok ? "sent" : res.status === 429 ? "limited" : "failed");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button type="button" variant="outline" className="w-full" onClick={resend} disabled={state === "sending"}>
        {state === "sending" && <Loader2 className="size-4 animate-spin" />}
        Send the link again
      </Button>
      <p role="status" aria-live="polite" className="text-muted-foreground text-sm empty:hidden">
        {SAY[state]}
      </p>
    </div>
  );
}
