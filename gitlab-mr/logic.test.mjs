// node gitlab-mr/logic.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mergeLists, filterMrs, remotePath, sortThreads, diffRows, countLines, wordDiff, wordRows, literalMarkdown, looksBinary, contextOf, outdated, logTail, stagesOf, classify, glabCommand, tokenCheck, apiMessage, cleanHost, withLogin, stateOf, mergeStatusText, absoluteLinks, splitResponse, pageInfo, mergeWindow, allPage, statusTone } from "./mods/gitlab-mr/logic.js";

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

// Changed words: ranges into each line, adjacent ones joined.
const cut = (text, ranges) => ranges.map(([s, e]) => text.slice(s, e));
const wd = (a, b) => { const r = wordDiff(a, b); return r && [cut(a, r.a), cut(b, r.b)]; };
assert.deepEqual(wordDiff("the quick brown fox", "the slow brown fox"), { a: [[4, 9]], b: [[4, 8]] });
assert.deepEqual(wd("one two three four five", "one 2 three 4 five"), [["two", "four"], ["2", "4"]], "each changed word on its own");
assert.deepEqual(wd("설정을 배포 스크립트가 지운다", "설정을 배포 도구가 지운다"), [["스크립트가"], ["도구가"]], "Korean, by the words between spaces");
assert.deepEqual(wd("call(a, b);", "call(a, b, c);"), [[], [", c"]], "only added: the old line has no range");
assert.deepEqual(wd("    return x + 1;", "        return x + 1;"), [["    "], ["        "]], "a new indent is a change");
assert.deepEqual(wd("ok 👍 fine then", "ok 👎 fine then"), [["👍"], ["👎"]], "a surrogate pair stays whole");
assert.deepEqual(wd("same", "same"), [[], []]);
assert.equal(wordDiff("aaa bbb ccc", "xxx yyy ccc"), null, "over half of the line changed: nothing worth pointing at");
const many = (p) => Array.from({ length: 600 }, (_, i) => `${p}${i}`).join(" ");
assert.equal(wordDiff(`same ${many("a")}`, `same ${many("b")}`), null, "too many words to compare");
assert.deepEqual(wd(`${many("a")} x ${many("c")}`, `${many("a")} y ${many("c")}`), [["x"], ["y"]], "a long line with equal ends is still compared");
const left = { cells: 5 };
wordDiff("a b c d e f", "a x c d e f", left);
assert.equal(left.cells, 4, "one word against one: one comparison");

const pairs = (d, ...more) => wordRows(diffRows(d), ...more).map((r) => [r.text, r.marks ? cut(r.md, r.marks) : null]);
assert.deepEqual(pairs("@@ -1,4 +1,5 @@\n-let a = 1;\n-let b = 2;\n+let a = 10;\n+let b = 20;\n+let c = 30;\n ctx\n-gone\n ctx"), [
  ["@@ -1,4 +1,5 @@", null], ["-let a = 1;", ["1"]], ["-let b = 2;", ["2"]], ["+let a = 10;", ["10"]], ["+let b = 20;", ["20"]], ["+let c = 30;", null],
  [" ctx", null], ["-gone", null], [" ctx", null],
], "paired in order; the line left over has no marks; marks count the sign");
assert.deepEqual(pairs("-a*b = one;\n+a*b = two;").map((r) => r[1]), [["one"], ["two"]], "marks are places in the escaped line");
assert.deepEqual(pairs("-call(a, b);\n+call(a, b, c);").map((r) => r[1]), [null, ["\\, c"]], "nothing taken out: the old line stays plain");
const long = (n, end) => `${"x".repeat(n)} ${end}`;
assert.deepEqual(pairs(`-${long(19990, "fast")}\n+${long(19990, "slow")}`).map((r) => r[1]), [["fast"], ["slow"]]);
assert.deepEqual(pairs(`-${long(20000, "fast")}\n+${long(20000, "slow")}`).map((r) => r[1]), [null, null], "a line too long to mark");
const edge = (n) => pairs(`-${long(n - 5, "fast")}\n+${long(n - 5, "slow")}`).map((r) => Boolean(r[1]));
assert.deepEqual(edge(20000), [true, true], "the limit counts the line without its sign");
assert.deepEqual(edge(20001), [false, false]);
assert.deepEqual(wordRows(diffRows("-let a = 1;\n+let a = 2;\n-let b = 3;\n+let b = 4;"), undefined, 2).map((r) => Boolean(r.marks)), [true, true, false, false], "rows past those drawn get no marks");
assert.deepEqual(pairs("-let a = 1;\n ctx\n+let a = 2;").map((r) => r[1]), [null, null, null], "a context line between them: not a pair");
assert.deepEqual(pairs("-let a = 1;\n+let a = 2;\n-let b = 3;\n+let b = 4;").map((r) => r[1]), [["1"], ["2"], ["3"], ["4"]], "a new run starts over");
assert.deepEqual(pairs("-let a = 1;\n\\ No newline at end of file\n+let a = 2;").map((r) => r[1]), [["1"], null, ["2"]]);
assert.deepEqual(pairs("-let a = 1;\n+let a = 2;\n-let b = 3;\n+let b = 4;", 100).map((r) => r[1]), [["1"], ["2"], null, null], "past the budget: no marks");

