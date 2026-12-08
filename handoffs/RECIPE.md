# Handoffs

A popup that lists your handoff documents (`~/.claude/handoffs/<repo>/*.md` and `~/.claude/handoffs/*.md`), newest first. Pick one and your agent starts in a new tab, in that repo's folder, asked to read the document and carry on. Or read the whole document first, in a Viewer pane beside the one you were in.

![Handoffs](preview.png)

## What you see

- A popup at the top of the window, 40px down, 760px wide, up to 80% of the window height. Its background is `popover`, with 18px padding, a 10px gap and 13px text.
- **Header:** `Handoffs  (N)` (15px, semibold, `foreground`), N being the number of documents listed.
- **Filter box:** 36px tall, radius 9, 1px `accent` border, `background` fill, placeholder `Resume from a handoff: filter by repo, file or title…`. It has focus as soon as the popup opens.
- **List:** shows at most 7 rows (308px), rows 44px tall, radius 7, 10px side padding, two lines 2px apart. Each row:
  - **First line:** the document's first `# ` heading across the whole row (`foreground`, truncates; cut at 160 characters), or the file name when it has none. A leading `<repo>: ` or `<repo> ` is dropped, since the repo is on the second line.
  - **Second line** (11px `dim`, truncates), joined with ` · `: the repo folder name (left out for a shared document directly in `~/.claude/handoffs`), the file name (when a heading was shown), `folder not found` when the repo's folder wasn't found (see below), and when the file was last changed: `just now`, `12m ago`, `3h ago`, `5d ago`.
  - **The selected row** ends with two buttons: `Read` (`Ctrl+O`) and `Resume` (`Enter`). `Read` is left out when the Viewer mod isn't installed (see below).
  - **Buttons:** 24px tall, radius 6, 8px side padding, 1px `border`, `background` fill, `raised` on hover, an 11.5px `foreground` label and its key in 10.5px `dim`, as in the Projects and Installed mods.
  - The selected row and the hovered row have the `hover` background. Hovering a row selects it, so the preview and the buttons follow the pointer, as in Installed.
- **Preview** of the selected document, below the list: 270px tall whatever it holds, a 1px `border` line on top, 10px side and top padding, 4px gap. Empty when nothing is selected.
  - The first paragraph after the `# ` heading (12px `foreground`, 18px lines, at most 5 lines): headings skipped, lines joined with spaces, markdown left as is, absolute paths (`/…` and `~/…`, not web addresses) shortened to `…/<file>`, cut after 400 characters with `…`.
  - The `## ` headings, one per line (11.5px `dim`, truncated), at most 6, then `+N more` (11px `dim`).
- When nothing is listed: `Scanning…`, `No handoff matches`, or `No handoff documents in <folder>`.
- **Footer** (11px, `dim`): `↑↓ move · Enter resume in a new tab · Ctrl+O read in a viewer pane · Esc close`, starting with `Scanning… · ` while documents are read. The `Ctrl+O` part is left out when the Viewer mod isn't installed.

## How it behaves

