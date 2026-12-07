// node gitlab-mr/logic.test.mjs
import assert from "node:assert/strict";
import { mergeLists, filterMrs, remotePath, sortThreads, diffRows, countLines, contextOf, outdated, logTail, stagesOf, classify, apiMessage, cleanHost, withHost, stateOf, mergeStatusText, absoluteLinks, splitResponse, pageInfo, mergeWindow, allPage, statusTone } from "./mods/gitlab-mr/logic.js";

const mr = (id, updated, full, extra = {}) => ({ id, updated_at: updated, references: { full }, title: `t${id}`, source_branch: "b", author: { username: "u" }, ...extra });
const both = mergeLists([mr(1, "2026-01-01", "g/a!1"), mr(2, "2026-01-03", "g/b!2")], [mr(2, "2026-01-03", "g/b!2"), mr(3, "2026-01-02", "g/a!3")]);
assert.deepEqual(both.map((m) => [m.id, m.why.join()]), [[2, "review,mine"], [3, "mine"], [1, "review"]], "deduped, newest first");
assert.deepEqual(filterMrs(both, "T3", null).map((m) => m.id), [3]);
assert.deepEqual(filterMrs(both, "", "G/A").map((m) => m.id), [3, 1], "repo filter is exact on the path, ignoring case");
assert.deepEqual(filterMrs([mr(4, "", "g/ab!4")], "", "g/a"), [], "g/a doesn't match g/ab");

assert.equal(remotePath("git@host:grp/sub/proj.git"), "grp/sub/proj");
assert.equal(remotePath("http://host:8181/grp/proj.git"), "grp/proj");
assert.equal(remotePath("ssh://git@host:22/grp/proj"), "grp/proj");
assert.equal(remotePath("/local/path"), null);

const note = (o) => ({ created_at: "2026-01-01", system: false, ...o });
const threads = sortThreads([
  { id: "sys", notes: [note({ system: true })] },
  { id: "done", notes: [note({ resolvable: true, resolved: true, created_at: "2026-01-01" })] },
  { id: "plain", notes: [note({ resolvable: false, created_at: "2026-01-02" })] },
  { id: "open", notes: [note({ resolvable: true, resolved: false, created_at: "2026-01-03" })] },
]);
assert.deepEqual(threads.map((t) => [t.id, t.open]), [["open", true], ["done", false], ["plain", false]], "system threads dropped, unresolved first");

const diff = "@@ -10,4 +10,5 @@ fun x()\n a\n-b\n+B\n+C\n c\n d\n\\ No newline at end of file\n";
const rows = diffRows(diff);
assert.deepEqual(rows.map((r) => [r.kind, r.old, r.new]), [["@@", null, null], [" ", 10, 10], ["-", 11, null], ["+", null, 11], ["+", null, 12], [" ", 12, 13], [" ", 13, 14], ["\\", null, null]]);
assert.deepEqual(countLines(diff), { add: 2, del: 1 });

const diffs = [{ old_path: "x.kt", new_path: "x.kt", diff }];
const H = "head1";
const ctx = contextOf(diffs, { head_sha: H, new_path: "x.kt", new_line: 12, old_line: null }, H);
assert.deepEqual(ctx.map((r) => [r.text, r.here]), [["-b", false], ["+B", false], ["+C", true], [" c", false], [" d", false]]);
assert.deepEqual(contextOf(diffs, { head_sha: H, old_path: "x.kt", new_path: "x.kt", new_line: null, old_line: 11 }, H).find((r) => r.here).text, "-b", "a comment on a removed line");
assert.equal(contextOf(diffs, { head_sha: H, new_path: "x.kt", new_line: 99 }, H), null, "line not in the diff");
assert.equal(contextOf(diffs, { head_sha: H, new_path: "y.kt", new_line: 1 }, H), null);
// A comment on an older push: line 12 exists in the current diff but is another line now.
assert.equal(contextOf(diffs, { head_sha: "old", new_path: "x.kt", new_line: 12 }, H), null, "outdated: another version's line isn't looked up");
assert.equal(contextOf(diffs, { new_path: "x.kt", new_line: 12 }, H), null, "no head_sha: can't tell the version");
assert.equal(outdated({ head_sha: "old" }, H), true);
assert.equal(outdated({ head_sha: H }, H), false);
assert.equal(outdated(null, H), false, "a comment on the MR itself");

