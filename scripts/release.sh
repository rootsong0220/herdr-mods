#!/bin/sh
# Tags a release and pushes it with main: scripts/release.sh 0.2.0
set -eu
cd "$(dirname "$0")/.."
v="v${1:?usage: scripts/release.sh <X.Y.Z>}"
grep -q "^## $v " CHANGELOG.md || { echo "CHANGELOG.md has no '## $v' section" >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "commit or stash your changes first" >&2; exit 1; }
[ "$(git branch --show-current)" = main ] || { echo "release from main: merge your branch into main first" >&2; exit 1; }
git fetch -q origin main
git merge-base --is-ancestor FETCH_HEAD HEAD || { echo "origin/main has commits this main lacks: pull first" >&2; exit 1; }
[ ! -d "${XDG_STATE_HOME:-$HOME/.local/state}/herdr-mods-try" ] || { echo "a try is still open: finish it with scripts/try.sh --done or --undo" >&2; exit 1; }
# installed offers only the mods in its CATALOG: a new mod folder must be listed there.
for m in */mods/*/; do
  n=$(basename "$m")
  grep -q "\[\"$n\"," installed/mods/installed/main.js || { echo "$n is missing from CATALOG in installed/mods/installed/main.js" >&2; exit 1; }
done
git tag -a "$v" -m "$v"
# Atomic: a rejected main must not leave the tag public, since installs read tags.
git push --atomic origin HEAD:main "$v"
