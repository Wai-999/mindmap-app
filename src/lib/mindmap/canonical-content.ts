import { mindmapContentSchema } from "@/lib/validations/mindmap";

// A stable text form of mindmap content, used to tell "the server's copy is one we
// wrote ourselves" apart from a genuine edit made somewhere else (see autosave.ts's
// 409 handling).
//
// The client's in-memory nodes carry React Flow runtime fields (selected, measured,
// dragging…) that the server's zod schema strips before storing, and object key order
// can differ after a round trip — so both sides are normalized through the same schema
// and serialized with sorted keys before comparing. Only nodes + edges are compared:
// the client never sends a viewport.

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = sortKeys(v);
    }
    return out;
  }
  return value;
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

/** null when the content doesn't pass the schema (then it can't be "ours" either). */
export function canonicalContent(content: unknown): string | null {
  const parsed = mindmapContentSchema.safeParse(content);
  if (!parsed.success) return null;
  return stableStringify({ nodes: parsed.data.nodes, edges: parsed.data.edges });
}

export function sameContent(a: unknown, b: unknown): boolean {
  const left = canonicalContent(a);
  return left !== null && left === canonicalContent(b);
}
