import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  output: "standalone",
  // The e2e suite runs its dev server on the desktop app's SQLite Prisma client
  // (see tests/e2e/global-setup.ts). A separate build dir keeps that server from
  // reusing a dev cache compiled against the default Postgres client, and keeps the
  // e2e build from polluting the normal .next cache.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  turbopack: {
    root: path.join(__dirname),
  },
  // The e2e suite drives the dev server via 127.0.0.1 rather than localhost, which
  // Next's dev-only cross-origin check otherwise flags on every asset request.
  allowedDevOrigins: ["127.0.0.1"],
  // Defense in depth: `output: "standalone"`'s file tracing has swept the
  // project's own release/ directory (built .dmg/.zip artifacts from previous
  // packaging runs, several GB) straight into .next/standalone, ballooning a
  // ~80MB bundle into multiple GB. This alone wasn't reliably enough under a
  // Turbopack build to stop it recurring, though — the actual guarantee is
  // `electron:prepare` (package.json) removing release/ before every build.
  // The packed desktop app ships this bundle (and a public release hands it to
  // anyone), so nothing private may ride along: tracing also swept up the local dev
  // database (prisma/dev.db — test accounts and maps). The desktop server never
  // reads a database from its own bundle (electron/main.js copies template.db from
  // the app's resources). As with release/ above, a Turbopack build doesn't honour
  // these excludes, and `.env` isn't traced at all (`next build` copies it in by
  // itself) — so electron:prepare deletes both, and scripts/standalone-check.mjs
  // fails the build if anything of the kind turns up in the archive again.
  outputFileTracingExcludes: {
    "*": ["release/**", "test-results/**", ".git/**", "prisma/**/*.db", "prisma/**/*.db-journal"],
  },
  // No other site may frame the app (clickjacking), and full URLs — share-link
  // tokens included — never leak to other sites through the Referer header.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
