"""Overview diagram: upstream pstack, this repository, and the plugin in Paseo.

Writes overview.html beside this file. Run: python3 docs/assets/gen_overview.py
"""

from diagram_style import AMBER, MUTED, SLATE, TEAL, VIOLET, Canvas

c = Canvas(1280, 650, "paseo-pstack: overview",
           "Lauren Tan's pstack skills, ported into a Paseo plugin. "
           "Status: design. Nothing is built yet.")

# Upstream
c.zone(40, 100, 290, 450, "Upstream", SLATE, logo="github")
c.card(60, 150, 250, 130, "cursor/plugins, pstack/", [
    "Lauren Tan's pstack skills",
    "MIT license",
    "pinned commit aa9d1df",
    "pstack 0.15.51",
    "60 skills, 24 of them principles",
], SLATE, logo="github")

# This repository
c.zone(370, 100, 390, 450, "paseo-pstack repository", TEAL, logo="github")
c.card(390, 150, 165, 100, "Rules file", [
    "substitution rules;",
    "a rule that stops",
    "matching fails the run",
], TEAL, icon="file-text")
c.card(575, 150, 165, 100, "Sync tool", [
    "upstream at the pin",
    "plus the rules gives",
    "the ported tree",
], TEAL, icon="refresh-cw")
c.card(390, 290, 350, 90, "Ported skills tree", [
    "skills/<name>/SKILL.md, one folder per skill",
    "poteto-mode/worker.md names every principle",
], TEAL, icon="folder-tree")
c.card(390, 420, 165, 110, "CI", [
    "on every PR:",
    "rebuild the tree and",
    "compare byte for byte",
], TEAL, icon="shield-check")
c.card(575, 420, 165, 110, "Weekly sync", [
    "upstream moved:",
    "open the pin PR,",
    "then dispatch CI",
], TEAL, icon="calendar-clock")

# Paseo
c.zone(800, 100, 440, 450, "Paseo daemon on your machine", VIOLET, logo="paseo")
c.card(820, 150, 190, 100, "Principle hook", [
    "agent.open.before",
    "adds one line when",
    "principles is on",
], VIOLET, icon="webhook")
c.card(1030, 150, 190, 100, "Settings", [
    "principles: off",
    "excludeLabels: []",
    "both are defaults",
], VIOLET, icon="sliders-horizontal")
c.card(820, 300, 190, 100, "Coordinator", [
    "a top-level agent",
    "reads poteto-mode/",
    "SKILL.md",
], VIOLET, icon="bot")
c.card(1030, 300, 190, 100, "Worker", [
    "a child agent",
    "reads poteto-mode/",
    "worker.md",
], VIOLET, icon="bot")
c.card(820, 440, 190, 90, "Skill index", [
    "and /pstack, which",
    "runs one skill",
], AMBER, icon="list", chip="P2", planned=True)
c.card(1030, 440, 190, 90, "Panel tools", [
    "arena, interrogate,",
    "swarm",
], AMBER, icon="users", chip="P3", planned=True)

c.text(800, 578, "Providers the hook must reach:", 11, MUTED, 600)
c.logo_line(990, 578, [("claude", "Claude Code"), ("codex", "Codex"),
                       ("antigravity", "Antigravity")])

# Arrows
c.arrow([(310, 210), (350, 210), (350, 138), (657, 138), (657, 150)], TEAL,
        label="fetch at the pin", at=(500, 138))
c.arrow([(555, 200), (575, 200)], TEAL)
c.arrow([(657, 250), (657, 290)], TEAL, label="writes", at=(657, 270))
c.arrow([(472, 420), (472, 380)], TEAL, label="checks", at=(472, 400))
c.arrow([(740, 335), (780, 335), (780, 200), (820, 200)], SLATE,
        label="install from git", at=(780, 270))
c.arrow([(1030, 200), (1010, 200)], VIOLET)
c.arrow([(915, 250), (915, 300)], VIOLET, label="SKILL.md line", at=(915, 275))
c.arrow([(985, 250), (985, 270), (1125, 270), (1125, 300)], VIOLET,
        label="worker.md line", at=(1125, 270))
c.arrow([(915, 440), (915, 400)], AMBER, dashed=True, label="lists skills", at=(915, 420))
c.arrow([(1125, 440), (1125, 400)], AMBER, dashed=True, label="opens seats", at=(1125, 420))

c.legend(40, 620, [("arrow", TEAL, "P1: port and CI"), ("arrow", VIOLET, "P1: hook and settings"),
                   ("planned", AMBER, "planned step"), ("dashed", AMBER, "planned flow")])

c.write("overview", "gen_overview.py")
