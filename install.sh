#!/usr/bin/env sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
TARGET_DIR="${HOME}/.gemini/config/plugins/agy-git-monitor"
TARGET_SIDECAR_DIR="${TARGET_DIR}/sidecars/agy_git_monitor"
SOURCE_SIDECAR_DIR="${SCRIPT_DIR}/sidecars/agy_git_monitor"
MARKER="${TARGET_DIR}/.update-in-progress"

cleanup_marker() {
  rm -f "$MARKER"
}

mkdir -p "$TARGET_SIDECAR_DIR"
trap cleanup_marker EXIT INT TERM
: > "$MARKER"

cp "${SCRIPT_DIR}/plugin.json" "${TARGET_DIR}/plugin.json"
cp "${SCRIPT_DIR}/logo.svg" "${TARGET_DIR}/logo.svg"
if [ -f "${SCRIPT_DIR}/README.md" ]; then
  cp "${SCRIPT_DIR}/README.md" "${TARGET_DIR}/README.md"
fi
if [ -f "${SCRIPT_DIR}/LICENSE" ]; then
  cp "${SCRIPT_DIR}/LICENSE" "${TARGET_DIR}/LICENSE"
fi

# Sync sidecar runtime files and remove stale files from older versions.
for existing in "${TARGET_SIDECAR_DIR}"/*.mjs "${TARGET_SIDECAR_DIR}"/*.json; do
  [ -e "$existing" ] || continue
  base=$(basename "$existing")
  if [ ! -f "${SOURCE_SIDECAR_DIR}/${base}" ]; then
    rm -f "$existing"
  fi
done

for src in "${SOURCE_SIDECAR_DIR}"/*.mjs "${SOURCE_SIDECAR_DIR}"/*.json; do
  [ -e "$src" ] || continue
  cp "$src" "${TARGET_SIDECAR_DIR}/$(basename "$src")"
done

rm -f "$MARKER"
trap - EXIT INT TERM

echo "Installed agy-git-monitor to ${TARGET_DIR}"
echo "Enable the plugin in Antigravity Customizations (or let the running sidecar reload automatically)."
