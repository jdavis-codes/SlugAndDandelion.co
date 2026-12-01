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

# Copy current month's site to root of dist/
cp -r "${CURRENT_MONTH}/." dist/

# Replace cache-busting token in HTML with a per-deploy version.
while IFS= read -r -d '' html_file; do
  sed -i.bak "s/__ASSET_VERSION__/${ASSET_VERSION}/g" "$html_file"
  rm "$html_file.bak"
done < <(find dist -type f -name "*.html" -print0)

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

# Disable browser caching for all files served by Cloudflare Pages.
cat > dist/_headers <<'EOF'
/*
  Cache-Control: no-store, no-cache, must-revalidate, max-age=0
  Pragma: no-cache
  Expires: 0
EOF

echo "Built dist/ from ${CURRENT_MONTH}"
echo "Asset version: ${ASSET_VERSION}"
echo "Done."
