// Plain functions over GitLab API responses, with no Herdr imports, so gitlab-mr/logic.test.mjs runs them under node.
import { Buffer } from "buffer";

// Both lists in one, newest change first. Each MR keeps which list(s) it came from in `why`.
export function mergeLists(review, mine) {
  const byId = new Map();
  for (const [why, list] of [["review", review], ["mine", mine]]) {
    for (const mr of list ?? []) {
      const seen = byId.get(mr.id);
      // The two lists are read apart, so one can hold an older copy of the MR: the newest copy wins.
      if (seen) {
        seen.why.push(why);
        if ((mr.updated_at ?? "") > (seen.updated_at ?? "")) byId.set(mr.id, { ...mr, why: seen.why });
      } else byId.set(mr.id, { ...mr, why: [why] });
    }
  }
  return [...byId.values()].sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));
}

// A row stays if every word appears, ignoring case, in its reference, title, branch or author.
export function filterMrs(mrs, text, repo) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return mrs.filter((mr) => (!repo || refPath(mr).toLowerCase() === repo.toLowerCase())
    && words.every((w) => `${mr.references?.full} ${mr.title} ${mr.source_branch} ${mr.author?.username} ${mr.author?.name}`.toLowerCase().includes(w)));
}

// "group/sub/project" from "group/sub/project!12".
export const refPath = (mr) => (mr.references?.full ?? "").replace(/!\d+$/, "");

// The project path of a git remote: git@host:a/b.git, ssh://git@host:22/a/b.git, http(s)://host:8181/a/b(.git).
export function remotePath(url) {
  const s = url.trim().replace(/\/+$/, "").replace(/\.git$/, "");
  const m = s.match(/^[a-z+]+:\/\/[^/]+\/(.+)$/i) ?? s.match(/^[^/:]+@[^/:]+:(.+)$/);
  return m ? m[1] : null;
}

// Threads people wrote (system-only threads such as "added 1 commit" dropped), unresolved first, then by time.
export function sortThreads(discussions) {
  return (discussions ?? [])
    .map((d) => ({ ...d, notes: d.notes ?? [] }))
    .filter((d) => d.notes.some((n) => !n.system))
    .map((d) => ({ ...d, open: d.notes.some((n) => n.resolvable && !n.resolved) }))
    .sort((a, b) => Number(b.open) - Number(a.open) || (a.notes[0].created_at ?? "").localeCompare(b.notes[0].created_at ?? ""));
}

// A diff file's text as rows: kind "+", "-", " ", "@@" or "\\" (no newline at end of file), with old/new line numbers.
export function diffRows(diff) {
  const rows = [];
  let o = 0, n = 0;
  for (const text of (diff ?? "").replace(/\n$/, "").split("\n")) {
    if (text.startsWith("@@")) {
      const m = text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
      if (m) { o = Number(m[1]); n = Number(m[2]); }
      rows.push({ kind: "@@", text, old: null, new: null });
    } else if (text.startsWith("+")) rows.push({ kind: "+", text, old: null, new: n++ });
    else if (text.startsWith("-")) rows.push({ kind: "-", text, old: o++, new: null });
    else if (text.startsWith("\\")) rows.push({ kind: "\\", text, old: null, new: null });
    else rows.push({ kind: " ", text, old: o++, new: n++ });
  }
  return rows;
}

// Lines added and removed in a diff file's text.
export function countLines(diff) {
  let add = 0, del = 0;
  for (const r of diffRows(diff)) { if (r.kind === "+") add++; else if (r.kind === "-") del++; }
  return { add, del };
}

const LINE_CELLS = 250000;