// The shape GitLab 19 runners write: timestamp, stream, section markers, ANSI.
const trace = "2026-11-25T03:25:53.103570Z 00O section_end:1795577153:upload_artifacts_on_success\x1b[0K\n" +
  "2026-11-25T03:25:53.104149Z 00O+\x1b[0K\x1b[36;1mCleaning up\x1b[0;m\x1b[0;m\n" +
  "2026-11-25T03:25:53.104150Z 01E progress 10%\rprogress 100%\n" +
  "2026-11-25T03:25:53.933428Z 00O \x1b[32;1mJob succeeded\x1b[0;m\n\n";
assert.deepEqual(logTail(trace), ["", "Cleaning up", "progress 100%", "Job succeeded"]);
assert.deepEqual(logTail(trace, 2), ["progress 100%", "Job succeeded"]);
assert.deepEqual(logTail("plain\nlog"), ["plain", "log"], "logs without timestamps");

assert.deepEqual(stagesOf([{ id: 3, stage: "test" }, { id: 2, stage: "test" }, { id: 1, stage: "lint" }]).map((s) => [s.stage, s.jobs.map((j) => j.id)]), [["lint", [1]], ["test", [2, 3]]]);

assert.equal(classify(null).kind, "missing");
// exec's rejections as Herdr 0.1.20 words them.
assert.equal(classify(null, new Error("`herdr.exec`: cannot run glab: No such file or directory (os error 2)")).kind, "missing");
assert.deepEqual(classify(null, new Error("`herdr.exec`: cannot run glab: Argument list too long (os error 7)")),
  { kind: "other", message: "`herdr.exec`: cannot run glab: Argument list too long (os error 7)" }, "too long a reply isn't 'glab missing'");
assert.deepEqual(classify(null, new Error("`herdr.exec`: cannot run env: No such file or directory (os error 2)")),
  { kind: "other", message: "`herdr.exec`: cannot run env: No such file or directory (os error 2)" }, "env missing isn't glab missing");
assert.equal(classify({ code: 127, stdout: "", stderr: "env: 'glab': No such file or directory\nenv: use -[v]S to pass options in shebang lines" }).kind, "missing", "env couldn't find glab");
assert.equal(classify({ code: 1, stdout: "", stderr: "Error parsing --hostname: invalid hostname" }).kind, "network", "a host glab can't take");
assert.equal(classify({ code: 1, stdout: "", stderr: 'Get "https://h/api/v4/user": tls: failed to verify certificate: x509: certificate signed by unknown authority' }).kind, "network", "TLS");
assert.equal(classify({ code: 2, stdout: "", stderr: "glab: unknown flag: --frobnicate" }).kind, "other", "not every glab error is the host's");
assert.equal(classify({ code: 1, stdout: '{"message":"401 Unauthorized"}', stderr: "glab: 401 Unauthorized (HTTP 401)" }).kind, "auth");
assert.equal(classify({ code: 1, stdout: "", stderr: 'Get "http://h/api/v4/user": dial tcp 10.0.0.1:80: connect: connection refused' }).kind, "network");
assert.deepEqual(classify({ code: 1, stdout: '{"message":"405 Method Not Allowed"}', stderr: "glab: 405 Method Not Allowed (HTTP 405)" }), { kind: "gitlab", message: "405 Method Not Allowed" });
assert.equal(classify({ code: 1, stdout: '{"message":"404 Not found"}', stderr: "glab: 404 Not Found (HTTP 404)" }).kind, "notfound");
assert.equal(apiMessage('{"message":{"base":["Branch cannot be merged"]}}'), "base Branch cannot be merged");
assert.equal(apiMessage('{"message":["a","b"]}'), "a; b");
assert.equal(apiMessage("not json"), null);
assert.equal(cleanHost("  https://gitlab.example.com/ "), "gitlab.example.com");
assert.equal(cleanHost("HTTP://host:8181//"), "host:8181", "a port stays");
assert.equal(cleanHost(""), "");
assert.equal(cleanHost(null), "");

