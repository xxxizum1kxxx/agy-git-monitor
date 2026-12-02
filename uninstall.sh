#!/usr/bin/env sh
set -eu

TARGET_DIR="${HOME}/.gemini/config/plugins/agy-git-monitor"

if [ -d "$TARGET_DIR" ]; then
  rm -rf "$TARGET_DIR"
  echo "Removed ${TARGET_DIR}"
else
  echo "agy-git-monitor is not installed at ${TARGET_DIR}"
fi
