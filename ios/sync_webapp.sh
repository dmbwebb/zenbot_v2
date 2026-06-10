#!/usr/bin/env bash
# Copy the web app into the iOS bundle source (ZenBot/WebApp).
# Includes kb/readings.json — fine for a private TestFlight binary, never for git.
set -euo pipefail
cd "$(dirname "$0")"
DEST="ZenBot/WebApp"
mkdir -p "$DEST"
# The bundle is pointless without the knowledge base — fail loudly, don't ship a husk.
for f in ../kb/principles.json ../kb/techniques.json ../kb/path.json ../kb/readings.json; do
  [ -f "$f" ] || { echo "ERROR: $f missing — build the KB first (see kb_build/)"; exit 1; }
done
rsync -a --delete \
  --include='/index.html' --include='/manifest.webmanifest' --include='/env.local.js' \
  --include='/css/***' --include='/js/***' --include='/kb/***' \
  --include='/assets/***' --include='/icons/***' \
  --exclude='*' \
  ../ "$DEST/"
echo "✓ WebApp synced: $(find "$DEST" -type f | wc -l | tr -d ' ') files"
