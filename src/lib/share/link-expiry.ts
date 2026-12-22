// What a share link's row says about when it stops working (3w-3).

export const EXPIRY_CHOICES = [
  { value: "never", label: "Never expires", days: undefined },
  { value: "1", label: "Expires in 1 day", days: 1 },
  { value: "7", label: "Expires in 7 days", days: 7 },
  { value: "30", label: "Expires in 30 days", days: 30 },
] as const;
export type ExpiryChoice = (typeof EXPIRY_CHOICES)[number]["value"];

export function expiryDays(choice: ExpiryChoice): number | undefined {
  return EXPIRY_CHOICES.find((c) => c.value === choice)?.days;
}

export type LinkExpiry = { expired: true } | { expired: false; label: string | null };

/** Expired, or "Expires 28 Dec" (with the year when it isn't this year), or nothing for a link that never expires. */
export function linkExpiry(expiresAt: string | null, now: Date = new Date(), locale?: string): LinkExpiry {
  if (!expiresAt) return { expired: false, label: null };
  const at = new Date(expiresAt);
  if (Number.isNaN(at.getTime())) return { expired: false, label: null };
  if (at.getTime() <= now.getTime()) return { expired: true };
  const sameYear = at.getFullYear() === now.getFullYear();
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).format(at);
  return { expired: false, label: `Expires ${date}` };
}
