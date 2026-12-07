"""Detailed diagram: the port, the plugin at run time, and the later steps.

Writes detailed.html beside this file. Run: python3 docs/assets/gen_detailed.py
"""

from diagram_style import AMBER, CRIMSON, MUTED, SLATE, TEAL, VIOLET, Canvas

c = Canvas(1600, 1210, "paseo-pstack in detail",
           "Band 1 is built in P1 inside this repository. Band 2 runs on your machine from P1. "
           "Band 3 holds the planned steps P2 and P3.")

# Band 1: the port
c.zone(40, 100, 1520, 330, "1. Port: upstream to the ported tree", TEAL, logo="github")
c.card(60, 150, 300, 230, "cursor/plugins, pstack/", [
    "commit aa9d1df, pstack 0.15.51",
    "",
    "skills/: 60 skill folders,",
    "  24 of them principle-* leaves",
    "docs/harness/: per-tool adapters",
    "agents/, automations/, assets/",
    ".cursor-plugin/, plugin.json",
    "LICENSE: MIT, Lauren Tan",
], SLATE, logo="github")
c.card(400, 150, 260, 110, "Rules file", [
    "one substitution per rule;",
    "rewrites references that work",
    "only in Cursor or Claude Code",
], TEAL, icon="file-text", chip="CODE OWNER")
c.card(400, 280, 260, 110, "Left out of the port", [
    "chosen in P1, each with its reason;",
    "candidates: .cursor-plugin/, agents/,",
    "automations/, assets/, setup-pstack",
], SLATE, icon="file-text")
c.card(700, 150, 280, 150, "Sync tool", [
    "input: upstream at the pin + rules",
    "output: the skills/ tree",
    "--check: rebuild in a temp folder",
    "and compare byte for byte",
    "a rule that matches nothing fails",
], TEAL, icon="refresh-cw", chip="CODE OWNER")
c.card(1020, 150, 270, 230, "Ported skills tree", [
    "skills/<name>/SKILL.md",
    "",
    "poteto-mode/SKILL.md, code owner",
    "poteto-mode/worker.md, code owner",
    "  names the 24 principle leaves",
    "  by paths relative to its folder",
    "",
    "unslop/SKILL.md: contributors run",
    "  it on their prose",
], TEAL, icon="folder-tree")
c.card(1330, 150, 210, 110, "CI", [
    "on every PR: sync --check,",
    "leaf path check",
    "hook tests",
], TEAL, icon="shield-check", chip="CODE OWNER")
c.card(1330, 280, 210, 110, "Weekly sync", [
    "upstream moved:",
    "rerun sync, open the",
    "pin PR, dispatch CI",
], TEAL, icon="calendar-clock")

c.arrow([(360, 175), (380, 175), (380, 132), (840, 132), (840, 150)], TEAL,
        label="fetch at the pin", at=(610, 132))
c.arrow([(660, 205), (700, 205)], TEAL)
c.arrow([(980, 225), (1020, 225)], TEAL, label="writes", at=(1000, 210))
c.arrow([(1330, 205), (1290, 205)], TEAL)
c.arrow([(1435, 390), (1435, 410), (840, 410), (840, 300)], TEAL, dashed=True,
        label="runs it with the new pin", at=(1150, 410))

# Band 2: run time
c.zone(40, 460, 1520, 380, "2. Run time: the plugin inside the Paseo daemon", VIOLET, logo="paseo")
c.card(60, 520, 300, 140, "Install from git", [
    "paseo plugin add",
    "  git:<owner>/paseo-pstack",
    "private repository: the daemon",
    "  needs git access to it",
], SLATE, icon="terminal", mono_body=False)
c.card(60, 680, 300, 130, "Code owner paths", [
    "rules file, sync tool and tests,",
    ".github/, CODEOWNERS, and",
    "poteto-mode/SKILL.md, worker.md",
    "need the code owner's review",
], CRIMSON, icon="user-round")

