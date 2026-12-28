# Session Restore

When Herdr Core brings back a local terminal after a reboot or Core loss, this mod reopens the agent conversation that was running in it. Core owns the spaces, tab names, pane splits and working directories. Processes and in-flight tasks still end when the machine shuts down. Linux and Windows work differently, so follow only the section for the person's OS. macOS is unsupported.

| | Linux | Windows |
|---|---|---|
| Claude Code | A `SessionStart` hook registers the resume command with Core | The layout block, when the CLI publishes a matching per-process session file |
| Codex CLI | Registers itself with Core. Nothing to install | The layout block |
| Layout block | None | `status-session-restore` |

## Linux

### Requirements

- `python3` and Core 0.1.23+ (`hc --version`). Node.js is not needed.
- Claude Code from the native installer, so that its process is named `claude`. The hook looks for that name.
- Codex CLI needs nothing from this mod. Version 0.180.0 registers `codex resume <id> --no-daemon` itself after its first turn. Only a Codex started with `--no-daemon` was checked.

- The hook must be able to read `comm`, `stat`, `cmdline` and `fd/0` of its parent processes in `/proc`, and write to the `/dev/pts/*` terminal `claude` runs in.

Report missing requirements before copying files.

### Installing

1. Follow AGENTS.md in the Herdr home (`~/.config/herdr-app`, or `$HERDR_APP_HOME`). Copy the whole `mods/session-restore/` folder under the same path there and write the installed tag to its `.herdr-mods-version`. The hook runs from this folder, `installed` shows its version from there, and the README's update prompt compares it. Do not add a layout block. `installed` therefore shows the mod as not used by any layout or key.
2. The next step edits Claude Code's settings, which are outside the Herdr home. Explain to the person what the hook does (see [How it works](#how-it-works)) and which file changes, and get their consent first.
3. The file is `$CLAUDE_CONFIG_DIR/settings.json` if that variable is set, otherwise `~/.claude/settings.json`. Read its existing hooks and the scripts they run. If one already registers `claude --resume` through OSC 7577, do not add another. Tell the person instead.
4. Back the file up as `settings.json.bak-<date>`. Append this entry to the `hooks.SessionStart` array, creating the array if needed. Keep every existing hook. Replace `<Herdr home>` with the absolute path, and use the installed folder name if you had to rename it.

   ```json
   {
     "matcher": "^(startup|resume|clear|compact|fork)$",
     "hooks": [
       { "type": "command", "command": "python3 -I '<Herdr home>/mods/session-restore/claude-hook.py'", "timeout": 5 }
     ]
   }
   ```
5. Check that the file is still valid JSON with `python3 -m json.tool <file> >/dev/null`. Compare it with the backup in a script that only reports whether they match once the new entry is left out. The settings can hold credentials, so never print the file or a diff of it. If a check fails, restore the backup.
6. Tell the person that conversations started before this are not registered until they are reopened or `/clear` is used.

### How it works

- On each session start the hook finds its parent `claude` process and writes an OSC 7577 sequence (Program Resume Protocol 0.5) to that process's terminal. The sequence holds the process ID, the working directory and the command `claude --resume <id>`, signed with the terminal's `OSC7577_TOKEN`. When Core loses the terminal, it runs that command there instead of opening a shell. When Claude Code exits normally, Core removes the registration.
- Subagents and non-interactive runs (`claude -p`) are not registered. To recognize the latter, the hook looks for `-p` or `--print` in the arguments of the `claude` process and reads `sessions/<pid>.json` under `CLAUDE_CONFIG_DIR` or `~/.claude`.
- Outside Herdr the hook does nothing. Inside Herdr, when it cannot register a conversation, it appends a line with the time and the reason to `${XDG_STATE_HOME:-~/.local/state}/herdr-mods/session-restore.log`. It never writes the token there. It always exits 0 and prints nothing, because Claude Code adds a `SessionStart` hook's output to the conversation.
- It makes no network requests.

### Limits

- A terminal opened before Core provided `OSC7577_TOKEN` has no token. The hook only logs that. Open a new terminal.
- Launch options such as `--model` are not restored.
- A terminal with keep turned off is not brought back, so neither is its conversation.

### Moving from v0.1.6 or v0.1.7

Those versions used the layout block on Linux too. From v0.1.8 the block does nothing there.

