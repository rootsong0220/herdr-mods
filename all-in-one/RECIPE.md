# All-in-one

The bundled layout includes Herdr's main window with a CPU / memory meter in the status bar, the Inbox, Recent and Projects popups on keys, the Viewer for Ctrl/Cmd-clicked paths and web addresses, agent session recovery on Windows and Linux (on Linux through a Claude Code hook), a toast when this repo has a new version, and a list of the installed mods to update or remove them one by one. Optionally the author's keymap too. This folder holds only the layout. The mods come from the other folders of this repo, so there is one copy of each.

![All-in-one](preview.png)

## What you see

- Herdr's shipped `main` window (0.1.17), unchanged except for the status bar and one sidebar row.
- **Status bar** (28px row), from left to right:
  - The shipped `workspace-status`, taking the remaining width.
  - The CPU / MEM meter, 300px wide ([`sysmon-status`](../sysmon-status/RECIPE.md)).
  - A 0px block running `recent`'s visit tracker. It draws nothing.
  - A 0px block running `updates`, which checks for a new version of this repo once a day. It draws nothing.
  - A 0px block running [`session-restore`](../session-restore/RECIPE.md) on Windows only. It records local sessions and can send a resume command to a recovered shell.
- **Popups**, each opened by a key:
  - Inbox: every agent, the ones that need you first ([`inbox`](../inbox/RECIPE.md)).
  - Recent: tabs in the order you last looked at them ([`recent`](../recent/RECIPE.md)).
  - Projects: switch spaces or open a project folder ([`projects`](../projects/RECIPE.md)).
- **Viewer:** a pane beside the terminal after a Ctrl/Cmd-click on a path or a web address ([`viewer`](../viewer/RECIPE.md)).
- **Update notice:** a toast when a newer version tag is out ([`updates`](../updates/RECIPE.md)).
- **Installed mods:** a `Mods` row at the bottom of the sidebar, above `Settings`, reading `N behind` when mods are out of date. It opens a list of them whose buttons start your agent to update or remove one ([`installed`](../installed/RECIPE.md)). `alt-m` opens the list too.

## How it behaves

Each piece behaves as its own recipe says. Together:

- The meter updates every 2 s on Linux and every 5 s on Windows. The macOS install leaves it out.
- Session Restore relies on Core to bring back the original panes. On Linux a Claude Code hook registers each conversation's resume command with Core, whichever layout is shown, and Codex CLI registers its own. On Windows the block identifies saved Codex CLI conversations and can use Claude Code sessions with per-process metadata. It requires a matching terminal, a new shell process and an idle prompt, and switching to a layout without the block stops tracking.
- Recent records every tab you look at while this layout is shown. Switching to a layout without the 0px block stops recording.
- The layout's root has `"link_handlers": ["viewer"]`, so Ctrl/Cmd-clicks in terminals go to the viewer first.
- **Keys**, whichever set the person picks at install:
  - Both sets also get `alt-m` for the installed-mods list.
  - Suggested by each mod: `alt-2` Inbox, `ctrl-e` Recent, `alt-1` and `ctrl-shift-j` Projects. `alt-1` and `alt-2` replace Herdr's default `space.select:1`/`2`, and `ctrl-e` takes end-of-line from the shell (`alt-e` is the free alternative).
  - The author's [keymap](../keymap/README.md): `alt-2` Inbox, `ctrl-e` Recent, `alt-1` and `ctrl-shift-j` Projects, and pane, tab and `ctrl-b` keys.

## Built from

- **`layouts/all-in-one.json`:** Herdr 0.1.17's shipped `main.json` with three changes.
  1. The `status` block (`{ "mod": "workspace-status" }`, 28px) became a row. Its first child is the shipped block, given the id `status-base`; the row has no `divider`.
     ```json
     { "id": "status", "type": "row", "size": { "px": 28 }, "children": [
         { "id": "status-base", "type": "block", "content": { "mod": "workspace-status" } },
         { "id": "status-sysmon", "type": "block", "size": { "px": 300 }, "content": { "mod": "sysmon" } },
         { "id": "status-recent", "type": "block", "size": { "px": 0 }, "content": { "mod": "recent" } },
         { "id": "status-updates", "type": "block", "size": { "px": 0 }, "content": { "mod": "updates" } },
         { "id": "status-session-restore", "type": "block", "size": { "px": 0 }, "content": { "mod": "session-restore" } } ] }
     ```
  2. The root has `"link_handlers": ["viewer"]`.
  3. In the `sidebar` column, right before `sidebar-footer`: `{ "id": "sidebar-mods", "type": "block", "size": { "px": 33 }, "content": { "mod": "installed" } }`.
- **Mods**, each copied from its folder in this repo (not from this folder):
  - `sysmon-status/mods/sysmon`
  - `inbox/mods/inbox`
  - `recent/mods/recent`
  - `projects/mods/projects`
  - `viewer/mods/viewer`
  - `updates/mods/updates`
  - `session-restore/mods/session-restore`
  - `installed/mods/installed`
- **Keys:** either merge `inbox/keys.json`, `recent/keys.json` and `projects/keys.json`, or merge `keymap/keys.json` instead. Merge `installed/keys.json` with either.
- It uses no shipped mod beyond `main`'s own. It has no art of its own.

### Installing it (read this first)

This folder has no `mods/`, so the usual steps in `AGENTS.md` (in the Herdr home: `~/.config/herdr-app`, or `$HERDR_APP_HOME`) need the other folders too:

