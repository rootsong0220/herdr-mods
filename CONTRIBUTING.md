# Contributing

How changes get from an idea to a release without breaking the Herdr you use every day.

## Branches

- `main` holds what is released or about to be. Every release is a `vX.Y.Z` tag on it, made by `scripts/release.sh`.
- Each change gets its own branch off `main`: `feature/<mod>` for a new mod or feature, `fix/<mod>` for a fix. Push it to GitHub whenever you like: installs and updates only read tags, so nobody gets a branch.
- A branch that doesn't work out is deleted, not merged.

## Trying a change in your Herdr

Herdr reloads its home within a second, so a mod is tried by putting it there. `scripts/try.sh` does that with a backup:

```sh
git switch feature/foo
scripts/try.sh foo            # new or changed mods, by folder name under mods/
# add its key to keys.json or its block to your layout if it needs one, then use it
scripts/try.sh foo            # again after each edit; the backup keeps the state from before the first try
scripts/try.sh --undo         # it didn't work out: everything back as it was
scripts/try.sh --done         # it works: keep it and drop the backup
```

- The backup holds the replaced mod folders, their `data/<mod>`, `keys.json` and `layouts/`, from before the first try. `--undo` restores all of them, so key and layout edits made while trying go too. A layout you created while trying stays; switch away from it and delete it if it uses a mod you undid.
- A mod you already have keeps its `.herdr-mods-version`, so `updates` and `installed` still see the released version.
- `updates` and `installed` look themselves up by name, so try them under their own names. For other mods you can instead copy them under a new name and point a cloned layout at them (`herdr-app do layout.clone`, then `layout.switch` back and forth).
- `HERDR_APP_HOME` and `XDG_STATE_HOME` move the Herdr home and the backup. An open try only works with the home it was made for, and `release.sh` only sees it under the same `XDG_STATE_HOME`.

## Releasing (maintainer)

1. Merge the branch into `main` once its try is done (`try.sh --done`).
2. For a new mod, add it to `CATALOG` in `installed/mods/installed/main.js` and to the README tables.
3. Add a `## vX.Y.Z — <date>` section to `CHANGELOG.md` and commit.
4. `scripts/release.sh X.Y.Z`. It refuses unless you are on a clean `main` that has everything in `origin/main`, the changelog has the section, every mod is in `CATALOG`, and no try is open.
5. Update your own Herdr with the README's update prompt, which writes the new tag to each mod.
