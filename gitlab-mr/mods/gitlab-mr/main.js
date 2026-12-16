// GitLab merge requests in a popup: the open ones you review and the ones you opened, from every repo.
// Enter opens one: Overview with approve, merge, rebase and close; the pipeline's jobs with their logs and
// retry; commits; changed files with their diffs; and the discussion threads, which you can answer and
// resolve. Every call is `glab api`, so glab holds the login and the host.

import { View, div, list } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, ScrollHandle, Scrollbar, TextView } from "gpui-base";
import { appHome, checking, closeOverlay, exec, focused, home, props, readTextFile, run, settings, theme, window, writeTextFile } from "herdr";
import { exists } from "fs/promises";
import { createHash } from "crypto";
import { mergeLists, filterMrs, refPath, remotePath, sortThreads, diffRows, countLines, wordRows, looksBinary, contextOf, outdated, logTail, stagesOf, classify, glabCommand, tokenCheck, ago, cleanHost, withLogin, stateOf, mergeStatusText, absoluteLinks, splitResponse, pageInfo, allPage, statusTone } from "./logic.js";

const TABS = ["Overview", "Pipeline", "Commits", "Changes", "Discussions"];
const ROW = 52;
const LIST_ROWS = 9;
const BODY = 470;
const WIDE = 900;
// The list's state choice: GitLab's state value, its button, and the word for an empty list.
const STATES = [["opened", "Open", "open"], ["merged", "Merged", "merged"], ["closed", "Closed", "closed"]];
// Every state reads one of these, a page at a time. All merges the other two (see readAll).
const SCOPES = [["all", "All"], ["mine", "Mine"], ["review", "Review requested"]];
const PAGE = 50;
// A theme colour at low alpha, for a fill behind text in that colour; `or` when the token isn't #rrggbb.
const tint = (c, or, alpha = "26") => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? c + alpha : or);
const LIST_W = 340;
const THREAD_ROWS = 5;
const TRACE_LINES = 200;
const DIFF_ROWS = 3000;
const FILE_CHARS = 1000000;
const TIMEOUT_MS = 30000;
const DEFAULT_AGENT = ["claude"];
const ACTIVE = new Set(["created", "waiting_for_resource", "preparing", "pending", "running", "scheduled"]);

const json = (text) => { try { return JSON.parse(text); } catch { return null; } };
const read = (path) => readTextFile(path).catch(() => null);
const enc = encodeURIComponent;
const firstLine = (s) => (s ?? "").split("\n").find((l) => l.trim())?.trim() ?? "";

// One `glab api` call. Strings go as -f (sent verbatim, a leading @ included), booleans as -F (typed).
// A read names the shape it needs (`want`: "array" or "object"); anything else, an empty body included, is an error.
// Only a write may succeed with an empty body.
// include: also GitLab's response headers, as `headers` (lowercased names), from `glab api -i`.
async function glab({ host, ignoreEnv }, endpoint, { method, fields, raw, want, include } = {}) {
  const args = ["api"];
  if (include) args.push("-i");
  if (method) args.push("-X", method);
  for (const [k, v] of Object.entries(fields ?? {})) args.push(typeof v === "string" ? "-f" : "-F", `${k}=${v}`);
  args.push(endpoint);
  const { cmd, argv, error } = glabCommand({ platform: window()?.platform, host, ignoreEnv, args });
  if (error) return { error: { kind: "other", message: error } };
  let rejected = null;
  const out = await exec(cmd, argv, { timeout: TIMEOUT_MS }).catch((e) => { rejected = e; return null; });
  const split = include && out ? splitResponse(out.stdout) : null;
  const r = split ? { ...out, stdout: split.body } : out;
  if (!r || r.code !== 0) return { error: classify(r, rejected) };
  if (raw) return { data: r.stdout };
  if (!r.stdout.trim()) return method ? { data: {} } : { error: { kind: "other", message: "GitLab sent an empty response" } };
  const data = json(r.stdout);
  if (data === null) return { error: { kind: "other", message: "GitLab sent a response that isn't JSON" } };
  const ok = want === "array" ? Array.isArray(data) : want === "object" ? data !== null && typeof data === "object" && !Array.isArray(data) : true;
  return ok ? { data, headers: split?.headers ?? null } : { error: { kind: "other", message: `GitLab sent ${Array.isArray(data) ? "a list" : typeof data} where ${want === "array" ? "a list" : "an object"} was expected` } };
}

// GitLab anchors a file in a web diff (an MR's or a commit's) by the SHA-1 of its path.
const anchor = (path) => createHash("sha1").update(path).digest("hex");

const PROBLEM = {
  missing: "glab not found",
  auth: "GitLab refused the login",
  network: "Can't reach GitLab",
  notfound: "Not found",
  gitlab: "GitLab said no",
  other: "glab failed",
};

// Errors the login box can fix: a refused login, or a host that can't be reached (often the wrong host or a missing port).
const FIXABLE = new Set(["auth", "network"]);

// For a refused login away from the list: the list may have loaded all the same, and then it has no Log in.
const BY_HAND = "If the list shows no Log in, the mod's RECIPE has how to log in by hand, under Requirements.";

// tokens: what glab does with the environment's tokens: "ignored" (gitlab_auth is "glab"), "refused" (one is set, so it's the one GitLab refused), or "none".
function hint(kind, host, login, tokens) {
  if (kind === "missing") return "Install the GitLab CLI (glab) and make sure it's on the PATH Herdr was started with.";
  if (kind === "auth" && tokens === "refused") return "Herdr has a token (GITLAB_TOKEN, GITLAB_ACCESS_TOKEN or OAUTH_TOKEN) from when it started, and glab uses it before its own login. " +
    (login ? "Log in (l, or Enter in the host box) runs glab auth login for the host below in a new tab, and uses glab's login from then on."
      : `Go back to the list and press Log in there, which uses glab's login from then on. ${BY_HAND}`);
  // Not "run glab auth login": in a terminal that has the refused token, glab doesn't save the new login (see login()).
  if (kind === "auth" && !login) return `Go back to the list and press Log in there, which runs glab auth login for ${host || "glab's default host"}. ${BY_HAND}`;
  if (kind === "auth") return "Log in (l, or Enter in the host box) runs glab auth login for the host below in a new tab " +
    "and saves it as gitlab_host in <Herdr home>/herdr-mods.json; glab keeps the token. Leave the host empty and glab asks for it." +
    (tokens === "ignored" ? "" : " Or start Herdr where GITLAB_TOKEN is set.");
  if (kind === "network" && login) return `Check the network, or fix the host below (with its port, e.g. gitlab.example.com:8080) and log in again. Now: ${host || "glab's default host"}.`;
  if (kind === "network") return `Check the network and the host (${host || "glab's default host"}).`;
  return "";
}

// A folder for the agent: one named like the project directly under a projects.json root, else home.
async function folderFor(name, roots, homeDir) {
  const own = roots.find((root) => root.split("/").filter(Boolean).pop() === name);
  if (own) return own;
  for (const root of roots) if (await exists(`${root}/${name}`).catch(() => false)) return `${root}/${name}`;
  return homeDir;
}