1. Back up each personal layout that has the `status-session-restore` block, then remove the block.
2. Replace the files in `mods/session-restore/` and update `.herdr-mods-version`.
3. Add the hook as described in [Installing](#installing).
4. `session-restore.json` and `session-restore.json.previous` in the Herdr home are no longer used on Linux. Ask before deleting them.

### Removal

Back up Claude Code's `settings.json` and remove only the hook whose command runs `claude-hook.py` from the folder you are removing. Keep every other hook, including one the person set up to register `claude --resume` themselves. If no hook runs that file, leave the settings alone. Check the result as in step 5 of [Installing](#installing), then remove the mod folder. In the opposite order, every session start reports a hook error. Ask before deleting `session-restore.log`.

## Windows

### Requirements

- Herdr App 0.1.21+, Core 0.1.23+ and Node.js 24+. Check `herdr-app --version`, `hc --version` and `node --version`. Check the intended agent CLI is available in the restored shell. Report missing requirements before copying files.
- Codex CLI needs local thread writer locks and a compatible state SQLite database. The helper reads them under `CODEX_HOME` or `~/.codex`. It expects a separate CLI process under each terminal. A shared daemon or a different storage format can prevent identification.
- On Windows the helper runs Windows PowerShell with CIM and queries Restart Manager through `FileOwners.cs`. PowerShell must allow the local script and Add-Type.
- Explain automatic command submission and the local file access below to the person before installing. The mod makes no direct network requests. Each resumed agent uses its usual settings.

### Installing

Follow AGENTS.md in the Herdr home. Copy only `mods/session-restore/` under the same path there. Write the installed tag to `.herdr-mods-version`. Back up any personal layout you edit. Clone a shipped layout first. Add this child once to the status row or another row in the active layout. The all-in-one bundle already includes it.

```json
{ "id": "status-session-restore", "type": "block", "size": { "px": 0 }, "content": { "mod": "session-restore" } }
```

There are no keys. Keep one active tracker per home. If the destination is taken, preserve the original and use a free folder name. Change the layout's mod name, the helper path `mods/session-restore/` and the snapshot filename `session-restore.json` in main.js to match. Check for existing snapshot files before installing a new copy. Preserve the original snapshot names during an update.

### How it works

- The zero-width block checks local spaces, tabs, panes and focus every three seconds while its layout is active. It writes changes atomically to `session-restore.json` in the Herdr home. This file contains local paths, names, process and conversation IDs. Keep it private. Switching layouts or closing the app stops tracking.
- On a change of terminal, process or agent, and every minute, Node matches process ancestry and open thread lock files against saved Codex CLI sessions. When one process owns several conversations, a unique name in its terminal title can disambiguate them. Claude Code needs a matching PID and sessionId in `sessions/<pid>.json` under `CLAUDE_CONFIG_DIR` or `~/.claude`.
- Recovery requires the same terminal address, creation time, space, tab and pane with a different shell PID. The mod checks for an already active session and uses `hc get` and `hc read` to check the foreground shell and its prompt. Custom prompts may be unrecognized. The mod waits up to 30 seconds for the recovery checks. Remote terminals and missing panes are skipped.
- Before sending a command, the mod saves the previous snapshot to `session-restore.json.previous` and records the attempt for this process. It checks the shell again and uses `hc send` to submit `codex resume --cd . <UUID>` or `claude --resume <UUID>`. If recovery fails, check the previous snapshot and resume manually.

### Removal

Remove the layout block first and then the mod folder. Ask before deleting the two snapshot files from the Herdr home.

## Done when

Run `herdr-app check mods/session-restore` from the Herdr home.

- **Linux:** the new `SessionStart` entry is in Claude Code's settings and the earlier hooks are unchanged. Start a new `claude` in a Herdr terminal. No hook error appears and `session-restore.log` gets no new line. From a clone of this repo, `python3 -I session-restore/hook_test.py` prints `ok`.
- **Windows:** check `herdr-app status` after switching layouts. Verify that each identified terminal in the snapshot has the intended session ID. Opening the window twice should never submit two commands for one recovery.

Use an isolated Core for restart tests.

Linux testing used Core 0.1.23, Claude Code 2.1.358 and Codex CLI 0.180.0 in an isolated Core on Ubuntu. After the process holding the terminal was killed, Core reopened the same Claude Code conversation through this hook, and the same Codex conversation without it. After a normal `/exit`, the Claude Code registration was gone. A full PC reboot with this hook remains unverified.

Windows testing used Herdr App 0.1.21, Core 0.1.23, live Codex CLI 0.180.0 session discovery and a mock agent in an isolated restart test. A full PC reboot and Claude Code resumption on Windows remain unverified.
