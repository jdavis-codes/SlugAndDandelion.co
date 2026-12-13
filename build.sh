#!/bin/bash
set -euo pipefail

# ── Update this each month ──────────────────────────────────────────────────
CURRENT_MONTH="2026-12-Company-Holiday-Party"
# ────────────────────────────────────────────────────────────────────────────

if [ -n "${CF_PAGES_COMMIT_SHA:-}" ]; then
  ASSET_VERSION="${CF_PAGES_COMMIT_SHA:0:12}"
elif command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  ASSET_VERSION="$(git rev-parse --short=12 HEAD)"
else
  ASSET_VERSION="$(date -u +%Y%m%d%H%M%S)"
fi

CONFIG_CONTENT="window.SD_CONFIG = {
  supabaseUrl: \"${SUPABASE_URL:-}\",
  supabaseAnonKey: \"${SUPABASE_ANON_KEY:-}\"
};"

# Build a clean dist/
rm -rf dist
mkdir -p dist

# What is the same every month goes in first (the hosts' notices page,
# /hosts/), so a file the month has under the same name replaces it.
if [ -d shared ]; then
  cp -R shared/. dist/
fi

# Copy current month's site to root of dist/
cp -r "${CURRENT_MONTH}/." dist/

BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

# Replace cache-busting token in HTML and CSS with a per-deploy version.
while IFS= read -r -d '' stamped_file; do
  sed -i.bak "s/__ASSET_VERSION__/${ASSET_VERSION}/g; s/__BUILD_TIME__/${BUILD_TIME}/g" "$stamped_file"
  rm "$stamped_file.bak"
done < <(find dist -type f \( -name "*.html" -o -name "*.css" \) -print0)

# Which deploy this is, for Slug Central to check that it's up to date.
if [ -d dist/hosts ]; then
  printf '{"version":"%s","built":"%s"}\n' "$ASSET_VERSION" "$BUILD_TIME" > dist/hosts/version.json
fi

# Inject config
mkdir -p dist/js
echo "$CONFIG_CONTENT" > dist/js/config.js

# Tell the RSVP API (functions/) which party is live, so each month's
# guest list starts empty without touching the database.
cat > functions/_party.js <<PARTY_EOF
// Overwritten by build.sh on every deploy with CURRENT_MONTH.
// RSVPs are stored per party, so a new month starts with an empty list.
export const PARTY = "${CURRENT_MONTH}";
PARTY_EOF

# Copy archive so /archive/ stays accessible
if [ -d archive ]; then
  cp -r archive dist/archive
fi

# Disable browser caching for everything served by Cloudflare Pages, except
# the current site's images: those are requested with ?v=<deploy version>, so
# they can be cached for good and still change on the next deploy.
cat > dist/_headers <<'EOF'
/*
  Cache-Control: no-store, no-cache, must-revalidate, max-age=0
  Pragma: no-cache
  Expires: 0

/assets/*
  ! Cache-Control
  ! Pragma
  ! Expires
  Cache-Control: public, max-age=31536000, immutable
EOF

echo "Built dist/ from ${CURRENT_MONTH}"
echo "Asset version: ${ASSET_VERSION}"
echo "Done."
