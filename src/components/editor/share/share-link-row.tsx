"use client";

import { useState } from "react";
import { Check, Copy, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { linkExpiry } from "@/lib/share/link-expiry";
import type { ShareLinkSummary, SharePermission } from "@/types/share";

interface ShareLinkRowProps {
  link: ShareLinkSummary;
  onPermissionChange: (permission: SharePermission) => void;
  onRevoke: () => void;
}

export function ShareLinkRow({ link, onPermissionChange, onRevoke }: ShareLinkRowProps) {
  const [copied, setCopied] = useState(false);
  // The whole address, to read, select or copy (rows render only in the open dialog).
  const url = `${window.location.origin}/shared/${link.token}`;
  const expiry = linkExpiry(link.expiresAt);

  async function handleCopy() {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="flex flex-col gap-2 rounded-md border p-2" data-testid="share-link-row">
      <div className="flex items-center gap-2">
        <Select value={link.permission} onValueChange={(v) => onPermissionChange(v as SharePermission)}>
          <SelectTrigger size="sm" className="w-28 shrink-0" aria-label="What this link allows">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="VIEW">Can view</SelectItem>
            <SelectItem value="EDIT">Can edit</SelectItem>
          </SelectContent>
        </Select>
        {expiry.expired ? (
          <Badge variant="destructive" className="shrink-0">
            Expired
          </Badge>
        ) : (
          expiry.label && <span className="text-muted-foreground truncate text-xs">{expiry.label}</span>
        )}
        <div className="flex-1" />
        <Button
          variant="ghost"
          size="icon"
          className="size-8 shrink-0"
          onClick={handleCopy}
          aria-label="Copy link"
          title="Copy link"
        >
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="hover:text-destructive size-8 shrink-0"
          onClick={onRevoke}
          aria-label="Turn off link"
          title="Turn off link"
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
      <Input
        readOnly
        value={url}
        aria-label="Link address"
        data-testid="share-link-url"
        onFocus={(e) => e.currentTarget.select()}
        className={`h-8 font-mono text-xs ${expiry.expired ? "text-muted-foreground line-through" : ""}`}
      />
    </div>
  );
}
