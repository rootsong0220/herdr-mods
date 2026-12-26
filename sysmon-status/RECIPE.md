# Sysmon status

Herdr's shipped main layout with a live CPU and memory meter at the right end of the status bar. You see how busy the machine is while your agents work, without opening another window. Works on Linux and Windows.

![Sysmon status](preview.png)

## Requirements and installation

- Linux needs read access to `/proc/stat` and `/proc/meminfo`. The meter runs entirely inside Herdr.
- On Windows, check that `node --version` works from Herdr’s environment. Node 22+ is recommended, as for Viewer. No npm packages are needed.
- On macOS, omit the mod and its layout.
- Copy the entire `mods/sysmon` folder, including `sample.mjs`, and `layouts/sysmon-status.json`. If you rename the mod, update the layout’s `mod` field and the `/mods/sysmon/sample.mjs` path in `main.js` to match.

## What you see

- Everything above the status bar is the shipped `main` layout (0.1.16), unchanged: sidebar with spaces and agents, tabs, the active tab's panes, and the hidden files/changes panel.
- The status bar (28px tall) is a row of two blocks:
  - left, taking the rest of the width: the shipped `workspace-status` (machine, branch, agent count, palette hint);
  - right, 300px: the `sysmon` segment.
- The `sysmon` segment uses the chrome background (`chrome`), a 1px top border (`border`), 11.8px text, 12px side padding and a 14px gap. Its contents sit at the right end. It has two meters, CPU then MEM. Each meter has:
  - the label (`CPU` / `MEM`);
  - a bar 48×6px, radius 3, track `border`, fill `accent`;
  - the value, right-aligned in a fixed-width box: CPU `37%` in 32px, MEM `13.7/30.3G` (used/total GiB, one decimal) in 68px.
- Text color follows the value: `muted` below 75%, `foreground` from 75%, `blocked` from 90%. At 90% and above, the bar fill also turns `blocked`.
- Before the first reading the value shows `--` and the bar is empty in `dim`. CPU shows `--` until the second reading, about 2 s after opening on Linux or 5 s on Windows.

## How it behaves

- It refreshes every 2 s on Linux and every 5 s on Windows. The bar width animates to the new value over 400ms.
- Nothing is clickable and it has no keys.
- Agent status doesn't affect it. The rest of the status bar behaves like the shipped one.
- If sampling fails, the meters show `--`. CPU needs two successful readings to recover.

## Built from

- **Layout:** `layouts/sysmon-status.json` is a clone of the shipped `main`. The only change is the `status` node, which becomes a row:
  `status [row, 28px]` → `status-base [block] mod:workspace-status`, `status-sysmon [block, px 300] mod:sysmon`.
- **Shipped mods used:** `workspace-chrome`, `spaces`, `agents`, `tabs`, `pane`, `files`, `changes`, `workspace-status`.
- **`mods/sysmon`:** a `View`.
  - `init` starts a timer and samples immediately. Each tick skips a sample still in progress and calls `cx.notify()` after a new sample.
  - CPU % = 100 × (1 − Δidle / Δtotal) between two readings across all cores.
  - Linux reads both files with `readTextFile`. On the first `cpu` line of `/proc/stat`, idle includes iowait and total sums the first eight fields (user through steal). The kernel already counts guest and guest_nice in user and nice. Memory used is `MemTotal − MemAvailable` from `/proc/meminfo`.
  - Windows runs `node sample.mjs` via `exec` with a 4 s timeout. The helper sums CPU times from `node:os` and reports physical memory used as `totalmem() − freemem()`. It returns JSON with memory values in KiB.
  - The bar fill uses `.transition("width", 400)`.
- Neither platform needs PowerShell, `hc` or network access.

## Watch out

- Give each value a fixed width. Otherwise the bars jump sideways whenever the number of digits changes, because the segment is right-aligned.
- Every `cx.notify()` redraws the whole window. Keep the interval at 2 s or longer, and animate with `.transition` rather than a faster timer.
- It reads the machine the app runs on. A space on another machine (`machine`) still shows local numbers.
- 300px fits `100%` and `30.3/30.3G` at the default zoom. Widen the block for machines with over 99 GiB.

## Done when

If the mod was renamed on install (its name was taken), use the installed name below.

- `herdr-app check mods/sysmon` passes, and `layout.switch {"name":"sysmon-status"}` shows the meters at the bottom right.
- On Linux, within 4 s of switching, CPU shows a percentage and MEM's used matches `free -h`'s total minus available.
- On Windows, check for a CPU percentage after the second reading and compare memory with Task Manager. If both values stay blank, check the Node path and run `node mods/sysmon/sample.mjs` from the Herdr home.
- While the numbers change (`9%` ↔ `37%`), the bars stay in place.
