#!/usr/bin/env bash
# smith-mac-setup.sh: build Smith (with its Writing view) on my Mac and install it.
#
#   scripts/smith-mac-setup.sh               check, install dependencies, build, install the app
#   scripts/smith-mac-setup.sh --dry-run     print what would happen, change nothing
#   scripts/smith-mac-setup.sh --no-app      dependencies and the on-device addon only (for electron:dev)
#   scripts/smith-mac-setup.sh --yes         don't ask before replacing an installed copy
#   scripts/smith-mac-setup.sh --with-claude include Anthropic's claude binary (~210 MB), which the
#                                            optional Claude sign-in module runs (Settings → AI)
#
# mac-setup.sh runs this from its smith section, so the steps live next to the code they build and
# change with it. It's also fine to run by hand from anywhere.
#
# What it does, in order:
#   1. Checks: Apple Silicon, macOS 26+ (Apple's on-device model needs it; the rest runs on 15),
#      and whether Xcode 26 is the active developer directory (only the on-device addon needs it).
#   2. bun: uses the one on PATH, or installs it with mise (or Homebrew without mise). Then checks
#      for jj 0.45+, which Workbench history uses when a project has it (a warning if missing).
#   3. `bun install --frozen-lockfile`, so the build uses exactly what bun.lock pins.
#   4. The on-device model addon (scripts/build/on-device-model.ts). If it can't build, the Writing view still
#      works with a local model from Settings → Writing, so that's a warning, not a stop.
#   5. An unsigned build of the app for this Mac (build-dmg.sh --app-only: no DMG), copied to
#      /Applications/Smith.app. The copy it replaces is moved to the Trash, not deleted.
#
# Safe to run again: each step checks before it acts. Written for the bash 3.2 macOS ships.

set -euo pipefail

DRY_RUN=0
BUILD_APP=1
ASSUME_YES=0
WITH_CLAUDE=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --no-app) BUILD_APP=0 ;;
    --with-claude) WITH_CLAUDE=1 ;;
    --yes|-y) ASSUME_YES=1 ;;
    -h|--help) awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$0"; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)" >&2; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="Smith"
INSTALL_DIR="/Applications"
ADDON="$ROOT/apps/electron/dist/native/on-device-model.node"

if [[ -t 1 ]]; then BOLD=$'\033[1m'; YELLOW=$'\033[33m'; GREEN=$'\033[32m'; RESET=$'\033[0m'; else BOLD=""; YELLOW=""; GREEN=""; RESET=""; fi
step() { printf '\n%s== %s%s\n' "$BOLD" "$*" "$RESET"; }
info() { printf '   %s\n' "$*"; }
ok()   { printf '   %sok%s  %s\n' "$GREEN" "$RESET" "$*"; }
warn() { printf '   %s!!%s  %s\n' "$YELLOW" "$RESET" "$*"; WARNINGS+=("$*"); }
die()  { printf '   %s!!%s  %s\n' "$YELLOW" "$RESET" "$*" >&2; exit 1; }
has()  { command -v "$1" >/dev/null 2>&1; }
run() {
  if (( DRY_RUN )); then info "[dry run] $*"; return 0; fi
  info "\$ $*"
  "$@"
}
WARNINGS=()

