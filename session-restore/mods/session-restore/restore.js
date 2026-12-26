const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function agentName(value) {
  if (value === "codex") return "codex";
  if (value === "claude" || value === "claude-code") return "claude";
  return null;
}

export function resumeCommand(session) {
  if (!SESSION_ID.test(session.id)) return null;
  if (session.app === "codex") return "codex resume --cd . " + session.id;
  if (session.app === "claude") return "claude --resume " + session.id;
  return null;
}

export function samePane(record, pane) {
  return record && record.address === pane.address && record.created === pane.created &&
    record.pane === pane.pane && record.space === pane.space && record.tab === pane.tab;
}

// Core keeps the terminal address and original creation time on recovery.
// A new shell PID distinguishes a recovery from merely reopening the window.
export function needsResume(record, pane) {
  return samePane(record, pane) && record.pid !== pane.pid && !pane.app &&
    pane.shell && pane.keep && Boolean(resumeCommand(record));
}

export function freshShell(pane, terminal) {
  if (!terminal || terminal.state !== "live" || terminal.keep !== true ||
      terminal.address !== pane.address || terminal.pid !== pane.pid ||
      terminal.created_ms !== pane.created || terminal.labels?.["herdr.tab"] !== pane.tab ||
      terminal.labels?.["herdr.space"] !== pane.space || terminal.status || terminal.reported) return false;
  const fg = terminal.foreground;
  if (!fg || fg.pid !== terminal.pid) return false;
  return /^(pwsh|powershell|bash|zsh|fish|sh|dash|cmd)(\.exe)?$/i.test(fg.name);
}

export function emptyPrompt(text) {
  const lines = text.replace(/\r/g, "").trimEnd().split("\n");
  const last = lines[lines.length - 1];
  return /^(?:PS (?:[A-Za-z]:|\\\\).*>|[A-Za-z]:\\.*>|.*[$#%❯➜λ⟩›])$/.test(last);
}

// Codex can keep several named conversations open in one CLI. Match only a
// complete title segment after the optional spinner, never a substring.
export function chooseSession(value, title) {
  if (typeof value === "string") return value;
  if (!Array.isArray(value) || !title) return null;
  const text = title.trim().replace(/^[^\s]+\s+/, first =>
    [...first.trim()].length === 1 && !/[a-zA-Z0-9]/.test(first) ? "" : first);
  const matches = value.filter(t => t.name && (text === t.name || text.startsWith(t.name + " | ")));
  return matches.length === 1 ? matches[0].id : null;
}
