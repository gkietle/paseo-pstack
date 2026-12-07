"""Overview diagram: upstream pstack, this repository, and the plugin in Paseo.

Writes overview.html beside this file. Run: python3 docs/assets/gen_overview.py
"""

from diagram_style import AMBER, MUTED, SLATE, TEAL, VIOLET, Canvas

c = Canvas(1320, 650, "paseo-pstack: overview",
           "Lauren Tan's pstack skills, ported into a Paseo plugin. "
           "Status: design. Nothing is built yet.")

# Upstream
c.zone(40, 100, 260, 450, "Upstream", SLATE, logo="github")
c.card(60, 150, 220, 130, "cursor/plugins", [
    "folder pstack/",
    "Lauren Tan, MIT license",
    "pinned commit aa9d1df",
    "pstack 0.15.51",
    "60 skills, 24 principles",
], SLATE, logo="github")

# This repository
c.zone(330, 100, 460, 450, "paseo-pstack repository", TEAL, logo="github")
c.card(350, 150, 200, 100, "Weekly sync", [
    "writes the new pin,",
    "opens the pin PR and",
    "dispatches CI",
], TEAL, icon="calendar-clock")
c.card(570, 150, 200, 100, "Sync tool", [
    "builds pstack/ from",
    "upstream at the pin",
    "and the rules file",
], TEAL, icon="refresh-cw")
c.card(350, 290, 200, 100, "Adapter and rules", [
    "docs/harness/paseo.md",
    "maps Cursor names;",
    "a few substitutions",
], TEAL, icon="file-text")
c.card(570, 290, 200, 100, "Port folder", [
    "pstack/ mirrors",
    "upstream skills/ and",
    "docs/, plus the adapter",
], TEAL, icon="folder-tree")
c.card(350, 430, 420, 100, "CI", [
    "on every PR: rebuild pstack/ and compare byte for byte,",
    "check every relative link and principle path,",
    "run the hook tests",
], TEAL, icon="shield-check")

# Paseo
c.zone(860, 100, 420, 450, "Paseo daemon on your machine", VIOLET, logo="paseo")
c.card(880, 150, 180, 100, "Principle hook", [
    "agent.open.before",
    "adds one line when",
    "principles is on",
], VIOLET, icon="webhook")
c.card(1080, 150, 180, 100, "Settings", [
    "principles: off",
    "excludeLabels: []",
    "screen or file",
], VIOLET, icon="sliders-horizontal")
c.card(880, 300, 180, 100, "Coordinator", [
    "a top-level agent",
    "reads poteto-mode/",
    "SKILL.md",
], VIOLET, icon="bot")
c.card(1080, 300, 180, 100, "Worker", [
    "a child agent",
    "reads poteto-mode/",
    "worker.md",
], VIOLET, icon="bot")
c.card(880, 440, 180, 90, "Skill index", [
    "and /pstack, which",
    "runs one skill",
], AMBER, icon="list", chip="P2", planned=True)
c.card(1080, 440, 180, 90, "Panel tools", [
    "arena, interrogate,",
    "and the swarm tool",
], AMBER, icon="users", chip="P3", planned=True)

c.text(860, 578, "Providers the hook must reach:", 11, MUTED, 600)
c.logo_line(1050, 578, [("claude", "Claude Code"), ("codex", "Codex"),
                        ("antigravity", "Antigravity")])

# Arrows
c.arrow([(280, 215), (315, 215), (315, 138), (670, 138), (670, 150)], TEAL,
        label="fetch at the pin", at=(490, 138))
c.arrow([(550, 200), (570, 200)], TEAL, label="runs", at=(560, 185))
c.arrow([(450, 290), (450, 270), (630, 270), (630, 250)], TEAL)
c.arrow([(710, 250), (710, 290)], TEAL, label="writes", at=(710, 270))
c.arrow([(670, 430), (670, 390)], TEAL, label="checks", at=(670, 410))
c.arrow([(790, 330), (860, 330)], SLATE, label="installs", at=(825, 330))
c.arrow([(1080, 200), (1060, 200)], VIOLET)
c.arrow([(970, 250), (970, 300)], VIOLET, label="coordinator line", at=(970, 275))
c.arrow([(1040, 250), (1040, 270), (1170, 270), (1170, 300)], VIOLET,
        label="worker line", at=(1170, 270))
c.arrow([(940, 440), (940, 400)], AMBER, dashed=True, label="lists skills", at=(940, 420))
c.arrow([(1000, 400), (1000, 420), (1130, 420), (1130, 440)], AMBER, dashed=True,
        label="calls", at=(1065, 420))
c.arrow([(1210, 440), (1210, 400)], AMBER, dashed=True, label="opens seats", at=(1210, 420))

c.legend(40, 620, [("arrow", TEAL, "P1: port and CI"), ("arrow", SLATE, "P1: install from git"),
                   ("arrow", VIOLET, "P1: hook and settings"),
                   ("planned", AMBER, "planned step"), ("dashed", AMBER, "planned flow")])

c.write("overview", "gen_overview.py")