export default class GitlabMr extends View {
  init(_props, cx) {
    // A popup (mod.open) or a block in the layout, a panel beside the panes.
    this.popup = Boolean(props()?.overlay);
    this.width = 0;
    this.home = home();
    this.cfg = { host: null, ignoreEnv: false, agent: DEFAULT_AGENT, roots: [] };
    this.list = null;
    this.listError = null;
    this.listSeq = 0;
    this.detailSeq = 0;
    this.loginSeq = 0;
    this.filter = "";
    // query: the search words the next read sends; shownQuery: the ones the rows on screen came back for.
    this.query = "";
    this.shownQuery = "";
    this.at = 0;
    this.repo = null;
    this.repoNote = null;
    this.state = "opened";
    this.scope = "all";
    this.page = 1;
    this.paging = null;
    this.loading = false;
    // The MR last opened, found again in the list when you come back to it.
    this.pickedId = null;
    this.mr = null;
    this.drafts = new Map();
    // MR id → the label of the write running for it: one write per MR, and a reply that lands after you left doesn't touch another MR's screen.
    this.busy = new Map();
    this.scroll = ScrollHandle.new();
    this.bodyScroll = ScrollHandle.new();
    this.threadScroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Filter by project, title, branch or author…" });
    this.input.on("change", (_e, cx) => {
      // A value set by the mod itself (cleared on a host switch) isn't typing.
      if (this.input.value() === this.filter) return;
      this.filter = this.input.value();
      this.at = 0;
      this.scroll.scroll_to_item(0);
      // GitLab searches (title and description), once typing stops. Until then the rows shown answer the old words:
      // they can't be opened, the page can't turn, and a read still on its way is dropped.
      this.searchTask?.cancel();
      this.listSeq++;
      this.query = this.filter.trim();
      this.page = 1;
      this.loading = true;
      this.searchTask = cx.timer.after(400, (cx) => this.requery(cx, () => {}));
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.openMr(this.rows()[this.at], cx));
    this.input.on("focus", () => { this.filterFocused = true; });
    this.input.on("blur", () => { this.filterFocused = false; });
    // A panel shares the window with terminals: what you were typing there must not land in the filter.
    if (this.popup) this.input.focus();
    this.hostInput = InputState.new({ placeholder: "gitlab.example.com" });
    this.hostInput.on("submit", (_e, cx) => this.login(cx));
    this.hostInput.on("focus", () => { this.hostFocused = true; });
    this.hostInput.on("blur", () => { this.hostFocused = false; });
    this.handle = cx.focus_handle();
    if (checking()) return;
    // Opening the popup can take focus back from the first call.
    if (this.popup) cx.timer.after(600, () => this.settleFocus());
    cx.spawn(async (cx) => { await this.loadConfig(); this.hostInput.set_value(this.cfg.host ?? ""); await this.loadList(cx); });
  }

  async loadConfig() {
    const cfg = json(await read(`${appHome()}/herdr-mods.json`)) ?? {};
    const roots = json(await read(`${appHome()}/projects.json`))?.roots;
    this.cfg = {
      host: typeof cfg.gitlab_host === "string" && cfg.gitlab_host ? cfg.gitlab_host : null,
      ignoreEnv: cfg.gitlab_auth === "glab",
      agent: Array.isArray(cfg.agent) && cfg.agent.length && cfg.agent.every((a) => typeof a === "string") ? cfg.agent : DEFAULT_AGENT,
      roots: (Array.isArray(roots) ? roots : []).filter((r) => typeof r === "string").map((r) => (r === "~" ? this.home : r.startsWith("~/") ? `${this.home}/${r.slice(2)}` : r)),
    };
  }

  async api(endpoint, opts) {
    const login = this.loginSeq;
    const r = await glab(this.cfg, endpoint, opts);
    // Leaving the MR then reads the list again, which shows the login box the hint sends you to.
    if (r.error?.kind === "auth" && this.mr && login === this.loginSeq) this.dirty = true;
    // Whether the refused token came from Herdr's environment, for the hint. Asked once: that environment doesn't change while Herdr runs.
    if (r.error?.kind === "auth" && !this.cfg.ignoreEnv) {
      const { cmd, argv } = tokenCheck(window()?.platform);
      this.tokenCheck ??= exec(cmd, argv, { timeout: TIMEOUT_MS }).then((c) => c.code === 0, () => false);
      this.hasToken = await this.tokenCheck;
    }
    return r;
  }

  // Only the latest of overlapping loads lands: an older one could bring back an MR a later write closed.
  // Every read that is still the latest ends with `loading` off, whether it worked or not.
  // Every read that is still the latest ends with `loading` off, whether it worked or not.
  // keep: a page turn, which reuses All's rows already read; any other read starts All over.
  async loadList(cx, keep = false) {
    const seq = ++this.listSeq;
    this.listError = null;
    this.loading = true;
    // A failed read leaves the last page that came back on screen, with its Prev and Next: only the error is new,
    // and the next Prev, Next or reload start from that page and its search words.
    const fail = (error) => {
      this.loading = false;
      this.listError = error;
      this.list ??= [];
      if (this.paging) { this.page = this.paging.page; this.query = this.shownQuery; }
      this.settleFocus();
      cx.notify();
    };
    const me = await this.api("user", { want: "object" });
    if (seq !== this.listSeq) return;
    if (me.error) return fail(me.error);
    this.me = me.data;
    let page = this.page;
    const search = this.query;
    const q = `state=${this.state}&per_page=${PAGE}&order_by=updated_at&sort=desc${search ? `&search=${enc(search)}` : ""}`;
    const query = { review: `merge_requests?scope=all&reviewer_username=${enc(this.me.username)}&${q}`, mine: `merge_requests?scope=created_by_me&${q}` };
    cx.notify();
    const one = (page) => this.api(`${query[this.scope]}&page=${page}`, { want: "array", include: true });
    let r = this.scope === "all" ? await this.readAll(query, page, keep, seq) : await one(page);
    if (seq !== this.listSeq) return;
    // Fewer rows than before (a reload, a merge): a page past the end shows the last page there is.
    // shortcut: past 10,000 rows GitLab sends no X-Total-Pages and the empty page stays, until that matters.
    const last = this.scope === "all" || r.error || r.data.length || page === 1 ? null : pageInfo(r.headers, page, 0, PAGE).pages;
    if (last !== null && last < page) {
      page = Math.max(1, last);
      r = await one(page);
      if (seq !== this.listSeq) return;
    }
    if (r.error) return fail(r.error);
    this.loading = false;
    this.shownQuery = search;
    if (this.scope === "all") {
      this.list = r.rows;
      this.paging = r.paging;
      this.page = r.paging.page;
    } else {
      this.page = page;
      this.list = this.scope === "review" ? mergeLists(r.data, null) : mergeLists(null, r.data);
      this.paging = pageInfo(r.headers, page, r.data.length, PAGE);
    }
    this.findPicked();
    this.settleFocus();
    cx.notify();
  }

  // Page `page` of All: the review-requested and mine queries read a page at a time, only as far as allPage
  // needs, into a buffer kept across page turns (`keep`) for the same host and query. The total is an upper bound:
  // an MR can be in both.
  async readAll(query, page, keep, seq) {
    const sig = JSON.stringify([this.cfg.host, query]);
    if (!keep || this.allBuf?.sig !== sig) {
      const fresh = () => ({ rows: [], next: 1, done: false, total: null });
      this.allBuf = { sig, src: { review: fresh(), mine: fresh() } };
    }
    const src = this.allBuf.src;
    for (;;) {
      if (seq !== this.listSeq) return {};
      const got = allPage(src, page, PAGE);
      const need = got.need;
      if (!need.length) {
        const totals = [src.review.total, src.mine.total];
        return { rows: got.rows, paging: { page: got.page, total: got.total, pages: null, upTo: totals.includes(null) ? null : totals[0] + totals[1], next: got.next, prev: got.prev } };
      }
      const read = await Promise.all(need.map((k) => this.api(`${query[k]}&page=${src[k].next}`, { want: "array", include: true })));
      const errors = read.map((g) => g.error).filter(Boolean);
      // An error the login box can fix comes first: it's the one that has something to offer.
      if (errors.length) return { error: errors.find((e) => FIXABLE.has(e.kind)) ?? errors[0] };
      need.forEach((k, i) => {
        const s = src[k];
        const info = pageInfo(read[i].headers, s.next, read[i].data.length, PAGE);
        s.rows.push(...read[i].data);
        s.total ??= info.total;
        s.done = !info.next || !read[i].data.length;
        s.next++;
      });
    }
  }

  // r and Reload: the page and search on screen again, or, after a search that failed, the new words from page 1.
  reloadList(cx) {
    if (this.filter.trim() !== this.query) { this.query = this.filter.trim(); this.page = 1; }
    cx.spawn(async (cx) => this.loadList(cx));
  }

  // The rows come back already searched by GitLab: the filter's words aren't applied again, only Ctrl+R's repo.
  rows() { return filterMrs(this.list ?? [], "", this.repo); }

  // A new read of the list after change(): the read on its way is dropped, and the list starts at the top.
  requery(cx, change, keep = false) {
    this.searchTask?.cancel();
    this.listSeq++;
    this.loading = true;
    change();
    this.at = 0;
    this.scroll.scroll_to_item(0);
    cx.notify();
    cx.spawn(async (cx) => this.loadList(cx, keep));
  }

  // From the page on screen, once: `loading` goes on at the press, so a second press waits for this page.
  turnPage(cx, by) {
    const p = this.paging;
    if (this.loading || !p || (by > 0 ? !p.next : !p.prev)) return;
    this.requery(cx, () => { this.page = p.page + by; }, true);
  }

  setScope(cx, scope) {
    if (scope === this.scope) return;
    this.requery(cx, () => { this.scope = scope; this.page = 1; this.list = null; this.paging = null; this.pickedId = null; });
  }

  // The MR you opened, selected and scrolled to in the list as it is now. By host and id: hovering moves `at`, and a reload reorders.
  findPicked() {
    const i = this.pickedId === null ? -1 : this.rows().findIndex((m) => this.mrKey(m) === this.pickedId);
    if (i >= 0) this.at = i;
    this.scroll.scroll_to_item(this.at);
  }

  setState(cx, state) {
    if (state === this.state) return;
    // A read for the old state still on its way must not land in the new one, nor a search typed for it.
    this.searchTask?.cancel();
    this.listSeq++;
    this.state = state;
    this.list = null;
    this.listError = null;
    this.at = 0;
    this.pickedId = null;
    this.page = 1;
    this.paging = null;
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => this.loadList(cx));
  }

  // Whether the screen shows the login box: any of the list's reads refused, or an MR that didn't load for it. l and r follow the same rule.
  // list: the list's box, which a wide panel shows beside an open MR.
  loginShown(list = !this.mr) { return list ? FIXABLE.has(this.listError?.kind) : Boolean(this.d && !this.d.loaded && FIXABLE.has(this.d.error?.kind)); }

  // A panel wide enough for the list and the MR side by side.
  wide() { return !this.popup && this.width >= WIDE; }

  // The filter would take l and r as typing: while the list shows the login box, the keyboard goes to the popup. The host field keeps it.
  settleFocus() {
    if (this.mr || (this.hostFocused && this.loginShown())) return;
    // A panel only moves the keyboard it already has.
    if (!this.popup && !this.handle.is_focused() && !this.filterFocused) return;
    if (this.loginShown()) this.handle.focus();
    else this.input.focus();
  }

  // Drafts and running writes, per GitLab host and MR: the same MR id on another host is another MR.
  mrKey(mr = this.mr) { return `${this.cfg.host ?? ""} ${mr.id}`; }

  // glab asks for the token in its own prompt, in a terminal: a token typed into the popup would travel as a process argument.
  // The host isn't secret, so it goes as one, and is kept as gitlab_host for the next calls.
  // From here on glab's own login is used, not the environment's token. The login runs without it too: glab checks a new
  // login with the environment's token first, and drops the login when that one is refused (glab 1.116).
  login(cx) {
    const host = cleanHost(this.hostInput.value());
    const { cmd, argv, error } = glabCommand({ platform: window()?.platform, host: null, ignoreEnv: true, args: ["auth", "login", ...(host ? ["--hostname", host] : [])] });
    if (error) { this.hostNote = error; return cx.notify(); }
    run("terminal.open", { argv: [cmd, ...argv], folder: this.home, place: "tab", name: "glab login" });
    if (host !== (this.cfg.host ?? "") || !this.cfg.ignoreEnv) this.switchLogin(host);
    this.loginStarted = true;
    this.hostNote = null;
    // So the r that follows reloads instead of going into the host box.
    this.handle.focus();
    cx.notify();
    cx.spawn(async (cx) => { this.hostNote = await this.saveLogin(host); cx.notify(); });
  }

