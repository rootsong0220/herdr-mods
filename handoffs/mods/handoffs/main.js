// Resume work from a handoff document: ~/.claude/handoffs/<repo>/*.md and ~/.claude/handoffs/*.md,
// newest first. Type to filter, ↑/↓ Enter to open your agent in a new tab, in the repo's folder under
// a projects.json root, asked to read the document and carry on. Esc to leave.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { appHome, checking, closeOverlay, exec, home, props, readTextFile, run, theme } from "herdr";
import { exists } from "fs/promises";

const HANDOFFS = [".claude", "handoffs"];
const LIMIT = 100;
const DEFAULT_AGENT = ["claude"];
const TIMEOUT_MS = 10000;
const ROW = 44;
const VISIBLE_ROWS = 7;
const SECTIONS = 6;
const PREVIEW = 270;

const json = (text) => { try { return JSON.parse(text); } catch { return null; } };
const read = (path) => readTextFile(path).catch(() => null);
export const nameOf = (p) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
export const expand = (p, homeDir, sep) => (p === "~" ? homeDir : p.startsWith("~/") ? homeDir + sep + p.slice(2).split("/").join(sep) : p);

export function ago(ms, now) {
  const m = Math.floor((now - ms) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
}

// The title without a leading "<repo>: " or "<repo> ": the repo is on the row's second line.
export const stripRepo = (title, repo) =>
  (repo && (title.startsWith(`${repo}: `) || title.startsWith(`${repo} `)) && title.slice(title.indexOf(" ", repo.length) + 1).trim()) || title;

// The first paragraph after the "# " title (headings skipped), lines joined with spaces, cut near max.
export function summaryOf(text, max = 400) {
  const lines = text.split(/\r?\n/);
  const para = [];
  for (const line of lines.slice(lines.findIndex((l) => /^# /.test(l)) + 1)) {
    const s = line.trim();
    if (!s || /^#{1,6} /.test(s)) { if (para.length) break; continue; }
    para.push(s);
  }
  // Absolute paths shrink to …/<file>: a scratchpad path can fill half the preview. The lookbehind keeps URLs, query values and relative paths (Korean too) whole.
  const s = para.join(" ").replace(/(?<![\p{L}\p{N}_:/.~=?&%-])(?:~\/|\/)(?:[^\s/`]+\/)+([^\s/`]+)/gu, "…/$1");
  return s.length > max ? s.slice(0, max).trimEnd() + "…" : s;
}

export const sectionsOf = (text) => [...text.matchAll(/^## +(.+)$/gm)].map((m) => m[1].trim());

// "<seconds>\t<path>" for every .md one or two levels under dir.
async function listFiles(dir, win) {
  if (win) {
    const literal = "'" + dir.replace(/['‘’‚‛]/g, "$&$&") + "'";
    const script = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); " +
      `Get-ChildItem -LiteralPath ${literal} -Filter *.md -File -Recurse -Depth 1 -ErrorAction Stop | ` +
      'ForEach-Object { "$(([DateTimeOffset]$_.LastWriteTimeUtc).ToUnixTimeSeconds())`t$($_.FullName)" }';
    return exec("powershell", ["-NoProfile", "-Command", script], { timeout: TIMEOUT_MS });
  }
  const find = [dir, "-mindepth", "1", "-maxdepth", "2", "-type", "f", "-name", "*.md"];
  // BSD find (macOS) has no -printf and fails with no output; its stat takes -f instead.
  // Output with a non-zero code is GNU find that hit an unreadable folder: keep what it found.
  const gnu = await exec("find", [...find, "-printf", "%T@\t%p\n"], { timeout: TIMEOUT_MS }).catch(() => null);
  if (gnu && (gnu.code === 0 || gnu.stdout)) return gnu;
  return exec("find", [...find, "-exec", "stat", "-f", "%m%t%N", "{}", "+"], { timeout: TIMEOUT_MS });
}

// The newest LIMIT documents; repo is "" for one directly in dir.
export function parse(stdout, dir) {
  return stdout.split(/\r?\n/).map((line) => {
    const tab = line.indexOf("\t");
    const path = line.slice(tab + 1);
    const rel = path.slice(dir.length + 1).split(/[\\/]/);
    return { path, mtime: Number(line.slice(0, tab)) * 1000, repo: rel.length > 1 ? rel[0] : "", file: rel.at(-1) };
  }).filter((d) => d.path.endsWith(".md") && !Number.isNaN(d.mtime) && !d.repo.startsWith("."))
    .sort((a, b) => b.mtime - a.mtime).slice(0, LIMIT);
}

// A root named like the repo, or a folder of that name directly under one; home for shared documents and the home folder's own name.
// shortcut: fs/promises reads only inside home, so a root outside it never matches; list it as projects does if that's needed.
export async function folderFor(repo, roots, homeDir, sep) {
  if (!repo || repo === nameOf(homeDir)) return homeDir;
  const own = roots.find((root) => nameOf(root) === repo);
  if (own) return own;
  for (const root of roots) if (await exists(root + sep + repo).catch(() => false)) return root + sep + repo;
  return null;
}

export async function scan(homeDir, sep) {
  const dir = [homeDir, ...HANDOFFS].join(sep);
  const cfg = json(await read(`${appHome()}/herdr-mods.json`));
  const agent = Array.isArray(cfg?.agent) && cfg.agent.length && cfg.agent.every((a) => typeof a === "string") ? cfg.agent : DEFAULT_AGENT;
  const roots = json(await read(`${appHome()}/projects.json`))?.roots;
  const rootDirs = (Array.isArray(roots) ? roots : []).filter((r) => typeof r === "string").map((r) => expand(r, homeDir, sep));
  const r = await listFiles(dir, sep === "\\").catch(() => null);
  const docs = parse(r?.stdout ?? "", dir);
  const folders = new Map();
  for (const d of docs) {
    if (!folders.has(d.repo)) folders.set(d.repo, await folderFor(d.repo, rootDirs, homeDir, sep));
    d.folder = folders.get(d.repo);
    const text = (await read(d.path)) ?? "";
    d.title = stripRepo(text.match(/^# +(.+)$/m)?.[1].trim() ?? "", d.repo).slice(0, 160);
    d.summary = summaryOf(text);
    d.sections = sectionsOf(text);
  }
  return { dir, agent, docs };
}

export default class Handoffs extends View {
  init(_props, cx) {
    this.home = home();
    // window() is null outside a window (herdr-app check): a drive letter in home() means Windows.
    this.sep = /^[A-Za-z]:/.test(this.home) ? "\\" : "/";
    this.data = null;
    this.filter = "";
    this.at = 0;
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Resume from a handoff: filter by repo, file or title…" });
    this.input.on("change", (_e, cx) => { this.filter = this.input.value(); this.at = 0; this.scroll.scroll_to_item(0); cx.notify(); });
    this.input.on("submit", () => this.open(this.rows()[this.at]));
    this.input.focus();
    this.handle = cx.focus_handle();
    if (checking()) return;
    // Opening the popup can take focus back from the first call.
    cx.timer.after(600, () => this.input.focus());
    cx.spawn(async (cx) => { this.data = await scan(this.home, this.sep); cx.notify(); });
  }

  rows() {
    const words = this.filter.toLowerCase().split(/\s+/).filter(Boolean);
    return (this.data?.docs ?? []).filter((d) => words.every((w) => `${d.repo} ${d.file} ${d.title}`.toLowerCase().includes(w)));
  }

  open(d) {
    closeOverlay(props().overlay);
    if (!d) return;
    run("terminal.open", {
      argv: [...this.data.agent, `${d.path} 를 읽고 이어서 진행해 주세요.`],
      folder: d.folder ?? this.home, place: "tab", name: `resume ${d.repo || "handoff"}`,
    });
  }

  render() {
    const t = theme();
    const rows = this.rows();
    this.at = Math.min(this.at, Math.max(0, rows.length - 1));
    const now = Date.now();
    const cur = rows[this.at];
    const more = cur ? cur.sections.length - SECTIONS : 0;
    return v_flex()
      .id("handoffs")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "escape") return closeOverlay(props().overlay);
        if (!rows.length || (e.key !== "down" && e.key !== "up")) return;
        this.at = (this.at + (e.key === "down" ? 1 : rows.length - 1)) % rows.length;
        this.scroll.scroll_to_item(this.at);
        cx.stop_propagation();
        cx.notify();
      })
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child(`Handoffs${this.data ? `  (${this.data.docs.length})` : ""}`))
      .child(
        h_flex().h(36).flex_none().px(10).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .child(
        !rows.length
          ? div().h(30).text_color(t.dim).child(this.data === null ? "Scanning…" : this.data.docs.length ? "No handoff matches" : `No handoff documents in ${this.data.dir}`)
          // Popups size to content: the list needs a definite height or it collapses to 0.
          : v_flex().id("ho-list").h(Math.min(VISIBLE_ROWS * ROW, rows.length * ROW)).overflow_y_scrollbar().track_scroll(this.scroll).children(
            rows.map((d, i) => v_flex().id(`ho-${i}`).flex_none().h(ROW).px(10).gap(2).justify_center().rounded(7).cursor_pointer()
              .when(i === this.at, (el) => el.bg(t.hover))
              .hover((s) => s.bg(t.hover))
              .on_click(() => this.open(d))
              .child(div().truncate().text_color(t.foreground).child(d.title || d.file))
              .child(div().truncate().text_size(11).text_color(t.dim)
                .child([d.repo, d.title ? d.file : "", d.folder === null ? "folder not found" : "", ago(d.mtime, now)].filter(Boolean).join(" · "))))),
      )
      // Fixed height, so moving the cursor doesn't resize the popup.
      .child(
        v_flex().id("ho-preview").flex_none().h(PREVIEW).overflow_hidden().gap(4).px(10).pt(10).border_t(1).border_color(t.border).children(!cur ? [] : [
          ...(cur.summary ? [div().flex_none().max_h(5 * 18).overflow_hidden().mb(4).text_size(12).line_height("18px") /* a bare number is a multiplier here */.text_color(t.foreground).child(cur.summary)] : []),
          ...cur.sections.slice(0, SECTIONS).map((s) => div().flex_none().truncate().text_size(11.5).text_color(t.dim).child(s)),
          ...(more > 0 ? [div().flex_none().text_size(11).text_color(t.dim).child(`+${more} more`)] : []),
        ]),
      )
      .child(div().text_size(11).text_color(t.dim).child(`${this.data === null ? "Scanning… · " : ""}↑↓ move · Enter resume in a new tab · Esc close`));
  }
}
