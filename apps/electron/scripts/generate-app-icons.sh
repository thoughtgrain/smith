#!/usr/bin/env bash
# Builds the bundled app icon choices (Settings → Appearance → App icon) from
# resources/icon.svg by swapping its colors. Each choice gets an SVG (the
# picker's preview) and a 1024px PNG (the Dock and Finder icon).
#
# Run from apps/electron: bash scripts/generate-app-icons.sh
# Needs rsvg-convert (librsvg). The output is committed, so builds never run this.
set -euo pipefail

src=resources/icon.svg
out=resources/app-icons
mkdir -p "$out"

# id  groundTop groundBottom shape   accentA accentB glow
choices=(
  "forge  #2a2825 #1c1b19 #ebe8e3 #ff9184 #e8bd6c #e8bd6c"
  "ember  #4a2420 #2c1412 #f6e7dc #ffb199 #f2c46d #f2c46d"
  "tide   #1f3340 #13212b #e4eef2 #ff9184 #8fd3c7 #8fd3c7"
  "moss   #26332a #18211b #e8eee3 #ff9184 #d8c66c #d8c66c"
  "paper  #f4f1eb #e0dad0 #2a2825 #c4452f #a8741a #a8741a"
)

for row in "${choices[@]}"; do
  read -r id top bottom shape a b glow <<<"$row"
  sed \
    -e "s/#2a2825\"\/>/${top}\"\/>/" \
    -e "s/#1c1b19/${bottom}/" \
    -e "s/fill=\"#ebe8e3\"/fill=\"${shape}\"/" \
    -e "s/fill=\"#ff9184\"/fill=\"${a}\"/" \
    -e "s/fill=\"#e8bd6c\"/fill=\"${b}\"/g" \
    -e "s/stop-color=\"#e8bd6c\"/stop-color=\"${glow}\"/g" \
    "$src" > "$out/$id.svg"
  if [ "$id" = paper ]; then
    # A light ground needs a darker rim to read against a light Dock.
    sed -i -e 's/stroke="#ffffff" stroke-opacity="0.08"/stroke="#000000" stroke-opacity="0.12"/' "$out/$id.svg"
  fi
  rsvg-convert -w 1024 -h 1024 "$out/$id.svg" -o "$out/$id.png"
  echo "✓ $id"
done
