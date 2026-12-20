import { storedContentSchema } from "@/lib/validations/mindmap";
import type { MindmapContent } from "@/types/mindmap";

// Bumped whenever the stored envelope needs an explicit upcast step in
// decodeContent below (e.g. a breaking change to the node/edge shape) — plain
// additive/optional fields don't need a bump, since the existing zod schema
// already reads those as absent.
export const CONTENT_FORMAT_VERSION = 1;

// Thrown by decodeContent for anything it can't confidently read as real
// content. Callers MUST surface this as an actual error (a page error boundary,
// or a 500 API response) rather than substituting an empty mindmap — silently
// doing that would let the very next autosave overwrite the real, still-intact
// stored row with that empty content the moment the user made any edit at all.
export class MindmapContentDecodeError extends Error {
  constructor(cause?: unknown) {
    super("Mindmap content could not be decoded");
    this.name = "MindmapContentDecodeError";
    this.cause = cause;
  }
}

// A map saved by a NEWER version of the app, in an envelope format this version
// can't read. Still a MindmapContentDecodeError (so every caller keeps failing
// closed — no empty map, no overwrite), with a message that says what to do.
export class MindmapContentTooNewError extends MindmapContentDecodeError {
  constructor(public readonly version: number) {
    super();
    this.name = "MindmapContentTooNewError";
    this.message = "This mindmap was made by a newer version of Mindmap. Update the app to open it.";
  }
}

export function encodeContent(content: MindmapContent): string {
  return JSON.stringify({ version: CONTENT_FORMAT_VERSION, content });
}

// Every mindmap saved before this versioned envelope existed has its raw
// {nodes, edges, viewport} shape stored directly at the top level (no `version`
// key) — falling back to reading it that way keeps those rows loading exactly
// as they always did, with no migration step required.
export function decodeContent(raw: string): MindmapContent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw new MindmapContentDecodeError(cause);
  }

  const envelope = parsed as { version?: unknown; content?: unknown } | null;
  const isEnvelope = !!envelope && typeof envelope === "object" && "version" in envelope;
  if (isEnvelope && typeof envelope.version === "number" && envelope.version > CONTENT_FORMAT_VERSION) {
    throw new MindmapContentTooNewError(envelope.version);
  }
  const candidate = isEnvelope ? envelope.content : parsed;

  // Forward-compatible read: fields and shapes from newer versions are kept, so a
  // save from this version doesn't strip them (see storedContentSchema).
  const result = storedContentSchema.safeParse(candidate);
  if (!result.success) throw new MindmapContentDecodeError(result.error);
  return result.data;
}

/** What an API route tells the client when stored content can't be read. */
export function decodeErrorMessage(err: MindmapContentDecodeError): string {
  return err instanceof MindmapContentTooNewError ? err.message : "This mindmap's saved content could not be read";
}
