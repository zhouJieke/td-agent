#!/bin/bash
set -euo pipefail

if [[ $# -ne 1 || ! -f "$1" ]]; then
  echo 'Expected one macOS update DMG' >&2
  exit 1
fi

mountpoint=$(mktemp -d)
trap 'rmdir "$mountpoint"' EXIT
if ! hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$mountpoint" "$1" </dev/null; then
  echo 'The desktop updater could not mount the DMG without user input' >&2
  exit 1
fi
trap 'hdiutil detach "$mountpoint" && rmdir "$mountpoint"' EXIT
apps=("$mountpoint"/*.app)
[[ ${#apps[@]} -eq 1 && -d "${apps[0]}" && ! -L "${apps[0]}" ]]
cmp apps/desktop/src-tauri/licenses/INSTALLER-LICENSE.txt "${apps[0]}/Contents/Resources/INSTALLER-LICENSE.txt"
