// Identify the writer of each saved conversation. Never infer a session from
// the latest timestamp or directory, which can be shared by unrelated tabs.
import { existsSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function list(dir) {
  try { return readdirSync(dir); } catch { return []; }
}

async function codexThreads() {
  const home = process.env.CODEX_HOME || join(homedir(), ".codex");
  const locks = join(home, "thread-writer-locks");
  const names = list(locks).filter(name => name.endsWith(".lock") && uuid.test(name.slice(0, -5)));
  if (!names.length) return [];
  const databases = list(home).filter(name => /^state_\d+\.sqlite$/.test(name));
  const latest = databases.sort((a, b) => a.localeCompare(b, "en", {numeric:true})).pop();
  if (!latest) return [];
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(home, latest), {readOnly:true});
  try {
    const fields = db.prepare("PRAGMA table_info(threads)").all().map(column => column.name);
    const nameColumn = fields.includes("name") ? "name" : "NULL AS name";
    const query = db.prepare("SELECT rollout_path, " + nameColumn + " FROM threads WHERE id=? AND source='cli' AND archived=0");
    const result = [];
    for (const name of names) {
      const id = name.slice(0, -5);
      const row = query.get(id);
      if (row?.rollout_path && existsSync(row.rollout_path)) result.push({id, name:row.name, file:join(locks, name)});
    }
    return result;
  } finally { db.close(); }
}

function windowsOwners(threads) {
  const script = fileURLToPath(new URL("owners.ps1", import.meta.url));
  const output = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", script], {
    input: JSON.stringify(threads.map(({id, file}) => ({id, file})))
      .replace(/[^\x00-\x7f]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")), windowsHide:true, encoding:"utf8", timeout:18000
  });
  return JSON.parse(output.replace(/^\uFEFF/, ""));
}

function linuxOwners(threads) {
  const byPath = new Map(threads.map(thread => [thread.file, thread.id]));
  const processes = [], owners = {};
  for (const pid of list("/proc").filter(name => /^\d+$/.test(name))) {
    const root = "/proc/" + pid;
    try {
      const stat = readFileSync(join(root, "stat"), "utf8");
      const end = stat.lastIndexOf(")");
      const name = stat.slice(stat.indexOf("(") + 1, end);
      const parent = stat.slice(end + 2).split(" ")[1];
      processes.push([pid, parent, name].join(":"));
      if (!name.startsWith("codex")) continue;
      for (const fd of list(join(root, "fd"))) {
        try {
          const id = byPath.get(readlinkSync(join(root, "fd", fd)));
          if (id) (owners[id] ??= []).push(Number(pid));
        } catch { /* File descriptor closed during enumeration. */ }
      }
    } catch { /* Process exited or belongs to another user. */ }
  }
  return {processes, owners};
}

function claudeSession(pid) {
  const dir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  try {
    const info = JSON.parse(readFileSync(join(dir, "sessions", pid + ".json"), "utf8"));
    if (Number(info.pid) === pid && uuid.test(info.sessionId)) return info.sessionId;
  } catch { /* Some releases do not publish a per-process session. */ }
}

async function discover(requests) {
  const threads = requests.some(r => r.app === "codex") ? await codexThreads() : [];
  const {processes, owners} = process.platform === "win32" ? windowsOwners(threads) : linuxOwners(threads);
  const tree = new Map();
  for (const record of processes) {
    const [pid, parent, program] = record.split(":");
    tree.set(Number(pid), {parent:Number(parent), name:basename(program).replace(/\.exe$/i, "").toLowerCase()});
  }
  const roots = new Map(requests.map(r => [r.pid, r.app]));
  const matches = new Map();
  for (const [pid, proc] of tree) {
    if (!["codex","claude"].includes(proc.name)) continue;
    let root = pid;
    const seen = new Set();
    while (!roots.has(root) && tree.has(root) && !seen.has(root)) {
      seen.add(root);
      root = tree.get(root).parent;
    }
    if (roots.get(root) !== proc.name) continue;
    const ids = proc.name === "claude" ? [claudeSession(pid)] :
      threads.filter(t => owners[t.id]?.includes(pid)).map(t => t.id);
    for (const id of ids.filter(Boolean)) {
      if (!matches.has(root)) matches.set(root, new Set());
      matches.get(root).add(id);
    }
  }
  const result = {};
  for (const [pid, ids] of matches) {
    if (ids.size === 1) result[pid] = [...ids][0];
    else result[pid] = threads.filter(t => ids.has(t.id)).map(({id, name}) => ({id, name}));
  }
  return result;
}

const requests = JSON.parse(process.argv[2]);
console.log(JSON.stringify(await discover(requests)));
