#!/usr/bin/env bash
# Sync situational playbooks from the Situational-guidance repo into ./guidance
set -euo pipefail

REPO_URL="${GUIDANCE_REPO:-https://github.com/Prasanna-SN/Situational-guidance.git}"
BRANCH="${GUIDANCE_BRANCH:-main}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Cloning $REPO_URL (branch: $BRANCH)…"
git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$TMP"

if [ ! -d "$TMP/guidance" ]; then
  echo "error: no guidance/ directory in $REPO_URL@$BRANCH" >&2
  exit 1
fi

rm -rf guidance
mkdir -p guidance
cp "$TMP"/guidance/*.md guidance/
cp "$TMP"/guidance/index.json guidance/ 2>/dev/null || true

echo "Synced $(ls guidance/*.md | wc -l) playbooks into ./guidance"
