#!/usr/bin/env python3
# Claude Code SessionStart hook (Linux). Registers `claude --resume <id>` with Herdr Core through
# OSC 7577 (Program Resume Protocol 0.5), so Core runs it when it brings a lost terminal back.
# Core drops the registration when claude exits normally.
import base64, hashlib, json, os, shutil, sys, time


def claude_pid():
    pid = os.getppid()
    while pid > 1:
        with open(f"/proc/{pid}/comm") as f:
            if f.read().strip() == "claude":
                return pid
        with open(f"/proc/{pid}/stat") as f:
            pid = int(f.read().rsplit(")", 1)[1].split()[1])
    return None


def interactive(pid):
    # `claude -p` in a terminal also reports kind "interactive", so its arguments decide.
    with open(f"/proc/{pid}/cmdline", "rb") as f:
        args = f.read().split(b"\0")[1:]
    if b"--" in args:
        args = args[:args.index(b"--")]
    if b"-p" in args or b"--print" in args:
        return False
    config = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude")
    try:
        with open(f"{config}/sessions/{pid}.json") as f:
            info = json.load(f)
        return info.get("kind") == "interactive" and info.get("entrypoint") != "sdk-cli"
    except FileNotFoundError:
        return True


def b64(text):
    return base64.b64encode(os.fsencode(text)).decode()


def register():
    """Returns why the conversation could not be registered, or None."""
    event = json.load(sys.stdin)
    if event.get("agent_id"):
        return None
    pid = claude_pid()
    if not pid:
        return "no parent process named claude"
    if not interactive(pid):
        return None
    # Bytes, so that no exception text can contain the token.
    token = os.environb.get(b"OSC7577_TOKEN")
    if not token:
        return "no OSC7577_TOKEN in this terminal"
    # A hook has no controlling terminal, so write to the one claude reads from.
    tty = os.readlink(f"/proc/{pid}/fd/0")
    if not tty.startswith("/dev/pts/"):
        return "claude's stdin is not a terminal"
    # Not /proc/<pid>/exe: that path contains the version and disappears on update.
    claude = shutil.which("claude") or os.path.expanduser("~/.local/bin/claude")
    argv = ",".join(map(b64, [claude, "--resume", event["session_id"]]))
    body = f"pid={pid}:time={int(time.time())}:argv={argv}:cwd={b64(event.get('cwd') or os.getcwd())}"
    mac = hashlib.sha256(body.encode() + b":" + token).hexdigest()
    with open(tty, "w") as f:
        f.write(f"\x1b]7577;{body}:mac={mac}\x1b\\")
    return None


def log(reason):
    state = os.environ.get("XDG_STATE_HOME") or os.path.expanduser("~/.local/state")
    os.makedirs(f"{state}/herdr-mods", exist_ok=True)
    with open(f"{state}/herdr-mods/session-restore.log", "a") as f:
        f.write(f"{time.strftime('%Y-%m-%dT%H:%M:%S%z')} {reason}\n")


if os.environ.get("HC_TERMINAL_ID") or os.environ.get("OSC7577_TOKEN"):
    try:
        try:
            reason = register()
        except Exception as e:
            reason = repr(e)
        if reason:
            log(reason)
    except Exception:
        pass  # A failed log must not disturb the session start either.
