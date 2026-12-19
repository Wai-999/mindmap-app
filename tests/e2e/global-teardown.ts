import { execSync } from "node:child_process";
import path from "node:path";

// global-setup.ts swaps in the SQLite Prisma client for the e2e server. Restore the
// default (Postgres, prisma/schema.prisma) client so normal dev/build commands work.
export default function globalTeardown() {
  execSync("npx prisma generate", { cwd: path.resolve(__dirname, "../.."), stdio: "inherit" });
}