  // To another host, or on the same one from the environment's token to glab's own login, which can be another account: an MR
  // read, or a merge asked for, as the old one isn't acted on as the new one. What was read goes: reads still on their way are
  // dropped, the open MR closes, and the list waits for r with the login box. Drafts stay under their host's keys, and so does
  // the mark of a write still running.
  switchLogin(host) {
    const error = FIXABLE.has(this.listError?.kind) ? this.listError : this.d?.error;
    this.cfg.host = host || null;
    this.cfg.ignoreEnv = true;
    this.listSeq++;
    this.detailSeq++;
    this.loginSeq++;
    this.mr = null;
    this.d = null;
    this.sub = null;
    this.confirm = null;
    this.editing = null;
    this.msg = null;
    this.dirty = false;
    this.me = null;
    this.list = [];
    this.loading = false;
    this.listError = error;
    this.at = 0;
    // Words typed for the old host aren't sent to the new one, and the old pages don't apply.
    this.searchTask?.cancel();
    this.filter = "";
    this.query = "";
    this.shownQuery = "";
    this.input.set_value("");
    this.page = 1;
    this.paging = null;
  }

  // gitlab_host and gitlab_auth into herdr-mods.json, other mods' keys left as they are. A file changed meanwhile, unreadable or not JSON is not written: the reason comes back.
  async saveLogin(host) {
    if (checking()) return null;
    const path = `${appHome()}/herdr-mods.json`;
    let old;
    try { old = await readTextFile(path); } catch (e) { return `gitlab_host and gitlab_auth not saved: ${e?.message ?? e}`; }
    const next = withLogin(old, host);
    if (next.error) return `gitlab_host and gitlab_auth not saved: ${next.error}`;
    if (next.same) return null;
    return writeTextFile(path, next.text, old).then(() => null, (e) => `gitlab_host and gitlab_auth not saved: ${e?.message ?? e}`);
  }

  // The focused pane's repo, from its origin remote; on again turns it off.
  async toggleRepo(cx) {
    if (this.repo) { this.repo = null; this.repoNote = null; return cx.notify(); }
    const cwd = focused()?.cwd;
    const r = cwd ? await exec("git", ["-C", cwd, "remote", "get-url", "origin"], { timeout: 5000 }).catch(() => null) : null;
    const path = r?.code === 0 ? remotePath(r.stdout) : null;
    this.repo = path;
    this.repoNote = path ? null : "The focused pane isn't in a git repo with an origin remote";
    this.at = 0;
    cx.notify();
  }

  // ---- detail ----

  base(mr = this.mr) { return `projects/${mr.project_id}/merge_requests/${mr.iid}`; }

  openMr(mr, cx) {
    // Rows on screen while a new page or search is read answer the old one.
    if (!mr || this.loading) return;
    this.mr = mr;
    this.pickedId = this.mrKey(mr);
    this.d = null;
    this.tab = 0;
    this.cur = [0, 0, 0, 0, 0];
    this.sub = null;
    this.confirm = null;
    this.msg = null;
    this.banner = null;
    this.editing = null;
    this.handle.focus();
    cx.notify();
    cx.spawn(async (cx) => this.loadDetail(cx));
  }

  async loadDetail(cx) {
    const mr = this.mr;
    if (!mr) return;
    // Only the latest read lands: an older one finishing last would undo what a write just showed (Approve twice).
    const seq = ++this.detailSeq;
    const b = this.base(mr);
    const [full, approvals, commits, diffs, discussions] = await Promise.all([
      this.api(b, { want: "object" }), this.api(`${b}/approvals`, { want: "object" }), this.api(`${b}/commits?per_page=100`, { want: "array" }),
      // shortcut: one page of 100 files and 100 threads; follow the Link header (glab --paginate prints arrays back to back) if MRs get bigger.
      this.api(`${b}/diffs?per_page=100`, { want: "array" }), this.api(`${b}/discussions?per_page=100`, { want: "array" }),
    ]);
    const pipe = full.data?.head_pipeline;
    // A pipeline run in a fork belongs to the fork's project, and so do its jobs.
    const pipeProject = pipe?.project_id ?? mr.project_id;
    // A host switch or a newer read meanwhile: the old MR's pipeline isn't asked of the new host.
    if (this.mr !== mr || seq !== this.detailSeq) return;
    const jobs = pipe ? await this.api(`projects/${pipeProject}/pipelines/${pipe.id}/jobs?per_page=100`, { want: "array" }) : { data: [] };
    if (this.mr !== mr || seq !== this.detailSeq) return;
    // ref: the commit that has the whole file, or the one before the change for a deleted file. Kept with the diff it
    // belongs to: r can bring a newer head while the diff stays on screen.
    const refs = full.data?.diff_refs;
    const files = (diffs.data ?? []).map((f) => ({ ...f, ...countLines(f.diff), ref: f.deleted_file ? refs?.base_sha : refs?.head_sha }));
    this.d = {
      mr: full.data ?? mr, loaded: Boolean(full.data), approvals: approvals.data, commits: commits.data ?? [], files, pipe,
      jobs: stagesOf(jobs.data).flatMap((s) => s.jobs).map((j) => ({ ...j, projectId: pipeProject })), threads: sortThreads(discussions.data),
      error: full.error ?? approvals.error ?? commits.error ?? diffs.error ?? discussions.error ?? jobs.error ?? null,
    };
    if (!this.confirm) this.mergeOpts = this.defaultMerge();
    cx.notify();
  }

  // GitLab's own settings: squash and source-branch removal as the MR has them, auto-merge if it's already on or a pipeline is still running.
  defaultMerge() {
    const m = this.d.mr;
    return {
      squash: Boolean(m.squash || m.squash_on_merge),
      remove: Boolean(m.force_remove_source_branch ?? m.should_remove_source_branch),
      auto: Boolean(m.merge_when_pipeline_succeeds || ACTIVE.has(this.d.pipe?.status)),
    };
  }

  back(cx) {
    this.banner = null;
    if (this.editing) { this.editing = null; this.handle.focus(); }
    else if (this.confirm) this.confirm = null;
    else if (this.sub?.whole) this.sub.whole = null;
    else if (this.sub?.kind === "commit" && this.sub.file) { this.sub.file = null; this.bodyScroll.scroll_to_item(this.sub.at); }
    else if (this.sub) { this.sub = null; this.bodyScroll.scroll_to_item(this.cur[this.tab]); }
    else if (this.mr) {
      this.mr = null;
      this.findPicked();
      this.input.focus();
      if (this.dirty) { this.dirty = false; cx.spawn(async (cx) => this.loadList(cx)); }
    } else if (this.popup) return closeOverlay(props().overlay);
    else return;
    cx.notify();
  }

  // A write for the open MR: shows `busy`, then GitLab's error as it came, or `done` and a reload. `after(ok, here)` runs when the write ends.
  // The MR is held from the start: if you left it meanwhile, its screen isn't touched; a success still reloads the list.
  // Taken synchronously, so a second press before the write starts is refused.
  act(cx, label, endpoint, opts, done, after) {
    const mr = this.mr;
    if (!mr) return;
    const id = this.mrKey(mr);
    if (this.busy.has(id)) return;
    this.busy.set(id, label);
    this.msg = null;
    this.banner = null;
    cx.notify();
    const login = this.loginSeq;
    cx.spawn(async (cx) => {
      const r = await this.api(endpoint, opts);
      const here = Boolean(this.mr) && this.mrKey() === id;
      // Sent before a Log in: only its own draft and busy mark are settled. A message or a reload would be the old login's, on the new one's screen.
      if (login !== this.loginSeq) {
        after?.(!r.error, here);
        this.busy.delete(id);
        return cx.notify();
      }
      if (!r.error) this.dirty = true;
      // A write that worked shows as a banner under the header until the next action; an error stays on the message line.
      if (here && r.error) this.msg = { bad: true, text: `${label} failed: ${r.error.message}` };
      if (here && !r.error) this.banner = { id, text: done };
      after?.(!r.error, here);
      // The MR stays busy until the reload shows the write's result: a second press before it would act on the old state (Approve twice).
      if (here && !r.error) {
        try { await this.loadDetail(cx); } finally { this.busy.delete(id); }
        return cx.notify();
      }
      this.busy.delete(id);
      if (!this.mr && this.dirty) { this.dirty = false; return this.loadList(cx); }
      cx.notify();
    });
  }

  // Whether an action can be taken on the MR as shown, for its button and its key alike.
  can(action) {
    const m = this.d?.loaded ? this.d.mr : null;
    if (!m) return false;
    const a = this.d.approvals ?? {};
    const opened = m.state === "opened";
    if (action === "approve") return opened && (a.user_has_approved || a.user_can_approve !== false);
    if (action === "merge") return opened && m.user?.can_merge !== false;
    if (action === "rebase") return opened;
    if (action === "state") return opened || m.state === "closed";
    return false;
  }

  // Merge and close ask first. What they'll act on is fixed here, as shown: a refresh before Enter that changes it asks again.
  ask(cx, kind) {
    const m = this.d.mr;
    if (this.busy.has(this.mrKey())) return;
    if (kind === "merge") this.mergeOpts = this.defaultMerge();
    this.confirm = { kind, project_id: m.project_id, iid: m.iid, sha: m.sha, state: m.state };
    cx.notify();
  }

  // The confirmed action, or null (and the row closed with a note) when the MR changed since the row opened,
  // its last read failed, or the action is no longer allowed.
  confirmed(cx) {
    // A write still running on this MR: keep the row so Enter can be pressed again once it's done.
    if (this.mr && this.busy.has(this.mrKey())) return null;
    const c = this.confirm;
    const m = this.d?.loaded ? this.d.mr : null;
    this.confirm = null;
    if (c && m && m.project_id === c.project_id && m.iid === c.iid && m.sha === c.sha && m.state === c.state
      && this.can(c.kind === "merge" ? "merge" : "state")) return c;
    this.msg = { bad: true, text: "The merge request changed since you asked: check it and confirm again" };
    cx.notify();
    return null;
  }

  approve(cx) {
    if (!this.can("approve")) return;
    const yes = !this.d.approvals?.user_has_approved;
    // sha: GitLab refuses the approval if commits came in after the ones on screen.
    this.act(cx, yes ? "Approve" : "Unapprove", `${this.base()}/${yes ? "approve" : "unapprove"}`, { method: "POST", fields: yes ? { sha: this.d.mr.sha } : {} }, yes ? "Approved" : "Approval taken back");
  }

