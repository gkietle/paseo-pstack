"""Detailed diagram: the port, the plugin at run time, and what P2 and P3 add.

Writes detailed.html beside this file. Run: python3 docs/assets/gen_detailed.py
"""

from diagram_style import AMBER, CRIMSON, MUTED, SLATE, TEAL, VIOLET, Canvas

c = Canvas(1600, 1400, "paseo-pstack in detail",
           "Band 1 is the repository, built in P1. Band 2 is the plugin on your machine, "
           "built in P1. Band 3 holds what P2 and P3 built.")

# Band 1: the port
c.zone(40, 100, 1520, 420, "1. Port: upstream to the port folder", TEAL, logo="github")
c.card(60, 150, 300, 230, "cursor/plugins, pstack/", [
    "commit aa9d1df, pstack 0.15.51",
    "",
    "skills/: 60 skill folders,",
    "  24 of them principle-* leaves",
    "docs/guide/, docs/harness/",
    "  claude-code.md, an adapter",
    "README.md, agents/, automations/",
    ".cursor-plugin/, plugin.json",
    "LICENSE: MIT, Lauren Tan",
], SLATE, logo="github")
c.card(400, 150, 260, 100, "Rules file", [
    "a few substitutions: a line",
    "that points a ported file to the",
    "adapter, and the principle",
    "index in worker.md",
], TEAL, icon="file-text", chip="CODE OWNER")
c.card(400, 265, 260, 100, "Paseo adapter", [
    "pstack/docs/harness/paseo.md,",
    "written by hand; maps Task,",
    "generalPurpose, .cursor/rules and",
    "/pstack:<skill> to Paseo",
], TEAL, icon="file-text", chip="CODE OWNER")
c.card(700, 150, 280, 150, "Sync tool", [
    "input: upstream at the pin in",
    "  the pin file, and the rules",
    "output: the pstack/ folder",
    "check: rebuild in a temporary",
    "  folder, compare byte for byte",
], TEAL, icon="refresh-cw", chip="CODE OWNER")
c.card(1020, 150, 270, 260, "Port folder pstack/", [
    "mirrors upstream, so its",
    "relative links resolve unchanged",
    "",
    "skills/<name>/SKILL.md",
    "docs/guide/, docs/harness/",
    "skill-index.md, by the sync tool",
    "",
    "code owner paths inside it:",
    "  skills/poteto-mode/SKILL.md",
    "  skills/poteto-mode/worker.md,",
    "  which names the 24 leaves",
    "  docs/harness/paseo.md",
], TEAL, icon="folder-tree")
c.card(1330, 150, 210, 110, "CI", [
    "on every PR: pin on upstream",
    "main, sync check, port",
    "lint, hook tests",
], TEAL, icon="shield-check", chip="CODE OWNER")
c.card(1330, 280, 210, 130, "Weekly sync", [
    "writes the new pin,",
    "reruns the sync tool,",
    "opens the sync PR and",
    "dispatches CI",
], TEAL, icon="calendar-clock", chip="CODE OWNER")
c.card(60, 395, 600, 90, "Code owner paths", [
    "every path except the ported files under pstack/ and the pin file;",
    "inside pstack/, poteto-mode's SKILL.md and worker.md and the adapter",
    "stay code owner paths. A pin PR outside them gets one agent review.",
], CRIMSON, icon="user-round")

c.arrow([(360, 175), (380, 175), (380, 132), (840, 132), (840, 150)], TEAL,
        label="fetch at the pin", at=(610, 132))
c.arrow([(660, 205), (700, 205)], TEAL)
c.arrow([(660, 315), (680, 315), (680, 270), (700, 270)], TEAL)
c.arrow([(980, 225), (1020, 225)], TEAL, label="writes", at=(1000, 210))
c.arrow([(1330, 205), (1290, 205)], TEAL)
c.arrow([(1435, 410), (1435, 460), (840, 460), (840, 300)], TEAL, dashed=True,
        label="runs it with the new pin", at=(1150, 460))

# Band 2: run time
c.zone(40, 550, 1520, 400, "2. Run time, built in P1: the plugin in the Paseo daemon", VIOLET,
       logo="paseo")
c.card(60, 610, 300, 140, "Install from git", [
    "paseo plugin add",
    "  git:<owner>/paseo-pstack",
    "public repository, installed",
    "  with no registry listing",
], SLATE, icon="terminal")

