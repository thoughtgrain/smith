#!/bin/bash
# Writes the app name and icon from Settings → Appearance into an installed Smith.app,
# so the menu bar, Cmd-Tab, Finder, the Dock and Notifications use them.
#
# Called by the app (apps/electron/src/main/app-identity.ts) when the choice changes or
# no longer matches the bundle, and by scripts/smith-mac-setup.sh after it installs a
# fresh build. One implementation for both, so they can't drift.
#
#   apply-app-identity.sh --bundle /Applications/Smith.app --name "Forge" [--icon file.png | --built-icon]
#
# What it changes, and only this:
#   Contents/Info.plist      CFBundleName and CFBundleDisplayName
#   Contents/Resources/<CFBundleIconFile>.icns   rebuilt from the PNG (the built one is kept
#                            next to it as <name>.built.icns, and --built-icon puts it back)
# Then it re-signs the bundle ad-hoc, because editing Info.plist breaks the code seal and
# Apple silicon won't open an app with a broken seal. The bundle ID, the executable name and
# the app's file name stay as built, so ~/.smith, Keychain items and permissions keep working.
#
# Exit codes: 0 done (prints "changed" or "unchanged"), 2 bad arguments, 3 the bundle is
# signed with a Developer ID (a release: re-signing ad-hoc would break notarization, so it's
# left alone), 4 the bundle isn't writable, 5 a step failed.
set -euo pipefail

bundle="" name="" icon="" built_icon=0
while (( $# )); do
  case "$1" in
    --bundle) bundle="${2:-}"; shift 2 ;;
    --name) name="${2:-}"; shift 2 ;;
    --icon) icon="${2:-}"; shift 2 ;;
    --built-icon) built_icon=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[[ -d "$bundle/Contents" ]] || { echo "not an app bundle: $bundle" >&2; exit 2; }
[[ -n "$name" ]] || { echo "--name is required" >&2; exit 2; }
[[ -z "$icon" || -f "$icon" ]] || { echo "icon not found: $icon" >&2; exit 2; }

plist="$bundle/Contents/Info.plist"
resources="$bundle/Contents/Resources"
[[ -w "$plist" && -w "$resources" ]] || { echo "not writable: $bundle" >&2; exit 4; }

if /usr/bin/codesign -dv "$bundle" 2>&1 | grep -q '^Authority=Developer ID'; then
  echo "signed with a Developer ID; leaving it alone" >&2
  exit 3
fi

read_key() { /usr/bin/plutil -extract "$1" raw -o - "$plist" 2>/dev/null || true; }

changed=0
fail() { echo "$1" >&2; exit 5; }

# --- name -------------------------------------------------------------------------------------
for key in CFBundleName CFBundleDisplayName; do
  if [[ "$(read_key "$key")" != "$name" ]]; then
    /usr/bin/plutil -replace "$key" -string "$name" "$plist" || fail "couldn't write $key"
    changed=1
  fi
done

# --- icon -------------------------------------------------------------------------------------
icon_file="$(read_key CFBundleIconFile)"
icon_file="${icon_file:-icon}"
icon_file="${icon_file%.icns}"
icns="$resources/$icon_file.icns"
built="$resources/$icon_file.built.icns"
marker="$resources/$icon_file.source"   # what the current .icns was made from, to skip rework

if (( built_icon )); then
  if [[ -f "$built" ]] && ! cmp -s "$built" "$icns"; then
    cp -p "$built" "$icns" || fail "couldn't restore the built icon"
    rm -f "$marker"
    changed=1
  fi
elif [[ -n "$icon" ]]; then
  stamp="$(/sbin/md5 -q "$icon")"
  if [[ "$(cat "$marker" 2>/dev/null || true)" != "$stamp" ]]; then
    work="$(mktemp -d)"
    trap 'rm -rf "$work"' EXIT
    set_dir="$work/app.iconset"
    mkdir -p "$set_dir"
    for size in 16 32 128 256 512; do
      /usr/bin/sips -s format png -z "$size" "$size" "$icon" --out "$set_dir/icon_${size}x${size}.png" >/dev/null \
        || fail "couldn't resize the icon"
      double=$(( size * 2 ))
      /usr/bin/sips -s format png -z "$double" "$double" "$icon" --out "$set_dir/icon_${size}x${size}@2x.png" >/dev/null \
        || fail "couldn't resize the icon"
    done
    /usr/bin/iconutil -c icns "$set_dir" -o "$work/icon.icns" || fail "couldn't build the .icns"
    # Keep the built icon once, before the first replacement, so --built-icon can put it back.
    # Nothing is written into the bundle until a change is certain: an unchanged run must leave
    # the code seal intact.
    if [[ ! -f "$built" && -f "$icns" ]]; then
      cp -p "$icns" "$built" || fail "couldn't keep the built icon"
    fi
    cp "$work/icon.icns" "$icns" || fail "couldn't replace the icon"
    printf '%s' "$stamp" > "$marker"
    changed=1
  fi
fi

if (( ! changed )); then
  echo "unchanged"
  exit 0
fi

# --- seal, then tell Launch Services ----------------------------------------------------------
/usr/bin/codesign --force --deep --sign - "$bundle" >/dev/null 2>&1 || fail "couldn't re-sign the app"
touch "$bundle"
lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
[[ -x "$lsregister" ]] && "$lsregister" -f "$bundle" >/dev/null 2>&1 || true
echo "changed"