  merge(cx) {
    const c = this.confirmed(cx);
    if (!c) return;
    const o = this.mergeOpts;
    // auto_merge is the name since GitLab 17.11; merge_when_pipeline_succeeds is the older one, still read. sha refuses the merge if new commits came in.
    this.act(cx, "Merge", `${this.base(c)}/merge`, {
      method: "PUT",
      fields: { squash: o.squash, should_remove_source_branch: o.remove, auto_merge: o.auto, merge_when_pipeline_succeeds: o.auto, sha: c.sha },
    }, o.auto ? "Set to merge when the pipeline succeeds" : "Merged");
  }

  rebase(cx) { if (this.can("rebase")) this.act(cx, "Rebase", `${this.base()}/rebase`, { method: "PUT" }, "Rebase started; refresh with r in a moment"); }

  close(cx) {
    const c = this.confirmed(cx);
    if (c) this.act(cx, "Close", this.base(c), { method: "PUT", fields: { state_event: "close" } }, "Closed");
  }

  // Close asks first; reopen doesn't.
  toggleState(cx) {
    if (!this.can("state")) return;
    if (this.d.mr.state === "opened") return this.ask(cx, "close");
    this.act(cx, "Reopen", this.base(), { method: "PUT", fields: { state_event: "reopen" } }, "Reopened");
  }

  retry(cx, job) {
    if (job) this.act(cx, `Retry ${job.name}`, `projects/${job.projectId}/jobs/${job.id}/retry`, { method: "POST" }, `${job.name} started again`);
  }

