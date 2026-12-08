#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP_DIR="/tmp/ww-gh-pages-deploy"

export PATH="${HOME}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${PATH}"

cd "${PROJECT_DIR}"
REMOTE_URL="$(git remote get-url origin)"

echo "[1/3] Building production bundle (base: ./)..."
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vite build

echo "[2/3] Staging dist/ into orphan gh-pages commit..."
rm -rf "${TMP_DIR}"
mkdir -p "${TMP_DIR}"
cp -R "${PROJECT_DIR}/dist/." "${TMP_DIR}/"
touch "${TMP_DIR}/.nojekyll"

cd "${TMP_DIR}"
git init -b gh-pages >/dev/null
git config user.name "Windwingslab"
git config user.email "windwingslab@users.noreply.github.com"
git add -A
git commit -m "deploy: update Windwings Stage GitHub Pages" >/dev/null

echo "[3/3] Pushing gh-pages to ${REMOTE_URL}..."
git push --force "${REMOTE_URL}" gh-pages:gh-pages

rm -rf "${TMP_DIR}"
echo "✅ Deployed to GitHub Pages (gh-pages branch updated)!"