// A line as Markdown that reads like the line, with each character's place in it.
const lm = (text) => { const { md, at } = literalMarkdown(text); assert.equal(at.length, text.length + 1); return [md, at]; };
assert.deepEqual(lm("+a*b"), ["\\+a\\*b", [0, 2, 3, 5, 6]]);
assert.equal(lm("`x` [y](z) | # <b> &amp; ~ _ {1.}!")[0], "\\`x\\` \\[y\\]\\(z\\) \\| \\# \\<b\\> \\&amp\\; \\~ \\_ \\{1\\.\\}\\!");
assert.deepEqual(lm("-  a b "), ["\\-\u00a0 a b\u00a0", [0, 2, 3, 4, 5, 6, 7, 8]], "runs and end spaces don't collapse; a single space can wrap");
assert.deepEqual(lm("\tx\r"), ["\u00a0\u00a0\u00a0\u00a0x\u00a0", [0, 4, 5, 6]], "a tab, and a CR that doesn't end the line");
assert.equal(lm("+\ta\tb")[0], "\\+\u00a0\u00a0\u00a0a\u00a0\u00a0\u00a0b", "tabs run to the next fourth column");
assert.deepEqual(lm("한👍."), ["한👍\\.", [0, 1, 2, 3, 5]]);

assert.equal(looksBinary("\x01\x02\x03\x04"), true, "binary without a NUL");
assert.equal(looksBinary(`${"text ".repeat(4000)}\0`), true, "a NUL anywhere");
assert.equal(looksBinary("a\tb\r\n\f\n한글 \x1b[31mred\x1b[0m and some more text\n"), false, "tabs, line ends and a few control characters are text");
assert.equal(looksBinary("\t\r\n\t\r\n"), false);
assert.equal(looksBinary("A\fB\f\f"), false, "form feeds are text");
assert.equal(looksBinary(""), false);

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

assert.deepEqual(JSON.parse(withLogin(null, "h").text), { gitlab_auth: "glab", gitlab_host: "h" }, "no file yet");
assert.deepEqual(JSON.parse(withLogin('{"agent":["codex"],"gitlab_host":"old"}', "new").text), { agent: ["codex"], gitlab_host: "new", gitlab_auth: "glab" }, "other keys kept");
assert.deepEqual(JSON.parse(withLogin('{"gitlab_host":"h"}', "h").text), { gitlab_host: "h", gitlab_auth: "glab" }, "the same host still gets gitlab_auth");
assert.deepEqual(withLogin('{"gitlab_host":"h","gitlab_auth":"glab"}', "h"), { same: true });
assert.deepEqual(withLogin('{"gitlab_auth":"glab"}', ""), { same: true });
assert.deepEqual(JSON.parse(withLogin('{"agent":["x"],"gitlab_host":"h"}', "").text), { agent: ["x"], gitlab_auth: "glab" }, "an empty host takes the key out");
assert.equal(withLogin("{oops", "h").error, "herdr-mods.json isn't valid JSON");
assert.equal(withLogin("[1]", "h").error, "herdr-mods.json isn't a JSON object");
assert.deepEqual(JSON.parse(withLogin("  \n", "h").text), { gitlab_auth: "glab", gitlab_host: "h" }, "an empty file counts as {}");

const nul = "The text or the host has a NUL character, which can't be passed to glab";
for (const platform of ["linux", "macos", "windows"]) for (const ignoreEnv of [false, true]) {
  assert.deepEqual(glabCommand({ platform, host: null, ignoreEnv, args: ["api", "-f", "body=a\0b", "x"] }), { error: nul }, "a NUL in an argument");
  assert.deepEqual(glabCommand({ platform, host: "h\0x", ignoreEnv, args: ["api", "user"] }), { error: nul }, "a NUL in the host");
}
assert.deepEqual(withLogin('{"gitlab_host":"h"}', "h\0x"), { error: nul }, "nor is it saved");