assert.deepEqual(withHost(null, "h"), { text: '{\n  "gitlab_host": "h"\n}\n' }, "no file yet");
assert.deepEqual(JSON.parse(withHost('{"agent":["codex"],"gitlab_host":"old"}', "new").text), { agent: ["codex"], gitlab_host: "new" }, "other keys kept");
assert.deepEqual(withHost('{"gitlab_host":"h"}', "h"), { same: true });
assert.deepEqual(withHost(null, ""), { same: true }, "nothing to clear");
assert.deepEqual(JSON.parse(withHost('{"agent":["x"],"gitlab_host":"h"}', "").text), { agent: ["x"] }, "an empty host takes the key out");
assert.equal(withHost("{oops", "h").error, "herdr-mods.json isn't valid JSON");
assert.equal(withHost("[1]", "h").error, "herdr-mods.json isn't a JSON object");
assert.deepEqual(withHost("  \n", "h"), { text: '{\n  "gitlab_host": "h"\n}\n' }, "an empty file counts as {}");
assert.equal(stateOf({ state: "opened" }), "Open");
assert.equal(stateOf({ state: "opened", draft: true }), "Draft");
assert.equal(stateOf({ state: "merged", draft: true }), "Merged", "a merged draft is merged");
assert.equal(stateOf({ state: "closed" }), "Closed");
assert.equal(stateOf({ state: "locked" }), "Locked");
assert.equal(stateOf({ state: "archived" }), "archived", "an unknown state as it came");
assert.equal(stateOf(null), "");
assert.equal(mergeStatusText("mergeable"), "Ready to merge");
assert.equal(mergeStatusText("need_rebase"), "Needs a rebase");
assert.equal(mergeStatusText("unchecked"), "Checking…");
assert.equal(mergeStatusText("some_new_status"), "some_new_status", "an unknown value as it came");
assert.equal(mergeStatusText(undefined), "");
const W = "https://git.example.com/group/sub/proj/-/merge_requests/12";
assert.equal(absoluteLinks("![shot](/uploads/abc/a.png)", W), "![shot](https://git.example.com/group/sub/proj/uploads/abc/a.png)");
assert.equal(absoluteLinks("[job](/-/jobs/5)", W), "[job](https://git.example.com/group/sub/proj/-/jobs/5)");
assert.equal(absoluteLinks("[other](/group/other/-/issues/3)", W), "[other](https://git.example.com/group/other/-/issues/3)", "host-relative");
assert.equal(absoluteLinks('<img src="/uploads/x.png"> <a href="/-/commit/ab">c</a>', W), '<img src="https://git.example.com/group/sub/proj/uploads/x.png"> <a href="https://git.example.com/group/sub/proj/-/commit/ab">c</a>');
assert.equal(absoluteLinks("[a](https://x.org/p) [b](//cdn.x/y) [c](#top)", W), "[a](https://x.org/p) [b](//cdn.x/y) [c](#top)", "absolute, protocol-relative and anchors stay");
assert.equal(absoluteLinks("[a](/uploads/x)", "http://h:8181/g/p/-/merge_requests/1"), "[a](http://h:8181/g/p/uploads/x)", "a port and http");
assert.equal(absoluteLinks("[a](/uploads/x)", undefined), "[a](/uploads/x)", "no web_url: as it came");
assert.equal(absoluteLinks(null, W), "");
assert.equal(absoluteLinks("[log][a]\n\n[a]: /uploads/k/log.txt", W), "[log][a]\n\n[a]: https://git.example.com/group/sub/proj/uploads/k/log.txt", "a reference definition");
assert.equal(absoluteLinks('[a]: </uploads/k/a b.txt> "t"', W), '[a]: <https://git.example.com/group/sub/proj/uploads/k/a b.txt> "t"');
assert.equal(absoluteLinks("![s](</uploads/k/shot one.png>)", W), "![s](<https://git.example.com/group/sub/proj/uploads/k/shot one.png>)", "an angle-bracket destination");
const fenced = '```html\n<img src="/uploads/example.png">\n[x](/uploads/y)\n```\n[z](/uploads/z)';
assert.equal(absoluteLinks(fenced, W), '```html\n<img src="/uploads/example.png">\n[x](/uploads/y)\n```\n[z](https://git.example.com/group/sub/proj/uploads/z)', "a fenced block stays, the link after it changes");
assert.equal(absoluteLinks("~~~~\n[x](/uploads/y)\n~~~\nstill code\n~~~~\n", W), "~~~~\n[x](/uploads/y)\n~~~\nstill code\n~~~~\n", "a shorter fence doesn't close it");
assert.equal(absoluteLinks('use `<img src="/uploads/e.png">` or ``[a](/uploads/b)`` then [c](/uploads/c)', W),
  'use `<img src="/uploads/e.png">` or ``[a](/uploads/b)`` then [c](https://git.example.com/group/sub/proj/uploads/c)', "inline code stays");
