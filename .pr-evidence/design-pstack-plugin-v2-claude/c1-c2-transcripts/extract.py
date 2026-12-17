"""Writes scrubbed excerpts of the 2026-12-16 acceptance sessions for criteria 1 and 2.

Usage: python3 -I extract.py --out <dir> <absolute session file>...

Reads each Claude Code session (.jsonl under a projects folder) and Codex rollout
(rollout-*.jsonl) read-only and writes one <label>.txt per known session into <dir>.
It exits 1 when a file is unknown or missing, or when a private pattern survives the scrub.
"""

import json
import os
import pwd
import re
import socket
import sys

# Session id prefix -> (label, what the session is).
SESSIONS = {
    "f625d749": ("after-c1-driver", "C1 driver, Claude, after-state"),
    "ca20dac2": ("after-c1-claude-poteto", "C1 Claude child sent /poteto-mode, after-state"),
    "ce332cd5": ("after-c1-claude-how", "C1 Claude child sent /how, after-state"),
    "01a27f47-1539": ("after-c1-codex-poteto", "C1 Codex child sent /poteto-mode, after-state"),
    "01a27f47-3c1e": ("after-c1-codex-how", "C1 Codex child sent /how, after-state"),
    "ef87fbb9": ("after-c2-claude-lead", "C2 Claude lead, after-state"),
    "a6f787b5": ("before-c1-driver", "C1 driver, Claude, before-state"),
    "dc153b6e": ("before-c1-claude-poteto", "C1 Claude child sent /poteto-mode, before-state"),
    "7cae720d": ("before-c1-claude-how", "C1 Claude child sent /how, before-state"),
    "01a27eff-79e0": ("before-c1-codex-poteto", "C1 Codex child sent /poteto-mode, before-state"),
    "01a27eff-beef": ("before-c1-codex-how", "C1 Codex child sent /how, before-state"),
    "12b65857": ("before-c2-claude-lead", "C2 Claude lead, before-state"),
    "01a27f01-f1bf": ("runtime-codex-lead", "Codex lead that opens a Claude child, runtime proof"),
    "15aa71a1": ("runtime-claude-child", "Claude child of the Codex lead, runtime proof"),
    "ceb31b85": ("runtime-other-claude", "Claude session in the runtime proof folder"),
    "01a27eda-74f0": ("probe-codex-approvals", "Codex agent calling Paseo MCP before the grant hook"),
}

# Text that the model input holds once per source. Counts above 1 mean pstack text twice.
MARKERS = {
    "old coordinator line": "follow its principles and reply rules",
    "old skill index line": "The pstack skills are listed in",
    "poteto-mode SKILL.md body": "Bundled skills live at `../<name>/SKILL.md`",
    "how SKILL.md body": 'Explore the codebase to answer "how does X work?" questions.',
    "Paseo adapter body": "# pstack in Paseo",
}
PSTACK_SKILLS = ("poteto-mode", "how", "setup-pstack")

HOME = pwd.getpwuid(os.getuid()).pw_dir
USER = pwd.getpwuid(os.getuid()).pw_name
HOST = socket.gethostname().split(".")[0]

