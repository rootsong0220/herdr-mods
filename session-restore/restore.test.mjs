import assert from "node:assert/strict";
import { chooseSession, emptyPrompt, freshShell, needsResume, resumeCommand } from "./mods/session-restore/restore.js";

const id = "11111111-2222-4333-8444-555555555555";
const thread = {name: "Project A", id};
const other = {name: "Project AB", id: "22222222-2222-4333-8444-555555555555"};
assert.equal(chooseSession([thread, other], "⠋ Project A | work"), id);
assert.equal(chooseSession([thread, other], "Project | work"), null);
assert.equal(chooseSession([thread, {...other, name:thread.name}], "Project A"), null);
assert.equal(resumeCommand({app:"codex", id}), "codex resume --cd . " + id);
assert.equal(resumeCommand({app:"claude", id}), "claude --resume " + id);
assert.equal(resumeCommand({app:"codex", id:id + " extra"}), null);

const pane = {address:"t1", created:10, space:"s", tab:"a", pane:"p", pid:2, shell:true, keep:true};
const saved = {...pane, pid:1, app:"codex", id};
assert.ok(needsResume(saved, pane));
for (const change of [{created:20}, {tab:"b"}, {space:"elsewhere"}, {pane:"other"}, {pid:1},
  {address:"t2"}, {app:"codex"}, {keep:false}, {shell:false}]) {
  assert.equal(needsResume(saved, {...pane, ...change}), false);
}

const terminal = {
  address:"t1", created_ms:10, state:"live", pid:2, keep:true,
  labels:{"herdr.tab":"a", "herdr.space":"s"}, foreground:{name:"pwsh.exe", pid:2}
};
assert.ok(freshShell(pane, terminal));
assert.ok(freshShell(pane, {...terminal, foreground:{name:"bash", pid:2}}));
assert.equal(freshShell(pane, {...terminal, status:{app:"codex"}}), false);
assert.equal(freshShell(pane, {...terminal, foreground:{name:"bash", pid:3}}), false);
assert.ok(emptyPrompt("PS C:\\work> "));
assert.ok(emptyPrompt("user@host:~/work$ "));
assert.equal(emptyPrompt("PS C:\\work> unfinished"), false);
console.log("ok");