c.zone(390, 590, 660, 340, "paseo-pstack plugin", VIOLET, icon="webhook")
c.card(410, 635, 290, 200, "Settings", [
    "principles: off or on; default off",
    "excludeLabels: label keys; default []",
    "coordinatorLabels: k=v; default []",
    "roleModels: role models; default {}",
    "",
    "screen: index.client.tsx, under",
    "  Settings, Plugins in the app",
    "file, for a host without the app:",
    "  <paseo home>/plugin-settings/",
    "  paseo-pstack/<settings id>.json",
], VIOLET, icon="sliders-horizontal")
c.card(740, 635, 290, 200, "agent.open.before hook", [
    "runs at each open, plugin-ID order",
    "principles off: no line",
    "an excluded label: no line",
    "a coordinator label, or no",
    "  paseo.parent-agent-id label:",
    "  writes the role models file,",
    "  adds the coordinator line",
    "else: the worker line",
], VIOLET, icon="webhook")
c.card(410, 850, 290, 70, "Another plugin or a user", [
    "lists a label in excludeLabels",
], SLATE, icon="users")

c.card(1080, 610, 220, 130, "Coordinator", [
    "top-level, or a listed",
    "label; reads SKILL.md and",
    "the role models file; opens",
    "children with create_agent",
], VIOLET, icon="bot")
c.card(1080, 750, 220, 110, "Worker", [
    "any other child agent",
    "(paseo.parent-agent-id);",
    "reads worker.md",
], VIOLET, icon="bot")
c.card(1330, 610, 210, 300, "Providers", [
    "",
    "",
    "",
    "",
    "",
    "The ACP adapter sends no",
    "system instructions. A",
    "plugin provider applies the",
    "prompt itself; Antigravity's",
    "does when agy reports it",
    "can. In P1 the line reached",
    "all three providers.",
], SLATE)
c.logo_line(1344, 662, [("claude", "Claude Code")])
c.logo_line(1344, 684, [("codex", "Codex")])
c.logo_line(1344, 706, [("antigravity", "Antigravity")])

c.arrow([(360, 680), (390, 680)], SLATE, label="installs", at=(375, 665))
c.arrow([(700, 700), (740, 700)], VIOLET, label="read", at=(720, 685))
c.arrow([(1030, 665), (1080, 665)], VIOLET)
c.arrow([(1030, 790), (1055, 790), (1055, 805), (1080, 805)], VIOLET)
c.arrow([(1300, 665), (1330, 665)], SLATE)
c.arrow([(1300, 805), (1330, 805)], SLATE)
c.arrow([(555, 850), (555, 835)], SLATE, dashed=True)

# Band 3: later steps
c.zone(40, 980, 1520, 360, "3. Built in P2 and P3", AMBER, icon="list")
c.card(60, 1030, 300, 120, "Skill index", [
    "pstack/skill-index.md, written by",
    "the sync tool: each skill, its",
    "summary and its path; the principle",
    "line names the file",
], VIOLET, icon="list", chip="P2")
c.card(60, 1170, 300, 105, "/paseo-pstack <skill>", [
    "a slash command in the Paseo apps;",
    "the plugin's server tells the agent",
    "to read and follow that skill",
], VIOLET, icon="terminal", chip="P2")
c.card(400, 1030, 340, 245, "roleModels and its file", [
    "each pstack role: one entry, or a",
    "panel's list from two model families;",
    "an entry is provider/model thinking",
    "or inherit-parent",
    "a save refuses a bad role; a load skips it",
    "an unknown model ID gets a warning",
    "",
    "the hook writes the file, defaults",
    "filled in, for each coordinator:",
    "  <paseo home>/plugin-data/",
    "  paseo-pstack/role-models.md",
], VIOLET, icon="sliders-horizontal", chip="P3")
c.text(1080, 1200, "An MCP skills server is not planned. Claude Code's docs list the", 11, MUTED)
c.text(1080, 1218, "Agent SDK as unsupported. The MCP skills implementations list", 11, MUTED)
c.text(1080, 1236, "marks Codex planned and does not list Antigravity.", 11, MUTED)

c.legend(40, 1375, [("arrow", TEAL, "port and CI"), ("dashed", TEAL, "weekly rerun"),
                    ("arrow", VIOLET, "hook and settings"),
                    ("arrow", SLATE, "install and providers"),
                    ("dashed", SLATE, "a user's setting")])

c.write("detailed", "gen_detailed.py")
