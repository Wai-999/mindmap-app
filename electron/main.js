// Electron main process. Plain CommonJS on purpose — this is glue code (spawn the
// existing Next.js standalone server, load it in a window), not app logic, so it
// doesn't need the TypeScript/React toolchain the rest of the app uses.
//
// Fully local/offline by design: this spawns its own Next.js server and its own
// SQLite database file on the user's own machine (see ensureFirstRunSetup below) —
// no account or data is shared with any other install or the hosted web deployment.
const { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net: electronNet, screen, session, shell, utilityProcess } = require("electron");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const net = require("node:net");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {
  resolvePort,
  backupStamp,
  backupsToDelete,
  clampBounds,
  classifyNavigation,
  allowAgain,
  textMenuTemplate,
  appMenuTemplate,
  isAppSender,
} = require("./desktop-utils");
const { migrateDatabase, MigrationError } = require("./migrate");
const { fetchLatestRelease, isCheckDue, isReleaseUrl, pickUpdate } = require("./update-check");

const CONFIG_ENV_TEMPLATE = `# Optional settings for Mindmap. Uncomment and fill in any of these, then quit and
# reopen the app, to enable the matching feature. Leave everything commented to run
# fully solo/offline, exactly as it does by default.

# Real-time collaboration (Liveblocks) — get a secret key from
# https://liveblocks.io/dashboard/apikeys
# LIVEBLOCKS_SECRET_KEY=

# Send real "forgot password" emails via SMTP. Without this, the reset link has
# nowhere to go — a packaged app has no visible console to log a dev-mode fallback
# link to, unlike running the project with \`npm run dev\`.
# SMTP_HOST=
# SMTP_PORT=587
# SMTP_USER=
# SMTP_PASSWORD=
# EMAIL_FROM=Mindmap <noreply@example.com>
`;

// Electron otherwise derives app.getPath("userData") from package.json's "name"
// field ("mindmap-app"), not the "Mindmap" product name — set explicitly so the
// on-disk folder (~/Library/Application Support/Mindmap on macOS, %APPDATA%\Mindmap
// on Windows) matches what's documented.
app.setName("Mindmap");
// Testing only: run against a throwaway data folder instead of the real one (also
// gives the test run its own single-instance lock, so it can't touch a running copy).
if (process.env.MINDMAP_USER_DATA_DIR) {
  app.setPath("userData", path.resolve(process.env.MINDMAP_USER_DATA_DIR));
}

let serverProcess = null;
// Set once quitting starts, so a server that exits during quit isn't "restarted" and
// the window's own close handler doesn't ask for a second save.
let isQuitting = false;
let serverRestarts = [];
// The running server's launch secret, for the app's own calls to it (backups).
let currentLaunchSecret = null;
let backupTimer = null;
let rendererReloads = [];
let mainWindow = null;
// Origin of the page the window is allowed to show (set once the server is up).
let appOrigin = null;

function getResourcesRoot() {
  // Packaged: electron-builder's extraResources land in Contents/Resources (macOS)
  // or resources/ next to the .exe (Windows). Running from source (`electron .`,
  // before packaging): the same layout exists relative to the project root once
  // `npm run build` + the template-db script have run, which lets the full
  // first-run flow be tested without building an installer every time.
  return app.isPackaged ? process.resourcesPath : path.join(__dirname, "..");
}

function getStandaloneTarPath() {
  return app.isPackaged
    ? path.join(getResourcesRoot(), "standalone.tar.gz")
    : path.join(getResourcesRoot(), ".next", "standalone.tar.gz");
}

// The library's schema history, so an older mindmap.db can be brought up to date
// (see migrate.js). Bundled as a resource next to template.db.
function getMigrationsDir() {
  return app.isPackaged
    ? path.join(getResourcesRoot(), "migrations")
    : path.join(getResourcesRoot(), "prisma", "local", "migrations");
}

function getTemplateDbPath() {
  return app.isPackaged
    ? path.join(getResourcesRoot(), "template.db")
    : path.join(getResourcesRoot(), "prisma", "local", "template.db");
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });
}

