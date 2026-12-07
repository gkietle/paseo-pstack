"""Hook flow diagram: which principle line the plugin adds when an agent opens.

Writes hook-flow.html beside this file. Run: python3 docs/assets/gen_hook_flow.py
"""

from diagram_style import MUTED, SLATE, TEAL, VIOLET, Canvas

c = Canvas(1500, 760, "Principle hook flow",
           "What the agent.open.before hook adds for each setting value. "
           "<abs> is the absolute path of the installed plugin.")

c.zone(40, 100, 1420, 340, "Every time an agent opens", VIOLET, logo="paseo")

c.outcome(60, 230, 170, 64, ["An agent opens", "create, resume,", "refresh or import"], VIOLET)
c.card(260, 220, 210, 84, "agent.open.before", [
    "Paseo calls each plugin",
    "in plugin-ID order",
], VIOLET, icon="webhook")
c.decision(570, 262, 66, 44, ["principles", "is on?"])
c.outcome(510, 360, 120, 44, ["No line"], SLATE)
c.decision(760, 262, 84, 48, ["a label in", "excludeLabels?"])
c.outcome(700, 360, 120, 44, ["No line"], SLATE)
c.decision(960, 262, 88, 50, ["label paseo.", "parent-agent-id?"])

c.quote(1080, 110, 360, 150, "No: the coordinator line", [
    "Read <abs>/pstack/skills/poteto-mode/",
    "SKILL.md before anything else and",
    "follow its principles and reply rules.",
    "The pstack skills are listed in",
    "<abs>/pstack/skill-index.md.",
], VIOLET)
c.quote(1080, 280, 360, 134, "Yes: the worker line", [
    "Read <abs>/pstack/skills/poteto-mode/",
    "worker.md before anything else.",
    "The pstack skills are listed in",
    "<abs>/pstack/skill-index.md.",
], VIOLET)

c.arrow([(230, 262), (260, 262)], VIOLET)
c.arrow([(470, 262), (504, 262)], VIOLET)
c.arrow([(570, 306), (570, 360)], SLATE, label="no", at=(570, 333))
c.arrow([(636, 262), (676, 262)], VIOLET, label="yes", at=(656, 262))
c.arrow([(760, 310), (760, 360)], SLATE, label="yes", at=(760, 335))
c.arrow([(844, 262), (872, 262)], VIOLET, label="no", at=(858, 246))
c.arrow([(960, 212), (960, 186), (1080, 186)], VIOLET, label="no", at=(1010, 186))
c.arrow([(960, 312), (960, 348), (1080, 348)], VIOLET, label="yes", at=(1010, 348))

c.text(60, 408, "The line goes into appendSystemPrompt, after the daemon's own instructions.",
       10.5, MUTED)
c.text(60, 426, "A detached child has no paseo.parent-agent-id label, so it gets the coordinator "
       "line at its next open.", 10.5, MUTED)

c.card(40, 470, 440, 220, "Settings", [
    'principles = "off"      default; no line',
    'principles = "on"       coordinator or',
    '                        worker line',
    'excludeLabels = []      default',
    'excludeLabels = ["x"]   an agent with',
    '                        label x: no line',
    "",
    "set on the settings screen, or in",
    "the settings file without the app",
    "panelLabels, roleModels: P3",
], VIOLET, icon="sliders-horizontal", mono_body=True, body_size=10.5)
c.card(510, 470, 450, 220, "Another plugin that adds its own line", [
    "The supported way is for the user to put that",
    "plugin's label in excludeLabels. Agents with",
    "the label then get only the other plugin's line.",
    "",
    "With no excludeLabels entry, both lines",
    "appear, in plugin-ID order. Paseo documents",
    "that order in hooks.md as the fallback.",
], SLATE, icon="users")
c.card(990, 470, 470, 220, "Checked in P1", [
    "Paseo's ACP adapter does not send system",
    "instructions. A plugin provider must apply the",
    "prompt itself, and the Antigravity provider does",
    "so when agy reports that it can.",
    "",
    "On 2026-12-07 the line reached Claude Code,",
    "Codex and Antigravity agents. Two Codex checks",
    "wait for a rerun after a usage limit.",
], TEAL, icon="shield-check", chip="P1")
c.logo_line(1004, 670, [("claude", "Claude Code"), ("codex", "Codex"),
                        ("antigravity", "Antigravity")], size=10)

c.legend(40, 735, [("arrow", VIOLET, "the hook's path"), ("arrow", SLATE, "no line added")])

c.write("hook-flow", "gen_hook_flow.py")
