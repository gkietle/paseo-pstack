"""Detailed diagram: the port, the plugin at run time, and what P2 and P3 added.

Writes detailed.html beside this file. Run: python3 docs/assets/gen_detailed.py
"""

from diagram_style import AMBER, CRIMSON, MUTED, SLATE, TEAL, VIOLET, Canvas

c = Canvas(1600, 1400, "paseo-pstack in detail",
           "Band 1 is the repository. Band 2 is the plugin on your machine, as V2 changed it. "
           "Band 3 holds what P2 and P3 built.")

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
    "skills/pstack/docs/harness/paseo.md,",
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
c.card(1020, 150, 270, 260, "Port folder pstack/skills/", [
    "the layout of ~/.agents/skills;",
    "links moved, automations/ out",
    "",
    "<name>/SKILL.md, one per skill",
    "pstack/: the support skill, with",
    "  docs/, agents/, skill-index.md",
    "",
    "code owner paths inside it:",
    "  poteto-mode/SKILL.md",
    "  poteto-mode/worker.md,",
    "  which names the 24 leaves",
    "  pstack/docs/harness/paseo.md",
], TEAL, icon="folder-tree")
c.card(1330, 150, 210, 110, "CI", [
    "on every PR: pin on upstream",
    "main, sync check, port",
    "lint, plugin tests",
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
c.zone(40, 550, 1520, 400, "2. Run time: the plugin in the Paseo daemon", VIOLET,
       logo="paseo")
c.card(60, 610, 300, 140, "Install from git", [
    "paseo plugin add",
    "  git:<owner>/paseo-pstack",
    "public repository, installed",
    "  with no registry listing",
], SLATE, icon="terminal")

c.zone(390, 590, 660, 340, "paseo-pstack plugin", VIOLET, icon="webhook")
c.card(410, 635, 290, 200, "Settings page", [
    "pstack skills: Install, Update",
    "Role models: roleModels",
    "Child agents: childMode",
    "Written by this page",
    "",
    "screen: index.client.tsx, under",
    "  Settings, Plugins in the app",
    "file, for a host without the app:",
    "  <paseo home>/plugin-settings/",
    "  paseo-pstack/settings.json",
], VIOLET, icon="sliders-horizontal")
c.card(740, 635, 290, 200, "Server calls and hook", [
    "install-skills: build upstream at",
    "  a commit, back up, install",
    "apply-settings, after each save,",
    "  reset and install: the two",
    "  Agent profiles, then the",
    "  role models file",
    "agent.create.before: grants",
    "  Paseo's tools to Codex agents",
], VIOLET, icon="webhook")
c.card(410, 850, 620, 70, "~/.agents/skills", [
    "one folder per skill, each with the plugin's marker; Skillsly links each",
    "into the providers; the lock and state sit in ~/.local/state/paseo-pstack/",
], VIOLET, icon="folder-tree")

c.card(1080, 610, 220, 130, "Coordinator", [
    "a lead in poteto-mode;",
    "reads the skills and the",
    "role models file; opens",
    "children with create_agent",
], VIOLET, icon="bot")
c.card(1080, 750, 220, 110, "Worker", [
    "a child whose brief",
    "names worker.md, or a",
    "poteto-agent profile",
], VIOLET, icon="bot")
c.card(1330, 610, 210, 300, "Providers", [
    "",
    "",
    "",
    "",
    "",
    "Codex reads",
    "~/.agents/skills itself.",
    "Claude Code sees a skill",
    "once Skillsly links it.",
    "Each Codex agent gets",
    "grants for Paseo's tools.",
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
c.arrow([(885, 835), (885, 850)], VIOLET, label="installs", at=(930, 842))

# Band 3: later steps
c.zone(40, 980, 1520, 360, "3. Built in P2 and P3", AMBER, icon="list")
c.card(60, 1030, 300, 120, "Skill index", [
    "pstack/skills/pstack/skill-index.md,",
    "written by the sync tool: each",
    "skill, its summary and its path",
], VIOLET, icon="list", chip="P2")
c.card(60, 1170, 300, 105, "/paseo-pstack <skill>", [
    "a slash command in the Paseo apps;",
    "the plugin's server tells the agent",
    "to read and follow that skill, if",
    "the plugin installed it",
], VIOLET, icon="terminal", chip="P2")
c.card(400, 1030, 340, 245, "roleModels and its file", [
    "each pstack role: one entry, or a",
    "panel's list from two model families;",
    "an entry is provider/model thinking",
    "or inherit-parent",
    "a save refuses a bad role; a load skips it",
    "an unknown model ID gets a warning",
    "",
    "apply-settings writes the file,",
    "defaults filled in, after each save:",
    "  <paseo home>/plugin-data/",
    "  paseo-pstack/role-models.md",
], VIOLET, icon="sliders-horizontal", chip="P3")
c.text(1080, 1200, "An MCP skills server is not planned. Claude Code's docs list the", 11, MUTED)
c.text(1080, 1218, "Agent SDK as unsupported. The MCP skills implementations list", 11, MUTED)
c.text(1080, 1236, "marks Codex planned and does not list Antigravity.", 11, MUTED)

c.legend(40, 1375, [("arrow", TEAL, "port and CI"), ("dashed", TEAL, "weekly rerun"),
                    ("arrow", VIOLET, "settings page and installer"),
                    ("arrow", SLATE, "install and providers")])

c.write("detailed", "gen_detailed.py")
