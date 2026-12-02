#!/usr/bin/env bash
# Regenerates this app's glyph files from thoughtgrain/glyphs.
#
#   scripts/sync-glyphs.sh           write what changed
#   scripts/sync-glyphs.sh --check   write nothing; exit 1 when the files are out of date
#
# Where the glyphs repo comes from, first match wins:
#   1. $GLYPHS_DIR, a checkout you point at (handy while drawing: edit, sync, look)
#   2. ../glyphs next to this app's git checkout
#   3. a cache clone in ${XDG_CACHE_HOME:-~/.cache}/thoughtgrain-glyphs, pulled each run
# GLYPHS_REF picks a branch or tag for the cache clone (default main).
#
# This file is copied into each app from thoughtgrain/glyphs/scripts/sync-glyphs.sh; only the
# two lines under "This app" differ.
set -euo pipefail

# This app
TARGET="smith"   # smith, lookout or crate (python3 build.py list)
INTO="."       # the folder build.py writes into, relative to the folder holding scripts/

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# The checkout's top, for the sibling lookup (Crate's app lives in app/, one level down)
TOP="$(git -C "$ROOT" rev-parse --show-toplevel 2>/dev/null || echo "$ROOT")"
REMOTE="${GLYPHS_REMOTE:-https://github.com/thoughtgrain/glyphs.git}"
REF="${GLYPHS_REF:-main}"

if [[ -n "${GLYPHS_DIR:-}" ]]; then
  SRC="$GLYPHS_DIR"
elif [[ -f "$TOP/../glyphs/build.py" ]]; then
  SRC="$(cd "$TOP/../glyphs" && pwd)"
else
  SRC="${XDG_CACHE_HOME:-$HOME/.cache}/thoughtgrain-glyphs"
  if [[ -d "$SRC/.git" ]]; then
    git -C "$SRC" fetch --quiet --depth 1 origin "$REF"
    git -C "$SRC" checkout --quiet --detach FETCH_HEAD
  else
    mkdir -p "$(dirname "$SRC")"
    git clone --quiet --depth 1 --branch "$REF" "$REMOTE" "$SRC"
  fi
fi

if [[ ! -f "$SRC/build.py" ]]; then
  echo "sync-glyphs: no build.py in $SRC (set GLYPHS_DIR to a thoughtgrain/glyphs checkout)" >&2
  exit 2
fi

echo "sync-glyphs: $TARGET from $SRC ($(git -C "$SRC" rev-parse --short HEAD 2>/dev/null || echo 'not a git checkout'))"
exec python3 "$SRC/build.py" "$TARGET" --into "$ROOT/$INTO" "$@"