c.zone(390, 500, 660, 320, "paseo-pstack plugin", VIOLET, icon="webhook")
c.card(410, 545, 290, 160, "Settings document", [
    "principles: off or on; default off",
    "excludeLabels: label keys; default []",
    "panelLabels, roleModels: P3",
    "",
    "file: <paseo home>/plugin-settings/",
    "  paseo-pstack/<settings id>.json",
], VIOLET, icon="sliders-horizontal")
c.card(740, 545, 290, 180, "agent.open.before hook", [
    "runs at each open, plugin-ID order",
    "principles off: no line",
    "an excluded label: no line",
    "no paseo.parent-agent-id label:",
    "  the coordinator line",
    "with that label: the worker line",
    "returns appendSystemPrompt",
], VIOLET, icon="webhook")
c.card(410, 725, 290, 80, "Another plugin or a user", [
    "lists its label in excludeLabels",
    "and adds its own line",
], SLATE, icon="users")

c.card(1080, 520, 220, 110, "Coordinator", [
    "top-level agent",
    "reads poteto-mode/",
    "SKILL.md",
], VIOLET, icon="bot")
c.card(1080, 660, 220, 110, "Worker", [
    "child agent with the",
    "paseo.parent-agent-id",
    "label; reads worker.md",
], VIOLET, icon="bot")
c.card(1330, 520, 210, 260, "Providers", [
    "",
    "",
    "",
    "",
    "",
    "Antigravity runs over ACP:",
    "Paseo's ACP adapter does",
    "not send system",
    "instructions. To be",
    "proven in P1.",
], SLATE)
c.logo_line(1344, 572, [("claude", "Claude Code")])
c.logo_line(1344, 594, [("codex", "Codex")])
c.logo_line(1344, 616, [("antigravity", "Antigravity")])

c.arrow([(360, 580), (390, 580)], SLATE, label="installs", at=(375, 565))
c.arrow([(700, 610), (740, 610)], VIOLET, label="read", at=(720, 595))
c.arrow([(1030, 575), (1080, 575)], VIOLET)
c.arrow([(1030, 700), (1055, 700), (1055, 715), (1080, 715)], VIOLET)
c.arrow([(1300, 575), (1330, 575)], SLATE)
c.arrow([(1300, 715), (1330, 715)], SLATE)
c.arrow([(555, 725), (555, 705)], SLATE, dashed=True)

# Band 3: later steps
c.zone(40, 870, 1520, 300, "3. Later steps, planned", AMBER, icon="list")
c.card(60, 920, 300, 120, "Skill index", [
    "appendSystemPrompt lists each",
    "skill and its one-line summary",
    "and the folder it lives in",
], AMBER, icon="list", chip="P2", planned=True)
c.card(60, 1060, 300, 90, "/pstack <skill>", [
    "a slash command in the Paseo apps;",
    "tells the agent to read that skill",
], AMBER, icon="terminal", chip="P2", planned=True)
c.card(400, 920, 300, 130, "Panel tools", [
    "arena, interrogate, swarm as agent",
    "tools on top-level agents that match",
    "panelLabels; child agents never",
    "get them, so a seat opens no seat",
], AMBER, icon="users", chip="P3", planned=True)
c.card(400, 1070, 300, 80, "roleModels setting", [
    "each pstack role: provider, model",
], AMBER, icon="sliders-horizontal", chip="P3", planned=True)
c.card(740, 920, 300, 130, "Seat picker", [
    "one model family per seat",
    "families with quota left first;",
    "quota from Paseo usage reports",
    "role defaults from roleModels",
], AMBER, icon="refresh-cw", chip="P3", planned=True)
c.card(1080, 920, 460, 130, "Seats: child Paseo agents", [
    "opened by the plugin as children of the caller, so each",
    "carries paseo.parent-agent-id and gets the worker line",
    "results come back to the caller as one report",
], AMBER, icon="bot", chip="P3", planned=True)
c.text(1080, 1090, "Not planned: an MCP skills server, until the Claude Agent SDK,", 11, MUTED)
c.text(1080, 1108, "Codex or Antigravity reads skills over MCP.", 11, MUTED)

c.arrow([(700, 985), (740, 985)], AMBER, dashed=True, label="asks", at=(720, 970))
c.arrow([(700, 1110), (890, 1110), (890, 1050)], AMBER, dashed=True)
c.arrow([(1040, 985), (1080, 985)], AMBER, dashed=True, label="opens", at=(1060, 970))

c.legend(40, 1192, [("arrow", TEAL, "port and CI"), ("arrow", VIOLET, "hook and settings"),
                    ("arrow", SLATE, "install and providers"), ("planned", AMBER, "planned step"),
                    ("dashed", AMBER, "planned flow")])

c.write("detailed", "gen_detailed.py")
