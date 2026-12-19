import { describe, it, expect } from "vitest";

import { checkLocalRequest, localGuardConfigFromEnv, type LocalRequestInfo } from "@/lib/local-guard";

const cfg = {
  allowedHosts: ["127.0.0.1:51234", "localhost:51234"],
  allowedOrigins: ["http://127.0.0.1:51234", "http://localhost:51234"],
  secret: "s3cret-launch-value",
};

function req(overrides: Partial<LocalRequestInfo> = {}): LocalRequestInfo {
  return {
    host: "127.0.0.1:51234",
    origin: "http://127.0.0.1:51234",
    secFetchSite: "same-origin",
    method: "POST",
    launchCookie: "s3cret-launch-value",
    ...overrides,
  };
}

describe("checkLocalRequest", () => {
  it("accepts the app's own window (same-origin POST with the launch cookie)", () => {
    expect(checkLocalRequest(req(), cfg)).toEqual({ ok: true });
  });

  it("accepts localhost as an alias of the loopback host", () => {
    expect(
      checkLocalRequest(req({ host: "localhost:51234", origin: "http://localhost:51234" }), cfg),
    ).toEqual({ ok: true });
  });

  it("rejects a DNS-rebinding request (foreign Host) with 421", () => {
    const result = checkLocalRequest(req({ host: "evil.example:51234", method: "GET" }), cfg);
    expect(result).toMatchObject({ ok: false, status: 421 });
  });

  it("rejects a cross-site POST from another web page with 403", () => {
    const result = checkLocalRequest(
      req({ origin: "https://evil.example", secFetchSite: "cross-site", launchCookie: null }),
      cfg,
    );
    expect(result).toMatchObject({ ok: false, status: 403 });
  });

  it('rejects Origin "null" (sandboxed iframe / file: page)', () => {
    expect(checkLocalRequest(req({ origin: "null" }), cfg)).toMatchObject({ ok: false, status: 403 });
  });

  it("without Origin, requires same-origin or user-initiated Fetch Metadata", () => {
    expect(checkLocalRequest(req({ origin: null, secFetchSite: "same-origin" }), cfg)).toEqual({ ok: true });
    expect(checkLocalRequest(req({ origin: null, secFetchSite: "none" }), cfg)).toEqual({ ok: true });
    expect(checkLocalRequest(req({ origin: null, secFetchSite: "cross-site" }), cfg)).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(checkLocalRequest(req({ origin: null, secFetchSite: null }), cfg)).toMatchObject({
      ok: false,
      status: 403,
    });
  });

  it("does not demand Origin on safe methods, but still demands the launch cookie", () => {
    expect(checkLocalRequest(req({ method: "GET", origin: null, secFetchSite: null }), cfg)).toEqual({ ok: true });
    expect(
      checkLocalRequest(req({ method: "GET", origin: null, secFetchSite: null, launchCookie: null }), cfg),
    ).toMatchObject({ ok: false, status: 403 });
  });

  it("rejects a wrong or truncated launch cookie", () => {
    expect(checkLocalRequest(req({ launchCookie: "s3cret-launch-valuX" }), cfg)).toMatchObject({ ok: false });
    expect(checkLocalRequest(req({ launchCookie: "s3cret" }), cfg)).toMatchObject({ ok: false });
  });

  it("skips the cookie check when no secret is configured (dev)", () => {
    expect(checkLocalRequest(req({ launchCookie: null }), { ...cfg, secret: null })).toEqual({ ok: true });
  });
});

describe("localGuardConfigFromEnv", () => {
  it("is inactive outside the desktop build", () => {
    expect(localGuardConfigFromEnv({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toBeNull();
  });

  it("derives hosts/origins from PORT and reads the launch secret", () => {
    const config = localGuardConfigFromEnv({
      NODE_ENV: "production",
      LOCAL_NO_AUTH: "true",
      PORT: "51234",
      LOCAL_LAUNCH_SECRET: "abc",
    } as NodeJS.ProcessEnv);
    expect(config).toEqual({
      allowedHosts: ["127.0.0.1:51234", "localhost:51234"],
      allowedOrigins: ["http://127.0.0.1:51234", "http://localhost:51234"],
      secret: "abc",
    });
  });
});
