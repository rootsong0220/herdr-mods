#!/bin/sh
# Runs this checkout's mods in your live Herdr, with a way back.
#   scripts/try.sh <mod>...   put the working tree's mods in place (backs up what they replace)
#   scripts/try.sh --undo     put everything back as it was before the first try
#   scripts/try.sh --done     keep what you tried and drop the backup
# The backup holds each replaced mod folder, its data/<mod>, keys.json and layouts/, taken once
# at the first try; later tries add only mods not yet in it. --undo also restores keys.json and
# layouts/, so key and layout edits made while trying are undone too.
set -eu
cd "$(dirname "$0")/.."
H="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
B="${XDG_STATE_HOME:-$HOME/.local/state}/herdr-mods-try"
[ -d "$H/mods" ] || { echo "no Herdr home at $H" >&2; exit 1; }

case "${1:?usage: scripts/try.sh <mod>... | --undo | --done}" in
--done)
  rm -rf "$B"; echo "backup dropped"; exit 0 ;;
--undo)
  [ -d "$B" ] || { echo "nothing to undo" >&2; exit 1; }
  for m in $(cat "$B/tried"); do
    rm -rf "$H/mods/$m"
    [ -d "$B/mods/$m" ] && mv "$B/mods/$m" "$H/mods/$m"
    rm -rf "$H/data/$m"
    [ -d "$B/data/$m" ] && cp -a "$B/data/$m" "$H/data/$m"
    echo "restored $m"
  done
  cp -a "$B/keys.json" "$H/keys.json"
  # Copy over, not replace: layouts made while trying stay, the rest go back.
  cp -a "$B/layouts/." "$H/layouts/"
  rm -rf "$B"; echo "restored keys.json and layouts/"; exit 0 ;;
esac

for m in "$@"; do
  src=$(ls -d */mods/"$m" 2>/dev/null | head -1)
  [ -n "$src" ] || { echo "no mod named $m in this checkout" >&2; exit 1; }
done

if [ ! -d "$B" ]; then
  mkdir -p "$B/mods" "$B/data"
  cp -a "$H/keys.json" "$B/keys.json"
  cp -a "$H/layouts" "$B/layouts"
  : > "$B/tried"
fi

for m in "$@"; do
  src=$(ls -d */mods/"$m" | head -1)
  rm -rf "$B/stage"; cp -a "$src" "$B/stage"
  if grep -qx "$m" "$B/tried"; then
    [ -f "$H/mods/$m/.herdr-mods-version" ] && cp -a "$H/mods/$m/.herdr-mods-version" "$B/stage/"
    rm -rf "$H/mods/$m"
  else
    echo "$m" >> "$B/tried"
    [ -d "$H/data/$m" ] && cp -a "$H/data/$m" "$B/data/$m"
    if [ -d "$H/mods/$m" ]; then
      [ -f "$H/mods/$m/.herdr-mods-version" ] && cp -a "$H/mods/$m/.herdr-mods-version" "$B/stage/"
      mv "$H/mods/$m" "$B/mods/$m"
    fi
  fi
  # A whole folder moved in at once, so Herdr never loads a half-copied mod.
  mv "$B/stage" "$H/mods/$m"
  echo "trying $m from $(git branch --show-current) ($(git rev-parse --short HEAD)$( [ -z "$(git status --porcelain -- "$src")" ] || echo ', uncommitted changes'))"
  if command -v herdr-app >/dev/null; then herdr-app check "$H/mods/$m"; else echo "herdr-app not found: check skipped"; fi
done
echo "undo with scripts/try.sh --undo, keep with scripts/try.sh --done"
