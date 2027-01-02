# Changelog

Versions are git tags. The install and update prompts in the README take the latest one, the [`updates`](updates/RECIPE.md) mod announces new ones, and [`installed`](installed/RECIPE.md) shows which one each mod is at. Release with `scripts/release.sh <X.Y.Z>` after adding its section here.

## v0.1.9 — 2027-01-02

- On Windows, Session Restore now tracks local terminal IDs that contain letters, such as `t1d`. It also keeps their saved conversations while Herdr reconnects the panes.
- If the app window is still initializing when the mod loads, the tracker waits for Windows platform information and starts on a later poll.

## v0.1.8 — 2026-12-28

- `session-restore` on Linux now uses a Claude Code `SessionStart` hook instead of the layout block. The hook registers `claude --resume <id>` with Core (OSC 7577), and Core runs it when it brings the terminal back. Codex CLI registers itself, so nothing is installed for it. Linux needs `python3` and Core 0.1.23+, and no longer needs Node.js. Windows is unchanged.
- To update on Linux, remove the `status-session-restore` block from your layout and add the hook to Claude Code's settings. The [recipe](session-restore/RECIPE.md#moving-from-v016-or-v017) has the steps. Until the hook is added, Claude Code conversations are not resumed. A block left in place does nothing on Linux.
- `all-in-one` keeps the block for Windows. On Linux the install leaves it out and adds the hook.

## v0.1.7 — 2026-12-27

- `sysmon` now reads CPU and physical memory usage on Windows every 5 seconds using Node.js (22+ recommended). Linux keeps reading `/proc` every 2 seconds.
- Windows installs of `all-in-one` now include the meter at the right end of the status bar. The Mods list offers `sysmon` on Windows and Linux. See the [installation notes](all-in-one/RECIPE.md) for older Windows layouts that omitted the meter.

## v0.1.6 — 2026-12-27

- New mod `session-restore` tracks local Codex CLI conversations on Windows and Linux. When Core restores a pane with a fresh shell, the mod checks the terminal identity and prompt before submitting a resume command. Claude Code support requires per-process metadata.
- `all-in-one` includes the background block on Windows and Linux. The Mods list offers the standalone install on those platforms. Session Restore needs Herdr App 0.1.21+, Core 0.1.23+ and Node.js 24+. See the [recipe](session-restore/RECIPE.md) for platform requirements and verification limits.

## v0.1.5 — 2026-12-16

- `gitlab-mr`: `Log in` now fixes a refused login even when Herdr was started with a `GITLAB_TOKEN` that has since expired. glab uses that variable before its own login, so logging in again changed nothing. After `Log in` the mod runs glab without `GITLAB_TOKEN`, `GITLAB_ACCESS_TOKEN` and `OAUTH_TOKEN` and uses glab's saved login (`"gitlab_auth": "glab"` in `herdr-mods.json`; remove the key to go back). The error box says when Herdr's own token is the one refused.
- `gitlab-mr` on Windows goes through PowerShell when it sets the host or drops those variables, so a host with a port works there too. Each call starts PowerShell, and a reply is limited to about 11,000 characters. Not yet run on Windows.

## v0.1.4 — 2026-12-16

- `gitlab-mr`: a file's diff marks the words that changed. Removed and added lines get a light red or green background, and in each pair of a removed and an added line the changed words get a stronger one, as on GitLab. Lines that differ by more than half, or are over 20,000 characters, keep only the line background.
- `gitlab-mr`: `Whole file` (f) in a diff shows the whole file at the MR's latest version, or at the commit's, with line numbers and the changed lines marked. A deleted file shows the version before it was deleted.
- `gitlab-mr`: the one-letter keys in an MR work only without Ctrl, Alt or Shift, so Ctrl+F no longer opens the whole file.
- The `gitlab-mr`, `handoffs` and `installed` RECIPEs show a screenshot.

## v0.1.3 — 2026-12-07

- New mod `gitlab-mr`: the GitLab merge requests you opened or review, from every project, without the browser. Lists open, merged or closed MRs, scoped to All, Mine or Review requested, 50 a page, with GitLab's own search. An MR shows its overview, pipeline and job logs, commits (each with its changes), diffs, and review threads, with descriptions and comments rendered as markdown. Reply, resolve, approve, merge, rebase and close from it; merge and close ask first and refuse if the MR changed meanwhile. Runs `glab api`, so glab must be logged in; a refused login shows a host field and a `Log in` button that runs `glab auth login` in a new tab. Opens as a popup (`mod.open:gitlab-mr`) or, placed in a layout, as a panel beside the panes; its RECIPE has the layout node and a `layout.toggle` key.
- `installed` offers `gitlab-mr` under `Not installed`.

## v0.1.2 — 2026-12-02

- New mod `handoffs`: a popup of your agent handoff documents (`~/.claude/handoffs/<repo>/*.md`), newest first. Each row shows the title in full and `repo · file · age`; the selected one is previewed below (first paragraph and `##` sections). Enter (or `Resume`) starts your agent in a new tab, in that repo's folder under a `projects.json` root, asked to read the document and carry on. Ctrl+O (or `Read`) opens the whole document in a `viewer` pane beside you. Suggested key `ctrl-shift-h`, also in `keymap`.
- `installed` offers `handoffs` under `Not installed`.
- For contributors: `CONTRIBUTING.md` describes the branch, try and release flow; `scripts/try.sh` puts a branch's mods into your live Herdr with a backup and `--undo`.

## v0.1.1 — 2026-11-27

- `installed`: a `Not installed` section lists this repo's mods you don't have yet, each with an Install button (ctrl+i) that starts your agent to install it.
- `installed`: an `Update all` button (ctrl+a) runs the README's update prompt for every mod. Updating one mod also marks the other mods the release didn't change as up to date.
- The update prompt now lists the repo's mods you haven't installed and asks which to install, so new mods show up when you update.

## v0.1.0 — 2026-11-27

First version.

- Layouts: `all-in-one` (everything below, with a choice of keys) and `sysmon-status` (CPU / memory meter in the status bar, Linux).
- Mods: `inbox`, `recent`, `projects`, `viewer`, plus:
  - `updates`: a toast once a day when a newer version is out.
  - `installed`: a `Mods` row in the sidebar (and `alt-m`) opening the list of installed mods with their versions, layouts and keys. Update and Remove buttons start your agent in a new tab for that one mod. Mods from elsewhere are listed under `Other mods`, without buttons.
- `keymap`: the author's keys, to merge into yours.
- The install and update prompts fetch the latest version tag and record it in `.herdr-mods-version` (replacing `.herdr-mods-commit` from earlier installs).
