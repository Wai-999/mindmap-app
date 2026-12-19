import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export default function globalSetup() {
  const root = path.resolve(__dirname, "../..");
  const tmp = path.join(__dirname, ".tmp");
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  execSync("npx prisma db push --skip-generate --schema=prisma/local/schema.prisma", {
    cwd: root,
    env: { ...process.env, DATABASE_URL: `file:${path.join(tmp, "local.db")}` },
    stdio: "inherit",
  });
}