function readConfig(userDataDir) {
  const configPath = path.join(userDataDir, "config.json");
  try {
    return fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, "utf8")) : {};
  } catch {
    return {};
  }
}

function writeConfig(userDataDir, config) {
  fs.writeFileSync(path.join(userDataDir, "config.json"), JSON.stringify(config, null, 2));
}

// Copies the database (and any WAL/SHM side files from an unclean shutdown, so the
// copy is consistent) aside before the server opens it. Runs before the server is
// forked, and the single-instance lock means no other process has the file open.
// Keeps the newest five. Never blocks startup: a failed backup is only logged.
let backedUpThisLaunch = false;
function backupDatabase(userDataDir, dbPath) {
  if (backedUpThisLaunch) return;
  backedUpThisLaunch = true;
  try {
    if (!fs.existsSync(dbPath)) return;
    const backupsDir = path.join(userDataDir, "backups");
    const target = path.join(backupsDir, `launch-${backupStamp(new Date())}`);
    fs.mkdirSync(target, { recursive: true });
    for (const suffix of ["", "-wal", "-shm"]) {
      if (fs.existsSync(dbPath + suffix)) {
        fs.copyFileSync(dbPath + suffix, path.join(target, path.basename(dbPath) + suffix));
      }
    }
    for (const old of backupsToDelete(fs.readdirSync(backupsDir), 5)) {
      fs.rmSync(path.join(backupsDir, old), { recursive: true, force: true });
    }
  } catch (err) {
    console.error("Launch backup failed:", err);
  }
}

