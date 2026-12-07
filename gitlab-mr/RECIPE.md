# GitLab MR

A popup, or a panel beside your panes, for the GitLab merge requests waiting on you: the open ones where you're a reviewer and the open ones you opened, from every project, and the merged or closed ones the same way when you switch the list to them. Open one to read it, check its pipeline, look through its commits and diffs, answer and resolve its discussion threads, approve it, and merge, rebase or close it, without going to the browser. Every call goes through `glab api`, so glab keeps the login and the host.

## Requirements

- **glab** (the GitLab CLI) on the `PATH` Herdr was started with, logged in to your GitLab. The response shapes were taken with glab 1.53 from GitLab 19.5.
- **The login must reach Herdr.** `exec` runs glab with the environment Herdr itself was started with. A token kept only in a shell's `GITLAB_TOKEN` (set in a terminal, or by a tool that wraps your shell) is not there when Herdr was started from the desktop, and every call fails with `GitLab refused the login · 401 Unauthorized`. Fix it one of two ways:
  - `glab auth login --hostname <host>` stores the token in glab's own config (`~/.config/glab-cli/config.yml`), which Herdr's glab reads. The `Log in` button on that error runs it for you in a new tab (see Logging in). `glab auth status` saying `No token provided in configuration file` means the token lives only in the environment.
  - Or start Herdr from an environment that has `GITLAB_TOKEN`.
- **The host.** Outside a repo, `glab api` talks to glab's default host (`glab config get host`, `gitlab.com` unless changed). For any other GitLab, write `<Herdr home>/herdr-mods.json`: `{ "gitlab_host": "gitlab.example.com" }`, or type it in the login box's host field (see Logging in), which writes it there. The mod passes it to glab as `GITLAB_HOST`, by running `env GITLAB_HOST=<host> glab api …` (`exec` has no environment option). `glab api --hostname` refuses a host with a port (`invalid hostname`, still in glab 1.116), while `GITLAB_HOST` takes `host:port`. On Windows, which has no `env`, the mod keeps `glab api --hostname <host>`, so a host with a port doesn't work there: use the host's name without the port when the API also answers there, or make it glab's default host with `glab config set -g host <host:port>`. Whether glab talks http or https to the host comes from its config (`api_protocol` under the host).
- Herdr 0.1.20 (built and tried there; older versions not checked). Optional: an agent CLI for "Hand to agent" (`claude` by default, or `agent` in `herdr-mods.json` as the Installed mod reads it).

## What you see

A popup at the top of the window, 40px down, 940px wide, up to 85% of the window height, `popover` background, 18px padding, 10px gap, 13px text. Buttons are as in Handoffs: 24px tall, radius 6, 1px `border`, `background` fill, `raised` on hover, an 11.5px label and its key in 10.5px `dim`.

### The list

