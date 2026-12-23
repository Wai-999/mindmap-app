import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Without an identity electron-builder skips signing, and a downloaded copy is then
// reported as "damaged" with no way to open it from System Settings.
describe("Mac packaging", () => {
  it("signs the whole app ad hoc, and the pack script verifies it", () => {
    expect(readFileSync("electron-builder.yml", "utf8")).toMatch(/^ {2}identity: "-"$/m);
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
    expect(scripts["electron:pack"]).toMatch(/electron-builder --mac && codesign --verify --deep --strict/);
  });

  it("has an installer script that parses, checks the checksum and leaves the library alone", () => {
    execFileSync("bash", ["-n", "scripts/install-mac.sh"]);
    const code = readFileSync("scripts/install-mac.sh", "utf8").replace(/^\s*#.*$/gm, "");
    expect(code).toContain("shasum -a 256");
    expect(code).not.toMatch(/Application Support|sudo|xattr|spctl/);
    expect(code.trimEnd().endsWith('main "$@"')).toBe(true);
  });
});