// Hand-rolled on purpose — a handful of `key=value` lines doesn't need the `dotenv`
// package, and this only ever reads a file this same app wrote the template for.
function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const result = {};
  for (const line of fs.readFileSync(filePath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

// Copies the bundled pre-migrated template database into place on first launch,
// generates+persists a NEXTAUTH_SECRET so sessions survive app restarts, and
// extracts the bundled server code. Returns the paths/values startServer() needs to
// spawn the Next.js server correctly.
async function ensureFirstRunSetup(userDataDir, { backup = true, onPreparing } = {}) {
  fs.mkdirSync(userDataDir, { recursive: true });

  const dbPath = path.join(userDataDir, "mindmap.db");
  if (!fs.existsSync(dbPath)) {
    fs.copyFileSync(getTemplateDbPath(), dbPath);
  }

  // Not on a server restart after a crash: that would rotate good launch backups out.
  if (backup) backupDatabase(userDataDir, dbPath);

  // Bring an older library up to this build's schema BEFORE the server opens it.
  // Throws MigrationError (handled in createWindow) without starting the server.
  const migrationsDir = getMigrationsDir();
  if (fs.existsSync(migrationsDir)) {
    const result = migrateDatabase({
      dbPath,
      migrationsDir,
      backupsDir: path.join(userDataDir, "backups"),
      appVersion: app.getVersion(),
    });
    if (result.applied.length > 0) {
      console.log(`Library updated (${result.applied.join(", ")}); backup at ${result.backupPath}`);
    }
  } else {
    // A packaging mistake shouldn't lock someone out of their maps: skip the check.
    console.error(`Bundled migrations not found at ${migrationsDir}; skipping the library update check.`);
  }

  const config = readConfig(userDataDir);
  if (!config.nextAuthSecret) {
    config.nextAuthSecret = crypto.randomBytes(32).toString("base64");
  }

  const envPath = path.join(userDataDir, "config.env");
  if (!fs.existsSync(envPath)) {
    fs.writeFileSync(envPath, CONFIG_ENV_TEMPLATE);
  }

  // The server code is re-extracted whenever the bundled tar changes, so replacing
  // the app with a newer build actually takes effect — the db/config/env above
  // persist across that untouched. This is keyed off the tar's own size+mtime, NOT
  // app.getVersion(): the version stays fixed across rebuilds during active
  // development, so version-gating silently ran stale code from the first install
  // forever. A fresh build always writes a new tar (new content → new size, always
  // a new mtime), so the fingerprint reliably changes exactly when the code does. A
  // cheap stat, so it costs nothing on an unchanged relaunch (no hashing the whole
  // archive). `tar` itself (not a bundled library) does the extraction — every
  // supported OS ships one: macOS/Linux always have, and Windows has shipped a real
  // bsdtar-based tar.exe in System32 since the 2018 "1803" update (Windows 10 and
  // 11 both), so this needs no extra dependency bundled into the app.
  const appDir = path.join(userDataDir, "app");
  const tarStat = fs.statSync(getStandaloneTarPath());
  const tarFingerprint = `${tarStat.size}:${tarStat.mtimeMs}`;
  if (config.extractedTar !== tarFingerprint || !fs.existsSync(path.join(appDir, "server.js"))) {
    onPreparing?.();
    fs.rmSync(appDir, { recursive: true, force: true });
    fs.mkdirSync(appDir, { recursive: true });
    // Async, so the window stays responsive (and says "Preparing…") on first launch
    // and after an update, instead of the whole app freezing while it unpacks.
    await promisify(execFile)("tar", ["-xzf", getStandaloneTarPath(), "-C", appDir]);
    config.extractedTar = tarFingerprint;
    delete config.extractedVersion; // retire the old version-based key
  }

  writeConfig(userDataDir, config);

  return { config, dbPath, nextAuthSecret: config.nextAuthSecret, envPath, serverPath: path.join(appDir, "server.js") };
}

async function startServer(userDataDir, { forceNewPort = false, restartOnPort = null, onPreparing } = {}) {
  const { config, dbPath, nextAuthSecret, envPath, serverPath } = await ensureFirstRunSetup(userDataDir, {
    backup: restartOnPort == null,
    onPreparing,
  });
  let port;
  if (restartOnPort != null) {
    // A restart must come back on the SAME address: the open page (and its queue of
    // unsaved edits in localStorage, which is per-origin) belongs to that origin.
    if (!(await waitForPortFree(restartOnPort))) throw new Error(`Port ${restartOnPort} is still in use`);
    port = restartOnPort;
  } else {
    const resolved = await resolvePort(forceNewPort ? undefined : config.port, {
      isPortFree,
      getFreePort,
      randomInt: (n) => crypto.randomInt(n),
    });
    port = resolved.port;
    if (resolved.changed) writeConfig(userDataDir, { ...readConfig(userDataDir), port });
  }
  const userEnv = parseEnvFile(envPath);
  const origin = `http://127.0.0.1:${port}`;
  // Per-launch secret, handed to the server via env and to this app's own window as
  // an httpOnly cookie (see createWindow). Requests without it are refused by the
  // local-server guard (src/lib/local-guard.ts) — e.g. from the user's web browser.
  const launchSecret = crypto.randomBytes(32).toString("base64url");

  // utilityProcess.fork (not child_process.spawn of the Electron binary) is
  // Electron's supported, cross-platform way to run a Node script inside a
  // packaged app: it uses the bundled Node runtime (the target machine isn't
  // guaranteed to have Node at all) and doesn't surface as a confusing second
  // "exec"/"node" process in the Dock/Task Manager the way re-exec'ing the app
  // binary would.
  const child = utilityProcess.fork(serverPath, [], {
    serviceName: "mindmap-server",
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      ...userEnv,
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      DATABASE_URL: `file:${dbPath}`,
      NEXTAUTH_SECRET: nextAuthSecret,
      NEXTAUTH_URL: origin,
      // Auth.js v5 only auto-trusts the request Host header when AUTH_URL/
      // AUTH_TRUST_HOST is set or NODE_ENV isn't "production" (see
      // @auth/core/lib/utils/env.js). Binding 127.0.0.1 alone does NOT make the Host
      // header trustworthy — a page in the user's own browser can reach this port,
      // and DNS rebinding can send any Host. The local-server guard
      // (src/lib/local-guard.ts, run by middleware for every request) rejects any
      // Host other than this exact loopback origin, which is what makes trusting it safe.
      AUTH_TRUST_HOST: "true",
      LOCAL_ORIGIN: origin,
      LOCAL_LAUNCH_SECRET: launchSecret,
      // One person, own machine — see LOCAL_NO_AUTH in src/lib/auth.ts. Auto-logs
      // into a single local account instead of showing a sign-in screen there's
      // nothing to actually protect from.
      LOCAL_NO_AUTH: "true",
      ATTACHMENT_STORAGE_PATH: path.join(userDataDir, "attachments"),
      LOCAL_BACKUP_DIR: path.join(userDataDir, "backups"),
      NODE_ENV: "production",
    },
  });

  // Server output goes to a log file (truncated each launch, not appended — this is
  // a long-lived personal app, an ever-growing log would be a slow disk-space leak)
  // rather than being discarded, so a startup problem is diagnosable after the fact.
  // `end: false` on both pipes: whichever stream closes first must not end the
  // shared file stream out from under the other.
  // Appended on a restart, so the crash that caused it is still in the log.
  const serverLog = fs.createWriteStream(path.join(userDataDir, "server.log"), {
    flags: restartOnPort != null ? "a" : "w",
  });
  child.stdout.pipe(serverLog, { end: false });
  child.stderr.pipe(serverLog, { end: false });

  serverProcess = child;
  return { port, origin, launchSecret, child };
}

async function waitForPortFree(port, { attempts = 20, intervalMs = 150 } = {}) {
  for (let i = 0; i < attempts; i++) {
    if (await isPortFree(port)) return true;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

// Resolves once the server accepts connections; rejects early if the child exits
// first (e.g. the port was taken between our probe and its listen — EADDRINUSE).
function waitForServerOrExit(port, child) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const onExit = (code) => {
      if (settled) return;
      settled = true;
      reject(Object.assign(new Error(`Local server exited early (code ${code})`), { serverExited: true }));
    };
    child.once("exit", onExit);
    waitForServer(port).then(
      () => {
        if (settled) return;
        settled = true;
        child.removeListener("exit", onExit);
        resolve();
      },
      (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      },
    );
  });
}

