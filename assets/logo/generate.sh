#!/bin/sh
# Makes every logo file from brisa.svg. Run from anywhere, after `deno install`.
set -eu
cd "$(dirname "$0")/../.."

blue='#3574f0'
logo=assets/logo
icons=app/core/icons
path=$(sed -n 's/.* d="\([^"]*\)".*/\1/p' $logo/brisa.svg)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# Fixed color, for places that cannot set `currentColor`.
sed "s/currentColor/$blue/" $logo/brisa.svg >$logo/brisa-color.svg
# The favicon is shown tiny, so its line is a bit heavier.
sed 's/stroke-width="2"/stroke-width="2.5"/' $logo/brisa-color.svg >app/client/public/favicon.svg

# App icon: the mark in white on a rounded blue tile, with the margins macOS expects.
cat >$icons/icon.svg <<SVG
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect x="100" y="100" width="824" height="824" rx="185" fill="$blue"/>
  <path transform="translate(208 208) scale(25.333)" d="$path" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
SVG

# `tauri icon` also makes mobile and Store icons; keep the desktop ones.
deno task tauri icon $icons/icon.svg -o "$tmp/app"
for file in 32x32.png 64x64.png 128x128.png 128x128@2x.png icon.png icon.icns icon.ico; do
  cp "$tmp/app/$file" $icons/
done

rm -rf $logo/png
deno task tauri icon $logo/brisa-color.svg -o "$tmp/png" -p 16,32,64,128,256,512,1024
mkdir $logo/png
for size in 16 32 64 128 256 512 1024; do
  cp "$tmp/png/${size}x${size}.png" $logo/png/brisa-$size.png
done
