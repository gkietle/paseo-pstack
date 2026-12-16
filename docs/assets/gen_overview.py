"""Overview diagram: upstream pstack, this repository, and the plugin in Paseo.

Writes overview.html beside this file. Run: python3 docs/assets/gen_overview.py
"""

from diagram_style import MUTED, SLATE, TEAL, VIOLET, Canvas

c = Canvas(1440, 650, "paseo-pstack: overview",
           "Lauren Tan's pstack skills, ported and installed by a Paseo plugin into ~/.agents/skills. "
           "Status: V2 is built; its run on a real daemon is still to be proven.")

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
    "opens the sync PR and",
    "dispatches CI",
], TEAL, icon="calendar-clock")
c.card(570, 150, 200, 100, "Sync tool", [
    "builds pstack/ from",
    "upstream at the pin",
    "and the rules file",
], TEAL, icon="refresh-cw")
c.card(350, 290, 200, 100, "Adapter and rules", [
    "the adapter maps",
    "Cursor names;",
    "a few substitutions",
], TEAL, icon="file-text")
c.card(570, 290, 200, 100, "Port folder", [
    "pstack/skills/: one",
    "folder per skill, plus",
    "the support skill pstack",
], TEAL, icon="folder-tree")
c.card(350, 430, 420, 100, "CI", [
    "on every PR: check that the pin is on upstream main,",
    "rebuild pstack/ and compare byte for byte, check every",
    "link and principle path, find leftover Cursor names,",
    "run the plugin tests",
], TEAL, icon="shield-check")

# Paseo
c.zone(860, 100, 540, 450, "Paseo daemon on your machine", VIOLET, logo="paseo")
c.card(880, 135, 240, 115, "Settings page", [
    "Install and Update",
    "roleModels, childMode",
    "Written by this page",
], VIOLET, icon="sliders-horizontal")
c.card(1140, 135, 240, 115, "Installer", [
    "fetches cursor/plugins,",
    "builds it with the sync",
    "tool, backs up, installs",
], VIOLET, icon="refresh-cw")
c.card(880, 300, 240, 100, "Profiles, role models", [
    "poteto-agent and",
    "comment-sicko profiles;",
    "role-models.md",
], VIOLET, icon="user-round")
c.card(1140, 300, 240, 100, "~/.agents/skills", [
    "one folder per skill;",
    "Skillsly links them",
    "into the providers",
], VIOLET, icon="folder-tree")
c.card(880, 440, 240, 90, "Codex grant hook", [
    "agent.create.before:",
    "approves Paseo's tools",
], VIOLET, icon="webhook")
c.card(1140, 440, 240, 90, "Agents", [
    "run skills by name or",
    "with /paseo-pstack",
], VIOLET, icon="bot")

c.text(860, 578, "Providers that read the skills:", 11, MUTED, 600)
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
c.arrow([(1120, 190), (1140, 190)], VIOLET)
c.arrow([(1260, 250), (1260, 300)], VIOLET, label="writes", at=(1260, 275))
c.arrow([(1000, 250), (1000, 300)], VIOLET, label="apply-settings", at=(1000, 275))
c.arrow([(1260, 400), (1260, 440)], VIOLET, label="reads", at=(1260, 420))
c.arrow([(1120, 485), (1140, 485)], VIOLET)

c.legend(40, 620, [("arrow", TEAL, "P1: port and CI"), ("arrow", SLATE, "P1: install from git"),
                   ("arrow", VIOLET, "V2: settings page, skills, profiles")])

c.write("overview", "gen_overview.py")
