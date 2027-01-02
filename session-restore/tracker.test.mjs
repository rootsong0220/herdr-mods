// Run with Node 24+. Exercise the Windows tracker without touching a real Herdr home.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const id = "11111111-2222-4333-8444-555555555555";
const file = "/test/session-restore.json";
const files = new Map();
const sent = [];
const terminal = {
  address:"t1d", pid:42, created_ms:10, keep:true, state:"live",
  labels:{"herdr.tab":"tab", "herdr.space":"space"}
};
const pane = {terminal:"t1d", pane:"pane", tab:"tab", app:"codex"};
let platform, timer, pending;
let visible = true;
const context = {
  timer:{every:(_, callback) => { timer = callback; }},
  spawn:task => { pending = task(context); }
};
const herdr = {
  checking:() => false, window:() => platform ? {platform} : null,
  appHome:() => "/test", focused:() => null,
  machines:() => [{name:null, layout:"ready"}],
  spaces:() => [{id:"space", tabs:[{id:"tab"}]}],
  panes:() => [
    ...(visible ? [pane] : []),
    {pane:"other", terminal:"t9", tab:"tab"},
    {pane:"remote", terminal:"remote/t1d", tab:"tab"}
  ],
  terminals:() => [terminal, {...terminal, address:"t9", pid:43}],
  readTextFile:async path => files.get(path) ?? null,
  writeTextFile:async (path, text, before) => {
    assert.equal(files.get(path) ?? null, before);
    files.set(path, text);
  },
  exec:async () => ({code:0, stdout:JSON.stringify({42:id})}),
  hc:async ([action, address, command]) => {
    assert.equal(address, "t1d");
    if (action === "get") return {code:0, stdout:JSON.stringify(terminal)};
    if (action === "read") return {code:0, stdout:JSON.stringify({complete:true, text:"PS C:\\> "})};
    assert.equal(action, "send");
    sent.push(command);
    return {code:0};
  },
  notify:({body}) => assert.fail(body)
};

globalThis.testHerdr = herdr;
const mocks = {
  "gpui-kit":"export class View {} export function div() {}",
  herdr:"export const {" + Object.keys(herdr).join(",") + "} = globalThis.testHerdr;"
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (!Object.hasOwn(mocks, name)) return next(name, context);
    return {shortCircuit:true, url:"data:text/javascript," + encodeURIComponent(mocks[name])};
  }
});
const {default:Tracker} = await import("./mods/session-restore/main.js");
hooks.deregister();
delete globalThis.testHerdr;

async function tick() {
  timer(context);
  await pending;
  return JSON.parse(files.get(file));
}
new Tracker().init({}, context);
assert.equal(files.size, 0);
assert.equal(typeof timer, "function", "start polling even if the window is not ready yet");
platform = "windows";
const first = await tick();
assert.deepEqual(first.panes.map(p => p.address), ["t1d", "t9"]);
assert.equal(first.sessions.t1d.id, id);

// Core can still own a terminal while the app rebuilds its panes.
visible = false;
assert.equal((await tick()).sessions.t1d.id, id);
visible = true;
pane.app = null;
pane.program = {shell:true};
terminal.pid = 44;
terminal.foreground = {pid:44, name:"pwsh.exe"};
await tick();
assert.deepEqual(sent, []);
await tick();
await tick();
assert.deepEqual(sent, ["codex resume --cd . " + id]);
assert.equal(JSON.parse(files.get(file + ".previous")).sessions.t1d.pid, 42);
console.log("ok");