const unset = ["-u", "GITLAB_TOKEN", "-u", "GITLAB_ACCESS_TOKEN", "-u", "OAUTH_TOKEN"];
for (const platform of ["linux", "macos"]) {
  assert.deepEqual(glabCommand({ platform, host: null, ignoreEnv: false, args: ["api", "user"] }), { cmd: "glab", argv: ["api", "user"] });
  assert.deepEqual(glabCommand({ platform, host: "h:8181", ignoreEnv: false, args: ["api", "user"] }), { cmd: "env", argv: ["GITLAB_HOST=h:8181", "glab", "api", "user"] });
  assert.deepEqual(glabCommand({ platform, host: null, ignoreEnv: true, args: ["api", "user"] }), { cmd: "env", argv: [...unset, "glab", "api", "user"] });
  assert.deepEqual(glabCommand({ platform, host: "h", ignoreEnv: true, args: ["api", "user"] }), { cmd: "env", argv: [...unset, "GITLAB_HOST=h", "glab", "api", "user"] });
}
assert.deepEqual(glabCommand({ platform: "windows", host: null, ignoreEnv: false, args: ["api", "user"] }), { cmd: "glab", argv: ["api", "user"] });

// The script Windows gets, read back: PowerShell's '…' strings (a doubled quote is one), then the command line as glab splits it.
const scriptOf = (c) => {
  assert.equal(c.cmd, "powershell");
  assert.deepEqual(c.argv.slice(0, 3), ["-NoProfile", "-NonInteractive", "-EncodedCommand"]);
  return Buffer.from(c.argv[3], "base64").toString("utf16le");
};
const psString = (script, before) => {
  let out = "";
  for (let i = script.indexOf(before + "'") + before.length + 1; ; i++) {
    assert.ok(i < script.length, "the string ends");
    if (/['‘’‚‛]/.test(script[i]) && !/['‘’‚‛]/.test(script[++i])) return { text: out, rest: script.slice(i) };
    out += script[i];
  }
};
const winSplit = (line) => {
  const args = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === " ") continue;
    let arg = "";
    for (let quoted = false; i < line.length && (quoted || line[i] !== " "); i++) {
      const slashes = line.slice(i).match(/^\\*/)[0].length;
      if (line[i + slashes] === '"') {
        arg += "\\".repeat(slashes >> 1);
        i += slashes;
        if (slashes % 2) arg += '"'; else quoted = !quoted;
      } else if (slashes) { arg += "\\".repeat(slashes); i += slashes - 1; } else arg += line[i];
    }
    args.push(arg);
  }
  return args;
};
const nasty = ["api", "-X", "POST", "-f", 'body="hello world" it\'s ’curly‘ %PATH% & | > $env:X `n\r\nsecond line\n한글 🎉', "-f", "body=ends in \\", "-f", 'body=a\\"b \\\\"', "-f", "body=", "projects/1/x?a=1&b=g%2Fp"];
const script = scriptOf(glabCommand({ platform: "windows", host: "h’; exit:8181", ignoreEnv: true, args: nasty }));
const line = psString(script, "ProcessStartInfo]::new($glab.Path, ");
assert.deepEqual(winSplit(line.text), nasty, "every argument reaches glab as it was");
assert.equal(line.rest.split("\n")[0], ")", "and nothing of one is left over as script");
assert.equal(psString(script, "$env:GITLAB_HOST = ").text, "h’; exit:8181");
assert.match(script, /^Remove-Item Env:GITLAB_TOKEN, Env:GITLAB_ACCESS_TOKEN, Env:OAUTH_TOKEN -ErrorAction Ignore$/m);
assert.match(script, /\nexit \$p\.ExitCode$/);
assert.doesNotMatch(scriptOf(glabCommand({ platform: "windows", host: "h", ignoreEnv: false, args: ["api", "user"] })), /Remove-Item/, "a host alone keeps the tokens");
assert.doesNotMatch(scriptOf(glabCommand({ platform: "windows", host: null, ignoreEnv: true, args: ["api", "user"] })), /GITLAB_HOST/);
assert.equal(classify({ code: 127, stdout: "", stderr: script.match(/WriteLine\('(glab: [^']+)'\)/)[1] + "\r\n" }).kind, "missing", "PowerShell couldn't find glab");
assert.equal(classify(null, new Error("`herdr.exec`: cannot run powershell: The filename or extension is too long. (os error 206)")).kind, "other", "a reply too long for Windows");

if (process.platform !== "win32") {
  const has = (env) => { const { cmd, argv } = tokenCheck("linux"); const r = spawnSync(cmd, argv, { env: { PATH: process.env.PATH, ...env }, encoding: "utf8" }); assert.equal(r.stdout + r.stderr, ""); return r.status === 0; };
  assert.deepEqual([{}, { GITLAB_TOKEN: "" }, { GITLAB_TOKEN: "x" }, { GITLAB_ACCESS_TOKEN: "x" }, { OAUTH_TOKEN: "x y" }].map(has), [false, false, true, true, true]);
}
assert.equal(tokenCheck("windows").argv.at(-1), "if ($env:GITLAB_TOKEN -or $env:GITLAB_ACCESS_TOKEN -or $env:OAUTH_TOKEN) { exit 0 } else { exit 1 }");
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
