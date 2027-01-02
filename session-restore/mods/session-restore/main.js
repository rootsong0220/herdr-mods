import { View, div } from "gpui-kit";
import {
  appHome, checking, exec, focused, hc, machines, notify, panes,
  readTextFile, spaces, terminals, window, writeTextFile
} from "herdr";
import { agentName, chooseSession, emptyPrompt, freshShell, needsResume, resumeCommand, samePane } from "./restore.js";

const POLL = 3000;
const REFRESH = 60000;
// Local Core IDs include letters (e.g. t1d). Never target a remote machine.
const LOCAL_TERMINAL = /^t[0-9a-z]+$/;

function workspace() {
  if (!machines().some(m => !m.name && m.layout === "ready")) return null;
  const local = spaces().filter(s => !s.machine);
  const tabs = new Map();
  const groups = local.map(s => ({
    id: s.id, name: s.name, named: s.named, folder: s.folder,
    tabs: s.tabs.map(t => {
      tabs.set(t.id, s.id);
      return {id: t.id, name: t.name, named: t.named, active: t.active};
    })
  }));
  const live = new Map(terminals().map(t => [t.address, t]));
  const rows = [];
  for (const p of panes()) {
    if (!tabs.has(p.tab) || !p.terminal || !LOCAL_TERMINAL.test(p.terminal)) continue;
    const t = live.get(p.terminal);
    // A partial update during reconnect must not replace a good snapshot.
    if (!t || t.state !== "live" || !t.pid || !t.created_ms) return null;
    const app = agentName(p.app) || agentName(t.report?.app) || agentName(p.program?.key);
    rows.push({
      address: t.address, pane: p.pane, name: p.name, tab: p.tab, space: tabs.get(p.tab),
      cwd: p.cwd, pid: t.pid, created: t.created_ms, keep: t.keep, app,
      shell: !app && !p.status && !t.status && p.program?.shell === true
    });
  }
  const focus = focused();
  return {spaces: groups, panes: rows, focus: focus && {space:focus.space, tab:focus.tab, pane:focus.pane}};
}

async function inspect(args) {
  const r = await hc([...args, "--json"]);
  if (r.code !== 0) throw new Error("hc " + args[0] + " failed");
  return JSON.parse(r.stdout);
}

async function ready(pane) {
  const t = await inspect(["get", pane.address]);
  if (!freshShell(pane, t)) return false;
  const screen = await inspect(["read", pane.address]);
  return screen.complete && emptyPrompt(screen.text);
}

async function findSessions(rows) {
  const requests = rows.filter(p => p.app).map(({pid, app}) => ({pid, app}));
  if (!requests.length) return {};
  const r = await exec("node", [appHome() + "/mods/session-restore/sessions.mjs", JSON.stringify(requests)],
    {timeout: 22000});
  if (r.code !== 0) throw new Error("Session lookup failed. Check Node.js and the session helper.");
  return JSON.parse(r.stdout);
}

function warn(message) {
  notify({title: "Session Restore", body: message, level: "warning", timeout: 9000});
}

export default class SessionRestore extends View {
  init(_props, cx) {
    // On Linux claude-hook.py does this job. An older layout can still have this block.
    if (checking()) return;
    // Window metadata may be unavailable during startup. Retry on the timer.
    const platform = window()?.platform;
    if (platform && platform !== "windows") return;
    this.file = appHome() + "/session-restore.json";
    this.candidates = new Map();
    this.ended = new Map();
    const poll = context => {
      if (window()?.platform !== "windows" || this.busy) return;
      context.spawn(async () => {
        if (this.busy) return;
        this.busy = true;
        try {
          await this.update();
          this.error = null;
        } catch (e) {
          const error = String(e.message ?? e);
          if (this.error !== error) warn(error);
          this.error = error;
        } finally { this.busy = false; }
      });
    };
    poll(cx);
    cx.timer.every(POLL, poll);
  }