// The [start, end) ranges that differ between two lines: { a, b }, each over its own line, by words (runs of letters and
// digits), runs of spaces and single punctuation marks. null when a highlight would say nothing: over half of the longer line
// changed, or more word comparisons (the product of both lines' words, common ends aside) than one line or the budget allows.
// The comparisons made are taken off budget.cells.
export function wordDiff(a, b, budget = { cells: LINE_CELLS }) {
  const split = (s) => s.match(/\s+|[\p{L}\p{M}\p{N}_]+|./gu) ?? [];
  const x = split(a), y = split(b);
  let from = 0, xe = x.length, ye = y.length;
  while (from < xe && from < ye && x[from] === y[from]) from++;
  while (xe > from && ye > from && x[xe - 1] === y[ye - 1]) { xe--; ye--; }
  const n = xe - from, m = ye - from;
  if (n * m > Math.min(LINE_CELLS, budget.cells)) return null;
  budget.cells -= n * m;
  // lcs[i * w + j]: the longest common run of words from x[from + i] and y[from + j] on.
  const w = m + 1;
  const lcs = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    lcs[i * w + j] = x[from + i] === y[from + j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
  }
  const start = x.slice(0, from).join("").length;
  const out = { a: [], b: [] };
  const size = { a: 0, b: 0 };
  const at = { a: start, b: start };
  const changed = (side, word) => {
    const last = out[side].at(-1);
    if (last?.[1] === at[side]) last[1] += word.length;
    else out[side].push([at[side], at[side] + word.length]);
    size[side] += word.length;
    at[side] += word.length;
  };
  for (let i = 0, j = 0; i < n || j < m;) {
    if (i < n && j < m && x[from + i] === y[from + j]) { at.a += x[from + i++].length; at.b += y[from + j++].length; }
    else if (j >= m || (i < n && lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) changed("a", x[from + i++]);
    else changed("b", y[from + j++]);
  }
  return Math.max(size.a, size.b) > Math.max(a.length, b.length) / 2 ? null : out;
}

// diffRows' rows, with `md` (the line as literalMarkdown) and `marks` (the changed words' ranges in it) on the lines whose changed
// words are worth showing: in each run of "-" lines and the "+" lines right after it, the first pairs with the first and so on,
// as GitLab does. Lines left over have no pair.
// shortcut: a line over LINE_CHARS has no marks, and the whole diff shares one budget (a character costs about what four word
// comparisons do), since Herdr stops a callback that runs too long; past it, lines only lose their marks. Work in slices if
// diffs that big turn up.
const LINE_CHARS = 20000;
// shown: how many rows get drawn; marks past it aren't built.
export function wordRows(rows, cells = 1000000, shown = Infinity) {
  const out = [...rows];
  const budget = { cells };
  let dels = [], adds = 0;
  rows.forEach((r, i) => {
    // "\ No newline at end of file" can sit between the two runs.
    if (r.kind === "\\") return;
    if (r.kind !== "+") {
      if (adds || r.kind !== "-") { dels = []; adds = 0; }
      if (r.kind === "-") dels.push(i);
      return;
    }
    const d = dels[adds++];
    if (d === undefined) return;
    const a = rows[d].text, b = r.text;
    const cost = 4 * (a.length + b.length);
    if (Math.max(a.length, b.length) - 1 > LINE_CHARS || cost > budget.cells) return;
    budget.cells -= cost;
    const words = wordDiff(a.slice(1), b.slice(1), budget);
    if (!words) return;
    const marked = (row, ranges, j) => {
      if (!ranges.length || j >= shown) return row;
      const { md, at } = literalMarkdown(row.text);
      // The ranges are over the line without its sign.
      return { ...row, md, marks: ranges.map(([s, e]) => [at[s + 1], at[e + 1]]) };
    };
    out[d] = marked(rows[d], words.a, d);
    out[i] = marked(r, words.b, i);
  });
  return out;
}

// One line of text as a Markdown paragraph that reads exactly like it: { md, at }, at[i] being where text[i] starts in md
// (at[text.length] its end). Every ASCII punctuation mark is escaped, so nothing is left for Markdown to read. Markdown drops
// spaces at the ends and joins runs of them: those become no-break spaces, while a single space stays one, to wrap at.
// A tab runs to the next fourth column, as in the lines drawn as plain text.
// shortcut: a wide letter (Hangul, emoji) counts as one column, so a tab after one can be a column or so off.
export function literalMarkdown(text) {
  let md = "", col = 0;
  const at = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    at.push(md.length);
    const wide = c === "\t" ? 4 - (col % 4) : 1;
    col += wide;
    if (c === "\t") md += "\u00a0".repeat(wide);
    else if (c === " " && i > 0 && i + 1 < text.length && text[i + 1] !== " ") md += c;
    else if (/[ \r\n\v\f]/.test(c)) md += "\u00a0";
    else md += /[!-/:-@[-`{-~]/.test(c) ? `\\${c}` : c;
  }
  at.push(md.length);
  return { md, at };
}

// Whether a file's text is really binary: a NUL anywhere, or over a tenth of its start in control characters that text doesn't use.
export function looksBinary(text) {
  const start = text.slice(0, 8000);
  return text.includes("\0") || (start.match(/[\x01-\x08\x0b\x0e-\x1f\x7f]/g)?.length ?? 0) > start.length / 10;
}

// A line comment made on another version of the diff than headSha (the MR's diff_refs.head_sha): its line numbers don't apply to the current diff.
export const outdated = (position, headSha) => Boolean(position) && (!position.head_sha || position.head_sha !== headSha);

// The rows around a line comment's position in the current diff, `around` on each side; null when the comment is outdated or its line isn't there.
export function contextOf(diffs, position, headSha, around = 2) {
  if (!position || outdated(position, headSha)) return null;
  const file = (diffs ?? []).find((f) => f.new_path === position.new_path || (position.old_path && f.old_path === position.old_path));
  if (!file) return null;
  const rows = diffRows(file.diff);
  const at = rows.findIndex((r) => (position.new_line != null ? r.new === position.new_line : r.old === position.old_line && r.old != null));
  if (at < 0) return null;
  const from = Math.max(0, at - around);
  return rows.slice(from, at + around + 1).map((r, i) => ({ ...r, here: from + i === at }));
}

// A job log as plain lines, last `n`: runner timestamps, ANSI colors, section markers and \r rewrites taken out.
export function logTail(trace, n = 200) {
  const lines = (trace ?? "").replace(/\r\n/g, "\n").split("\n").map((line) => line
    .replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z [0-9a-f]{2}[OE]\+? ?/, "")
    .replace(/section_(?:start|end):\d+:[^\s\x1b]*/g, "")
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
    .split("\r").filter(Boolean).pop() ?? "");
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  return lines.slice(-n);
}

// Jobs grouped by stage, stages in pipeline order (the API lists jobs newest first, so the first stage is the last seen).
export function stagesOf(jobs) {
  const order = [];
  const by = new Map();
  for (const j of [...(jobs ?? [])].sort((a, b) => a.id - b.id)) {
    if (!by.has(j.stage)) { by.set(j.stage, []); order.push(j.stage); }
    by.get(j.stage).push(j);
  }
  return order.map((stage) => ({ stage, jobs: by.get(stage) }));
}

// The variables glab reads a token from, before its own login.
const TOKEN_VARS = ["GITLAB_TOKEN", "GITLAB_ACCESS_TOKEN", "OAUTH_TOKEN"];

// PowerShell also ends a '…' string at a curly single quote, so those are doubled too.
const psQuote = (s) => `'${s.replace(/['‘’‚‛]/g, "$&$&")}'`;
// One argument of a Windows command line: backslashes are doubled only before a quote or at the end.
const winArg = (s) => `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/, "$&$&")}"`;

// An argument ends at its first NUL, on every platform: what comes after it, or the arguments behind it, would be lost.
const NUL_ERROR = "The text or the host has a NUL character, which can't be passed to glab";

// The command that runs glab with `host` as its GITLAB_HOST and, with ignoreEnv, without the environment's tokens, so glab
// uses its own login. exec has no environment option, and `glab api --hostname` refuses host:port (glab 1.116).
// { error } when an argument or the host can't be passed at all.
export function glabCommand({ platform, host, ignoreEnv, args }) {
  if ([host ?? "", ...args].some((s) => s.includes("\0"))) return { error: NUL_ERROR };
  if (!host && !ignoreEnv) return { cmd: "glab", argv: args };
  if (platform !== "windows") {
    return { cmd: "env", argv: [...(ignoreEnv ? TOKEN_VARS.flatMap((v) => ["-u", v]) : []), ...(host ? [`GITLAB_HOST=${host}`] : []), "glab", ...args] };
  }
  // Not cmd: it expands %VAR% inside quotes, which would change a reply's text.
  // Not `& glab`: Windows PowerShell passes a " in an argument unescaped. Started this way, glab gets the command line
  // as written here and writes to exec's pipe itself, so PowerShell doesn't touch the output's line ends.
  const script = [
    // With -EncodedCommand, progress goes to stderr as XML.
    "$ProgressPreference = 'SilentlyContinue'",
    "[Console]::OutputEncoding = $OutputEncoding = [System.Text.UTF8Encoding]::new($false)",
    ...(ignoreEnv ? [`Remove-Item ${TOKEN_VARS.map((v) => `Env:${v}`).join(", ")} -ErrorAction Ignore`] : []),
    ...(host ? [`$env:GITLAB_HOST = ${psQuote(host)}`] : []),
    "$glab = Get-Command glab.exe -CommandType Application -ErrorAction Ignore",
    // Worded as env words it, for classify.
    "if (!$glab) { [Console]::Error.WriteLine('glab: No such file or directory'); exit 127 }",
    `$start = [System.Diagnostics.ProcessStartInfo]::new($glab.Path, ${psQuote(args.map(winArg).join(" "))})`,
    "$start.UseShellExecute = $false",
    "try { $p = [System.Diagnostics.Process]::Start($start) } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }",
    "$p.WaitForExit()",
    "exit $p.ExitCode",
  ].join("\n");
  return { cmd: "powershell", argv: ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")] };
}

// The command that exits 0 when the environment has one of those tokens. It prints nothing.
export function tokenCheck(platform) {
  return platform === "windows"
    ? { cmd: "powershell", argv: ["-NoProfile", "-NonInteractive", "-Command", `if (${TOKEN_VARS.map((v) => `$env:${v}`).join(" -or ")}) { exit 0 } else { exit 1 }`] }
    : { cmd: "sh", argv: ["-c", `[ -n "${TOKEN_VARS.map((v) => `\${${v}}`).join("")}" ]`] };
}

// What went wrong with a glab call, as one of: missing, auth, network, notfound, gitlab (an API error with its message), other.
// `rejected` is the error exec threw when glab couldn't start: only "no such file" (os error 2) means it isn't installed.
export function classify(result, rejected) {
  if (!result) {
    const why = rejected?.message ?? String(rejected ?? "");
    // glab is started through env or PowerShell (see glabCommand): one of those missing isn't glab missing.
    if (/cannot run (?!glab\b)\S+/i.test(why)) return { kind: "other", message: why };
    return !rejected || /os error 2\b|no such file or directory|not found on the host PATH/i.test(why)
      ? { kind: "missing", message: "glab is not installed or not on PATH" }
      : { kind: "other", message: why };
  }
  const api = apiMessage(result.stdout);
  const err = (result.stderr ?? "").trim();
  if (result.code === 127 && /\bglab\b.*no such file or directory/i.test(err)) return { kind: "missing", message: "glab is not installed or not on PATH" };
  // A host glab can't take or a TLS failure: the wrong host or port, fixed in the login box.
  if (/invalid hostname|x509:|certificate|\btls:/i.test(err) && !api) return { kind: "network", message: err };
  if (/\b401\b|unauthorized|not authenticated|no token|authentication/i.test(err + " " + (api ?? ""))) return { kind: "auth", message: api ?? err };
  if (/dial tcp|connection refused|no such host|i\/o timeout|deadline exceeded|network is unreachable|timeout/i.test(err) && !api) return { kind: "network", message: err };
  if (/\b404\b/.test(err)) return { kind: "notfound", message: api ?? err };
  if (api) return { kind: "gitlab", message: api };
  return { kind: "other", message: err || `glab exited with ${result.code}` };
}

// GitLab's error text from a response body: {"message": ...} or {"error": ...}, a string, a list, or a field map.
export function apiMessage(stdout) {
  let body;
  try { body = JSON.parse(stdout); } catch { return null; }
  const m = body?.message ?? body?.error;
  if (m == null) return null;
  if (typeof m === "string") return m;
  if (Array.isArray(m)) return m.join("; ");
  return Object.entries(m).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join(", ") : v}`).join("; ");
}

export function ago(iso, now) {
  const m = Math.floor((now - Date.parse(iso)) / 60000);
  return Number.isNaN(m) ? "" : m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
}

// A host as typed, made fit for glab's --hostname: spaces, an http(s):// scheme and trailing slashes taken off. A port stays (glab decides).
export const cleanHost = (s) => (s ?? "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");

// herdr-mods.json's text (null when the file doesn't exist) with gitlab_host set to host, or taken out for "", and gitlab_auth
// set to "glab": glab's own login, not a token in the environment.
// Every other key is kept: the file is shared with other mods. { same } when nothing changes, { error } when the file isn't a JSON object or the host has a NUL.
export function withLogin(text, host) {
  if (host.includes("\0")) return { error: NUL_ERROR };
  let cfg = {};
  if (text !== null && text.trim()) {
    try { cfg = JSON.parse(text); } catch { return { error: "herdr-mods.json isn't valid JSON" }; }
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return { error: "herdr-mods.json isn't a JSON object" };
  }
  if ((cfg.gitlab_host ?? "") === host && cfg.gitlab_auth === "glab") return { same: true };
  const next = { ...cfg, gitlab_auth: "glab" };
  if (host) next.gitlab_host = host;
  else delete next.gitlab_host;
  return { text: JSON.stringify(next, null, 2) + "\n" };
}

// The MR's state as a word for its badge. An open draft reads Draft; GitLab locks an MR while it merges it.
export function stateOf(mr) {
  const s = mr?.state;
  if (s === "opened") return mr.draft || mr.work_in_progress ? "Draft" : "Open";
  return { merged: "Merged", closed: "Closed", locked: "Locked" }[s] ?? s ?? "";
}

// detailed_merge_status (GitLab's "Merge status" values) in words. A value GitLab adds later shows as it came.
const MERGE_STATUS = {
  mergeable: "Ready to merge",
  conflict: "Has conflicts",
  need_rebase: "Needs a rebase",
  ci_must_pass: "Pipeline must succeed",
  ci_still_running: "Pipeline running",
  discussions_not_resolved: "Unresolved threads",
  not_approved: "Needs approval",
  draft_status: "Draft",
  blocked_status: "Blocked by another MR",
  checking: "Checking…",
  unchecked: "Checking…",
  approvals_syncing: "Checking…",
  preparing: "Checking…",
  jira_association_missing: "Needs a Jira issue",
  requested_changes: "Changes requested",
  merge_request_blocked: "Blocked by another MR",
  status_checks_must_pass: "External status checks must pass",
  external_status_checks: "External status checks must pass",
  security_policy_violations: "Security policy violations",
  commits_status: "Commits need attention",
  merge_time: "Can't merge yet (merge time)",
  locked_paths: "Locked paths",
  locked_lfs_files: "Locked LFS files",
  title_regex: "Title doesn't match the rule",
  not_open: "Not open",
};
export const mergeStatusText = (s) => (s ? MERGE_STATUS[s] ?? s : "");

// How a merge status reads at a glance: go, stop, wait, or a step left to take.
const STATUS_TONE = {
  mergeable: "go",
  conflict: "stop", need_rebase: "stop", blocked_status: "stop", merge_request_blocked: "stop", requested_changes: "stop",
  security_policy_violations: "stop", locked_paths: "stop", locked_lfs_files: "stop",
  ci_still_running: "wait", checking: "wait", unchecked: "wait", approvals_syncing: "wait", preparing: "wait",
  draft_status: "quiet", not_open: "quiet",
};
export const statusTone = (s) => STATUS_TONE[s] ?? "todo";

// GitLab writes uploads and in-project links relative to the project ("/uploads/…", "/-/…") and other links relative to the host.
// They're made absolute from the MR's web_url, so a link opens and an image can load outside GitLab's own pages.
// Only what renders as a link or an image changes: fenced code blocks and inline code are quoted text and stay as written.
export function absoluteLinks(md, webUrl) {
  if (!md) return "";
  const m = /^(https?:\/\/[^/]+)(\/.*?)\/-\/merge_requests\/\d+/.exec(webUrl ?? "");
  if (!m) return md;
  const [, origin, project] = m;
  const abs = (p) => (p.startsWith("/uploads/") || p.startsWith("/-/") ? origin + project + p : origin + p);
  const links = (text) => text
    // [x](</path with spaces>), [x](/path), the reference definition [x]: /path (or <…>), and HTML src=/href=.
    .replace(/(\]\(\s*<)(\/(?!\/)[^>\n]*)/g, (_, a, p) => a + abs(p))
    .replace(/(\]\()(\/(?!\/)[^)\s]*)/g, (_, a, p) => a + abs(p))
    .replace(/^( {0,3}\[[^\]\n]+\]:[ \t]*<?)(\/(?!\/)[^\s>]*)/gm, (_, a, p) => a + abs(p))
    .replace(/(\b(?:src|href)=["'])(\/(?!\/)[^"']*)/g, (_, a, p) => a + abs(p));
  // Inline code: a run of backticks up to the same run.
  const prose = (text) => text.replace(/(`+)[\s\S]*?(?<!`)\1(?!`)|[^`]+|`+/g, (seg, ticks) => (ticks ? seg : links(seg)));
  const out = [];
  let plain = [];
  let fence = null;
  const flush = () => { if (plain.length) out.push(prose(plain.join("\n"))); plain = []; };
  for (const line of md.split("\n")) {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      out.push(line);
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && /^ {0,3}[`~]+[ \t]*$/.test(line)) fence = null;
    } else if (f) {
      flush();
      out.push(line);
      fence = f[1];
    } else plain.push(line);
  }
  flush();
  return out.join("\n");
}

// `glab api -i` output: the status line, the headers, a blank line, the body. Header names come back lowercased.
// Output without a status line is all body, with no headers.
export function splitResponse(text) {
  const s = text ?? "";
  if (!/^HTTP\/\S+ \d{3}/.test(s)) return { headers: null, body: s };
  const end = s.search(/\r?\n\r?\n/);
  const head = end < 0 ? s : s.slice(0, end);
  const body = end < 0 ? "" : s.slice(end).replace(/^\r?\n\r?\n/, "");
  const headers = {};
  for (const line of head.split(/\r?\n/).slice(1)) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return { headers, body };
}

// Paging from GitLab's X-Total, X-Total-Pages and X-Next-Page. GitLab leaves the totals out past 10,000 rows;
// without headers, a full page is taken to mean there may be another.
export function pageInfo(headers, page, rows, perPage) {
  const num = (v) => (/^\d+$/.test(v ?? "") ? Number(v) : null);
  const total = num(headers?.["x-total"]);
  const pages = num(headers?.["x-total-pages"]);
  const next = headers && "x-next-page" in headers ? Boolean(headers["x-next-page"]) : pages !== null ? page < pages : rows >= perPage;
  return { page, total, pages, next, prev: page > 1 };
}

// All = review requested OR mine, which GitLab can't ask in one query: both are read newest-first, a page at a time,
// and merged. The first n merged rows are settled once no source still being read could put a row among them:
// a source that isn't done is read further while its last row read isn't strictly older than the n-th merged row
// (an unread row as old as that one could still sort before it). src: { review, mine }, each { rows, done }.
// Returns the merged rows so far (one per MR) and the sources to read another page of; none means settled.
export function mergeWindow(src, n) {
  const merged = mergeLists(src.review?.rows, src.mine?.rows);
  const nth = merged[n - 1];
  const need = Object.keys(src).filter((k) => {
    const s = src[k];
    if (s.done) return false;
    const last = s.rows[s.rows.length - 1];
    return !nth || !last || (last.updated_at ?? "") >= (nth.updated_at ?? "");
  });
  return { merged, need };
}

// Page `page` of All, `per` rows a page, from the rows read so far: { need } while a list must be read further,
// else the page's rows. One row past the page is settled too, so Next is on only when it would show a row (the
// rows left unread may all be MRs already shown). A page past the end, with both lists read, becomes the last one.
export function allPage(src, page, per) {
  const { merged, need } = mergeWindow(src, page * per + 1);
  if (need.length) return { need };
  const at = page > 1 && merged.length <= (page - 1) * per ? Math.max(1, Math.ceil(merged.length / per)) : page;
  // Both lists read to the end: the count is exact, not the two totals added.
  const total = Object.values(src).every((x) => x.done) ? merged.length : null;
  return { need, page: at, rows: merged.slice((at - 1) * per, at * per), next: merged.length > at * per, prev: at > 1, total };
}