// Up to 30 s: a first launch on a slow disk can take a while. A crash still fails
// fast through waitForServerOrExit.
function waitForServer(port, { attempts = 120, intervalMs = 250 } = {}) {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const tryOnce = () => {
      tries += 1;
      const req = net.connect({ host: "127.0.0.1", port }, () => {
        req.end();
        resolve();
      });
      req.on("error", () => {
        req.destroy();
        if (tries >= attempts) reject(new Error("Server did not start in time"));
        else setTimeout(tryOnce, intervalMs);
      });
    };
    tryOnce();
  });
}

// Asks the page to save everything now (see src/store/autosave.ts flushNow, reached
// through preload.js) and resolves when it says it's done, or after timeoutMs, so
// quitting can never hang on a stuck page.
function requestFlush(webContents, timeoutMs = 3000) {
  return new Promise((resolve) => {
    if (!webContents || webContents.isDestroyed()) return resolve();
    const id = crypto.randomUUID();
    const finish = () => {
      clearTimeout(timer);
      ipcMain.removeListener("desktop:flushed", onReply);
      resolve();
    };
    const onReply = (_event, replyId) => {
      if (replyId === id) finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    ipcMain.on("desktop:flushed", onReply);
    webContents.send("desktop:flush", id);
  });
}

function sendServerStatus(status) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("desktop:server-status", status);
}

function setLoadingText(win, text) {
  if (!win || win.isDestroyed()) return;
  win.webContents
    .executeJavaScript(`document.body && (document.body.textContent = ${JSON.stringify(text)})`)
    .catch(() => {});
}

async function setLaunchCookie(server) {
  currentLaunchSecret = server.launchSecret;
  await session.defaultSession.cookies.set({
    url: server.origin,
    name: "mm_launch",
    value: server.launchSecret,
    httpOnly: true,
    sameSite: "strict",
  });
}

