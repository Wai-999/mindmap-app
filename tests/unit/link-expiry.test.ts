import { describe, it, expect } from "vitest";

import { EXPIRY_CHOICES, expiryDays, linkExpiry } from "@/lib/share/link-expiry";

// 3w-3: what a share link's row says about when it stops working.
describe("linkExpiry", () => {
  const now = new Date("2026-12-21T12:00:00Z");

  it("a link that never expires says nothing", () => {
    expect(linkExpiry(null, now)).toEqual({ expired: false, label: null });
  });

  it("past its time (or at it): expired", () => {
    expect(linkExpiry("2026-12-21T11:59:59Z", now)).toEqual({ expired: true });
    expect(linkExpiry("2026-12-21T12:00:00Z", now)).toEqual({ expired: true });
  });

  it("still working: the day it stops, with the year only when it's not this year", () => {
    expect(linkExpiry("2026-12-28T12:00:00Z", now, "en-GB")).toEqual({ expired: false, label: "Expires 28 Dec" });
    expect(linkExpiry("2027-01-20T12:00:00Z", now, "en-GB")).toEqual({ expired: false, label: "Expires 20 Jan 2027" });
  });

  it("an unreadable date is treated as no date", () => {
    expect(linkExpiry("not a date", now)).toEqual({ expired: false, label: null });
  });
});

describe("expiry choices", () => {
  it("never, 1, 7 or 30 days — what the server accepts (1–365)", () => {
    expect(EXPIRY_CHOICES.map((c) => c.value)).toEqual(["never", "1", "7", "30"]);
    expect(expiryDays("never")).toBeUndefined();
    expect([expiryDays("1"), expiryDays("7"), expiryDays("30")]).toEqual([1, 7, 30]);
  });
});
