import { z } from "zod";

export const createFolderSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

export const renameFolderSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

// A tag's name in one Unicode form (NFC), so a Burmese name typed on two different
// keyboards is one tag, not two that look the same.
const tagName = z
  .string()
  .transform((name) => name.normalize("NFC").trim())
  .pipe(z.string().min(1).max(50));

export const createTagSchema = z.object({
  name: tagName,
});

// PATCH /api/tags/[id]: rename it, or merge it into another tag (its maps get that
// tag, then it's deleted).
export const updateTagSchema = z.union([
  z.object({ name: tagName }).strict(),
  z.object({ mergeInto: z.string().min(1).max(100) }).strict(),
]);

export const moveMindmapSchema = z.object({
  folderId: z.string().nullable(),
});

// Full replace, not incremental add/remove — the client always sends the complete
// desired tag-name list, capped to keep a single request bounded.
export const setMindmapTagsSchema = z.object({
  tagNames: z.array(tagName).max(20),
});
