// Fails the desktop build if the standalone server archive holds anything private.
// The packed app ships .next/standalone.tar.gz, and a public GitHub Release hands it to
// anyone — so no environment file (secrets), database (accounts, maps) or key file
// may be in it. Run by `electron:prepare` right after the archive is made.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

const FORBIDDEN = [
  /^\.env(\..+)?$/, // .env, .env.local, .env.production…
  /\.(db|db-journal|sqlite|sqlite3)$/i,
  /\.(pem|key|p12|pfx)$/i,
];

/** The archive entries (as `tar -t` lists them) that must not be shipped. */
export function forbiddenEntries(entries) {
  return entries.filter((entry) => {
    const name = path.posix.basename(entry.replace(/\/+$/, ""));
    return FORBIDDEN.some((re) => re.test(name));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const archive = process.argv[2] ?? ".next/standalone.tar.gz";
  const entries = execFileSync("tar", ["-tzf", archive], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
    .split("\n")
    .filter(Boolean);
  const bad = forbiddenEntries(entries);
  if (bad.length > 0) {
    console.error(`standalone-check: ${archive} must not contain:\n  ${bad.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`standalone-check: ${entries.length} entries, nothing private`);
}
