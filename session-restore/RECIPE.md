# Session Restore

When Herdr Core brings back a local terminal after a reboot or Core loss, this mod can reopen its saved Codex CLI conversation in the same pane. Claude Code support depends on the CLI publishing a matching per-process session file. Core owns the spaces, tab names, pane splits and working directories. The mod relies on those surviving and resumes the conversation. Processes and in-flight tasks still end when the machine shuts down.

## Requirements

- Windows or Linux, Herdr App 0.1.21+, Core 0.1.23+ and Node.js 24+. Check `herdr-app --version`, `hc --version` and `node --version`. Check the intended agent CLI is available in the restored shell. Report missing requirements before copying files.
- Codex CLI needs local thread writer locks and a compatible state SQLite database. The helper reads them under `CODEX_HOME` or `~/.codex`. It expects a separate CLI process under each terminal. A shared daemon or a different storage format can prevent identification.
- On Windows the helper runs Windows PowerShell with CIM and queries Restart Manager through `FileOwners.cs`. PowerShell must allow the local script and Add-Type. Linux needs access to the user's process tree and file descriptors in `/proc`.
- Explain automatic command submission and the local file access below to the person before installing. The mod makes no direct network requests. Each resumed agent uses its usual settings.

## Installing

Follow AGENTS.md in the Herdr home. Copy only `mods/session-restore/` under the same path there. Write the installed tag to `.herdr-mods-version`. Back up any personal layout you edit. Clone a shipped layout first. Add this child once to the status row or another row in the active layout. The all-in-one bundle already includes it.

```json
{ "id": "status-session-restore", "type": "block", "size": { "px": 0 }, "content": { "mod": "session-restore" } }
```

There are no keys. Keep one active tracker per home. If the destination is taken, preserve the original and use a free folder name. Change the layout's mod name, the helper path `mods/session-restore/` and the snapshot filename `session-restore.json` in main.js to match. Check for existing snapshot files before installing a new copy. Preserve the original snapshot names during an update.

## How it works

- The zero-width block checks local spaces, tabs, panes and focus every three seconds while its layout is active. It writes changes atomically to `session-restore.json` in the Herdr home. This file contains local paths, names, process and conversation IDs. Keep it private. Switching layouts or closing the app stops tracking.
- On a change of terminal, process or agent, and every minute, Node matches process ancestry and open thread lock files against saved Codex CLI sessions. When one process owns several conversations, a unique name in its terminal title can disambiguate them. Claude Code needs a matching PID and sessionId in `sessions/<pid>.json` under `CLAUDE_CONFIG_DIR` or `~/.claude`.
- Recovery requires the same terminal address, creation time, space, tab and pane with a different shell PID. The mod checks for an already active session and uses `hc get` and `hc read` to check the foreground shell and its prompt. Custom prompts may be unrecognized. The mod waits up to 30 seconds for the recovery checks. Remote terminals and missing panes are skipped.
- Before sending a command, the mod saves the previous snapshot to `session-restore.json.previous` and records the attempt for this process. It checks the shell again and uses `hc send` to submit `codex resume --cd . <UUID>` or `claude --resume <UUID>`. If recovery fails, check the previous snapshot and resume manually.

## Done when

Run `herdr-app check mods/session-restore` from the Herdr home and check `herdr-app status` after switching layouts. Verify that each identified terminal in the snapshot has the intended session ID. Use an isolated Core for restart tests. Opening the window twice should never submit two commands for one recovery.

Windows testing used Herdr App 0.1.21, Core 0.1.23, live Codex CLI 0.180.0 session discovery and a mock agent in an isolated restart test. Ubuntu on WSL covered process discovery and simulated recovery. A full PC reboot, a live Linux Herdr restart and Claude Code resumption remain unverified.

## Removal

Remove the layout block first and then the mod folder. Ask before deleting the two snapshot files from the Herdr home.