- **Order:** newest change first, at most 100 documents. Folders starting with `.` are skipped.
- **Filter:** split what you typed on whitespace. A row stays if every word appears, ignoring case, in its repo, file name or heading. Typing moves the cursor to the first row.
- **Cursor:** ↑/↓ move it and wrap around at both ends.
- **Enter or a click** closes the popup, then runs `terminal.open {argv: [...agent, "<document path> 를 읽고 이어서 진행해 주세요."], folder, place: "tab", name: "resume <repo>"}` (`resume handoff` for a shared document).
  - **agent:** `agent` in `<Herdr home>/herdr-mods.json` (a non-empty list of strings, as the Installed mod reads it), else `["claude"]`.
  - **folder:** a folder named like the repo directly under one of the `roots` in `<Herdr home>/projects.json` (the Projects mod's file), in the order they are listed. A shared document, or a repo named like your home folder, opens in home. Not found: home, and the row says `folder not found`.
- **Ctrl+O or the row's `Read` button** closes the popup and shows the document in a Viewer pane, the way the Viewer mod shows a clicked file:
  - The pane the popup opened over is `focused()`, read before the popup closes.
  - If that tab already has a Viewer pane (`panes()` with `mod: "viewer"` on the same tab), `setShared("viewer.show", {tab, target: <document path>, kind: "markdown", line: null, n: Date.now()})` and it switches to the document.
  - Otherwise `pane.split {direction: "right", pane: <focused pane>, mod: "viewer", props: {target, kind: "markdown", line: null, tab}}`.
  - The Viewer rereads markdown every 2 s, so a document that is still being written stays current.
  - Only when `<Herdr home>/mods/viewer/mod.json` exists; otherwise the key does nothing and the button and footer hint are hidden. Nothing happens when no tab is focused.
- **The `Resume` button** does what Enter does. Pressing a button doesn't also act on the row under it (`on_mouse_down` + `on_click` with `stop_propagation`).
- **Esc** closes the popup.
- **Opening:** no key is bound. `ctrl-shift-h` is free in Herdr's default keys; add `{ "global": { "ctrl-shift-h": "mod.open:handoffs" } }` to your `keys.json`, or use `mod.open {"name":"handoffs"}` with the name the mod was installed under.

## Built from

- **`mod.json`:** `place: "none"`, title `Handoffs`, and the overlay `{ "kind": "popup", "at": "top", "offset": 40, "width": 760, "height": 0.8 }`.
- **The folder:** `HANDOFFS` in `main.js`, `.claude/handoffs` under `home()` on every platform.
- **Listing documents** (`fs/promises` has no `stat`, so the change time comes from a command, 10 s each):
  - Linux: `find <folder> -mindepth 1 -maxdepth 2 -type f -name '*.md' -printf '%T@\t%p\n'`.
  - macOS: BSD `find` has no `-printf`, so the same `find` runs `-exec stat -f '%m%t%N' {} +`.
  - Windows: PowerShell `Get-ChildItem -LiteralPath '<folder>' -Filter *.md -File -Recurse -Depth 1`, printing Unix seconds and the full path. The path goes inside the script as a quoted literal, with `'` and curly quotes doubled.
- **Finding folders:** `exists(<root>/<repo>)` from the mod's `fs/promises`.
- **The platform:** `window()` is null outside a window (`herdr-app check`), so the platform is told from `home()`: a drive letter (`C:`) means Windows.
- **`herdr`:** `home()`, `appHome()`, `readTextFile`, `exec`, `run("terminal.open")`, `props().overlay`, `closeOverlay`, `theme()`, and for reading `focused()`, `panes()`, `setShared("viewer.show")`, `run("pane.split")`.
- **The Viewer mod** (`viewer/` in this repo) shows the document. `VIEWER` (its install name, `viewer`) and `VIEWER_SHOW` (the shared key its panes watch, `viewer.show`) in `main.js` follow its `link.js`. Whether it's installed is read once with the scan.
- **`gpui-base`:** `InputState`/`Input` for the filter, `ScrollHandle` for the list.
- **What it reaches:** no network. It reads the handoff documents, `projects.json`, `herdr-mods.json` and the Viewer's `mod.json`, and never writes files. Reading sets the shared `viewer.show` value.

## Watch out

- Popups size to their content. Give the list a definite height (`min(7, rows) × 44`), or it collapses to 0. The preview has a fixed height so moving the cursor doesn't resize the popup.
- The heading, first paragraph and `## ` headings all come from the one read of each document while scanning (`stripRepo`, `summaryOf`, `sectionsOf`); the preview reads nothing.
- Focus the input in `init` and once more 600ms later. Opening the overlay can take focus back from the first call.
- `fs/promises` refuses paths outside the home folder, so a root outside it never matches and those repos open in home.
- A repo folder is looked for only one level under each root. A repo that is itself a root, or sits deeper, opens in home with `folder not found`.
- Reading needs the Viewer installed as `viewer`. Installed under another name, the popup doesn't see it (no `Read` button) and wouldn't find its panes: change `VIEWER` to that name. `viewer.show` stays, as the Viewer's own code fixes that key.
- Read `focused()` before `closeOverlay`, so the Viewer opens beside the pane the popup was opened over.
- When a layout terminal block has focus, `focused().pane` is null and `pane.split` without a pane fails, as it does for the Viewer's own clicks.
- The prompt is Korean, as the documents it reads are.
- Tested on Linux. The macOS and Windows listings are written but untested.

## Done when

- `herdr-app check mods/handoffs` passes.
- The bound key (or `mod.open:handoffs`) opens the popup with the filter focused, the newest document first.
- Type part of a repo name and press Enter: a new tab named `resume <repo>` opens in that repo's folder, and the agent starts reading the document.
- A document directly in `~/.claude/handoffs` opens in home, with a blank repo column.
- With the Viewer installed, Ctrl+O on a row opens a Viewer pane to the right of the pane you were in, showing that document. Ctrl+O on another document from the same tab switches that pane to it instead of opening a second one.
- Without the Viewer, the row has only `Resume` and the footer has no `Ctrl+O`.
