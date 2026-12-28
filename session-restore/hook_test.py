# Runs claude-hook.py under a fake `claude` in a pty and checks what reaches the terminal.
import base64, hashlib, json, os, pty, signal, sys, tempfile, time

HOOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mods/session-restore/claude-hook.py")
SID = "11111111-2222-4333-8444-555555555555"
TOKEN = "test-token"
HERDR = {"HC_TERMINAL_ID": "t1", "OSC7577_TOKEN": TOKEN}
INTERACTIVE = '{"kind": "interactive", "entrypoint": "cli"}'
# What Claude Code 2.1.358 writes for `claude -p` in a terminal.
PRINT = '{"kind": "interactive", "entrypoint": "sdk-cli"}'

# argv: python, hook, event, session file or "", stdin, then arguments only the hook looks at.
# A shell runs the hook, as Claude Code may. Exits 0 only if the hook does so silently.
FAKE = """
import json, os, subprocess, sys
python, hook, event, session, stdin = sys.argv[1:6]
if session:
    with open(f"{os.environ['CLAUDE_CONFIG_DIR']}/sessions/{os.getpid()}.json", "w") as f:
        f.write(session)
if stdin:
    os.dup2(os.open(stdin, os.O_RDONLY), 0)
r = subprocess.run(["/bin/sh", "-c", '"$0" -I "$1"; exit $?', python, hook], input=event.encode(), capture_output=True)
sys.exit(r.returncode != 0 or r.stdout != b"" or r.stderr != b"")
"""


def run(env, session=INTERACTIVE, stdin="", raw=None, on_path=True, args=(), **event):
    """Returns (pid of the fake claude, terminal output, log lines, claude path expected in argv)."""
    with tempfile.TemporaryDirectory() as tmp:
        bin_dir = f"{tmp}/bin" if on_path else f"{tmp}/home/.local/bin"
        for d in (bin_dir, f"{tmp}/config/sessions"):
            os.makedirs(d)
        claude = f"{bin_dir}/claude"
        os.symlink(sys.executable, claude)
        env = {"HOME": f"{tmp}/home", "CLAUDE_CONFIG_DIR": f"{tmp}/config", "XDG_STATE_HOME": f"{tmp}/state",
               "PATH": f"{tmp}/bin", **env}
        event = raw or json.dumps({"session_id": SID, "cwd": "/work/한글 dir", **event})
        pid, master = pty.fork()
        if pid == 0:
            try:
                os.execve(claude, [claude, "-I", "-c", FAKE, sys.executable, HOOK, event, session, stdin, *args], env)
            finally:
                os._exit(127)
        out = b""
        while True:
            try:
                chunk = os.read(master, 4096)
            except OSError:  # EIO: the terminal closed
                break
            if not chunk:
                break
            out += chunk
        os.close(master)
        status = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
        assert status == 0, (status, out)
        try:
            with open(f"{tmp}/state/herdr-mods/session-restore.log") as f:
                logged = f.read().splitlines()
        except FileNotFoundError:
            logged = []
        assert TOKEN not in "".join(logged)
        return pid, out.decode(), logged, claude


def check_registered(result):
    pid, out, logged, claude = result
    assert logged == [], logged
    assert out.startswith("\x1b]7577;") and out.endswith("\x1b\\"), repr(out)
    body, mac = out[len("\x1b]7577;"):-2].rsplit(":mac=", 1)
    assert mac == hashlib.sha256(f"{body}:{TOKEN}".encode()).hexdigest()
    fields = dict(f.split("=", 1) for f in body.split(":"))
    decode = lambda s: base64.b64decode(s).decode()
    assert fields["pid"] == str(pid)
    assert abs(time.time() - int(fields["time"])) < 30
    assert [decode(a) for a in fields["argv"].split(",")] == [claude, "--resume", SID]
    assert decode(fields["cwd"]) == "/work/한글 dir"


def check_logged(result, reason):
    _, out, logged, _ = result
    assert out == "", repr(out)
    assert len(logged) == 1 and reason in logged[0], logged


def check_silent(result):
    _, out, logged, _ = result
    assert (out, logged) == ("", []), (out, logged)


signal.alarm(30)
check_registered(run(HERDR))
check_registered(run({"OSC7577_TOKEN": TOKEN}))
check_registered(run(HERDR, session=""))
check_registered(run(HERDR, args=["--", "-p"]))
check_registered(run(HERDR, on_path=False))
check_logged(run({"HC_TERMINAL_ID": "t1"}), "OSC7577_TOKEN")
check_logged(run(HERDR, stdin="/dev/null"), "not a terminal")
check_logged(run(HERDR, raw="not json"), "JSONDecodeError")
check_silent(run(HERDR, session=PRINT))
check_silent(run(HERDR, session='{"kind": "other"}'))
check_silent(run(HERDR, session="", args=["-p"]))
check_silent(run(HERDR, session="", args=["--print"]))
check_silent(run(HERDR, session="", args=["-p", "--", "/help"]))
check_silent(run({"HC_TERMINAL_ID": "t1"}, session=PRINT))
check_silent(run(HERDR, agent_id="a1"))
check_silent(run({}))
print("ok")