  async update() {
    const state = workspace();
    if (!state || !state.panes.length) return;
    const before = await readTextFile(this.file);
    const saved = before === null ? {version:1, sessions:{}} : JSON.parse(before);
    if (saved.version !== 1 || !saved.sessions) throw new Error("Unknown snapshot format");
    const signature = JSON.stringify(state.panes.map(p => [p.address, p.pid, p.app]));
    const now = Date.now();
    if (signature !== this.signature || now >= this.nextLookup) {
      const found = await findSessions(state.panes);
      const current = workspace();
      if (!current || JSON.stringify(current.panes) !== JSON.stringify(state.panes)) return;
      this.found = found;
      this.signature = signature;
      this.nextLookup = now + REFRESH;
    }

    const sessions = {};
    const attempts = [];
    const claimed = new Set();
    for (const p of state.panes) {
      const key = p.address;
      const old = saved.sessions[key];
      const previous = samePane(old, p) ? old : null;
      if (p.app) {
        this.ended.delete(key);
        this.candidates.delete(key);
        const candidate = this.found[p.pid];
        const title = Array.isArray(candidate) ? terminals().find(t => t.address === key)?.title : null;
        const id = chooseSession(candidate, title);
        if (id && resumeCommand({app:p.app, id})) {
          sessions[key] = {...p, id};
        } else if (!candidate && previous?.pid === p.pid && previous.app === p.app && previous.attemptedAt) {
          sessions[key] = previous;
        }
        continue;
      }
      if (!previous) continue;
      if (!p.shell) {
        // Core may still be attaching the shell or reporting a native resume.
        sessions[key] = previous;
        continue;
      }
      if (!needsResume(previous, p)) {
        // A normal exit leaves the original shell running. Give a newly
        // launched agent time to report its status before retiring its entry.
        if (!this.ended.has(key)) this.ended.set(key, now);
        if (now - this.ended.get(key) < 15000) sessions[key] = previous;
        continue;
      }
      sessions[key] = previous;
      const candidate = this.candidates.get(key);
      if (!candidate || candidate.pid !== p.pid) {
        this.candidates.set(key, {pid:p.pid, since:now});
        continue;
      }
      if (now - candidate.since > 30000) {
        if (!candidate.warned) warn(key + " was not at an empty shell prompt. Automatic resume skipped.");
        candidate.warned = true;
        continue;
      }
      const inUse = Object.values(this.found).some(value => Array.isArray(value)
        ? value.some(item => item.id === previous.id) : value === previous.id);
      if (inUse || claimed.has(previous.id) || !(await ready(p))) continue;
      claimed.add(previous.id);
      // Claim the new process in the atomic snapshot before sending anything.
      // A reload or a second copy seeing this PID will never replay the command.
      sessions[key] = {...previous, pid:p.pid, attemptedAt:now};
      attempts.push({pane:p, session:previous});
    }

    const snapshot = {version:1, ...state, sessions};
    // Keep the prior copy if Core is between restoring individual panes.
    // A confirmed closed terminal can safely drop out of the next snapshot.
    for (const record of Object.values(saved.sessions)) {
      if (state.panes.some(p => p.address === record.address)) continue;
      if (!LOCAL_TERMINAL.test(record.address)) continue;
      const missing = await hc(["get", record.address, "--json"]);
      if (missing.code !== 0) continue;
      const term = JSON.parse(missing.stdout);
      if (term.keep && term.created_ms === record.created && term.state !== "finished" &&
          term.labels?.["herdr.tab"] === record.tab) {
        sessions[record.address] = record;
      }
    }
    const {savedAt, ...last} = saved;
    if (JSON.stringify(last) === JSON.stringify(snapshot)) return;
    if (attempts.length) {
      const backup = this.file + ".previous";
      await writeTextFile(backup, before, await readTextFile(backup));
    }
    await writeTextFile(this.file, JSON.stringify({...snapshot, savedAt:Date.now()}, null, 2) + "\n", before);
    for (const {pane, session} of attempts) {
      try {
        if (!(await ready(pane))) throw new Error("Shell changed");
        const result = await hc(["send", pane.address, resumeCommand(session)]);
        if (result.code !== 0) throw new Error("Send failed");
      } catch {
        warn(pane.address + " could not be resumed. The prior snapshot is in session-restore.json.previous.");
      }
    }
  }

  render() { return div(); }
}