1. **Requirements.** Check them and tell the person what's missing before copying anything. Ask whether to go on without it, and don't install programs yourself.
   - `herdr-app --version` must be 0.1.17 or newer, for the viewer's link handlers.
   - For the viewer: Node 22+, `git`, and Chrome, Chromium or Edge (see its recipe).
   - For Session Restore, check the requirements for the person's OS in its [recipe](../session-restore/RECIPE.md). Linux needs Core 0.1.23+ (`hc --version`), `python3` and a native Claude Code install. Windows needs Herdr App 0.1.21+, Core 0.1.23+ and Node 24+. On macOS, omit this mod. Keep the `status-session-restore` block only on Windows with the mod installed.
   - For updates: `git`. Without it, the notice stays silent.
   - For the meter, check that Windows can run `node --version` (22+ recommended) or Linux can read `/proc/stat` and `/proc/meminfo`. On macOS or if the person skips the meter, omit `sysmon` and its `status-sysmon` block and tell them.
2. **Read every file** of this folder and of the eight mod folders above. Tell the person what runs programs, reads files outside its folder or reaches the network:
   - `projects` reads and writes `projects.json` in the Herdr home (shared with any other copy of it), and runs `find` or PowerShell only when it can't list a folder itself.
   - `viewer` runs `node`, `git`, a headless browser and the system opener, and loads the web pages you click.
   - `session-restore` on Linux adds a `SessionStart` hook to Claude Code's `settings.json`, outside the Herdr home. The hook reads process metadata in `/proc` and registers the resume command with Core. On Windows the mod reads agent and process metadata via Node, PowerShell and Restart Manager, writes local snapshots and uses `hc` to check a recovered shell and send the resume command. Explain this before installation.
   - `sysmon` reads `/proc` on Linux and runs a local Node script every 5 s on Windows.
   - `installed` reads the mods' version files, the layouts and `keys.json`; its buttons start the person's agent (`claude`) in a new tab.
   - `updates` runs `git ls-remote` against github.com once a day, and reads its own `.herdr-mods-version`.
   - `inbox` and `recent` use Herdr's data and the shipped `mods/workspace-chrome/spinner.svg`; `recent` writes its visit list to Herdr's shared state.
3. **Copy** `layouts/all-in-one.json` and the applicable mod folders into the Herdr home. Never overwrite.
   - When a name is taken, rename the new copy and update `"mod"` in the layout, `link_handlers`, and the renames each mod's recipe lists.
   - If you rename `sysmon`, also update the path to `sample.mjs` in its `main.js`. For an older Windows layout without the meter, add the 300px `status-sysmon` block after `status-base` once. Preserve all other blocks.
   - On Linux, remove the `status-session-restore` block from the copied layout and install the hook as the Session Restore recipe describes. On Windows, follow that recipe for name conflicts, keep a single active tracker and preserve its snapshot files.
   - `recent` has its shared key `recent.tabs`.
   - `viewer` has `mods/viewer/`, `data/viewer/`, `viewer.show`, `viewer.clicks`, and in `link.js` both `mod: "viewer"` and the `p.mod === "viewer"` test.
   - `updates` has `SELF` and the shared key `updates.state` in `main.js`.
4. **Keys.** Ask which set the person wants: the three suggested keys, or the author's keymap. Add `alt-m` for `installed` to either. Merge it, ask before replacing any key already in use, and point `mod.open:` at the installed names.
   - If mods were renamed because older copies exist, the existing keys still open the old copies. Ask whether to move those keys to the new copies, or which new keys to use.
   - Recent's popup and its tracker must be the same copy: a renamed tracker writes its own history, so a key that opens the old popup won't show it.
5. **Check and switch.** `herdr-app check <Herdr home>/mods/<installed name>` for each mod, then `layout.switch {"name":"all-in-one"}`. The person's own layout stays; switching back is `layout.switch` with its name (the author's keymap moves `ctrl-shift-l` away from layout switching).

## Watch out

- Herdr only lets link handlers run on a personal layout. This file is one once copied into `layouts/`, so the viewer works without cloning `main`.
- The layout is a copy of 0.1.17's `main`. Later Herdr updates to `main` don't reach it. To pick them up, clone the new `main` and apply the three changes above again.
- The `recent` and `updates` blocks must stay in the layout (and `sidebar-mods`, for the `Mods` row), or nothing records visits and nothing checks for updates.
- Installing only some of the mods is fine. Drop the blocks and keys of the ones left out, and remove `link_handlers` if `viewer` is left out.
- The original layout was tested on Linux with Herdr 0.1.17. Session Restore was exercised on Windows with Herdr 0.1.21. Its recipe lists what was tested on each OS.

## Done when

- `herdr-app check` passes for `inbox`, `recent`, `projects`, `viewer`, `updates` and `installed`, and on Linux and Windows `sysmon` (or their installed names).
- On Windows and Linux with Session Restore installed, check that mod too and verify it as described in its recipe. On Linux the layout has no `status-session-restore` block.
- On Linux and Windows with `sysmon` installed, after `layout.switch {"name":"all-in-one"}`, the status bar shows `CPU` and `MEM` meters on the right. On macOS, the layout has no `status-sysmon` block and no `sysmon` mod was copied.
- The chosen Inbox, Recent and Projects keys, and `alt-m`, open the installed copies' popups.
- Visit tab A, then tab B, then open Recent: B is the first row and the cursor is on A.
- Ctrl/Cmd-clicking a file path in a terminal opens it in a viewer pane to the right.
