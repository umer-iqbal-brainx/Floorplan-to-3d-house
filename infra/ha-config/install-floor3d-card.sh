#!/usr/bin/env bash
# Installs floor3d-card at a pinned version into the HA www/ folder (git-ignored).
# Manual install instead of HACS: no GitHub login, reproducible, pinned by sha256.
# The card is loaded through frontend.extra_module_url in configuration.yaml.
set -euo pipefail

VERSION="v.1.5.3"   # upstream tag really is "v.1.5.3" (with the dot)
SHA256="0a5e7ac03a35b9b1cc9bcfb4ece50ec1d9edfee623f5540780445827c2ca05db"
URL="https://github.com/adizanni/floor3d-card/releases/download/${VERSION}/floor3d-card.js"

DIR="$(cd "$(dirname "$0")" && pwd)/www/floor3d-card"
mkdir -p "$DIR"
TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

curl -fsSL -o "$TMP" "$URL"
ACTUAL="$(shasum -a 256 "$TMP" | awk '{print $1}')"
if [ "$ACTUAL" != "$SHA256" ]; then
  echo "sha256 mismatch for floor3d-card.js: got $ACTUAL, expected $SHA256" >&2
  exit 1
fi
mv "$TMP" "$DIR/floor3d-card.js"
chmod 644 "$DIR/floor3d-card.js"
echo "floor3d-card ${VERSION} installed to $DIR"
