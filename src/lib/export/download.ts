export function downloadTextFile(filename: string, content: string, mimeType: string) {
  downloadBlob(filename, new Blob([content], { type: mimeType }));
}

// DOCX/PPTX exports produce a Blob directly (via docx's Packer.toBlob / pptxgenjs's
// write()) rather than a string, so they skip straight to this instead of
// downloadTextFile's Blob-from-string step.
export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

// Characters no filesystem (Windows being the strictest) accepts in a file name.
const RESERVED_FILENAME_CHARS = /[\\/:*?"<>|\u0000-\u001F\u007F]/g;
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

// Keeps letters, combining marks and digits from every script, so a Burmese-titled
// map exports as "ငွေကြေးမူဝါဒ.json", not "mindmap.json" (the old a–z-only slug
// erased every non-Latin title). Marks (\p{M}) matter: Burmese vowel signs and
// medials are combining marks, and dropping them would garble the word.
export function slugifyFilename(title: string): string {
  const slug = title
    .normalize("NFC")
    .replace(RESERVED_FILENAME_CHARS, " ")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "");
  if (!slug || WINDOWS_RESERVED_NAMES.test(slug)) return slug ? `${slug}-mindmap` : "mindmap";
  return slug;
}
