#!/bin/sh
# Runs this checkout's mods in your live Herdr, with a way back.
#   scripts/try.sh <mod>...   put the working tree's mods in place (backs up what they replace)
#   scripts/try.sh --undo     put everything back as it was before the first try
#   scripts/try.sh --done     keep what you tried and drop the backup
# The backup holds each replaced mod folder, its data/<mod>, keys.json and layouts/, taken once
# at the first try; later tries add only mods not yet in it. --undo also restores keys.json and
# the layouts that existed then, so key and layout edits made while trying are undone too.
set -eu
cd "$(dirname "$0")/.."
H="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
B="${XDG_STATE_HOME:-$HOME/.local/state}/herdr-mods-try"
[ -d "$H/mods" ] || { echo "no Herdr home at $H" >&2; exit 1; }
H=$(cd "$H" && pwd -P)
[ ! -f "$B/home" ] || [ "$(cat "$B/home")" = "$H" ] || { echo "the open try is for $(cat "$B/home"), not $H" >&2; exit 1; }

case "${1:?usage: scripts/try.sh <mod>... | --undo | --done}" in
--done)
  rm -rf "$B"; echo "backup dropped"; exit 0 ;;
--undo)
  [ -d "$B" ] || { echo "nothing to undo" >&2; exit 1; }
  # Copies, never moves, out of the backup, and drops it only at the end: an undo that stops
  # halfway can be run again.
  while IFS= read -r m; do
    rm -rf "$B/stage"
    [ ! -d "$B/mods/$m" ] || cp -a "$B/mods/$m" "$B/stage"
    rm -rf "$H/mods/$m"
    [ ! -d "$B/stage" ] || mv "$B/stage" "$H/mods/$m"
    rm -rf "$H/data/$m"
    [ ! -d "$B/data/$m" ] || { mkdir -p "$H/data"; cp -a "$B/data/$m" "$H/data/$m"; }
    echo "restored $m"
  done < "$B/tried"
  if [ -f "$B/keys.json" ]; then cp -a "$B/keys.json" "$H/keys.json"; else rm -f "$H/keys.json"; fi
  # Copy over, not replace: layouts made while trying stay, the rest go back.
  cp -a "$B/layouts/." "$H/layouts/"
  rm -rf "$B"; echo "restored keys.json and layouts/"; exit 0 ;;
esac

for m in "$@"; do
  case "$m" in ''|*[!A-Za-z0-9_-]*) echo "not a mod folder name: $m" >&2; exit 1 ;; esac
  ls -d */mods/"$m" >/dev/null 2>&1 || { echo "no mod named $m in this checkout" >&2; exit 1; }
done

if [ ! -d "$B" ]; then
  rm -rf "$B.new"; mkdir -p "$B.new/mods" "$B.new/data"
  [ ! -f "$H/keys.json" ] || cp -a "$H/keys.json" "$B.new/keys.json"
  cp -a "$H/layouts" "$B.new/layouts"
  printf '%s\n' "$H" > "$B.new/home"; : > "$B.new/tried"
  mv "$B.new" "$B"
fi

for m in "$@"; do
  src=$(ls -d */mods/"$m" | head -1)
  live="$H/mods/$m"
  rm -rf "$B/stage"; cp -a "$src" "$B/stage"
  for f in .herdr-mods-version .herdr-mods-commit; do
    [ ! -f "$live/$f" ] || cp -a "$live/$f" "$B/stage/"
  done
  # Listed in tried only once its backup is whole: --undo deletes a listed mod that has no backup,
  # taking it for one that didn't exist before.
  if ! grep -qxF -- "$m" "$B/tried"; then
    rm -rf "$B/mods/$m" "$B/data/$m"
    [ ! -d "$H/data/$m" ] || cp -a "$H/data/$m" "$B/data/$m"
    [ ! -d "$live" ] || cp -a "$live" "$B/mods/$m"
    echo "$m" >> "$B/tried"
  fi
  # A whole folder moved in at once, so Herdr never loads a half-copied mod.
  # shortcut: only atomic when the backup and the Herdr home share a filesystem; stage inside the home if they don't.
  rm -rf "$live"; mv "$B/stage" "$live"
  echo "trying $m from $(git branch --show-current) ($(git rev-parse --short HEAD)$( [ -z "$(git status --porcelain -- "$src")" ] || echo ', uncommitted changes'))"
  if command -v herdr-app >/dev/null; then herdr-app check "$live"; else echo "herdr-app not found: check skipped"; fi
done
echo "undo with scripts/try.sh --undo, keep with scripts/try.sh --done"
