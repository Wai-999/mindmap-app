// Update check (3-2, C48). Once a day the installed app asks GitHub for Mindmap's
// newest release; when it's newer than this one (and not a version the person chose
// to skip), the page shows "Mindmap x.y.z is available" with Download. Nothing is
// installed silently — on macOS that needs a paid signing certificate — so Download
// opens the installer for this computer in the browser. The request is a plain GET of
// a public page: nothing about the person or their maps is sent.
//
// Plain CommonJS with no Electron imports, so the rules can be tested on their own
// (tests/unit/update-check.test.ts); electron/main.js does the scheduling and the UI.

const REPO_PATH = "/Wai-999/mindmap-app/releases/";
const RELEASES_API = "https://api.github.com/repos/Wai-999/mindmap-app/releases/latest";
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;

/** "v1.2.3" or "1.2.3" → [1, 2, 3]. Null for anything else, prereleases included. */
function parseVersion(text) {
  const match = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(text ?? "").trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** −1, 0 or 1, as `a` is older than, the same as or newer than `b` (both parsed). */
function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

/** Only this project's own release pages and downloads, over https. */
function isReleaseUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.origin === "https://github.com" && !parsed.username && parsed.pathname.startsWith(REPO_PATH);
  } catch {
    return false;
  }
}

/** The download for this computer — the Mac disk image, the Windows installer (else its zip) — or the release page. */
function downloadUrl(release, platform, arch) {
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const find = (test) =>
    assets.find((a) => a && typeof a.name === "string" && test(a.name) && isReleaseUrl(a.browser_download_url));
  let asset;
  if (platform === "darwin") asset = find((name) => name.endsWith(`-${arch}.dmg`));
  if (platform === "win32") asset = find((name) => /setup.*\.exe$/i.test(name)) ?? find((name) => name.endsWith("-win.zip"));
  return asset ? asset.browser_download_url : release.html_url;
}

/**
 * What to offer, from GitHub's answer: `{ version, url }` when the release is newer
 * than this build and isn't the skipped version, else null. Never a draft or a
 * prerelease, and never a link outside this project's releases.
 */
function pickUpdate(release, { currentVersion, skippedVersion = null, platform, arch }) {
  if (!release || typeof release !== "object" || release.draft || release.prerelease) return null;
  const latest = parseVersion(release.tag_name);
  const current = parseVersion(currentVersion);
  if (!latest || !current || compareVersions(latest, current) <= 0) return null;
  const version = latest.join(".");
  if (skippedVersion === version) return null;
  const url = downloadUrl(release, platform, arch);
  return isReleaseUrl(url) ? { version, url } : null;
}

/** Due when automatic checks are on and the last one was a day ago — or never, or the clock went back. */
function isCheckDue(settings, now) {
  if (settings?.automatic === false) return false;
  const last = Number(settings?.lastCheckedAt);
  return !Number.isFinite(last) || last > now || now - last >= CHECK_EVERY_MS;
}

/** GitHub's newest release, or null when there's none yet (404). Throws when it can't be asked. */
async function fetchLatestRelease(fetchImpl) {
  const response = await fetchImpl(RELEASES_API, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "Mindmap-desktop" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return response.json();
}

module.exports = {
  RELEASES_API,
  CHECK_EVERY_MS,
  parseVersion,
  compareVersions,
  isReleaseUrl,
  pickUpdate,
  isCheckDue,
  fetchLatestRelease,
};
