#!/bin/sh
set -e
git config --global --add safe.directory /tre 2>/dev/null || true
git config --global user.name "${CV_GIT_NAME:-CV Bot}"
git config --global user.email "${CV_GIT_EMAIL:-cv-bot@example.com}"
if [ -n "${CV_GITHUB_TOKEN:-}" ]; then
  git -C /tre remote set-url origin "https://x-access-token:${CV_GITHUB_TOKEN}@github.com/alyekseyenko/cv.git"
fi
exec node scripts/watch-cv.mjs