// A running backup through the server (src/app/api/local/backup/route.ts): SQLite's
// own VACUUM INTO, safe while the library is open. Same guard as the window's
// requests: loopback Host, same Origin, and this launch's secret cookie. Resolves to
// the route's answer ({ file, … }), or null if there was no backup.
async function requestBackup(timeoutMs = 15_000) {
  if (!appOrigin || !currentLaunchSecret || !serverProcess) return null;
  try {
    const res = await fetch(`${appOrigin}/api/local/backup`, {
      method: "POST",
      headers: { Origin: appOrigin, Cookie: `mm_launch=${currentLaunchSecret}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      console.error(`Backup failed: HTTP ${res.status}`);
      return null;
    }
    return await res.json().catch(() => ({}));
  } catch (err) {
    console.error("Backup failed:", err);
    return null;
  }
}

const BACKUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
function scheduleBackups() {
  if (backupTimer) return;
  backupTimer = setInterval(() => void requestBackup(), BACKUP_INTERVAL_MS);
  backupTimer.unref?.();
}

// If the local server stops on its own (a crash, or something killed it), bring it
// back on the same address with a fresh launch secret. The open page keeps its
// unsaved edits in memory and in its save queue, and saves them once it's back.
// At most 3 restarts in 5 minutes; past that, explain and quit (edits stay queued).
function watchServer(server, userDataDir) {
  server.child.once("exit", () => {
    if (isQuitting || serverProcess !== server.child) return;
    serverProcess = null;
    void restartServer(server.port, userDataDir);
  });
}

async function restartServer(port, userDataDir) {
  const gate = allowAgain(serverRestarts, Date.now(), 5 * 60_000, 3);
  serverRestarts = gate.times;
  if (!gate.allowed) {
    sendServerStatus("failed");
    dialog.showErrorBox(
      "Mindmap's local server keeps stopping",
      "Your latest changes are kept on this computer and will be saved the next time you open " +
        `Mindmap.\n\nDetails: ${path.join(userDataDir, "server.log")}`,
    );
    app.quit();
    return;
  }
  sendServerStatus("restarting");
  try {
    const server = await startServer(userDataDir, { restartOnPort: port });
    await waitForServerOrExit(server.port, server.child);
    await setLaunchCookie(server);
    watchServer(server, userDataDir);
    sendServerStatus("ready");
  } catch (err) {
    console.error("Server restart failed:", err);
    if (!isQuitting) setTimeout(() => void restartServer(port, userDataDir), 1000);
  }
}

// ── Menu bar (2b-17; template in desktop-utils.js) ──────────────────────────────

// New Map and Keyboard Shortcuts happen in the page (electron/preload.js passes them
// on). With no window open (macOS), the menu opens one instead.
function sendMenuCommand(command) {
  const win = mainWindow;
  if (!win || win.isDestroyed()) {
    if (app.isReady()) void createWindow();
    return;
  }
  if (win.isMinimized()) win.restore();
  win.focus();
  win.webContents.send("desktop:menu", command);
}

function backupsDir() {
  const dir = path.join(app.getPath("userData"), "backups");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function openFolder(dir) {
  const error = await shell.openPath(dir);
  if (error) console.error(`Could not open ${dir}: ${error}`);
}

// File ▸ Back Up Now: save the open map, take a running backup, say how it went.
let backingUp = false;
async function backUpNow() {
  if (backingUp) return;
  backingUp = true;
  try {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
    if (win) await requestFlush(win.webContents);
    const result = await requestBackup();
    const box = result
      ? {
          type: "info",
          message: "Backed up",
          detail:
            (result.file ? `Saved in Backups as ${result.file}.` : "Saved in Backups.") +
            " Mindmap also backs up every 6 hours and when it quits.",
          buttons: ["OK", "Show Backups"],
          defaultId: 0,
          cancelId: 0,
        }
      : {
          type: "warning",
          message: "Couldn't back up",
          detail: "Nothing was changed. Try again in a moment. Details are in server.log in the data folder.",
          buttons: ["OK"],
        };
    const { response } = win ? await dialog.showMessageBox(win, box) : await dialog.showMessageBox(box);
    if (result && response === 1) await openFolder(backupsDir());
  } finally {
    backingUp = false;
  }
}

// ── Update check (3-2; the rules are in update-check.js) ─────────────────────────

// The update on offer: its version and where to download it. The page only ever
// learns the version; its Download asks this process to open the link checked here.
let offeredUpdate = null;
let updateTimer = null;
let checkingNow = false;
const FIRST_UPDATE_CHECK_MS = 15_000;
const UPDATE_TICK_MS = 60 * 60 * 1000;

function updateSettings() {
  return readConfig(app.getPath("userData")).updates ?? {};
}

// Best effort: a full or read-only disk only means asking again sooner.
function saveUpdateSettings(changes) {
  try {
    const dir = app.getPath("userData");
    fs.mkdirSync(dir, { recursive: true });
    const config = readConfig(dir);
    writeConfig(dir, { ...config, updates: { ...(config.updates ?? {}), ...changes } });
  } catch {
    // Nothing else depends on it.
  }
}

// Through Chromium's network stack, so a system proxy is used as in a browser.
function fetchRelease() {
  return fetchLatestRelease((url, init) => electronNet.fetch(url, init));
}

function findUpdate(release, skippedVersion) {
  return pickUpdate(release, {
    currentVersion: app.getVersion(),
    skippedVersion,
    platform: process.platform,
    arch: process.arch,
  });
}

async function openUpdateDownload() {
  if (!offeredUpdate || !isReleaseUrl(offeredUpdate.url)) return;
  try {
    await shell.openExternal(offeredUpdate.url);
  } catch {
    // No browser to open it in; the Help menu can show the offer again.
  }
}

function skipOfferedUpdate() {
  if (!offeredUpdate) return;
  saveUpdateSettings({ skippedVersion: offeredUpdate.version });
  offeredUpdate = null;
}

// Once a day, by itself: a newer version is offered in the page (a toast with
// Download). Offline or unreachable, it quietly tries again within the hour.
async function automaticUpdateCheck() {
  const settings = updateSettings();
  if (checkingNow || !isCheckDue(settings, Date.now())) return;
  try {
    const release = await fetchRelease();
    saveUpdateSettings({ lastCheckedAt: Date.now() });
    const update = release ? findUpdate(release, settings.skippedVersion ?? null) : null;
    if (!update) return;
    offeredUpdate = update;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("desktop:update", { version: update.version });
  } catch {
    // Asked again at the next tick.
  }
}

function scheduleUpdateChecks() {
  // Only the installed app: a development or test run never asks GitHub by itself.
  if (updateTimer || !app.isPackaged || process.env.MINDMAP_NO_UPDATE_CHECK) return;
  setTimeout(() => void automaticUpdateCheck(), FIRST_UPDATE_CHECK_MS);
  updateTimer = setInterval(() => void automaticUpdateCheck(), UPDATE_TICK_MS);
}

// Help ▸ Check for Updates…: asks now — a skipped version is offered again — and
// always says how it went.
async function checkForUpdatesNow() {
  if (checkingNow) return;
  checkingNow = true;
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  const show = (box) => (win ? dialog.showMessageBox(win, box) : dialog.showMessageBox(box));
  try {
    let release;
    try {
      release = await fetchRelease();
    } catch {
      await show({
        type: "warning",
        message: "Couldn't check for updates",
        detail: "Check your internet connection, then try again.",
        buttons: ["OK"],
      });
      return;
    }
    saveUpdateSettings({ lastCheckedAt: Date.now() });
    const update = release ? findUpdate(release, null) : null;
    if (!update) {
      await show({
        type: "info",
        message: "Mindmap is up to date",
        detail: `${app.getVersion()} is the newest version.`,
        buttons: ["OK"],
      });
      return;
    }
    offeredUpdate = update;
    const { response } = await show({
      type: "info",
      message: `Mindmap ${update.version} is available`,
      detail:
        `You have ${app.getVersion()}. Download it and install it the way you installed this one — ` +
        "your mind maps stay as they are.",
      buttons: ["Download", "Later", "Skip This Version"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) await openUpdateDownload();
    if (response === 2) skipOfferedUpdate();
  } finally {
    checkingNow = false;
  }
}

function setAppMenu() {
  const template = appMenuTemplate(
    process.platform,
    {
      newMap: () => sendMenuCommand("new-map"),
      keyboardShortcuts: () => sendMenuCommand("shortcuts"),
      backUpNow: () => void backUpNow(),
      showBackups: () => void openFolder(backupsDir()),
      openDataFolder: () => void openFolder(app.getPath("userData")),
      checkForUpdates: () => void checkForUpdatesNow(),
      setAutomaticUpdates: (on) => saveUpdateSettings({ automatic: on === true }),
    },
    { automaticUpdates: updateSettings().automatic !== false },
  );
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Right-click on a text box: Undo/Redo, Cut/Copy/Paste, Select All (Electron shows no
// menu of its own). The canvas's menus are the page's: it cancels the event there,
// so this only hears about text.
function addTextMenu(win) {
  win.webContents.on("context-menu", (_event, params) => {
    const template = textMenuTemplate(params);
    if (template) Menu.buildFromTemplate(template).popup({ window: win });
  });
}

function lockNavigation(win) {
  // Links inside notes must open in the user's browser, not replace the editor
  // (and never navigate the app window to an arbitrary site or scheme).
  win.webContents.on("will-navigate", (event, url) => {
    const verdict = classifyNavigation(url, appOrigin);
    if (verdict === "allow") return;
    event.preventDefault();
    if (verdict === "external") void shell.openExternal(url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    const verdict = classifyNavigation(url, appOrigin);
    if (verdict === "allow") return { action: "allow" };
    if (verdict === "external") void shell.openExternal(url);
    return { action: "deny" };
  });
}

function rememberWindowBounds(win, userDataDir) {
  win.on("close", () => {
    try {
      const config = readConfig(userDataDir);
      config.window = { ...win.getNormalBounds(), maximized: win.isMaximized() };
      writeConfig(userDataDir, config);
    } catch (err) {
      console.error("Could not save window position:", err);
    }
  });
}

async function createWindow() {
  const userDataDir = app.getPath("userData");
  fs.mkdirSync(userDataDir, { recursive: true });
  const savedWindow = readConfig(userDataDir).window;
  const bounds = clampBounds(
    savedWindow,
    screen.getAllDisplays().map((d) => d.workArea),
  );

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    ...(bounds ?? {}),
    minWidth: 900,
    minHeight: 600,
    title: "Mindmap",
    // Shown only once the first frame is painted, on a background matching the OS
    // appearance — no white or black flash at launch.
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0a0a0a" : "#ffffff",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.js"),
    },
  });
  if (savedWindow?.maximized) mainWindow.maximize();
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  lockNavigation(mainWindow);
  addTextMenu(mainWindow);
  rememberWindowBounds(mainWindow, userDataDir);

  mainWindow.loadFile(path.join(__dirname, "loading.html"));
  const win = mainWindow;
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });
  // A new page (reload, crash recovery) starts with nothing unsaved; the editor says
  // otherwise once it has changes (desktop:edited).
  win.webContents.on("did-navigate", () => {
    if (process.platform === "darwin" && !win.isDestroyed()) win.setDocumentEdited(false);
  });

  // Closing the window (not quitting — before-quit handles that) saves first, while
  // the server is still up: on Windows the app quits right after its last window.
  let closeFlushed = false;
  win.on("close", (event) => {
    if (isQuitting || closeFlushed || !serverProcess) return;
    event.preventDefault();
    closeFlushed = true;
    requestFlush(win.webContents).then(() => {
      if (!win.isDestroyed()) win.close();
    });
  });

  // The page's renderer crashed: reload it (at most 3 times a minute), otherwise show
  // a plain page instead of looping. The server and the library are unaffected.
  win.webContents.on("render-process-gone", (_event, details) => {
    if (isQuitting || details.reason === "clean-exit" || win.isDestroyed()) return;
    const gate = allowAgain(rendererReloads, Date.now(), 60_000, 3);
    rendererReloads = gate.times;
    if (gate.allowed) win.webContents.reload();
    else win.loadFile(path.join(__dirname, "error.html"));
  });

  try {
    const startUrl = process.env.ELECTRON_START_URL;
    if (startUrl) {
      // electron:dev — point at an already-running `npm run dev` server instead of
      // spawning the standalone build, for a fast main-process/window testing loop.
      appOrigin = new URL(startUrl).origin;
      await mainWindow.loadURL(startUrl);
      return;
    }

    // macOS keeps the app (and its server) running after the last window closes;
    // re-opening from the Dock just needs a new window on the same server.
    if (serverProcess && appOrigin) {
      await mainWindow.loadURL(appOrigin);
      return;
    }

    const onPreparing = () => setLoadingText(win, "Preparing Mindmap…");
    let server = await startServer(userDataDir, { onPreparing });
    try {
      await waitForServerOrExit(server.port, server.child);
    } catch (err) {
      if (!err.serverExited) throw err;
      // Most likely the saved port was grabbed between our probe and the server's
      // listen (EADDRINUSE). Retry once on a fresh port.
      server = await startServer(userDataDir, { forceNewPort: true, onPreparing });
      await waitForServerOrExit(server.port, server.child);
    }
    appOrigin = server.origin;
    await setLaunchCookie(server);
    watchServer(server, userDataDir);
    scheduleBackups();
    await win.loadURL(server.origin);
    scheduleUpdateChecks();
  } catch (err) {
    if (err instanceof MigrationError) {
      showMigrationError(userDataDir, err);
    } else {
      dialog.showErrorBox(
        "Mindmap couldn't start",
        `Something went wrong starting the local server:\n\n${err.message}`,
      );
    }
    app.quit();
  }
}

// The library couldn't be brought up to this build's schema. Nothing was left half-
// changed (each step is all-or-nothing), the server never started, and the details
// go to a log file next to the library so they can be shared.
function showMigrationError(userDataDir, err) {
  const logPath = path.join(userDataDir, "migrate.log");
  try {
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${err.kind}: ${err.stack || err.message}\n`);
  } catch {
    // The dialog below still explains what happened.
  }
  if (err.kind === "newer") {
    dialog.showErrorBox(
      "This library needs a newer Mindmap",
      "Your mind maps were last opened by a newer version of Mindmap. Install that version to keep " +
        "working with them. Nothing was changed.",
    );
    return;
  }
  dialog.showErrorBox(
    "Mindmap couldn't update your library",
    "Updating your mind maps to this version didn't work, so the step that failed was undone.\n\n" +
      (err.backupPath ? `A copy from just before the update is at:\n${err.backupPath}\n\n` : "") +
      `Details: ${logPath}`,
  );
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  // The editor's unsaved-changes state, for the dot in macOS's close button. Only the
  // app's own page may set it.
  ipcMain.on("desktop:edited", (event, edited) => {
    if (process.platform !== "darwin" || !isAppSender(event.senderFrame?.url, appOrigin)) return;
    const target = BrowserWindow.fromWebContents(event.sender);
    if (target && !target.isDestroyed()) target.setDocumentEdited(edited === true);
  });

  // The page's update toast (3-2): Download / Skip this version. Only the app's own page.
  ipcMain.on("desktop:update-download", (event) => {
    if (isAppSender(event.senderFrame?.url, appOrigin)) void openUpdateDownload();
  });
  ipcMain.on("desktop:update-skip", (event) => {
    if (isAppSender(event.senderFrame?.url, appOrigin)) skipOfferedUpdate();
  });

  app.whenReady().then(() => {
    setAppMenu();
    return createWindow();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  // Quitting saves first: ask the page to flush (up to 3 s), then quit for real. The
  // server is stopped only in will-quit, after the windows are gone, so the save (and
  // the page's unload beacon) still has a server to reach.
  app.on("before-quit", (event) => {
    if (isQuitting) return;
    isQuitting = true;
    if (!serverProcess) return;
    event.preventDefault();
    // Save (when a window is open), then take a running backup (bounded, so quitting
    // can't hang), then quit for real.
    const win = mainWindow;
    const saved = win && !win.isDestroyed() ? requestFlush(win.webContents) : Promise.resolve();
    saved.then(() => requestBackup(5000)).then(() => app.quit());
  });

  app.on("will-quit", () => {
    if (serverProcess) serverProcess.kill();
  });
}