assert.equal(absoluteLinks("[`x`](/uploads/x)", W), "[`x`](https://git.example.com/group/sub/proj/uploads/x)", "code inside the link text");
const raw = 'HTTP/1.1 200 OK\nContent-Type: application/json\r\nLink: <x>; rel="next"\nX-Next-Page: 3\r\nX-Page: 2\r\nX-Total: 3657\r\nX-Total-Pages: 1829\r\n\r\n[{"id":1}]';
const sp = splitResponse(raw);
assert.equal(sp.body, '[{"id":1}]');
assert.equal(sp.headers["x-total"], "3657");
assert.equal(sp.headers["link"], '<x>; rel="next"', "a value with colons and a bare LF line");
assert.deepEqual(splitResponse('[{"id":1}]'), { headers: null, body: '[{"id":1}]' }, "no status line: all body");
assert.deepEqual(splitResponse("HTTP/1.1 404 Not Found\r\nX-A: 1\r\n\r\n{\"message\":\"404 Project Not Found\"}").body, '{"message":"404 Project Not Found"}');
assert.equal(splitResponse("HTTP/1.1 204 No Content\r\nX-A: 1").body, "", "headers only");
assert.deepEqual(pageInfo(sp.headers, 2, 50, 50), { page: 2, total: 3657, pages: 1829, next: true, prev: true });
assert.deepEqual(pageInfo({ "x-next-page": "", "x-total": "29", "x-total-pages": "1" }, 1, 29, 50), { page: 1, total: 29, pages: 1, next: false, prev: false });
assert.deepEqual(pageInfo({ "x-next-page": "4" }, 3, 50, 50), { page: 3, total: null, pages: null, next: true, prev: true }, "no totals past 10,000 rows");
assert.deepEqual(pageInfo(null, 1, 50, 50), { page: 1, total: null, pages: null, next: true, prev: false }, "no headers: a full page may have a next");
assert.equal(pageInfo(null, 2, 12, 50).next, false);
const at = (id, t) => ({ id, updated_at: `2026-12-0${t}T00:00:00Z` });
// review: 9 7 5 | mine: 8 6 (both maybe more)
let w = mergeWindow({ review: { rows: [at(1, 9), at(2, 7), at(3, 5)], done: false }, mine: { rows: [at(4, 8), at(5, 6)], done: false } }, 3);
assert.deepEqual(w.merged.slice(0, 3).map((m) => m.id), [1, 4, 2]);
assert.deepEqual(w.need, [], "both sources' last rows (5, 6) are older than the 3rd (7): settled");
w = mergeWindow({ review: { rows: [at(1, 9), at(2, 7), at(3, 5)], done: false }, mine: { rows: [at(4, 8), at(5, 6)], done: false } }, 4);
assert.deepEqual(w.need, ["mine"], "the 4th is 6, mine's last: an unread mine row could be as new");
w = mergeWindow({ review: { rows: [at(1, 9)], done: true }, mine: { rows: [at(4, 8), at(5, 6)], done: false } }, 5);
assert.deepEqual(w.need, ["mine"], "fewer than n rows: the source not done is read further");
w = mergeWindow({ review: { rows: [at(1, 9)], done: true }, mine: { rows: [at(4, 8)], done: true } }, 50);
assert.deepEqual([w.merged.length, w.need], [2, []], "both done: whatever there is");
w = mergeWindow({ review: { rows: [at(1, 9), at(2, 7)], done: false }, mine: { rows: [at(1, 9), at(3, 7)], done: false } }, 2);
assert.deepEqual(w.merged.map((m) => [m.id, m.why.join("+")]), [[1, "review+mine"], [2, "review"], [3, "mine"]], "one row per MR, both reasons");
assert.deepEqual(w.need, ["review", "mine"], "the 2nd (7) ties both last rows: both read further");
w = mergeWindow({ review: { rows: [], done: false }, mine: { rows: [at(4, 8)], done: true } }, 1);
assert.deepEqual(w.need, ["review"], "a source not read yet is read");
// The newest copy of an MR read in both lists wins; Next only with a row to show; past the end, the last page.
let m = mergeLists([at(1, 1), at(2, 3)], [at(3, 2), at(1, 4)]);
assert.deepEqual(m.map((x) => [x.id, x.updated_at.slice(8, 10), x.why.join("+")]), [[1, "04", "review+mine"], [2, "03", "review"], [3, "02", "mine"]], "mine's newer copy of 1 sorts it first");
m = mergeLists([at(1, 4)], [at(1, 1)]);
assert.equal(m[0].updated_at.slice(8, 10), "04", "review's newer copy is kept too");
// 2 a page; review read to the end, mine still has rows unread: Next waits for a 5th unique row to settle.
let pg = allPage({ review: { rows: [at(1, 9), at(2, 8), at(3, 7), at(4, 6)], done: true }, mine: { rows: [at(1, 4)], done: false } }, 2, 2);
assert.deepEqual(pg, { need: ["mine"] }, "page 2 is settled, but not whether a 5th row exists");
pg = allPage({ review: { rows: [at(1, 9), at(2, 8), at(3, 7), at(4, 6)], done: true }, mine: { rows: [at(5, 5), at(1, 4), at(2, 3)], done: true } }, 2, 2);
assert.deepEqual([pg.page, pg.rows.map((x) => x.id), pg.next, pg.prev], [2, [3, 4], true, true], "5 unique rows: a 3rd page");
pg = allPage({ review: { rows: [at(1, 9), at(2, 8), at(3, 7), at(4, 6)], done: true }, mine: { rows: [at(1, 4), at(2, 3)], done: true } }, 2, 2);
assert.deepEqual([pg.page, pg.next], [2, false], "the rows left were all duplicates: no Next");
pg = allPage({ review: { rows: [at(1, 9), at(2, 8), at(3, 7)], done: true }, mine: { rows: [], done: true } }, 5, 2);
assert.deepEqual([pg.page, pg.rows.map((x) => x.id), pg.next, pg.prev], [2, [3], false, true], "page 5 of 3 rows is page 2");
pg = allPage({ review: { rows: [], done: true }, mine: { rows: [], done: true } }, 3, 2);
assert.deepEqual([pg.page, pg.rows, pg.prev], [1, [], false], "nothing at all: page 1");
assert.equal(allPage({ review: { rows: [at(1, 9), at(2, 8)], done: true }, mine: { rows: [at(1, 9)], done: true } }, 1, 2).total, 2, "both read: the exact count");
assert.equal(allPage({ review: { rows: [at(1, 9), at(2, 8), at(3, 7), at(5, 6)], done: false }, mine: { rows: [at(4, 1)], done: true } }, 1, 2).total, null, "not read to the end: no count");
assert.deepEqual(["mergeable", "conflict", "checking", "draft_status", "not_approved", undefined].map(statusTone), ["go", "stop", "wait", "quiet", "todo", "todo"]);
console.log("ok");