SCRUBS = [
    (re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"), "<email>"),
    (re.compile(r"(?i)bearer\s+[^\s\"']+"), "Bearer <redacted>"),
    (re.compile(r"\bsk-[A-Za-z0-9_-]{8,}"), "<key>"),
    (re.compile(r"eyJ[\w-]{8,}\.[\w-]+\.[\w-]+"), "<jwt>"),
    (re.compile(r"(?i)((?:set-)?cookie[\"']?\s*[:=]\s*)[^\n]+"), r"\1<redacted>"),
    (re.compile(r"(?i)((?:api[_-]?key|access[_-]?token|secret|password)[\"']?\s*[:=]\s*[\"']?)[^\s\"',}]{6,}"), r"\1<redacted>"),
    (re.compile(r"[a-z0-9-]+\.tail[0-9a-f]+\.ts\.net"), "<tailnet-host>"),
    (re.compile(r"[A-Za-z0-9+/]{40,}={0,2}"), "<base64>"),
    (re.compile(r"\b[0-9a-f]{32,}\b"), "<hex>"),
]
CHECKS = [
    ("email", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")),
    ("bearer", re.compile(r"(?i)bearer\s+(?!<redacted>)\S")),
    ("api key", re.compile(r"(?i)\bsk-[A-Za-z0-9_-]{8,}|(api[_-]?key|access[_-]?token|secret|password)[\"']?\s*[:=]\s*[\"']?(?!<redacted>)[^\s\"',}]{6,}")),
    ("jwt", re.compile(r"eyJ[\w-]{8,}\.")),
    ("cookie", re.compile(r"(?i)cookie[\"']?\s*[:=]\s*(?!<redacted>)\S")),
    ("base64 run", re.compile(r"[A-Za-z0-9+/]{40,}")),
    ("home", re.compile(re.escape(HOME))),
    ("user name", re.compile(re.escape(USER))),
    ("host name", re.compile(r"\b" + re.escape(HOST) + r"\b")),
    ("account folder", re.compile(r"\.claude-config/(?!<account>)")),
]


def scrub(text):
    text = re.sub(re.escape(HOME) + r"/\.claude-config/[^/\s\"'\\]+", "~/.claude-config/<account>", text)
    text = text.replace(HOME, "~")
    text = re.sub(r"-home-" + re.escape(USER) + r"\b", "-home-<user>", text)
    text = re.sub(r"\b" + re.escape(HOST) + r"\b", "<host>", text)
    for pattern, repl in SCRUBS:
        text = pattern.sub(repl, text)
    return text.replace(USER, "<user>")


def short(text, n=240):
    text = " ".join(str(text).split())
    return text if len(text) <= n else text[: n - 1] + "…"


def strings(obj):
    """Every string inside a decoded JSON value, joined."""
    if isinstance(obj, str):
        return obj
    if isinstance(obj, dict):
        return "\n".join(strings(v) for v in obj.values())
    if isinstance(obj, list):
        return "\n".join(strings(v) for v in obj)
    return ""


PASEO_MSG = re.compile(r'<paseo-message kind="agent-message" message-id="([^"]+)" source-agent-id="([^"]+)" source-agent-title="([^"]+)"[^>]*/>')


def prompt_view(text):
    """The prompt without its Paseo trailer, and the trailer's message id, sender id and title."""
    m = PASEO_MSG.search(text)
    body = PASEO_MSG.sub("", text).strip()
    return body, (m.groups() if m else None)


NOTICE = re.compile(r"Agent \S+ \(.*\) (finished|errored|needs permission)")


def notice(text):
    """A Paseo notice about another agent: its first line, its reply, or the tool it asks to run."""
    head = text.splitlines()[0]
    req = re.search(r"<permission-request>\s*(\{.*\})\s*</permission-request>", text, re.S)
    if req:
        r = json.loads(req.group(1))["request"]
        return "{} Request: {} ({}), Codex thread {}".format(head, r.get("title"), r.get("name"), (r.get("metadata") or {}).get("threadId"))
    reply = re.search(r"<agent-response>\s*(.*?)\s*</agent-response>", text, re.S)
    if reply:
        return head + " Reply: " + short(reply.group(1), 200)
    return head


def count_markers(text):
    return {name: text.count(needle) for name, needle in MARKERS.items()}


def claude(entries):
    f = {"provider": "claude", "models": [], "modes": [], "prompts": [], "listing": None,
         "loads": [], "paseo": [], "notes": [], "refused": [], "reply": None, "cwd": None, "start": None}
    results = {}  # tool_use_id -> (text, is_error). The request blobs hold no tool results.
    for o in entries:
        if o.get("type") == "user":
            for b in o["message"]["content"] if isinstance(o["message"]["content"], list) else []:
                if b.get("type") == "tool_result":
                    results[b["tool_use_id"]] = (strings(b.get("content")), b.get("is_error"))
    shape, blobs = None, {}
    for i, o in enumerate(entries):
        t = o.get("type")
        f["cwd"] = f["cwd"] or o.get("cwd")
        if t == "api-request-shape":
            shape = o["shape"]
        elif t == "api-request-blob":
            blobs[o["hash"]] = o["message"]
        elif t == "api-request":
            m = o["params"].get("model")
            if m and m not in f["models"]:
                f["models"].append(m)
        elif t == "attachment" and o["attachment"]["type"] == "skill_listing":
            f["listing"] = o["attachment"].get("names", [])
        elif t == "user":
            mode = o.get("permissionMode")
            if mode and mode not in f["modes"]:
                f["modes"].append(mode)
            content = o["message"]["content"]
            texts = [content] if isinstance(content, str) else [b["text"] for b in content if b.get("type") == "text"]
            for text in texts:
                if text.startswith("Base directory for this skill: "):
                    f["loads"].append((i, "slash command loaded", text.splitlines()[0][len("Base directory for this skill: "):] + "/SKILL.md"))
                elif NOTICE.match(text):
                    f["notes"].append((i, notice(text)))
                else:
                    if f["start"] is None:
                        f["start"] = o.get("timestamp")
                    f["prompts"].append((i, text))
        elif t == "assistant":
            for b in o["message"]["content"]:
                if b.get("type") == "text" and b["text"].strip():
                    f["reply"] = (i, b["text"])
                if b.get("type") != "tool_use":
                    continue
                name, inp = b["name"], b["input"]
                res, err = results.get(b["id"], ("", None))
                if name == "Read" and inp.get("file_path", "").endswith("SKILL.md"):
                    f["loads"].append((i, "Read", inp["file_path"]))
                if name.startswith("mcp__paseo__"):
                    f["paseo"].append((i, name[len("mcp__paseo__"):], inp, res, err))
                elif err:
                    f["refused"].append((i, name, short(json.dumps(inp), 160), short(res, 160)))
    model_input = ""
    if shape:
        model_input += strings(shape.get("system")) + "\n" + strings(shape.get("tools"))
    model_input += "\n".join(strings(m) for m in blobs.values())
    in_blobs = {b.get("tool_use_id") for m in blobs.values() if isinstance(m["content"], list) for b in m["content"]}
    model_input += "\n".join(text for tid, (text, _) in results.items() if tid not in in_blobs)
    f["markers"] = count_markers(model_input)
    f["input_source"] = "system and tools of the last request shape, every distinct request blob, every tool result"
    return f


def codex(entries):
    f = {"provider": "codex", "models": [], "modes": [], "prompts": [], "listing": None, "roots": [],
         "loads": [], "paseo": [], "notes": [], "refused": [], "reply": None, "cwd": None, "start": None}
    model_input = []
    for i, o in enumerate(entries):
        t, p = o.get("type"), o.get("payload") or {}
        if t == "session_meta":
            f["cwd"], f["cli"], f["thread"] = p.get("cwd"), p.get("cli_version"), p.get("id")
        elif t == "turn_context":
            mode = "approval_policy={} sandbox={} collaboration_mode={}".format(
                p.get("approval_policy"), (p.get("sandbox_policy") or {}).get("type"),
                (p.get("collaboration_mode") or {}).get("mode"))
            if p.get("model") not in f["models"]:
                f["models"].append(p.get("model"))
            if mode not in f["modes"]:
                f["modes"].append(mode)
        elif t == "response_item" and p.get("type") == "message":
            text = "".join(c.get("text", "") for c in p.get("content", []))
            if p.get("role") in ("developer", "user"):
                model_input.append(text)
            parts = [c.get("text", "") for c in p.get("content", [])]
            listing = [t for t in parts if t.startswith("<skills_instructions>")]
            if p.get("role") == "developer" and listing:
                f["roots"] = re.findall(r"^- `(r\d+)` = `([^`]+)`", listing[0], re.M)
                f["listing"] = re.findall(r"^- ([\w:-]+): \(file:", listing[0], re.M)
            if p.get("role") == "developer" and MARKERS["old coordinator line"] in text:
                f["notes"].append((i, "developer message: " + short(text, 300)))
            elif p.get("role") == "user" and text.startswith("<skill>"):
                path = re.search(r"<path>([^<]+)</path>", text)
                f["loads"].append((i, "skill injected", path.group(1) if path else "?"))
            elif p.get("role") == "user" and NOTICE.match(text):
                f["notes"].append((i, notice(text)))
            elif p.get("role") == "user" and not text.startswith(("# AGENTS.md", "<environment_context>")):
                if f["start"] is None:
                    f["start"] = o.get("timestamp")
                f["prompts"].append((i, text))
            elif p.get("role") == "assistant" and text.strip():
                f["reply"] = (i, text)
        elif t == "response_item" and p.get("type") in ("custom_tool_call", "function_call"):
            for path in re.findall(r"cat ([^\s\"`;]*SKILL\.md)", p.get("input") or p.get("arguments") or ""):
                f["loads"].append((i, "exec cat", path))
        elif t == "response_item" and p.get("type") in ("custom_tool_call_output", "function_call_output"):
            model_input.append(strings(p.get("output")))
        elif t == "response_item" and p.get("type") == "additional_tools":
            model_input.append(strings(p.get("tools")))
        elif t == "event_msg" and p.get("type") == "item_completed" and (p.get("item") or {}).get("type") == "McpToolCall":
            it = p["item"]
            took = (p.get("completed_at_ms") or 0) - (p.get("started_at_ms") or 0)
            res = strings((it.get("result") or {}).get("content")) if it.get("result") else ""
            f["paseo"].append((i, it.get("tool"), it.get("arguments"), res, (it.get("error") or {}).get("message"), took))
        elif t == "event_msg" and p.get("type") == "task_complete":
            err = (p.get("error") or {}).get("message")
            if err:
                f["notes"].append((i, "turn error: " + short(err, 120)))
            elif p.get("last_agent_message"):
                f["reply"] = (i, p["last_agent_message"])
    f["markers"] = count_markers("\n".join(model_input))
    f["input_source"] = "developer and user messages, tool outputs and tool definitions"
    return f


def label_of(path):
    base = os.path.basename(path)
    for prefix, (label, what) in SESSIONS.items():
        if base.startswith(prefix) or ("-" + prefix) in base:
            return label, what
    return None, None


def load(path):
    with open(path, encoding="utf-8") as fh:  # read-only
        return [json.loads(line) for line in fh if line.strip()]


def link(facts):
    """Paseo agent ids from the drivers' and leads' calls, keyed by the message id they sent."""
    by_msg, created = {}, {}
    for f in facts.values():
        for call in f["paseo"]:
            name, inp, res = call[1], call[2], call[3]
            try:
                data = json.loads(res[res.index("{"):]) if "{" in res else {}
            except ValueError:
                data = {}
            if name == "create_agent" and data.get("agentId"):
                created[data["agentId"]] = (inp.get("title"), inp.get("provider"), data.get("currentModeId"))
            if name == "send_agent_prompt" and data.get("messageId"):
                by_msg[data["messageId"]] = inp.get("agentId")
    return by_msg, created


def render(label, what, path, f, by_msg, created):
    out = ["# " + label, what, "source: " + path, ""]
    out.append("provider: " + f["provider"] + ("  cli " + f["cli"] if f.get("cli") else ""))
    out.append("model: " + ", ".join(m for m in f["models"] if m))
    out.append("mode: " + ("; ".join(f["modes"]) or "not recorded in the session"))
    out.append("cwd: " + str(f["cwd"]))
    out.append("first prompt at: " + str(f["start"]))
    ids, senders = set(), []
    for _, text in f["prompts"]:
        _, trailer = prompt_view(text)
        if trailer:
            msg_id, sender, title = trailer
            if (sender, title) not in senders:
                senders.append((sender, title))
            if msg_id in by_msg:
                ids.add(by_msg[msg_id])
    for sender, title in senders:
        out.append("prompt sender: {} ({})".format(sender, title))
    for agent_id in sorted(ids):
        title, provider, mode = created.get(agent_id, ("?", "?", "?"))
        out.append("Paseo agent id: {} (from the driver's send_agent_prompt messageId; created as {!r}, {}, mode {})".format(
            agent_id, title, provider, mode))
    if f["listing"] is not None:
        listed = [s for s in PSTACK_SKILLS if s in f["listing"]]
        out.append("skill listing: {} skills; pstack names listed: {}".format(len(f["listing"]), ", ".join(listed) or "none"))
        for r, root in f.get("roots", []):
            out.append("skill root {} = {}".format(r, root))
    out.append("model input counted: " + f["input_source"])
    for name, n in f["markers"].items():
        out.append("  {:<28} {}".format(name, n))
    out.append("")
    out.append("## Prompts")
    for i, text in f["prompts"][:6]:
        body, _ = prompt_view(text)
        out.append("[{}] {}".format(i, short(body, 300)))
    if f["loads"]:
        out.append("")
        out.append("## Skill files loaded")
        for i, how, p in f["loads"]:
            out.append("[{}] {}: {}".format(i, how, p))
    if f["paseo"]:
        out.append("")
        out.append("## Paseo MCP calls")
        for call in f["paseo"]:
            i, name, inp, res, err = call[:5]
            took = " in {} ms".format(call[5]) if len(call) > 5 else ""
            data = {}
            if "{" in (res or ""):
                try:
                    data = json.loads(res[res.index("{"):])
                except ValueError:
                    pass
            keep = {k: data[k] for k in ("agentId", "type", "status", "currentModeId", "messageId") if k in data}
            out.append("[{}] {} {} -> {}{}".format(i, name, short(json.dumps(inp), 260),
                                                  "error: " + str(err) if err else (json.dumps(keep) if keep else short(res, 120)), took))
    if f["refused"]:
        out.append("")
        out.append("## Refused tool calls")
        for i, name, inp, res in f["refused"]:
            out.append("[{}] {} {} -> {}".format(i, name, inp, res))
    if f["notes"]:
        out.append("")
        out.append("## Notices")
        for i, note in f["notes"]:
            out.append("[{}] {}".format(i, short(note, 420)))
    if f["reply"]:
        out.append("")
        out.append("## Last reply")
        out.append("[{}] {}".format(f["reply"][0], short(f["reply"][1], 500)))
    return scrub("\n".join(out)) + "\n"


def main(argv):
    if len(argv) < 3 or argv[0] != "--out":
        print(__doc__)
        return 2
    out_dir, paths = argv[1], argv[2:]
    facts, meta = {}, {}
    for path in paths:
        if not os.path.isabs(path) or not os.path.isfile(path):
            print("not an absolute path to a file: " + path, file=sys.stderr)
            return 1
        label, what = label_of(path)
        if not label:
            print("unknown session: " + path, file=sys.stderr)
            return 1
        entries = load(path)
        facts[label] = codex(entries) if os.path.basename(path).startswith("rollout-") else claude(entries)
        meta[label] = (what, path)
    by_msg, created = link(facts)
    failed = False
    os.makedirs(out_dir, exist_ok=True)
    for label in sorted(facts):
        what, path = meta[label]
        text = render(label, what, path, facts[label], by_msg, created)
        for name, pattern in CHECKS:
            m = pattern.search(text)
            if m:
                print("FAIL {}: {} survives the scrub at offset {}".format(label, name, m.start()), file=sys.stderr)
                failed = True
        with open(os.path.join(out_dir, label + ".txt"), "w", encoding="utf-8") as fh:
            fh.write(text)
        print("wrote " + label + ".txt")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