# Settings → Appearance can rename the app and change its icon (preferences.json, appIdentity).
# A fresh build carries the built ones, so this puts the choice back with the same script the
# app uses. The app checks at launch too, but then the menu bar only follows a second relaunch.
apply_app_identity() {
  local target="$1" config_dir="${CRAFT_CONFIG_DIR:-$HOME/.smith}"
  local prefs="$config_dir/preferences.json"
  local assets="$target/Contents/Resources/app/dist/resources/app-icons"
  [[ -f "$prefs" && -x /usr/bin/osascript ]] || return 0
  local fields name icon
  # Two lines out: the name and the icon id, empty when unset. JXA, because macOS has no jq.
  fields="$(/usr/bin/osascript -l JavaScript -e '
    function run(argv) {
      ObjC.import("Foundation")
      const text = $.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null)
      if (!text || text.isNil()) return "\n"
      let id = {}
      try { id = JSON.parse(text.js).appIdentity || {} } catch (e) { return "\n" }
      const clean = (v) => typeof v === "string" ? v.replace(/[\r\n]/g, " ") : ""
      return clean(id.appName) + "\n" + clean(id.appIcon)
    }' "$prefs" 2>/dev/null)" || return 0
  name="$(printf '%s\n' "$fields" | sed -n 1p)"
  icon="$(printf '%s\n' "$fields" | sed -n 2p)"
  [[ -n "$name" || ( -n "$icon" && "$icon" != forge ) ]] || return 0
  local args=(--bundle "$target" --name "${name:-$APP_NAME}")
  case "$icon" in
    ""|forge) args+=(--built-icon) ;;
    custom) [[ -f "$config_dir/branding/custom-icon.png" ]] && args+=(--icon "$config_dir/branding/custom-icon.png") || args+=(--built-icon) ;;
    *) [[ -f "$assets/$icon.png" ]] && args+=(--icon "$assets/$icon.png") || args+=(--built-icon) ;;
  esac
  if run /bin/bash "$assets/apply-app-identity.sh" "${args[@]}" >/dev/null; then
    (( DRY_RUN )) || ok "Applied your app name and icon (${name:-$APP_NAME})"
  else
    warn "Couldn't apply your app name and icon; Smith will retry at launch (Settings → Appearance shows why)."
  fi
}

# ---------------------------------------------------------------------------------------------------
step "Checks"
[[ "$(uname -s)" == Darwin ]] || die "This is for macOS."
[[ "$(uname -m)" == arm64 ]] || die "This builds for Apple Silicon only."
MACOS_MAJOR="$(sw_vers -productVersion | cut -d. -f1)"
ok "macOS $(sw_vers -productVersion) on Apple Silicon"

