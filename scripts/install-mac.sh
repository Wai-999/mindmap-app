#!/bin/bash
# Installs (or updates) Mindmap on a Mac with Apple silicon:
#
#   curl -fsSL https://raw.githubusercontent.com/Wai-999/mindmap-app/main/scripts/install-mac.sh | bash
#
# It downloads the newest .dmg from this project's GitHub Releases, checks it against the
# SHA-256 GitHub publishes for it, and copies Mindmap to Applications. It never touches
# your mind maps (~/Library/Application Support/Mindmap) and needs no password.
# Everything is in main() so a half-downloaded script runs nothing.
set -euo pipefail

REPO="Wai-999/mindmap-app"
WORK=""
MOUNT=""

say() { printf '%s\n' "$*"; }
fail() { printf 'Mindmap was not installed: %s\n' "$*" >&2; exit 1; }

cleanup() {
  if [ -n "$MOUNT" ]; then hdiutil detach "$MOUNT" -quiet || true; fi
  if [ -n "$WORK" ]; then rm -rf "$WORK"; fi
}

main() {
  [ "$(uname -s)" = "Darwin" ] || fail "this installer is for macOS."
  # hw.optional.arm64, not uname -m: that says x86_64 in a Rosetta terminal.
  [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = "1" ] ||
    fail "this Mac has an Intel chip; Mindmap needs Apple silicon (M1 or later)."
  [ "$(sw_vers -productVersion | cut -d. -f1)" -ge 12 ] || fail "Mindmap needs macOS 12 or later."

  # MINDMAP_INSTALL_DIR is for tests; otherwise Applications, or your own if you can't write there.
  local apps="${MINDMAP_INSTALL_DIR:-/Applications}"
  if [ ! -w "$apps" ]; then apps="$HOME/Applications"; mkdir -p "$apps"; fi
  local target="$apps/Mindmap.app"
  if pgrep -f "^$target/Contents/MacOS/Mindmap" >/dev/null; then
    fail "Mindmap is open. Quit it (Command-Q), then run this again."
  fi

  WORK="$(mktemp -d)"
  trap cleanup EXIT

  say "Finding the newest Mindmap..."
  curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" -o "$WORK/release.json" ||
    fail "couldn't reach GitHub. Check the internet connection and try again."
  field() { plutil -extract "$1" raw -o - "$WORK/release.json" 2>/dev/null; }

  local i=0 name="" url="" digest=""
  while name="$(field "assets.$i.name")"; do
    case "$name" in
      *-arm64.dmg) url="$(field "assets.$i.browser_download_url")"; digest="$(field "assets.$i.digest")"; break ;;
    esac
    i=$((i + 1))
  done
  case "$url" in
    "https://github.com/$REPO/releases/download/"*) ;;
    *) fail "the newest release has no Mac download." ;;
  esac
  case "$digest" in sha256:*) ;; *) fail "GitHub gave no checksum for $name." ;; esac

  say "Downloading $name..."
  curl -fL --retry 5 --progress-bar "$url" -o "$WORK/Mindmap.dmg" || fail "the download broke off. Try again."
  [ "sha256:$(shasum -a 256 "$WORK/Mindmap.dmg" | cut -d' ' -f1)" = "$digest" ] ||
    fail "the download doesn't match its checksum. Try again."

  say "Installing to $apps..."
  mkdir "$WORK/mount"
  hdiutil attach "$WORK/Mindmap.dmg" -nobrowse -readonly -quiet -mountpoint "$WORK/mount" || fail "couldn't open the download."
  MOUNT="$WORK/mount"
  # Copied next to the target first, so the old app is only replaced by a complete new one.
  local fresh="$apps/.Mindmap-installing.app"
  rm -rf "$fresh"
  ditto "$MOUNT/Mindmap.app" "$fresh" || { rm -rf "$fresh"; fail "couldn't copy the app."; }
  codesign --verify --deep --strict "$fresh" 2>/dev/null || { rm -rf "$fresh"; fail "the app's signature is incomplete."; }
  if [ -e "$target" ]; then mv "$target" "$WORK/previous.app"; fi
  if ! mv "$fresh" "$target"; then
    if [ -e "$WORK/previous.app" ]; then mv "$WORK/previous.app" "$target"; fi
    fail "couldn't put the app in place."
  fi

  say "Done: Mindmap $(plutil -extract CFBundleShortVersionString raw -o - "$target/Contents/Info.plist") is in $apps."
  if [ -z "${MINDMAP_INSTALL_DIR:-}" ]; then open "$target"; fi
}

main "$@"