  showLog(cx, job) {
    if (!job) return;
    this.sub = { kind: "log", job, lines: null, error: null };
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await this.api(`projects/${job.projectId}/jobs/${job.id}/trace`, { raw: true });
      if (this.sub?.job !== job) return;
      this.sub.lines = r.error ? [] : logTail(r.data, TRACE_LINES);
      this.sub.error = r.error;
      this.bodyScroll.scroll_to_item(Math.max(0, this.sub.lines.length - 1));
      cx.notify();
    });
  }

  draft(key) {
    if (!this.drafts.has(key)) {
      const s = TextareaState.new({ placeholder: key.endsWith(":new") ? "A comment on the merge request…" : "Reply…", rows: 4 });
      s.on("submit", (e, cx) => { if (e.secondary) this.send(cx); });
      this.drafts.set(key, s);
    }
    return this.drafts.get(key);
  }

  // Thread id, or "new" for a comment on the MR itself. The draft is kept per MR and thread until it's sent.
  edit(cx, thread) {
    this.editing = thread ?? "new";
    this.draft(`${this.mrKey()}:${this.editing}`).focus();
    cx.notify();
  }

  send(cx) {
    const target = this.editing;
    const key = `${this.mrKey()}:${target}`;
    const state = this.drafts.get(key);
    const body = state?.value() ?? "";
    // Ctrl+Enter can arrive as the textarea's submit and as a key: act takes the MR's busy slot before either can start a second write.
    if (!body.trim()) return;
    const endpoint = target === "new" ? `${this.base()}/notes` : `${this.base()}/discussions/${target}/notes`;
    this.act(cx, target === "new" ? "Comment" : "Reply", endpoint, { method: "POST", fields: { body } }, target === "new" ? "Comment added" : "Reply sent", (ok, here) => {
      // Only the text that was sent goes: a failed send, or words typed while it was on its way, stay in the box.
      if (!ok || this.drafts.get(key) !== state || state.value() !== body) return;
      if (here && this.editing === target) { this.editing = null; this.handle.focus(); }
      this.drafts.delete(key);
      state.release();
    });
  }

  resolve(cx, thread) {
    if (!thread?.notes.some((n) => n.resolvable)) return;
    const to = thread.open;
    this.act(cx, to ? "Resolve" : "Unresolve", `${this.base()}/discussions/${thread.id}`, { method: "PUT", fields: { resolved: to } }, to ? "Resolved" : "Reopened the thread");
  }

  openFile(cx, file) { if (file) cx.open_url(`${this.d.mr.web_url}/diffs#${anchor(file.new_path)}`); }

  // A commit of the MR: its message and its own changed files, each with the diff screen Changes uses.
  showCommit(cx, c) {
    if (!c) return;
    const sub = { kind: "commit", commit: c, files: null, error: null, at: 0, file: null };
    const project = this.d.mr.project_id;
    this.sub = sub;
    this.bodyScroll.scroll_to_item(0);
    cx.notify();
    cx.spawn(async (cx) => {
      // shortcut: one page of 100 files, as for the MR's own diffs.
      const r = await this.api(`projects/${project}/repository/commits/${c.id}/diff?per_page=100`, { want: "array" });
      if (this.sub !== sub) return;
      sub.files = (r.data ?? []).map((f) => ({ ...f, ...countLines(f.diff), ref: f.deleted_file ? c.parent_ids?.[0] ?? `${c.id}^` : c.id }));
      sub.error = r.error;
      cx.notify();
    });
  }

  // In a commit: the commit's page, or the open file's place in it.
  openCommit(cx) {
    const { commit: c, file } = this.sub;
    cx.open_url(file ? `${c.web_url}#${anchor(file.new_path)}` : c.web_url);
  }

  // A changed file's diff. sub: the commit screen it opens in; none for the MR's Changes.
  // Its words are compared and its marked lines made into Markdown here, once, and not while drawing: Herdr stops a render at about 50ms.
  showDiff(cx, file, sub = { kind: "diff" }) {
    sub.file = file;
    this.sub = sub;
    cx.notify();
    cx.spawn(async (cx) => {
      if (!file.rows) {
        file.rows = wordRows(diffRows(file.diff), undefined, DIFF_ROWS);
        file.added = new Set(file.rows.filter((r) => r.kind === "+").map((r) => r.new));
      }
      cx.notify();
    });
  }

  // The open diff's whole file, after the change (a deleted one: before it), and back.
  // shortcut: a push between the parallel reads of the MR and /diffs tints the wrong lines here too (see renderThreads); take both from /versions if that shows up.
  toggleFile(cx) {
    const sub = this.sub;
    const f = sub?.file;
    if (!f) return;
    if (sub.whole) return this.back(cx);
    const whole = { lines: null, note: null, error: null };
    const project = this.d.mr.project_id;
    sub.whole = whole;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await this.api(`projects/${project}/repository/files/${enc(f.new_path)}/raw?ref=${enc(f.ref)}`, { raw: true });
      if (this.sub?.whole !== whole) return;
      const text = r.data ?? "";
      whole.error = r.error;
      whole.note = looksBinary(text) ? "This file is binary: open it in the browser"
        : text.length > FILE_CHARS ? "This file is too large to show here: open it in the browser"
        : !text ? "The file is empty" : null;
      whole.lines = whole.note ? [] : text.replace(/\r?\n$/, "").split(/\r?\n/);
      cx.notify();
    });
  }

  // The file's own page at that commit; its place in the diff is openFile's and openCommit's.
  openWhole(cx) {
    const f = this.sub.file;
    cx.open_url(`${this.d.mr.web_url.replace(/\/-\/merge_requests\/.*$/, "")}/-/blob/${f.ref}/${f.new_path.split("/").map(enc).join("/")}`);
  }

  async handOff() {
    const m = this.d?.mr ?? this.mr;
    const folder = await folderFor(refPath(m).split("/").pop(), this.cfg.roots, this.home);
    if (this.popup) closeOverlay(props().overlay);
    run("terminal.open", {
      argv: [...this.cfg.agent, `GitLab MR ${m.references?.full} (${m.web_url}) 을 맡아 주세요. 미해결 리뷰 thread 와 pipeline 상태부터 확인해 주세요.`],
      folder, place: "tab", name: `mr ${m.references?.short ?? m.iid}`,
    });
  }

  // ---- keys ----

  onKey(e, cx) {
    const k = e.key;
    const ctrl = e.modifiers.control || e.modifiers.platform;
    // A panel's list has nothing to close: Esc goes on to Herdr.
    if (k === "escape" && !this.popup && !this.mr) return;
    if (k === "escape") { cx.stop_propagation(); return this.back(cx); }
    // Typing in a login box's host field, whichever side it's on: no shortcut, Ctrl+R included.
    if (this.hostFocused && (this.loginShown(true) || (this.mr && this.loginShown(false)))) return;
    // Brackets, not letters: the filter takes letters, and Alt+digits pick spaces in Herdr. Wherever the list is on screen,
    // but not in a reply box.
    if (ctrl && (k === "[" || k === "]") && (!this.mr || this.wide()) && !this.editing) {
      cx.stop_propagation();
      const i = STATES.findIndex(([s]) => s === this.state);
      return this.setState(cx, STATES[(i + (k === "]" ? 1 : STATES.length - 1)) % STATES.length][0]);
    }
    // Side by side, the filter and the list's host field keep the list's keys while an MR is open.
    if (!this.mr || (this.wide() && (this.filterFocused || this.hostFocused))) {
      if (ctrl && k === "r") { cx.stop_propagation(); return void cx.spawn(async (cx) => this.toggleRepo(cx)); }
      // Not letters, which the filter takes: PageUp/PageDown and Ctrl+Shift+S are free in Herdr's keys.
      if (k === "pageup" || k === "pagedown") { cx.stop_propagation(); return this.turnPage(cx, k === "pagedown" ? 1 : -1); }
      if (ctrl && e.modifiers.shift && k.toLowerCase() === "s") {
        cx.stop_propagation();
        const i = SCOPES.findIndex(([v]) => v === this.scope);
        return this.setScope(cx, SCOPES[(i + 1) % SCOPES.length][0]);
      }
      const rows = this.rows();
      // Only with the keyboard on the popup itself: in the filter these are letters.
      if (this.handle.is_focused()) {
        if ((this.loginShown(true) && k === "l") || (k === "r" && (this.loginShown(true) || !this.popup))) {
          cx.stop_propagation();
          return k === "l" ? this.login(cx) : this.reloadList(cx);
        }
        if (k === "enter" && rows.length) { cx.stop_propagation(); return this.openMr(rows[this.at], cx); }
      }
      if (!rows.length || (k !== "down" && k !== "up")) return;
      this.at = (this.at + (k === "down" ? 1 : rows.length - 1)) % rows.length;
      this.scroll.scroll_to_item(this.at);
      cx.stop_propagation();
      return cx.notify();
    }
    if (this.editing) {
      if (ctrl && k === "enter") { cx.stop_propagation(); this.send(cx); }
      // Everything else is typing.
      return;
    }
    if (!this.d) {
      // The MR is still loading: side by side, the list's login box beside it still takes l and r.
      if (this.wide() && this.handle.is_focused() && this.loginShown(true) && (k === "l" || k === "r")) {
        cx.stop_propagation();
        return k === "l" ? this.login(cx) : this.reloadList(cx);
      }
      return;
    }
    cx.stop_propagation();
    if (k === "tab") { this.tab = (this.tab + (e.modifiers.shift ? TABS.length - 1 : 1)) % TABS.length; this.sub = null; this.confirm = null; this.bodyScroll.scroll_to_item(0); return cx.notify(); }
    // Ctrl+F, Alt+O and the like aren't these letters.
    if (k.length === 1 && (ctrl || e.modifiers.alt || e.modifiers.shift)) return;
    if (k === "o" && !this.sub) return cx.open_url(this.d.mr.web_url);
    // Side by side, r and l also serve the list beside the MR, whose box shows them.
    if (k === "r" && !this.confirm) {
      this.msg = null;
      this.banner = null;
      if (this.wide()) this.reloadList(cx);
      return void cx.spawn(async (cx) => this.loadDetail(cx));
    }
    if (k === "l" && (this.loginShown() || (this.wide() && this.loginShown(true)))) return this.login(cx);
    if (this.confirm) {
      const o = this.mergeOpts;
      if (k === "enter") return this.confirm.kind === "merge" ? this.merge(cx) : this.close(cx);
      if (this.confirm.kind === "merge" && "sdw".includes(k)) { const f = { s: "squash", d: "remove", w: "auto" }[k]; o[f] = !o[f]; return cx.notify(); }
      return;
    }
    const cs = this.sub?.kind === "commit" && !this.sub.file && this.sub.files?.length ? this.sub : null;
    if ((k === "down" || k === "up") && cs) {
      cs.at = (cs.at + (k === "down" ? 1 : cs.files.length - 1)) % cs.files.length;
      this.bodyScroll.scroll_to_item(cs.at);
      return cx.notify();
    }
    const items = this.items();
    if ((k === "down" || k === "up") && items.length && !this.sub) {
      this.cur[this.tab] = (this.cur[this.tab] + (k === "down" ? 1 : items.length - 1)) % items.length;
      (this.tab === 4 ? this.threadScroll : this.bodyScroll).scroll_to_item(this.cur[this.tab]);
      return cx.notify();
    }
    const it = items[this.cur[this.tab]];
    if (k === "f") return this.toggleFile(cx);
    if (k === "o" && this.sub?.whole) return this.openWhole(cx);
    switch (`${TABS[this.tab]}:${k}`) {
      case "Overview:a": return this.approve(cx);
      case "Overview:m": return this.can("merge") && this.ask(cx, "merge");
      case "Overview:b": return this.rebase(cx);
      case "Overview:c": return this.toggleState(cx);
      case "Overview:g": return void this.handOff();
      case "Pipeline:enter": return this.showLog(cx, it);
      case "Pipeline:t": return this.retry(cx, this.sub?.job ?? it);
      case "Commits:enter":
        if (cs) return this.showDiff(cx, cs.files[cs.at], cs);
        return this.sub ? undefined : this.showCommit(cx, it);
      case "Commits:o": return this.sub?.kind === "commit" && this.openCommit(cx);
      case "Changes:enter": return it && !this.sub ? this.showDiff(cx, it) : undefined;
      case "Changes:o": return this.openFile(cx, this.sub?.file ?? it);
      case "Discussions:enter": return it && this.edit(cx, it.id);
      case "Discussions:x": return this.resolve(cx, it);
      case "Discussions:n": return this.edit(cx, null);
    }
  }

  items() {
    return [[], this.d.jobs, this.d.commits, this.d.files, this.d.threads][this.tab] ?? [];
  }

  // ---- drawing ----

  render() {
    const t = theme();
    const root = v_flex()
      .id("gitlab-mr")
      .track_focus(this.handle)
      .gap(10)
      .text_size(13)
      .on_key_down((e, cx) => this.onKey(e, cx));
    if (this.popup) return root.w_full().min_h(0).p(18).bg(t.popover).children(this.mr ? this.renderDetail(t) : this.renderList(t));
    return root.size_full().min_h(0).p(14).bg(t.background)
      .on_size_change((size, cx) => { const was = this.wide(); this.width = size.width; if (this.wide() !== was) cx.notify(); })
      .children(!this.wide() ? (this.mr ? this.renderDetail(t) : this.renderList(t)) : [
        h_flex().flex_1().min_h(0).gap(14)
          .child(v_flex().w(LIST_W).flex_none().h_full().min_h(0).gap(10).children(this.renderList(t)))
          .child(v_flex().flex_1().min_w(0).h_full().min_h(0).gap(10).pl(14).border_l(1).border_color(t.border)
            .children(this.mr ? this.renderDetail(t) : [div().text_color(t.dim).child("Pick a merge request on the left")])),
      ]);
  }

  // tone: a colour for a write that's hard to take back (Merge, Close), tinted like a pill.
  button(t, id, label, key, act, on = true, tone = null) {
    // A press on a button must not reach the row under it.
    return h_flex().id(id).flex_none().h(26).px(10).gap(6).items_center().rounded(6).text_size(12)
      .bg(on && tone ? tint(tone, t.chrome) : t.chrome).text_color(!on ? t.dim : tone ?? t.foreground).when(on && Boolean(tone), (el) => el.font_semibold())
      .when(on, (el) => el.cursor_pointer().hover((s) => s.bg(tone ? tint(tone, t.hover, "40") : t.hover))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); act(cx); }))
      .child(label).when(Boolean(key), (el) => el.child(div().text_size(10.5).text_color(t.dim).child(key)));
  }

  // A filled, tinted label, as Herdr's own agent list draws a blocked agent.
  pill(t, text, c) {
    return div().flex_none().h(18).px(6).flex().items_center().rounded(5).bg(tint(c, t.hover)).text_size(10.5).font_semibold().text_color(c ?? t.foreground).child(text);
  }

  // Open, Draft, Merged, Closed or Locked, in the state's colour.
  badge(t, mr) {
    const s = stateOf(mr);
    return this.pill(t, s, { Open: t.ansi2, Draft: t.muted, Merged: t.ansi5, Closed: t.blocked ?? t.ansi1, Locked: t.ansi3 }[s] ?? t.muted);
  }

  // An open MR's merge status, coloured by what it means for merging.
  statusPill(t, status) {
    const c = { go: t.ansi2, stop: t.blocked ?? t.ansi1, wait: t.working ?? t.ansi3, quiet: t.muted, todo: t.ansi3 ?? t.accent }[statusTone(status)];
    return this.pill(t, mergeStatusText(status), c);
  }

  renderBanner(t) {
    const c = { Merged: t.ansi5, Closed: t.blocked ?? t.ansi1 }[this.banner.text] ?? t.ansi2;
    return h_flex().flex_none().h(28).px(10).items_center().rounded(6).border_1().border_color(c ?? t.border).bg(t.hover)
      .child(div().truncate().text_color(c ?? t.foreground).child(this.banner.text));
  }

  problem(t, error, login = false) {
    const tip = hint(error.kind, this.cfg.host, login, this.cfg.ignoreEnv ? "ignored" : this.hasToken ? "refused" : "none");
    return v_flex().gap(4).p(10).rounded(7).border_1().border_color(t.blocked ?? t.border)
      .child(div().font_semibold().text_color(t.blocked ?? t.foreground).child(PROBLEM[error.kind] ?? PROBLEM.other))
      .child(div().text_size(12).text_color(t.foreground).child(error.message || ""))
      .when(Boolean(tip), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(tip)))
      .when(login && FIXABLE.has(error.kind), (el) => el
        .child(h_flex().gap(8).items_center().pt(4)
          .child(div().flex_none().text_size(11.5).text_color(t.dim).child("Host"))
          .child(h_flex().flex_1().min_w(0).max_w(260).h(28).px(8).items_center().rounded(6).border_1().border_color(t.border).bg(t.background)
            .child(Input.new(this.hostInput).flex_1().h_full().text_size(12).text_color(t.foreground)))
          .child(this.button(t, "b-login", "Log in", "l", (cx) => this.login(cx))))
        .when(Boolean(this.loginStarted), (el) => el.child(div().text_size(11.5).text_color(t.accent).child("Finish the login in the new tab, then press r here (or reopen this popup)"))));
  }

  renderList(t) {
    const rows = this.rows();
    this.at = Math.min(this.at, Math.max(0, rows.length - 1));
    const now = Date.now();
    const word = STATES.find(([s]) => s === this.state)[2];
    const p = this.paging;
    const empty = this.list === null ? "Loading…"
      : this.list.length === 0 && this.shownQuery ? `No ${word} merge requests match "${this.shownQuery}"`
      : this.list.length === 0 ? `No ${word} merge requests ${{ all: "where you're a reviewer or the author", mine: "you opened", review: "where you're a reviewer" }[this.scope]}`
      : this.repo ? `No merge request matches in ${this.repo}` : "No merge request matches";
    // GitLab's total for the scope and search (for All, an upper bound), not the rows on this page.
    // "up to" only while All hasn't read both lists to the end; then the count is exact.
    const total = !p ? "" : p.total !== null ? p.total.toLocaleString() : p.upTo != null ? `up to ${p.upTo.toLocaleString()}` : "";
    const count = !this.list ? "" : !p ? String(this.list.length) : total;
    const where = !p || (p.page === 1 && !p.next) ? "" : `page ${p.page}${p.pages === null ? "" : `/${p.pages}`}`;
    // Segmented control: a tinted group, the chosen item filled with `selected`.
    const seg = (id, items, cur, set) => h_flex().flex_none().p(2).gap(2).rounded(8).bg(t.chrome).children(items.map(([v, label]) => h_flex().id(`${id}-${v}`).h(24).px(10).items_center().rounded(6).cursor_pointer()
      .when(v === cur, (el) => el.bg(t.selected))
      .when(v !== cur, (el) => el.hover((st) => st.bg(t.hover)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); set(cx, v); })
      .child(div().text_size(12).when(v === cur, (el) => el.font_semibold()).text_color(v === cur ? t.foreground : t.muted).child(label))));
    return [
      h_flex().gap(8).items_center()
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Merge requests"))
        .when(Boolean(count), (el) => el.child(div().flex_none().h(18).px(7).flex().items_center().rounded(9).bg(t.chrome).text_size(11).font_semibold().text_color(t.muted).child(count)))
        .when(Boolean(where), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(where)))
        .when(this.loading && this.list !== null, (el) => el.child(div().text_size(11.5).text_color(t.dim).child(this.filter.trim() ? "Searching GitLab…" : "Loading…")))
        .when(Boolean(this.repo), (el) => el.child(div().px(6).rounded(5).bg(t.hover).text_size(11.5).text_color(t.foreground).child(this.repo)))
        // A panel stays open: reading again is a button, and r once the keyboard is off the filter.
        .when(!this.popup, (el) => el.child(div().flex_1()).child(this.button(t, "b-reload", "Reload", "r", (cx) => this.reloadList(cx)))),
      h_flex().gap(8).flex_wrap().items_center()
        .child(seg("state", STATES, this.state, (cx, v) => this.setState(cx, v)))
        .child(div().flex_none().w(1).h(18).bg(t.border))
        .child(seg("scope", SCOPES, this.scope, (cx, v) => this.setScope(cx, v))),
      h_flex().h(36).flex_none().px(10).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      ...(this.listError && this.paging && this.filter.trim() !== this.query
        ? [div().text_size(11.5).text_color(t.dim).child(`The search for "${this.filter.trim()}" failed: still showing the earlier results. r tries it again.`)] : []),
      ...(this.listError ? [this.problem(t, this.listError, true)] : []),
      ...(this.repoNote ? [div().text_size(11.5).text_color(t.blocked ?? t.dim).child(this.repoNote)] : []),
      ...(this.hostNote ? [div().text_size(11.5).text_color(t.blocked ?? t.foreground).child(this.hostNote)] : []),
      ...(!rows.length && this.listError ? [] : [!rows.length
        ? div().h(30).text_color(t.dim).child(empty)
        // Popups size to content: the list needs a definite height or it collapses to 0. A panel's list takes what's left.
        : v_flex().id("mr-list").gap(2).map((el) => this.popup ? el.h(Math.min(LIST_ROWS, rows.length) * (ROW + 2) - 2) : el.flex_1().min_h(0)).overflow_y_scrollbar().track_scroll(this.scroll).children(
          rows.map((mr, i) => h_flex().id(`mr-${i}`).flex_none().h(ROW).px(10).gap(10).items_center().rounded(8).cursor_pointer()
            .when(i === this.at, (el) => el.bg(t.selected))
            .when(i !== this.at, (el) => el.border_b(1).border_color(t.border).hover((s) => s.bg(t.hover)))
            .on_hover((hovered, cx) => { if (hovered && this.at !== i) { this.at = i; cx.notify(); } })
            .on_click((_e, cx) => this.openMr(mr, cx))
            .child(v_flex().flex_1().min_w(0).gap(4)
              .child(h_flex().gap(6).items_center().child(this.badge(t, mr)).child(div().flex_1().min_w(0).truncate().font_medium().text_color(t.foreground).child(mr.title)))
              .child(div().truncate().text_size(11.5).text_color(t.muted).child([
                mr.references?.full, `${mr.source_branch} → ${mr.target_branch}`, mr.author?.username,
                // Only All mixes the two; in Review requested every row is one.
                this.scope === "all" && mr.why.includes("review") ? "review requested" : "", ago(mr.updated_at, now),
              ].filter(Boolean).join(" · "))))
            // A draft's status only repeats its badge.
            .when(mr.state === "opened" && Boolean(mr.detailed_merge_status) && mr.detailed_merge_status !== "draft_status", (el) => el.child(this.statusPill(t, mr.detailed_merge_status)))))]),
      ...(p && (p.prev || p.next) ? [h_flex().gap(10).items_center().justify_center()
        .child(this.button(t, "b-prev", "‹ Prev", "PgUp", (cx) => this.turnPage(cx, -1), p.prev && !this.loading))
        .child(div().text_size(11.5).text_color(t.dim).child(`page ${p.page}${p.pages === null ? "" : ` / ${p.pages}`}${total ? ` (${total})` : ""}`))
        .child(this.button(t, "b-next", "Next ›", "PgDn", (cx) => this.turnPage(cx, 1), p.next && !this.loading))] : []),
      // One line: the rest of the keys are in RECIPE.md.
      div().flex_none().truncate().text_size(11).text_color(t.dim).child((this.loginShown(true) ? `l log in · r try again${rows.length ? " · ↑↓ Enter open" : ""}`
        : `↑↓ Enter open · PgUp PgDn page · Ctrl+[ ] state · Ctrl+Shift+S scope · Ctrl+R ${this.repo ? "all repos" : "this repo"}`) + (this.popup ? " · Esc close" : "")),
    ];
  }

  renderDetail(t) {
    const mr = this.d?.mr ?? this.mr;
    const d = this.d;
    const open = d ? d.threads.filter((x) => x.open).length : 0;
    const busy = this.busy.get(this.mrKey());
    const counts = d ? ["", d.pipe?.status ?? "none", d.commits.length, d.files.length, open ? `${open}/${d.threads.length}` : d.threads.length] : [];
    return [
      v_flex().gap(2)
        .child(h_flex().gap(8).items_center().child(this.button(t, "b-back", "← Back", "Esc", (cx) => this.back(cx))).child(this.badge(t, mr)).child(div().flex_1().min_w(0).text_size(15).font_semibold().text_color(t.foreground).truncate().child(mr.title)))
        .child(div().text_size(11.5).text_color(t.muted).truncate().child([mr.references?.full, `${mr.source_branch} → ${mr.target_branch}`, mr.author?.username].filter(Boolean).join(" · "))),
      ...(this.banner?.id === this.mrKey() ? [this.renderBanner(t)] : []),
      // Tabs underlined, on a rule that also tops the body.
      h_flex().flex_none().gap(2).border_b(1).border_color(t.border).children(TABS.map((name, i) => h_flex().id(`tab-${i}`).h(32).px(10).gap(6).items_center().cursor_pointer()
        .border_b(2).border_color(i === this.tab ? t.accent : tint(t.border, t.background, "00"))
        .when(i !== this.tab, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => { this.tab = i; this.sub = null; this.confirm = null; this.editing = null; this.handle.focus(); cx.notify(); })
        .child(div().when(i === this.tab, (el) => el.font_semibold()).text_color(i === this.tab ? t.foreground : t.muted).child(name))
        .when(counts[i] !== "" && counts[i] !== undefined, (el) => el.child(i === 4 && open
          ? this.pill(t, String(counts[i]), t.blocked ?? t.accent)
          : div().text_size(11).text_color(t.dim).child(String(counts[i])))))),
      v_flex().id("mr-body").map((el) => this.popup ? el.h(BODY).flex_none() : el.flex_1().min_h(0)).pt(4).children(
        !d ? [div().text_color(t.dim).child("Loading…")]
          // One host field on screen: side by side, the list's box has it when both are up.
          : !d.loaded ? [this.problem(t, d.error, !(this.wide() && this.loginShown(true)))]
          : [this.renderTab(t)],
      ),
      div().h(18).text_size(12).truncate()
        .text_color(busy ? t.dim : (this.msg ? this.msg.bad : Boolean(this.hostNote)) ? t.blocked ?? t.foreground : t.ansi2 ?? t.foreground)
        .child(busy ? `${busy}…` : this.msg?.text ?? this.hostNote ?? (d?.error ? `Some of it didn't load: ${d.error.message}` : "")),
      div().text_size(11).text_color(t.dim).child(this.footer()),
    ];
  }

  footer() {
    if (this.loginShown()) return "l log in · r try again · Esc back";
    if (this.editing) return "Ctrl+Enter send · Esc keep the draft and go back";
    if (this.confirm?.kind === "merge") return "s squash · d delete source branch · w when pipeline succeeds · Enter merge · Esc cancel";
    if (this.confirm) return "Enter close the merge request · Esc cancel";
    const common = "Tab next tab · r refresh · o open in browser · Esc back";
    if (this.sub?.kind === "log") return `t retry · Esc back to jobs · ${common}`;
    if (this.sub?.whole) return "f or Esc back to the diff · o open this file in the browser";
    if (this.sub?.kind === "diff") return "f whole file · o open this file in the browser · Esc back to files";
    if (this.sub?.kind === "commit") return this.sub.file ? "f whole file · o open this file in the browser · Esc back to the commit" : "↑↓ file · Enter diff · o open the commit in the browser · Esc back to commits";
    return {
      Overview: `a approve · m merge · b rebase · c close · g hand to agent · ${common}`,
      Pipeline: `↑↓ job · Enter log · t retry · ${common}`,
      Commits: `↑↓ · Enter open commit · ${common}`,
      Changes: `↑↓ file · Enter diff · ${common}`,
      Discussions: `↑↓ thread · Enter reply · x resolve · n new comment · ${common}`,
    }[TABS[this.tab]];
  }

  renderTab(t) {
    return [this.renderOverview, this.renderPipeline, this.renderCommits, this.renderChanges, this.renderThreads][this.tab].call(this, t);
  }

  // Rows the cursor moves over; hovering selects, as in the list.
  // at/pick: the cursor, the tab's by default. open: what a click on a row does, if anything.
  rowsOf(t, id, items, row, { at = this.cur[this.tab], pick = (i) => { this.cur[this.tab] = i; }, open } = {}) {
    return v_flex().id(id).flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.bodyScroll).children(items.map((it, i) =>
      h_flex().id(`${id}-${i}`).flex_none().h(30).px(8).gap(10).items_center().rounded(6).cursor_pointer()
        .when(i === at, (el) => el.bg(t.selected))
        .when(i !== at, (el) => el.hover((s) => s.bg(t.hover)))
        .on_hover((hovered, cx) => { if (hovered && at !== i) { pick(i); cx.notify(); } })
        .when(Boolean(open), (el) => el.on_click((_e, cx) => { pick(i); open(it, cx); }))
        .children(row(it, i, i === at))));
  }

  // Room for a selected row's buttons on every row, so the columns don't move with the cursor.
  slot(buttons) { return h_flex().w(150).flex_none().gap(6).justify_end().children(buttons || []); }

  renderOverview(t) {
    const d = this.d;
    const m = d.mr;
    const a = d.approvals ?? {};
    const field = (k, v) => h_flex().gap(10).min_h(24).items_center()
      .child(div().w(110).flex_none().text_size(12).text_color(t.dim).child(k))
      .child(typeof v === "string" ? div().flex_1().min_w(0).text_color(t.foreground).child(v) : h_flex().flex_1().min_w(0).gap(6).items_center().flex_wrap().children(v));
    const pipeTone = { success: t.ansi2, failed: t.blocked ?? t.ansi1, running: t.working, pending: t.working, canceled: t.muted, skipped: t.muted, manual: t.ansi3 };
    const opened = m.state === "opened";
    const o = this.mergeOpts;
    const toggle = (id, on, label, key, flip) => this.button(t, id, `${on ? "☑" : "☐"} ${label}`, key, (cx) => { flip(); cx.notify(); });
    return v_flex().id("ov").flex_1().min_h(0).gap(6).overflow_y_scrollbar().track_scroll(this.bodyScroll)
      .child(field("Branches", `${m.source_branch} → ${m.target_branch}`))
      .child(field("Author", `${m.author?.name ?? ""} (${m.author?.username ?? ""})`))
      .child(field("Reviewers", (m.reviewers ?? []).map((r) => r.username).join(", ") || "none"))
      .child(field("Approvals", [
        (a.approved_by ?? []).map((x) => x.user.username).join(", ") || "none yet",
        a.approvals_left ? `${a.approvals_left} more needed` : "",
        a.user_has_approved ? "you approved" : "",
      ].filter(Boolean).join(" · ")))
      // Only an open MR has a merge status worth reading; the badge says the rest.
      .when(opened, (el) => el.child(field("Merge status", [
        m.detailed_merge_status ? this.statusPill(t, m.detailed_merge_status) : div().text_color(t.foreground).child(m.merge_status ?? "unknown"),
        ...(m.has_conflicts && m.detailed_merge_status !== "conflict" ? [this.pill(t, "Has conflicts", t.blocked ?? t.ansi1)] : []),
        ...(m.draft && m.detailed_merge_status !== "draft_status" ? [this.pill(t, "Draft", t.muted)] : []),
        ...(m.merge_error ? [div().min_w(0).text_size(12).text_color(t.blocked ?? t.foreground).child(m.merge_error)] : []),
      ])))
      .child(field("Pipeline", d.pipe ? [this.pill(t, d.pipe.status, pipeTone[d.pipe.status] ?? t.muted), div().text_size(12).text_color(t.dim).child(`#${d.pipe.id}`)] : "none"))
      .child(h_flex().gap(6).pt(4).flex_wrap()
        .when(opened, (el) => el
          .child(this.button(t, "b-approve", a.user_has_approved ? "Unapprove" : "Approve", "a", (cx) => this.approve(cx), this.can("approve")))
          .child(this.button(t, "b-merge", "Merge…", "m", (cx) => this.ask(cx, "merge"), this.can("merge"), t.ansi2))
          .child(this.button(t, "b-rebase", "Rebase", "b", (cx) => this.rebase(cx), this.can("rebase"))))
        .child(this.button(t, "b-state", opened ? "Close…" : "Reopen", "c", (cx) => this.toggleState(cx), this.can("state"), opened ? t.blocked ?? t.ansi1 : null))
        .child(this.button(t, "b-web", "Open in browser", "o", (cx) => cx.open_url(m.web_url)))
        .child(this.button(t, "b-agent", "Hand to agent", "g", () => void this.handOff())))
      .when(this.confirm?.kind === "merge", (el) => el.child(h_flex().gap(6).p(8).rounded(7).border_1().border_color(t.accent).flex_wrap().items_center()
        .child(toggle("t-squash", o.squash, "Squash", "s", () => { o.squash = !o.squash; }))
        .child(toggle("t-remove", o.remove, "Delete source branch", "d", () => { o.remove = !o.remove; }))
        .child(toggle("t-auto", o.auto, "When pipeline succeeds", "w", () => { o.auto = !o.auto; }))
        .child(this.button(t, "b-merge-go", "Merge", "Enter", (cx) => this.merge(cx), true, t.ansi2))
        .child(this.button(t, "b-merge-no", "Cancel", "Esc", (cx) => { this.confirm = null; cx.notify(); }))))
      .when(this.confirm?.kind === "close", (el) => el.child(h_flex().gap(6).p(8).rounded(7).border_1().border_color(t.blocked ?? t.accent).items_center()
        .child(div().text_color(t.foreground).child(`Close ${m.references?.short ?? ""} without merging?`))
        .child(this.button(t, "b-close-go", "Close", "Enter", (cx) => this.close(cx), true, t.blocked ?? t.ansi1))
        .child(this.button(t, "b-close-no", "Cancel", "Esc", (cx) => { this.confirm = null; cx.notify(); }))))
      .child(div().pt(6).border_t(1).border_color(t.border).text_size(12.5).text_color(t.foreground)
        .child(m.description?.trim() ? TextView.markdown("ov-description", absoluteLinks(m.description, m.web_url)).selectable(true) : "(no description)"));
  }

  renderPipeline(t) {
    const d = this.d;
    if (this.sub?.kind === "log") return this.renderLog(t);
    if (!d.pipe) return div().text_color(t.dim).child("This merge request has no pipeline");
    const color = (s) => (s === "success" ? t.ansi2 : s === "failed" ? t.blocked ?? t.ansi1 : ACTIVE.has(s) ? t.working ?? t.accent : t.dim);
    return v_flex().flex_1().min_h(0).gap(6)
      .child(h_flex().gap(8).child(div().text_color(color(d.pipe.status)).child(`Pipeline #${d.pipe.id} ${d.pipe.status}`))
        .child(this.button(t, "b-pipe-web", "Open", null, (cx) => cx.open_url(d.pipe.web_url))))
      .child(this.rowsOf(t, "jobs", d.jobs, (j, i, sel) => [
        div().w(110).flex_none().truncate().text_size(11.5).text_color(t.dim).child(j.stage),
        div().flex_1().min_w(0).truncate().text_color(t.foreground).child(j.name),
        div().w(90).flex_none().text_size(11.5).text_color(color(j.status)).child(`${j.status}${j.allow_failure && j.status === "failed" ? " (allowed)" : ""}`),
        div().w(50).flex_none().text_size(11).text_color(t.dim).child(j.duration ? `${Math.round(j.duration)}s` : ""),
        this.slot(sel && [this.button(t, `b-log-${i}`, "Log", "Enter", (cx) => this.showLog(cx, j)), this.button(t, `b-retry-${i}`, "Retry", "t", (cx) => this.retry(cx, j))]),
      ]));
  }

  mono(t) {
    const s = settings();
    return (el) => el.font_family(typeof s.font_family === "string" ? s.font_family : "monospace").text_size(12);
  }

  renderLog(t) {
    const { job, lines, error } = this.sub;
    return v_flex().flex_1().min_h(0).gap(6)
      .child(h_flex().gap(8).items_center().child(div().text_color(t.foreground).child(`${job.stage} / ${job.name} · ${job.status} · last ${TRACE_LINES} lines`))
        .child(this.button(t, "b-log-retry", "Retry", "t", (cx) => this.retry(cx, job)))
        .child(this.button(t, "b-log-web", "Open", null, (cx) => cx.open_url(job.web_url))))
      .child(error ? this.problem(t, error) : lines === null ? div().text_color(t.dim).child("Loading the log…")
        : v_flex().id("log").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.bodyScroll).map(this.mono(t))
          .children(lines.length ? lines.map((l) => div().flex_none().text_color(t.foreground).child(l || " ")) : [div().text_color(t.dim).child("The log is empty")]));
  }

  renderCommits(t) {
    if (this.sub?.kind === "commit") return this.renderCommit(t);
    const now = Date.now();
    if (!this.d.commits.length) return div().text_color(t.dim).child("No commits");
    return this.rowsOf(t, "commits", this.d.commits, (c) => [
      div().w(70).flex_none().text_color(t.accent).map(this.mono(t)).child(c.short_id),
      div().flex_1().min_w(0).truncate().text_color(t.foreground).child(c.title),
      div().w(110).flex_none().truncate().text_size(11.5).text_color(t.dim).child(c.author_name),
      div().w(70).flex_none().text_size(11).text_color(t.dim).child(ago(c.committed_date ?? c.created_at, now)),
    ], { open: (c, cx) => this.showCommit(cx, c) });
  }

  renderCommit(t) {
    const sub = this.sub;
    const { commit: c, files, error, file } = sub;
    if (file) return this.renderDiff(t, file, (cx) => this.openCommit(cx));
    const when = c.authored_date ?? c.created_at;
    const body = (c.message ?? "").split("\n").slice(1).join("\n").trim();
    return v_flex().flex_1().min_h(0).gap(6)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_none().text_color(t.accent).map(this.mono(t)).child(c.short_id))
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(t.foreground).child(c.title))
        .child(this.button(t, "b-commit-web", "Open in browser", "o", (cx) => this.openCommit(cx))))
      .child(div().text_size(11.5).text_color(t.dim).truncate().child([c.author_name, when && `${new Date(when).toLocaleString()} (${ago(when, Date.now())})`, c.id].filter(Boolean).join(" · ")))
      .when(Boolean(body), (el) => el.child(v_flex().id("commit-message").flex_none().max_h(120).overflow_y_scrollbar()
        .child(div().text_size(12.5).line_height("19px").text_color(t.foreground).child(body))))
      .child(files === null ? div().text_color(t.dim).child("Loading…")
        : error ? div().text_color(t.blocked ?? t.foreground).child(`Couldn't read the commit's changes: ${error.message}`)
        : !files.length ? div().text_color(t.dim).child("No changed files")
        : this.rowsOf(t, "commit-files", files, (f, i, sel) => this.fileRow(t, f, i, sel, (cx) => this.showDiff(cx, f, sub)), {
          at: sub.at, pick: (i) => { sub.at = i; }, open: (f, cx) => this.showDiff(cx, f, sub),
        }));
  }

  // A changed file's row, for the MR's Changes and for a commit. show: opens its diff.
  fileRow(t, f, i, sel, show) {
    return [
      div().flex_1().min_w(0).truncate().text_color(t.foreground).child(f.renamed_file ? `${f.old_path} → ${f.new_path}` : f.new_path),
      div().flex_none().text_size(11).text_color(t.dim).child(f.new_file ? "new" : f.deleted_file ? "deleted" : ""),
      div().w(50).flex_none().text_size(11.5).text_color(t.ansi2).child(`+${f.add}`),
      div().w(50).flex_none().text_size(11.5).text_color(t.ansi1).child(`-${f.del}`),
      this.slot(sel && [this.button(t, `b-diff-${i}`, "Diff", "Enter", show)]),
    ];
  }

  renderChanges(t) {
    if (this.sub?.kind === "diff") return this.renderDiff(t, this.sub.file);
    if (!this.d.files.length) return div().text_color(t.dim).child("No changed files");
    return this.rowsOf(t, "files", this.d.files, (f, i, sel) => this.fileRow(t, f, i, sel, (cx) => this.showDiff(cx, f)), {
      open: (f, cx) => this.showDiff(cx, f),
    });
  }

  // Added and removed lines are told by a tint behind the line, changed words by a stronger one. Only TextView can paint
  // behind part of a text, and it ignores the text colour set around it: so every + and - line is in `foreground`.
  // key: an id of the line's own, for that TextView.
  diffLine(t, r, mark, key) {
    const tone = { "+": t.ansi2, "-": t.ansi1 }[r.kind];
    const color = r.kind === "@@" ? t.ansi6 ?? t.accent : r.kind === "\\" ? t.dim : t.foreground;
    const marked = () => r.marks.reduce((el, [s, e]) => el.highlight_range(s, e, tint(tone, t.selected, "66")), TextView.markdown(key, r.md).raw_html(false));
    return h_flex().w_full().flex_none().gap(8).when(Boolean(tone), (el) => el.bg(tint(tone, t.hover))).when(Boolean(mark), (el) => el.bg(tone ? tint(tone, t.selected, "40") : t.hover)).map(this.mono(t))
      .child(div().w(40).flex_none().text_color(t.dim).child(r.old == null ? "" : String(r.old)))
      .child(div().w(40).flex_none().text_color(t.dim).child(r.new == null ? "" : String(r.new)))
      .child(div().flex_1().min_w(0).text_color(color).child(r.marks ? marked() : r.text || " "));
  }

  renderDiff(t, f, open = (cx) => this.openFile(cx, f)) {
    const whole = this.sub.whole;
    const rows = f.rows;
    const id = `${f.ref}:${f.new_path}`;
    const note = f.too_large || f.collapsed || !f.diff ? "GitLab doesn't send this diff (too large, binary or collapsed): open it in the browser" : null;
    const which = !whole ? "" : f.deleted_file ? "whole file, before it was deleted" : note ? "whole file, changed lines not known" : "whole file";
    return v_flex().flex_1().min_h(0).gap(6)
      .child(h_flex().gap(8).items_center().child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(f.new_path))
        .when(Boolean(which), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(which)))
        .child(div().text_size(11.5).text_color(t.ansi2).child(`+${f.add}`)).child(div().text_size(11.5).text_color(t.ansi1).child(`-${f.del}`))
        .child(this.button(t, "b-file-whole", whole ? "Diff" : "Whole file", "f", (cx) => this.toggleFile(cx)))
        .child(this.button(t, "b-file-web", "Open in browser", "o", whole ? (cx) => this.openWhole(cx) : open)))
      .child(whole ? this.renderWhole(t, whole, f.added, id)
        : note ? div().text_color(t.dim).child(note)
        : !rows ? div().text_color(t.dim).child("Loading…")
        : this.lines(t, `diff:${id}`, rows.length, (i) => this.diffLine(t, rows[i], false, `${id}:${i}`)));
  }

  // Only the lines on screen are drawn: a few thousand at once would take longer than Herdr gives a render.
  // `list` doesn't stretch its rows: each needs w_full to wrap.
  lines(t, id, total, draw) {
    const n = Math.min(total, DIFF_ROWS);
    return v_flex().relative().flex_1().min_h(0).map(this.mono(t))
      .child(list(id, total > n ? n + 1 : n, String, (i) => (i < n ? draw(i) : div().text_color(t.dim).child(`${total - n} more lines: open it in the browser`))))
      .child(Scrollbar.vertical(id).absolute().inset_0());
  }

  renderWhole(t, { lines, note, error }, added, id) {
    if (error) return this.problem(t, error);
    if (note || !lines) return div().text_color(t.dim).child(note ?? "Loading…");
    return this.lines(t, `whole:${id}`, lines.length, (i) => h_flex().w_full().gap(8).when(Boolean(added?.has(i + 1)), (el) => el.bg(tint(t.ansi2, t.hover)))
      .child(div().w(40).flex_none().text_color(t.dim).child(String(i + 1)))
      .child(div().flex_1().min_w(0).text_color(t.foreground).child(lines[i] || " ")));
  }

  renderThreads(t) {
    const d = this.d;
    const now = Date.now();
    const where = (n) => n.position && `${n.position.new_path ?? n.position.old_path}:${n.position.new_line ?? n.position.old_line}`;
    if (this.editing === "new") return this.renderEditor(t, "new", "New comment on the merge request");
    if (!d.threads.length) {
      return v_flex().gap(8).child(div().text_color(t.dim).child("No discussions yet"))
        .child(h_flex().child(this.button(t, "b-new", "New comment", "n", (cx) => this.edit(cx, null))));
    }
    const at = Math.min(this.cur[4], d.threads.length - 1);
    const th = d.threads[at];
    const people = th.notes.filter((n) => !n.system);
    const pos = th.notes[0].position;
    const head = d.mr.diff_refs?.head_sha;
    // shortcut: the MR and /diffs are read in parallel, so a push between them can pair the old head_sha with the new diff; take the diff from /versions (it carries its own head_sha) if that shows up.
    const ctx = contextOf(d.files, pos, head);
    const canResolve = th.notes.some((n) => n.resolvable);
    return v_flex().flex_1().min_h(0).gap(8)
      .child(v_flex().id("threads").flex_none().h(Math.min(THREAD_ROWS, d.threads.length) * 34).overflow_y_scrollbar().track_scroll(this.threadScroll)
        .children(d.threads.map((x, i) => {
          const n = x.notes.find((y) => !y.system);
          return h_flex().id(`th-${i}`).flex_none().h(34).px(8).gap(8).items_center().rounded(6).cursor_pointer()
            .when(i === at, (el) => el.bg(t.selected))
            .when(i !== at, (el) => el.hover((s) => s.bg(t.hover)))
            .on_click((_e, cx) => { this.cur[4] = i; this.editing = null; this.handle.focus(); cx.notify(); })
            .child(div().w(14).flex_none().text_color(x.open ? t.blocked ?? t.accent : t.dim).child(x.open ? "●" : x.notes.some((y) => y.resolvable) ? "✓" : "·"))
            .child(div().w(100).flex_none().truncate().text_size(11.5).text_color(t.dim).child(n.author?.username ?? ""))
            .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(firstLine(n.body)))
            .child(div().flex_none().max_w(220).truncate().text_size(11).text_color(t.dim).child(where(n) || ""))
            .child(div().w(30).flex_none().text_size(11).text_color(t.dim).child(x.notes.filter((y) => !y.system).length > 1 ? `+${x.notes.filter((y) => !y.system).length - 1}` : ""));
        })))
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(where(th.notes[0]) ? `${where(th.notes[0])}${ctx ? "" : outdated(pos, head) ? " (outdated: on an earlier version of the diff)" : " (not in the current diff)"}` : "On the merge request"))
        .child(this.button(t, "b-reply", "Reply", "Enter", (cx) => this.edit(cx, th.id)))
        .when(canResolve, (el) => el.child(this.button(t, "b-resolve", th.open ? "Resolve" : "Unresolve", "x", (cx) => this.resolve(cx, th))))
        .child(this.button(t, "b-new", "New comment", "n", (cx) => this.edit(cx, null))))
      .child(v_flex().id("thread").flex_1().min_h(0).gap(8).overflow_y_scrollbar().track_scroll(this.bodyScroll)
        .when(Boolean(ctx), (el) => el.child(v_flex().flex_none().p(6).rounded(6).bg(t.background).children(ctx.map((r) => this.diffLine(t, r, r.here)))))
        .children(th.notes.map((n) => n.system
          ? div().flex_none().text_size(11.5).text_color(t.dim).child(`${n.author?.username ?? ""} ${firstLine(n.body)}`)
          : v_flex().flex_none().gap(4).p(10).rounded(8).border_1().border_color(t.border).bg(t.raised)
            .child(h_flex().gap(6).items_center()
              .child(div().text_size(12).font_semibold().text_color(t.foreground).child(n.author?.name ?? ""))
              .child(div().text_size(11.5).text_color(t.dim).child(`${n.author?.username ?? ""} · ${ago(n.created_at, now)}`)))
            .child(div().text_size(12.5).text_color(t.foreground).child(TextView.markdown(`note-${n.id}`, absoluteLinks(n.body, d.mr.web_url)).selectable(true))))))
      .when(this.editing === th.id, (el) => el.child(this.renderEditor(t, th.id, `Reply to ${people[0]?.author?.username ?? "the thread"}`)));
  }

  renderEditor(t, target, title) {
    const state = this.draft(`${this.mrKey()}:${target}`);
    return v_flex().flex_none().gap(6).p(8).rounded(7).border_1().border_color(t.accent)
      .child(div().text_size(11.5).text_color(t.dim).child(title))
      .child(Textarea.new(state).h(96).text_size(12.5).text_color(t.foreground))
      .child(h_flex().gap(6)
        .child(this.button(t, "b-send", "Send", "Ctrl+Enter", (cx) => this.send(cx), !this.busy.has(this.mrKey())))
        .child(this.button(t, "b-cancel", "Cancel", "Esc", (cx) => { this.editing = null; this.handle.focus(); cx.notify(); })));
  }
}