# The on-device addon needs full Xcode 26: the FoundationModels framework and its Swift macros,
# which the Command Line Tools don't have. Anything else here only needs the Command Line Tools.
ON_DEVICE=1
# Xcode installed by hand leaves the Command Line Tools as the active developer directory, and
# switching needs sudo (mac-setup's xcode section does it). For this build, DEVELOPER_DIR points
# xcrun, swiftc and the SDK at the Xcode app instead, without changing anything system-wide.
if [[ "$(xcode-select -p 2>/dev/null)" != *.app/* && -z "${DEVELOPER_DIR:-}" ]]; then
  for app in /Applications/Xcode.app /Applications/Xcode*.app; do
    if [[ -d "$app/Contents/Developer" ]]; then
      export DEVELOPER_DIR="$app/Contents/Developer"
      info "Using $app for this build (the active developer directory is the Command Line Tools)."
      info "To make it the default: sudo xcode-select -s $app/Contents/Developer"
      break
    fi
  done
fi
if (( MACOS_MAJOR < 26 )); then
  warn "macOS $MACOS_MAJOR can't run Apple's on-device model (it needs 26); the Writing view will use a local model."
  ON_DEVICE=0
fi
SDK="$(xcrun --sdk macosx --show-sdk-path 2>/dev/null || true)"
if [[ -z "$SDK" ]]; then
  die "No macOS SDK. Install the Command Line Tools (xcode-select --install), or Xcode with: mac-setup.sh --with xcode"
fi
if [[ ! -d "$SDK/System/Library/Frameworks/FoundationModels.framework" ]]; then
  if (( ON_DEVICE )); then
    warn "The active SDK has no FoundationModels (Xcode 26 or newer needed: mac-setup.sh --with xcode); the addon is skipped."
  fi
  ON_DEVICE=0
elif [[ "${DEVELOPER_DIR:-$(xcode-select -p 2>/dev/null)}" != *.app/* ]]; then
  # The Command Line Tools have the framework but not its Swift macros, so the addon can't compile
  if (( ON_DEVICE )); then
    warn "Apple's on-device model needs full Xcode 26 to build (the Command Line Tools lack its Swift macros: mac-setup.sh --with xcode); the addon is skipped and the Writing view uses a local model."
  fi
  ON_DEVICE=0
elif ! xcodebuild -license check >/dev/null 2>&1; then
  if (( ON_DEVICE )); then
    warn "Xcode's license hasn't been accepted, so its compilers won't run. Run: sudo xcodebuild -license accept && sudo xcodebuild -runFirstLaunch, then this again. The addon is skipped for now."
  fi
  ON_DEVICE=0
else
  ok "Xcode with FoundationModels: $(xcodebuild -version 2>/dev/null | head -1)"
fi

# ---------------------------------------------------------------------------------------------------
step "bun"
if has bun; then
  ok "bun $(bun --version) at $(command -v bun)"
elif has mise; then
  run mise use -g bun@latest
  (( DRY_RUN )) || eval "$(mise env -s bash)"
elif has brew; then
  run brew install oven-sh/bun/bun
else
  die "No bun, and neither mise nor Homebrew to install it with. Run mac-setup.sh first."
fi
(( DRY_RUN )) || has bun || die "bun still isn't on PATH. Open a new terminal and run this again."

# ---------------------------------------------------------------------------------------------------
step "jj (Workbench history)"
# Workbench keeps each turn I keep as its own jj change in projects that use jj, so one can be
# reverted without touching later ones. Without jj it keeps before-and-after copies instead, so
# this is a warning, not a stop. 0.45 or newer.
if has jj; then
  JJ_VERSION="$(jj --version 2>/dev/null | awk '{print $2}')"
  case "$JJ_VERSION" in
    0.[0-9].*|0.[1-3][0-9].*|0.4[0-4].*) warn "jj $JJ_VERSION is older than Workbench needs (0.45). Update it: brew upgrade jj" ;;
    *) ok "jj $JJ_VERSION at $(command -v jj)" ;;
  esac
else
  warn "jj isn't installed. Workbench history still works, using copies of each kept turn; for jj changes: brew install jj"
fi

# ---------------------------------------------------------------------------------------------------
step "Dependencies (bun.lock)"
cd "$ROOT"
run bun install --frozen-lockfile

# ---------------------------------------------------------------------------------------------------
step "The smith and smith-cli commands"
# Small launchers in ~/.local/bin that run this checkout, so they're always the version of the
# code I'm on: smith (Smith in the terminal, apps/tui) and smith-cli (scripting and setup,
# apps/cli). Each finds bun at run time (directly or through mise), so a bun upgrade doesn't break
# it. The first version of this script wrote the terminal launcher as ~/.local/bin/craft.
write_launcher() {
  local name="$1" entry="$2" bin="$HOME/.local/bin/$1"
  if (( DRY_RUN )); then info "would write $bin"; return 0; fi
  mkdir -p "$(dirname "$bin")"
  cat > "$bin" <<LAUNCHER
#!/bin/bash
# $name: written by smith-mac-setup.sh; runs $ROOT/$entry.
entry="$ROOT/$entry"
[[ -f "\$entry" ]] || { echo "$name: \$entry is missing. Is the Smith checkout still at $ROOT?" >&2; exit 1; }
if command -v bun >/dev/null 2>&1; then exec bun "\$entry" "\$@"; fi
if command -v mise >/dev/null 2>&1; then exec mise exec -- bun "\$entry" "\$@"; fi
echo "$name: bun isn't installed (mac-setup's runtimes section installs it)." >&2
exit 1
LAUNCHER
  chmod 755 "$bin"
  ok "Wrote $bin"
}
write_launcher smith apps/tui/src/index.tsx
write_launcher smith-cli apps/cli/src/index.ts
# The old name, only if it's the launcher this script wrote (to the Trash, not rm)
OLD_BIN="$HOME/.local/bin/craft"
if [[ -f "$OLD_BIN" ]] && grep -q "Written by smith-mac-setup.sh" "$OLD_BIN" 2>/dev/null; then
  if (( DRY_RUN )); then info "would move the old $OLD_BIN launcher to the Trash"
  else mv "$OLD_BIN" "$HOME/.Trash/craft-launcher-$(date +%Y%m%d-%H%M%S)"; ok "Moved the old craft launcher to the Trash"; fi
fi
info "In a project folder, run smith while Smith is open; smith-cli setup status shows what's configured."

# ---------------------------------------------------------------------------------------------------
step "Apple's on-device model addon"
if (( ON_DEVICE )); then
  if run bun run electron:build:on-device; then
    (( DRY_RUN )) || ok "Built $(basename "$ADDON") ($(lipo -archs "$ADDON" 2>/dev/null || echo '?'))"
  else
    warn "The on-device addon didn't build (see the output above). The Writing view still works with a local model."
  fi
else
  info "Skipped: see the checks above."
fi

# ---------------------------------------------------------------------------------------------------
if (( BUILD_APP )); then
  step "Build $APP_NAME"
  # The release build (build-dmg.sh) with --app-only: an unsigned .app, no DMG. It stages what the
  # app needs beside its code (ripgrep, Bun, the Pi interceptor) into the bundle, so it runs from
  # /Applications. The first version of this script used electron:dist:dev:mac's shortcut instead,
  # which leaves those in the checkout and only works for an app that stays inside it.
  # electron:build inside it compiles the addon again (seconds).
  if (( WITH_CLAUDE )); then
    run bash apps/electron/scripts/build-dmg.sh arm64 --app-only --with-claude
  else
    run bash apps/electron/scripts/build-dmg.sh arm64 --app-only
  fi
  BUILT="$ROOT/apps/electron/release/mac-arm64/$APP_NAME.app"
  (( DRY_RUN )) || [[ -d "$BUILT" ]] || die "No app at $BUILT after the build."
  if (( ON_DEVICE && ! DRY_RUN )); then
    if [[ -f "$BUILT/Contents/Resources/app/dist/native/on-device-model.node" ]]; then
      ok "The app carries the on-device addon"
    else
      warn "The app was built without the on-device addon; the Writing view will use a local model."
    fi
  fi

  step "Install to $INSTALL_DIR"
  TARGET="$INSTALL_DIR/$APP_NAME.app"
  if [[ -d "$TARGET" ]]; then
    if (( ! ASSUME_YES && ! DRY_RUN )); then
      read -r -p "   Replace the installed $APP_NAME? Its old copy goes to the Trash. [y/N] " answer
      [[ "$answer" == [yY]* ]] || { info "Left the installed copy alone."; exit 0; }
    fi
    if pgrep -xq "$APP_NAME" 2>/dev/null || pgrep -fq "$TARGET/Contents/MacOS/" 2>/dev/null; then
      run osascript -e "quit app \"$APP_NAME\""
      (( DRY_RUN )) || sleep 2
    fi
    # The Trash, not rm: undoing a bad build is dragging it back. A dated name, so two runs in a
    # row don't collide; moved directly, so Finder doesn't ask for Automation access.
    run mv "$TARGET" "$HOME/.Trash/$APP_NAME $(date +%Y-%m-%d\ %H.%M.%S).app"
  fi
  [[ -w "$INSTALL_DIR" ]] || die "$INSTALL_DIR isn't writable by $(whoami) (an admin account can write there). The built app is at $BUILT."
  run ditto "$BUILT" "$TARGET"
  # The first version of this script installed into ~/Applications, creating that folder. Its copy
  # goes to the Trash, and the folder goes too if that leaves it empty (rmdir removes only empty ones).
  OLD_DIR="$HOME/Applications"
  if [[ -d "$OLD_DIR/$APP_NAME.app" ]]; then
    run mv "$OLD_DIR/$APP_NAME.app" "$HOME/.Trash/$APP_NAME (old ~-Applications copy) $(date +%Y-%m-%d\ %H.%M.%S).app"
  fi
  [[ -d "$OLD_DIR" ]] && run rmdir "$OLD_DIR" 2>/dev/null || true
  # Unsigned and built here, so there's no quarantine to clear; this keeps Gatekeeper quiet if a
  # copy came from elsewhere
  run xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true
  apply_app_identity "$TARGET"
  (( DRY_RUN )) || ok "Installed $TARGET"
fi

# ---------------------------------------------------------------------------------------------------
step "Done"
if (( ${#WARNINGS[@]} )); then
  for w in "${WARNINGS[@]}"; do printf '   %s!!%s  %s\n' "$YELLOW" "$RESET" "$w"; done
fi
info "Next: open $APP_NAME, go to Settings → Writing, and check that the model shows as ready."
info "For Apple's model, turn on Apple Intelligence in System Settings → Apple Intelligence & Siri."
