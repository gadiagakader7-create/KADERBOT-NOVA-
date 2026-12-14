#!/usr/bin/env bash
set -euo pipefail

# Script Termux / Linux de préparation et d'envoi d'un bundle OTA vers Render
# Usage :
#   RENDER_URL="https://mon-app.onrender.com" \
#   ADMIN_TOKEN="mon-token" \
#   ADMIN_AUTH_KEYWORD="mon-mot-cle" \
#   bash scripts/prepare-ota-bundle.sh

RENDER_URL="${RENDER_URL:-${VITE_API_BASE_URL:-https://kaderbot-nova.onrender.com}}"
RENDER_URL="${RENDER_URL%/}"
ADMIN_TOKEN="${ADMIN_TOKEN:-}"
ADMIN_AUTH_KEYWORD="${ADMIN_AUTH_KEYWORD:-}"
ZIP_NAME="kaderbot-mobile-latest.zip"
VERSION_FILE=".ota-version"

if [ -z "$RENDER_URL" ]; then
  echo "Erreur : définis RENDER_URL (ex: export RENDER_URL='https://ton-app.onrender.com')."
  exit 1
fi

if [ -z "$ADMIN_TOKEN" ] || [ -z "$ADMIN_AUTH_KEYWORD" ]; then
  echo "Erreur : définis ADMIN_TOKEN et ADMIN_AUTH_KEYWORD avant de lancer ce script."
  exit 1
fi

# Détermine la version semver (passée via OTA_VERSION ou incrément automatique)
if [ -n "${OTA_VERSION:-}" ]; then
  VERSION="$OTA_VERSION"
elif [ -f "$VERSION_FILE" ]; then
  LAST_VER="$(cat "$VERSION_FILE" | tr -d '[:space:]')"
  MAJOR="$(echo "$LAST_VER" | cut -d. -f1)"
  MINOR="$(echo "$LAST_VER" | cut -d. -f2)"
  PATCH="$(echo "$LAST_VER" | cut -d. -f3 | sed 's/[^0-9].*//')"
  VERSION="${MAJOR}.${MINOR}.$((PATCH + 1))"
else
  VERSION="1.0.1"
fi

echo "==> [1/5] Build production avec VITE_API_BASE_URL=$RENDER_URL"
VITE_API_BASE_URL="$RENDER_URL" \
VITE_XHYBRIS_LIBRARY_MANIFEST_URL="$RENDER_URL/local-packs/wikipedia-fr-pilot/manifest.json" \
npm run build

if [ ! -f "dist/index.html" ]; then
  echo "Erreur : dist/index.html introuvable après npm run build."
  exit 1
fi

echo "==> [2/5] Création de l'archive ZIP ($ZIP_NAME) avec index.html à la racine"
rm -f "$ZIP_NAME"
(
  cd dist
  if command -v zip >/dev/null 2>&1; then
    zip -r -q "../$ZIP_NAME" .
  else
    python3 -c "
import os, zipfile
with zipfile.ZipFile('../$ZIP_NAME', 'w', zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk('.'):
        for f in files:
            full = os.path.join(root, f)
            zf.write(full, os.path.relpath(full, '.'))
"
  fi
)

echo "==> [3/5] Calcul du checksum SHA-256"
if command -v sha256sum >/dev/null 2>&1; then
  CHECKSUM="$(sha256sum "$ZIP_NAME" | awk '{print $1}')"
elif command -v shasum >/dev/null 2>&1; then
  CHECKSUM="$(shasum -a 256 "$ZIP_NAME" | awk '{print $1}')"
else
  CHECKSUM="$(node -e "const fs=require('fs'),c=require('crypto');console.log(c.createHash('sha256').update(fs.readFileSync('$ZIP_NAME')).digest('hex'))")"
fi

ZIP_SIZE="$(wc -c < "$ZIP_NAME" | tr -d '[:space:]')"

echo "==> [4/5] Ouverture session Admin 2FA et envoi vers $RENDER_URL/api/admin/upload-bundle"
LOGIN_PAYLOAD="$(ADMIN_KW="$ADMIN_AUTH_KEYWORD" node -e "console.log(JSON.stringify({ keyword: process.env.ADMIN_KW }))")"
LOGIN_RESP="$(curl -sS -X POST "$RENDER_URL/api/admin/session" \
  -H "Content-Type: application/json" \
  -H "X-Admin-Token: $ADMIN_TOKEN" \
  -d "$LOGIN_PAYLOAD")"

SESSION_ID="$(RESP_JSON="$LOGIN_RESP" node -e "const d=JSON.parse(process.env.RESP_JSON||'{}'); if(d.ok&&d.sessionId) console.log(d.sessionId);")"
if [ -z "$SESSION_ID" ]; then
  echo "Erreur authentification admin : $LOGIN_RESP"
  exit 1
fi

RESP_FILE="$(mktemp)"
cleanup_session() {
  rm -f "$RESP_FILE" >/dev/null 2>&1 || true
  curl -sS -X POST "$RENDER_URL/api/admin/logout" \
    -H "Content-Type: application/json" \
    -H "X-Admin-Token: $ADMIN_TOKEN" \
    -H "X-Admin-Session: $SESSION_ID" \
    -d "{\"sessionId\":\"$SESSION_ID\"}" >/dev/null 2>&1 || true
}
trap cleanup_session EXIT

UPLOAD_HTTP="$(curl -sS -o "$RESP_FILE" -w "%{http_code}" \
  -X POST "$RENDER_URL/api/admin/upload-bundle" \
  -H "X-Admin-Token: $ADMIN_TOKEN" \
  -H "X-Admin-Session: $SESSION_ID" \
  -F "bundle=@$ZIP_NAME;type=application/zip" \
  -F "version=$VERSION" \
  -F "checksum=$CHECKSUM")"

if [ "$UPLOAD_HTTP" != "200" ]; then
  echo "Échec upload OTA (HTTP $UPLOAD_HTTP) :"
  cat "$RESP_FILE" || true
  exit 1
fi

echo "$VERSION" > "$VERSION_FILE"

echo "==> [5/5] Déploiement OTA terminé !"
echo "Version   : $VERSION"
echo "Taille    : $ZIP_SIZE octets"
echo "SHA-256   : $CHECKSUM"
echo "Manifeste : $RENDER_URL/api/mobile/update"
cat "$RESP_FILE"
echo ""