- **Header:** `Merge requests  (N)` (15px semibold), and the repo path in a small `hover` chip while the repo filter is on.
- **State:** three buttons under the header, `Open | Merged | Closed` (24px, radius 6, 12px; the chosen one `foreground` on `hover`, the others `dim`). A click or Ctrl+[ / Ctrl+] (previous / next) reads the list again in that state. The keys work wherever the list is on screen (also side by side with an MR open), except while a reply box or a host field has the keyboard. The choice lasts as long as the popup or panel.
- **Filter box:** as in Handoffs (36px, radius 9, `accent` border), placeholder `Filter by project, title, branch or author…`, focused when the popup opens.
- **State badge** (in a row and in an MR's header): the MR's state as a word, 10.5px, 1px border and text in one colour, radius 5, 6px padding: `Open` (`ansi2`), `Draft` (an open draft, `dim`), `Merged` (`ansi5`), `Closed` (`blocked`), `Locked` (GitLab merging it, `ansi3`). Any other state shows as GitLab sent it, `dim`.
- **Merge status words** (`detailed_merge_status`, in a row and on the Overview): `mergeable` Ready to merge, `conflict` Has conflicts, `need_rebase` Needs a rebase, `ci_must_pass` Pipeline must succeed, `ci_still_running` Pipeline running, `discussions_not_resolved` Unresolved threads, `not_approved` Needs approval, `draft_status` Draft, `blocked_status` and `merge_request_blocked` Blocked by another MR, `checking`/`unchecked`/`approvals_syncing`/`preparing` Checking…, `jira_association_missing` Needs a Jira issue, `requested_changes` Changes requested, `status_checks_must_pass`/`external_status_checks` External status checks must pass, `security_policy_violations`, `commits_status`, `merge_time`, `locked_paths`, `locked_lfs_files`, `title_regex` in plain words too. A value not in this list shows as it came.
- **Rows:** 44px, at most 9 shown, two lines:
  - the state badge, then the MR title;
  - `group/project!12 · source → target · author · review requested · 3h ago` (11px `dim`), parts left out when they don't apply. (A draft shows in the badge.)
  - On the right, the merge status in words (11px; `ansi2` when `mergeable`, `dim` otherwise), only while the MR is open.
- The selected and hovered rows have the `hover` background; hovering selects.
- **Empty or broken:** `Loading…`; `No open merge requests where you're a reviewer or the author`; `No merge request matches` (or `… in <repo>`). A failed load shows a box with a 1px `blocked` border: a title (`glab not found`, `GitLab refused the login`, `Can't reach GitLab`, `Not found`, `GitLab said no`, `glab failed`), glab's or GitLab's message as it came, and for the first three, what to do (install glab; `Log in` running `glab auth login`, which keeps the token in glab's config / `GITLAB_TOKEN` / `gitlab_host`; check the network and host). The login box (host field and `Log in` button, l) shows for `GitLab refused the login` and for `Can't reach GitLab`, since an unreachable GitLab is often the wrong host or a missing port; see Logging in. `Can't reach GitLab` also covers a host glab won't take (`invalid hostname`, as `--hostname` says to a port on Windows) and TLS failures (`x509:`, `certificate`, `tls:`), which point at a wrong host or port too. When the list's two reads fail differently, the box shows the one it can fix (login or reach) first.
- **Footer:** `↑↓ move · Enter open · Ctrl+[ Ctrl+] Open/Merged/Closed · Ctrl+R only the focused pane's repo · Esc close`, or `l log in · r try again · Esc close` (with `↑↓ move · Enter open` before Esc when MRs are listed) while the list shows the login box.

### A merge request

- **Header:** a `← Back` button (Esc), the state badge and the title (15px semibold), then `group/project!12 · source → target · author` (11.5px `dim`). Back takes one step, as Esc does (see Keys), so it also leaves a log, a diff or a commit; the button stays in the header on those screens.
- **Banner:** a write GitLab accepted shows its result under the header: 28px, radius 6, `hover` fill, 1px border and text in `ansi5` for `Merged`, `blocked` for `Closed`, `ansi2` for the rest (`Approved`, `Reopened`, `Set to merge when the pipeline succeeds`, …). It stays until the next action on the MR (another write, r, Esc, opening an MR), and only on the MR it came from. After a merge the MR is read again, so the badge turns to `Merged` too.
- **Tabs:** `Overview`, `Pipeline <status>`, `Commits <n>`, `Changes <n files>`, `Discussions <n>`. Discussions shows `open/total` in `blocked` while any thread is unresolved. The current tab has the `hover` background; a click switches.
- **Body:** 470px tall whatever it holds, under a 1px `border` line.
- **Message line** (12px): `Merging…` while a write runs; then `<Action> failed: <GitLab's message>` in `blocked` if GitLab refused it (a write that worked goes to the banner instead). `Some of it didn't load: …` when one of the reads failed.
- **Footer:** the keys of the current tab (below), or `l log in · r try again · Esc back` when the MR didn't load because the login was refused.

**Overview:** label/value rows (labels 120px `dim`): Branches, Author, Reviewers, Approvals (who approved, `N more needed`, `you approved`), Merge status (`detailed_merge_status` in words, `has conflicts`, `draft`, `merge_error`; only while the MR is open, since a merged or closed MR has `not_open` there and the badge already says it), Pipeline (`status (#id)`). Then the buttons: `Approve`/`Unapprove` (a), `Merge…` (m), `Rebase` (b), `Close…`/`Reopen` (c), `Open in browser` (o), `Hand to agent` (g). Approve, Merge and Rebase are shown only while the MR is open. Comments, replies, Resolve/Unresolve and job Retry stay available on a merged or closed MR, since GitLab allows them there. One check decides both a button and its key: Approve needs the MR open and `user_can_approve` not false (Unapprove only that you approved), Merge needs it open and `user.can_merge` not false, Rebase needs it open, Close/Reopen needs it `opened` or `closed`. A button that fails its check is drawn `dim` and does nothing, and its key does nothing either. Nothing acts while the MR itself failed to load. Under them, the description rendered as markdown (`TextView.markdown`: headings, lists, code blocks, tables, links; selectable). GitLab's relative links and images (`/uploads/…`, `/-/…` under the project, other `/…` under the host) are made absolute from the MR's `web_url` first: in `[x](…)`, `[x](<…>)`, reference definitions `[x]: …` and HTML `src=`/`href=`, but not inside fenced code blocks (``` or ~~~) or inline code, which stay as written. A link opens with TextView's own URL opening (the browser).

- **Merge…** opens a row with an `accent` border: `☑/☐ Squash` (s), `☑/☐ Delete source branch` (d), `☑/☐ When pipeline succeeds` (w), `Merge` (Enter), `Cancel` (Esc). The boxes start from GitLab's values: `squash` or `squash_on_merge`; `force_remove_source_branch`, else `should_remove_source_branch`; and when-pipeline-succeeds if `merge_when_pipeline_succeeds` is already on or the head pipeline is still running (`created`, `waiting_for_resource`, `preparing`, `pending`, `running`, `scheduled`).
- **Close…** opens a row with a `blocked` border: `Close !12 without merging?`, `Close` (Enter), `Cancel` (Esc).
- Opening either row records the MR's project id, iid, `sha` and `state` as shown. Enter sends the action for that MR: Merge sends the recorded `sha`; Close sends only `state_event=close` and uses the `sha` just for the comparison below. Nothing is sent, and the row closes with `The merge request changed since you asked: check it and confirm again` on the message line, if since the row opened a refresh changed the `sha` or the state, the MR's last read failed, or the action's check (above) no longer passes. Reopen doesn't ask.

**Pipeline:** `Pipeline #id <status>` (`ansi2` success, `blocked` failed, `working` while active) with an `Open` button, then one 30px row per job in stage order (stage 110px `dim`, name, status, duration). The selected row shows `Log` (Enter) and `Retry` (t) in a 150px slot every row keeps, so the columns don't move. `No pipeline` when the MR has none.

- **Log:** `stage / name · status · last 200 lines` with `Retry` and `Open`, then the job's log in the terminal font (`settings().font_family`, 12px), scrolled to the end.

**Commits:** short SHA (`accent`, terminal font), title, author, age. Enter or a click opens the commit's screen:

- the short SHA, the title (semibold) and `Open in browser` (o, the commit's page); `author · local time (age) · full SHA` (11.5px `dim`); the rest of the message after the title, up to 120px tall and scrolling;
- its changed files from `GET projects/<project_id>/repository/commits/<sha>/diff?per_page=100`, in the rows Changes uses (path, `new`/`deleted`, `+added`, `-removed`, `Diff` on the selected row). Enter or a click shows that file's diff on the Changes diff screen; there `o` opens the file's place on the commit's page.
- `Loading…` while it's read; `Couldn't read the commit's changes: <message>` if that fails; `No changed files`.

**Changes:** path (`old → new` for a rename), `new`/`deleted`, `+added` (`ansi2`), `-removed` (`ansi1`), and `Diff` (Enter) on the selected row. A click on a row opens its diff too.

- **Diff:** the path, the counts and `Open in browser` (o), then the diff in the terminal font: old and new line numbers (40px each, `dim`), `+` lines `ansi2`, `-` lines `ansi1`, `@@` lines `ansi6`, the rest `foreground`. At most 3000 lines, then `N more lines: open it in the browser`. GitLab sends no text for a diff that's too large, binary or collapsed: the popup says so and offers the browser.

**Discussions:** the threads, 34px rows, at most 5 shown: a mark (`●` `blocked` unresolved, `✓` resolved, `·` not resolvable), the first author, the first line of the first comment, `path:line` for a line comment, and `+N` replies. Below the list:

- the selected thread's place (`path:line`, with `(outdated: on an earlier version of the diff)` or `(not in the current diff)` when no context is shown, or `On the merge request`), and `Reply` (Enter), `Resolve`/`Unresolve` (x, only for a resolvable thread), `New comment` (n);
- for a line comment found in the current diff, the two lines before and after it in the diff's colours, its own line on the `hover` background;
- every comment: `Name (username) · 2h ago` (11.5px `dim`) and its text rendered as markdown (`TextView.markdown`: headings, lists, code blocks, tables, links; selectable). GitLab's relative links and images (`/uploads/…`, `/-/…` under the project, other `/…` under the host) are made absolute from the MR's `web_url` first: in `[x](…)`, `[x](<…>)`, reference definitions `[x]: …` and HTML `src=`/`href=`, but not inside fenced code blocks (``` or ~~~) or inline code, which stay as written. A link opens with TextView's own URL opening (the browser); system notes (`changed this line in version 2`) as one `dim` line;
- while replying, under the thread: a 96px textarea with an `accent` border, `Send` (Ctrl+Enter) and `Cancel` (Esc). `New comment` puts the same box in place of the thread.

### As a panel

The same mod also runs as a block in a layout, a panel at the right of the panes that you show and hide with a key or a button. It tells the two apart by `props().overlay`: a popup has one, a layout block doesn't.

- **Size:** the block fills its column (`size_full`), `background` fill, 14px padding, 10px gap. You set the width by dragging the column's edge; the list and the MR body take the height that's left instead of the popup's 9 rows and 470px.
- **Side by side:** from 900px wide, the list stays on the left at 340px and the open MR shows on the right, after a 1px `border` line and 14px of space. With no MR open, the right side says `Pick a merge request on the left` (`dim`). Narrower, it's one screen at a time as in the popup.
- **Reading:** the list is read once, when the panel first shows. Herdr keeps a hidden block running and tells it nothing when it shows again, so there's no reload on show and no polling: the list header has a `Reload` button (r), and r reloads the list whenever the keyboard is on the panel itself and not in the filter. Side by side with an MR open, r there reloads the list and the MR together.
- **Keyboard:** the panel doesn't take the keyboard when it shows, so what you were typing in a terminal stays there. Clicking the panel gives it the keyboard, and clicking the filter gives it to the filter. Side by side with an MR open, keys typed in the filter or the list's host field stay with the list; anywhere else in the panel they go to the MR, except that l logs in from whichever side shows the login box and r reloads both (while the MR is still loading, l and r still serve the list's box).
- **Esc:** steps back as in the popup, but on the list it does nothing and goes on to Herdr: the panel is hidden with the layout command, not by the mod.
- **Hand to agent** opens the agent's tab without closing anything.
- **The layout node:** a hidden column at the right end of the row that holds your panes, with the mod in a block:

  ```json
  {
    "id": "gitlab-mr-panel", "type": "column", "hidden": true,
    "size": { "px": 720 }, "min": 480, "max": 1400,
    "children": [{ "id": "gitlab-mr", "type": "block", "content": { "mod": "gitlab-mr" } }]
  }
  ```

- **Showing it:** `layout.toggle {"id":"gitlab-mr-panel"}`. As a key, `{ "global": { "ctrl-shift-g": "layout.toggle:gitlab-mr-panel" } }` in `keys.json` (in place of the popup's `mod.open:gitlab-mr`, or on another key). For a button, give the tab bar mod you use a button that calls `run("layout.toggle", { id: "gitlab-mr-panel" })`.

## How it behaves

- **Who you are:** `GET user`. The list is two calls, merged by MR id and sorted by `updated_at`, newest first:
  - `merge_requests?scope=all&state=opened&per_page=100&reviewer_username=<you>`
  - `merge_requests?scope=created_by_me&state=opened&per_page=100`
  - Merged or Closed: the same two with `state=<merged or closed>&per_page=50&order_by=updated_at&sort=desc` in place of `state=opened&per_page=100` (the most recent 50 of each).
  - Coming back from an MR, the list selects that MR again (found by host and id, also after a reload, and even if the pointer passed over other rows meanwhile) and scrolls to it.
  - Switching the state drops a read for the old state that's still on its way.
- **Filter:** split on whitespace; a row stays if every word appears, ignoring case, in its reference, title, source branch, author username or name.
- **Ctrl+R** (Cmd+R on macOS): runs `git -C <focused pane's cwd> remote get-url origin`, takes the project path (`git@host:a/b.git`, `ssh://…/a/b`, `http(s)://host:port/a/b(.git)`) and keeps only MRs whose reference is that path. Again turns it off. Without a repo, a `dim` line says `The focused pane isn't in a git repo with an origin remote`.
- **Opening an MR** reads, at once: the MR, `/approvals`, `/commits?per_page=100`, `/diffs?per_page=100`, `/discussions?per_page=100`, then `projects/<head_pipeline.project_id>/pipelines/<head_pipeline.id>/jobs?per_page=100` (the MR's `project_id` when the pipeline has none: a pipeline run in a fork belongs to the fork). Each job keeps that project id for its log and retry. Added and removed lines are counted from each file's diff text.
- **Response shapes:** the lists, commits, diffs, discussions and jobs must be JSON arrays, the user, the MR and its approvals JSON objects. Anything else, an empty body included, is an error (`glab failed` with what came instead). Only a write may succeed with an empty body.
- **Threads:** a thread with only system notes (`added 1 commit`) is left out. Unresolved threads (any resolvable note not resolved) come first, then by the first comment's time. A line comment's place is `position.new_path` (else `old_path`) and `new_line` (else `old_line`); its context is looked up in the current diffs only when the note's `position.head_sha` is the MR's `diff_refs.head_sha`. The MR and `/diffs` are read in parallel, so a push landing between the two reads can still pair them wrongly; taking the diff from `/versions`, which names its own `head_sha`, would close that gap. A note made on an earlier push is marked outdated and shows no context, since its line numbers belong to that version.
- **Job log:** `GET projects/<the job's project id>/jobs/:job/trace`, last 200 lines, with the runner's `2026-…Z 00O+` prefixes, ANSI colours, `section_start/section_end` markers and `\r` progress rewrites taken out.
- **Writes** (one at a time per MR; another press for that MR while one runs is ignored, taken before the write starts). Each shows `<Action>…`, then GitLab's error as it came, or the result and a reload of the MR. The MR stays busy until the reload after a successful write has finished, so a second press can't act on the state from before it. A write is tied to the MR it started on: if you left that MR before the answer came, its message and reload don't reach the screen you're on now. A success then reloads the list right away if you're on it, or when you go back to it. When list loads overlap, only the latest one is shown.

  | Action | Call |
  |---|---|
  | Approve / Unapprove | `POST …/merge_requests/:iid/approve` with `sha` = the MR's `sha` as shown (GitLab refuses if newer commits came in) / `unapprove` |
  | Merge | `PUT …/merge` with `squash`, `should_remove_source_branch`, `auto_merge` and `merge_when_pipeline_succeeds` (both, see below), and `sha` = the MR's `sha` |
  | Rebase | `PUT …/rebase` (GitLab answers at once and rebases in the background: `r` to see the result) |
  | Close / Reopen | `PUT …/merge_requests/:iid` with `state_event=close` / `reopen` |
  | Retry a job | `POST projects/<the job's project id>/jobs/:job/retry` |
  | Reply | `POST …/discussions/:discussion/notes` with `body` |
  | Resolve / Unresolve | `PUT …/discussions/:discussion` with `resolved=true/false` |
  | New comment | `POST …/notes` with `body` |

  Strings go to glab as `-f key=value` (sent as written, a leading `@` included); booleans as `-F key=true`.
- **Drafts:** each reply box keeps its text per MR and thread until it's sent. Esc, switching tabs or threads, or a failed send leave the text in place; it's there when you press Reply again. Only a send GitLab accepted clears it, and only if the box still holds exactly the text that was sent: words typed while the send was on its way stay. Drafts last as long as the popup. They, and the busy mark of a running write, are kept per GitLab host and MR, so after a host change the same MR id on the new host starts with an empty box; the old host's drafts stay and come back if you switch back.
- **Hand to agent** (g): closes the popup and runs `terminal.open {argv: [...agent, "GitLab MR <ref> (<url>) 을 맡아 주세요. 미해결 리뷰 thread 와 pipeline 상태부터 확인해 주세요."], folder, place: "tab", name: "mr !12"}`. The folder is the project's last path part looked up as in Handoffs: a `projects.json` root of that name, or a folder of that name directly under a root; else home.
- **Logging in.** A `GitLab refused the login` box, on the list or on an MR that didn't load, has a `Host` field (28px tall, up to 260px wide and narrower when the box is, as in a side-by-side panel's 340px list; 1px `border`, placeholder `gitlab.example.com`, filled with the current `gitlab_host`) and a `Log in` button, also `l`, or Enter in the field. (The same error in a job log keeps the plain hint: run `glab auth login`, `GITLAB_TOKEN`, `gitlab_host`.)
  - The field's value is tidied first: spaces, a leading `http://` or `https://` and trailing `/` come off. A port stays: `glab auth login --hostname host:port` accepts it (glab 1.116), and the popup's calls pass it through `GITLAB_HOST`. On Windows they use `--hostname`, which refuses it; nothing stops the value, and glab's error is shown as it came (see The host). The scheme isn't kept: glab talks to the host with the `api_protocol` in its config (https unless set). For an http GitLab, answer http if glab's prompt asks, or set it with `glab config set api_protocol http --host <host:port>`.
  - It runs `terminal.open {argv: ["glab", "auth", "login", "--hostname", <host>], folder: home, place: "tab", name: "glab login"}`, without `--hostname` when the field is empty (glab then asks for the host). The popup stays open, and the keyboard moves from the field to the popup so the r that follows reloads.
  - At the same time the host becomes the one the popup calls (`GITLAB_HOST` on every `glab api`) and is written to `<Herdr home>/herdr-mods.json` as `gitlab_host` (an empty field takes the key out). The file is shared with other mods (`agent`), so it is read, only `gitlab_host` changes, and every other key stays. It is written with the text it was read as the expected content: a file changed in between is not overwritten. A file that isn't a JSON object isn't written either. In both cases the message line (on the list, under the error box; on an MR, the line above the footer) says `gitlab_host not saved: <why>` (`blocked`), and it stays there after a reload works, until the next Log in. Nothing is written when the value is unchanged, or under `herdr-app check`. The file is written back as `JSON.stringify(…, null, 2)`, so its own spacing and key layout aren't kept.
  - When the tidied host differs from the one in use, what was read from the old host goes: reads still on their way are dropped, an open MR closes, and the list empties to the login box and waits for r (or the next opening of the popup) to read the new host's list.
  - glab's own prompts in that tab show where to create a token and ask for it. glab stores it in its config (`~/.config/glab-cli/config.yml`), where Herdr's glab finds it on the next call. The popup never asks for the token: typed there, it would have to reach glab as a process argument, and `exec` has no stdin.
  - After the button, the box adds `Finish the login in the new tab, then press r here (or reopen this popup)` (`accent`). Nothing watches for the login to finish: r on the list (it reloads the list) or on the MR (it reloads the MR), or reopening the popup, reads again.
  - l and r work exactly while the login box is shown: on the list when any of its reads was refused (even if the other one listed MRs), on an MR when it didn't load for that reason. On the list they need the keyboard on the popup itself: in the filter they're letters. So while the list shows the login box the keyboard moves from the filter to the popup (Enter then opens the selected MR, ↑↓ still move), and back to the filter once a reload works. While the host field has the keyboard, letters, Ctrl+R included, are typing there, on the list and on the MR, whichever side of a panel the field is on.
- **Keys** in an MR (none while a reply box has the keyboard, except Ctrl+Enter and Esc):
  - Tab / Shift+Tab: next / previous tab. r: reload. o: open the MR in the browser (in a diff: that file).
  - ↑↓: move in Pipeline, Commits, Changes and Discussions.
  - Overview: a, m, b, c, g as above. In the merge row: s, d, w toggle, Enter merges. In the close row: Enter closes.
  - Pipeline: Enter log, t retry (in the log: that job). Commits: Enter the commit's screen, then ↑↓ and Enter a file's diff, o the commit's page. Changes: Enter diff. Discussions: Enter reply, x resolve or unresolve, n new comment.
  - Esc (or `← Back`) steps back: out of a reply box (keeping the text), a confirm row, a log or diff, a commit's file diff to the commit, a commit to the Commits list, the MR, then closes the popup (in a panel, the list ignores it: see As a panel). Each step back keeps the tab and the row selected before it. In a side-by-side panel, leaving the MR empties the right side and the list keeps its selection.
- **Opening:** no key is bound. `ctrl-shift-g` is free in Herdr's default keys and in `keymap/`: add `{ "global": { "ctrl-shift-g": "mod.open:gitlab-mr" } }` to your `keys.json`, or use `mod.open {"name":"gitlab-mr"}`. The panel opens with `layout.toggle` instead (see As a panel).

## Built from

- **`mod.json`:** `place: "none"`, title `Merge requests`, overlay `{ "kind": "popup", "at": "top", "offset": 40, "width": 940, "height": 0.85 }`. The overlay settings apply to `mod.open` only; a layout block names the mod with `content: { "mod": "gitlab-mr" }` and gets the block's size. The panel's width comes from the root's `on_size_change`.
- **`main.js`:** the view. **`logic.js`:** plain functions with no Herdr imports (list merging and filtering, remote parsing, thread order, diff rows and counts, line-comment context, log cleaning, stage order, error kinds, tidying a typed host and setting it in herdr-mods.json, the state badge's word and the merge status in words). `gitlab-mr/logic.test.mjs` next to `RECIPE.md` checks them, partly with response shapes taken from GitLab 19.5: `node gitlab-mr/logic.test.mjs`.
- **Errors:** `exec` rejecting with `No such file or directory (os error 2)` means glab isn't installed. Any other rejection is shown as it came, as `glab failed` (a reply longer than the system's argument limit fails this way, with `Argument list too long (os error 7)`, and keeps its text). Otherwise, from glab's stderr and the response body: `401`/`unauthorized` is the login, `dial tcp`/`connection refused`/`no such host`/timeouts the network, `404` not found, a body with `message` or `error` (string, list, or field map, joined) GitLab's own answer.
- **The web diff of one file:** `<MR web_url>/diffs#<SHA-1 of the file's new path>`, the anchor GitLab gives each file (`createHash` from `crypto`).
- **`herdr`:** `exec`, `home()`, `appHome()`, `readTextFile`, `writeTextFile` (gitlab_host), `focused()`, `settings()`, `theme()`, `props().overlay`, `closeOverlay`, `run("terminal.open")`, `checking()`, `window()?.platform` (env or `--hostname`). `cx.open_url` for the browser.
- **`gpui-base`:** `InputState`/`Input` for the filter, `TextareaState`/`Textarea` for replies, `ScrollHandle` for the scroll areas.
- **What it reaches:** GitLab, through glab only (Log in starts `glab auth login` in a terminal, where glab writes its own config). It reads `herdr-mods.json` and `projects.json`, runs `git remote get-url` for Ctrl+R, and writes nothing locally except `gitlab_host` in `herdr-mods.json` when you press Log in.

## Watch out

- Give every list a definite height (rows × row height) and the body a fixed one: popups size to their content and an unsized list collapses to 0. A panel block has a size, so there the list and the body are `flex_1` with `min_h(0)` instead.
- Key events from the filter and the reply box bubble up to the popup's own handler. Letter keys act only when no reply box is open. On the list, l and r act only with the keyboard on the popup's own handle, never in the filter. Side by side in a panel, the filter's and host field's keys go to the list even with an MR open, so typing there can't approve or merge.
- In a popup, focus the filter in `init` and again 600ms later: opening the overlay can take focus back from the first call. A panel does neither, and moves the keyboard between the filter and its handle only when it already has it. Opening an MR moves focus to the popup's own handle; going back returns it to the filter. A list showing the login box moves focus to the handle too, after each list read and in the 600ms refocus (unless the host field has it), so l and r aren't typed into the filter.
- A `TextareaState` can't be made while drawing: the reply box's state is made when Reply or New comment is pressed.
- The textarea's `submit` event is taken only with `secondary` set; Ctrl+Enter also sends from the key handler. Both can arrive for one press. The write takes the MR's busy slot before it starts, so the second is dropped.
- `merge_when_pipeline_succeeds` was renamed `auto_merge` in GitLab 17.11. Both are sent so the call works on either side of that, counting on GitLab's API ignoring a parameter it doesn't declare. Not yet run against a real merge.
- Pages: 100 MRs per list, 100 files, 100 threads, 100 commits, 100 jobs. `glab api --paginate` prints each page's array back to back (`][`), not one array, so following pages needs its own parsing.
- Diff text from `/diffs` has no `---`/`+++` header: every `+` or `-` line is a change.
- Leading spaces in diff and log lines are kept by GPUI's text layout; an empty line is drawn as one space so it keeps its height.
- The prompt for the agent is Korean, as in Handoffs.
- Tested on Linux only. The calls and the drawing are the same on macOS and Windows; nothing there was run.

## Done when

- `herdr-app check mods/gitlab-mr` passes, and `node gitlab-mr/logic.test.mjs` prints `ok`.
- With glab logged in where Herdr can see it, the bound key opens the list with your review requests and your own open MRs, newest first. Typing narrows it; Ctrl+R in a repo's pane keeps that repo's.
- Without glab, or with no login, or with the host unreachable, the list shows the matching box and what to do.
- With the login refused, the box has the host field filled with `gitlab_host`; Log in opens a `glab login` tab for that host and writes `gitlab_host` to `herdr-mods.json` without dropping its other keys; after the login, r lists the MRs.
- Enter on an MR shows the Overview; Tab goes through Pipeline (Enter shows a job's last lines), Commits, Changes (Enter shows a coloured diff) and Discussions (unresolved first, line comments with their diff lines).
- A reply that GitLab refuses shows its message, and the text is still in the box.
- Merged and Closed list those MRs (their write buttons off); a commit opens its own files and diffs; descriptions and comments read as markdown with working links; `← Back` and Esc go back one step at a time and land on the row you left.
- In a layout with the `gitlab-mr-panel` column, its key shows the panel without taking the keyboard from the terminal; from 900px wide the list and the open MR sit side by side; Reload reads the list again; Esc on the list does nothing.
- Merge and Close each need a second Enter; their errors read as GitLab wrote them. After a merge, the banner says `Merged` and the header's badge reads `Merged`.
