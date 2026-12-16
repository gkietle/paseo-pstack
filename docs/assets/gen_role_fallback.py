"""Role fallback diagram: how a role's entries, the default list and the host's marks reach a child.

Writes role-fallback.html beside this file. Run: python3 docs/assets/gen_role_fallback.py
"""

from diagram_style import CRIMSON, GREEN, MUTED, TEAL, VIOLET, Canvas

c = Canvas(1800, 1260, "Role models: ordered fallback lists",
           "Each seat tries its own entries, then the default list, until one opens. "
           "The plugin marks what it can see. The coordinator does the falling back.")

# Settings and the settings screen.
c.zone(40, 100, 500, 1090, "Settings", VIOLET, icon="sliders-horizontal")
c.quote(60, 140, 460, 302, "roleModels in the settings file", [
    '{"default": [',
    '   {"provider": "claude",',
    '    "model": "claude-opus-5-5",',
    '    "thinking": "xhigh"},',
    '   {"provider": "codex",',
    '    "model": "gpt-6.2-sol", "thinking": "high"},',
    '   "inherit-parent"],',
    ' "swarm workers": [{"profile": "fast-worker"}, entry],',
    ' "arena cross-judge pool": [entry, entry],',
    ' "interrogate reviewers": [',
    '   [entry, entry],   seat 1, a list',
    '   entry]}           seat 2, a bare entry',
], VIOLET)
c.card(60, 462, 460, 190, "Which list a role uses", [
    "Each seat tries its own entries, then the default list.",
    "A single-seat role with no list of its own uses the",
    "default list, or pstack's default when there is none.",
    "Judge pool: its list or pstack's, then the default list,",
    "without inherit-parent in the default part (W3).",
    "Panels: each seat's own entries, or pstack's seats, then",
    "the default list without entries of unknown family (W2).",
    "W1: an entry that repeats an earlier one in its seat is",
    "left out.",
], VIOLET, icon="list")
c.card(60, 672, 460, 200, "Settings screen", [
    "A default list card on top, then one card per role.",
    "A row shows Paseo's provider label or profile name,",
    "the model's label and the thinking level. Rows have",
    "up, down and remove buttons, not drag.",
    "A role's tail shows in grey. A struck row says why:",
    "already in this list, unknown family, or never judges.",
    "Marks show as warnings and never refuse a save.",
    "Add opens a picker: Profiles, providers, then models.",
], VIOLET, icon="sliders-horizontal")
c.card(60, 892, 460, 130, "Names", [
    "The screen shows labels and profile names, as Paseo's",
    "picker does. The file and the warnings the plugin builds",
    "carry IDs. A report line carries model IDs. A provider",
    "ID with an account name is in the file once you pick",
    "it. Picking through a profile with a neutral ID avoids it.",
], VIOLET, icon="file-text")
c.card(60, 1042, 460, 110, "Settings files from 0.1", [
    "A 0.1 file has no default list, so every tail is",
    "empty and every role keeps its 0.1 meaning.",
    "No migration. Settings version 1.",
], VIOLET, icon="file-text")

# apply-settings writes the role models file.
c.zone(570, 100, 500, 1090, "Each save on the settings page", TEAL, logo="paseo")
c.card(590, 140, 460, 96, "apply-settings", [
    "The page runs it after each save, reset and install.",
    "It reads the settings, then the host through Paseo.",
], TEAL, icon="refresh-cw")
c.card(590, 256, 460, 130, "Read the host", [
    "providers.snapshot(), and listModels() for a ready",
    "provider that has none. config.get() for profiles.",
    "After 2000 ms, or on an error, the file has no marks.",
    "The plugin reads no quota.",
], TEAL, icon="refresh-cw")
c.card(590, 406, 460, 150, "Build each seat's list", [
    "The seat's own entries, then the default list.",
    "W1 leaves out an entry that repeats an earlier one.",
    "W2 leaves unknown-family entries out of a panel tail.",
    "W3 leaves inherit-parent out of the judge pool's tail.",
    "A profile's family comes from its model.",
], TEAL, icon="list")
c.card(590, 576, 460, 150, "Mark each entry", [
    "Provider missing, disabled or not ready.",
    "Model not listed. Thinking option not offered.",
    "Profile missing.",
    "Unknown: a provider that is still loading, or a model",
    "list the host did not give. Try the entry.",
], TEAL, icon="shield-check")
c.quote(590, 746, 460, 262, "role-models.md, one role (shortened)", [
    "### interrogate reviewers",
    "Seat 1 of 2:",
    "1. claude/claude-fable-5-2 high; family",
    "   claude-fable, vendor claude; from setting;",
    "   available",
    "2. claude/claude-opus-5-5 xhigh; family claude,",
    "   vendor claude; from default list; available",
    "Seat 2 of 2:",
    "1. antigravity/gemini-4-neon xhigh; family",
    "   gemini, vendor gemini; from setting;",
    "   not available: provider disabled",
    "2. claude/claude-opus-5-5 xhigh; family claude,",
    "   vendor claude; from default list; available",
], TEAL)
c.card(590, 1028, 460, 90, "A mark is a hint", [
    "A provider can still fail after the check, and a usage",
    "limit shows only as a child that errors. So the",
    "coordinator also falls back on a failed open.",
], TEAL, icon="shield-check")

# The coordinator, per seat.
c.zone(1100, 100, 660, 1090, "The coordinator, for each seat", VIOLET, icon="users")
c.outcome(1300, 150, 240, 50, ["Take the seat's next entry"], VIOLET)
c.decision(1420, 270, 100, 46, ["marked", "not available?"])
c.decision(1420, 395, 125, 54, ["panel fallback: family", "used or unknown? pool:", "coordinator's vendor?"])
c.card(1300, 480, 240, 70, "create_agent", [
    "the entry, or the profile's fields",
], VIOLET, icon="bot")
c.decision(1420, 620, 96, 46, ["create_agent", "failed?"])
c.decision(1420, 745, 96, 46, ["the child's turn", "ends in error?"])
c.decision(1420, 870, 115, 52, ["last line is the", "marker, even after", "one follow-up?"])
c.outcome(1300, 950, 240, 50, ["Seat opened"], GREEN)
c.outcome(1120, 230, 150, 50, ["No entry left,", "seat dropped"], CRIMSON)

c.arrow([(1420, 200), (1420, 224)], VIOLET)
c.arrow([(1420, 316), (1420, 341)], VIOLET, label="no", at=(1420, 329))
c.arrow([(1420, 449), (1420, 480)], VIOLET, label="no", at=(1420, 464))
c.arrow([(1420, 550), (1420, 574)], VIOLET)
c.arrow([(1420, 666), (1420, 699)], VIOLET, label="no", at=(1420, 683))
c.arrow([(1420, 791), (1420, 818)], VIOLET, label="no", at=(1420, 805))
c.arrow([(1420, 922), (1420, 950)], VIOLET, label="yes", at=(1420, 936))
c.arrow([(1520, 270), (1640, 270), (1640, 175), (1540, 175)], CRIMSON, label="yes, skip it",
        at=(1584, 254))
c.arrow([(1545, 395), (1640, 395), (1640, 270)], CRIMSON, label="yes, skip it", at=(1592, 379),
        head=False)
c.arrow([(1516, 620), (1640, 620), (1640, 395)], CRIMSON, label="yes", at=(1578, 604), head=False)
c.arrow([(1516, 745), (1640, 745), (1640, 620)], CRIMSON, label="yes", at=(1578, 729), head=False)
c.arrow([(1535, 870), (1640, 870), (1640, 745)], CRIMSON, label="no", at=(1588, 854), head=False)
c.arrow([(1300, 175), (1195, 175), (1195, 230)], CRIMSON, label="none left", at=(1240, 175))

c.card(1120, 1030, 620, 130, "Report lines, in the reply and the skill's report", [
    "Fallback: <role>, seat <n> of <N>: planned entry <i>, <model> [<family>];",
    "opened entry <j>, <model> [<family>]. Skipped: entry <i>, <model>, <reason>.",
    "Family check: <role> opened <k> of <N> seats, all in family <family>, so",
    "the panel is short a family.",
    "A line holds model IDs and entry numbers, never a provider ID, a label,",
    "a profile name or Paseo's error text.",
], VIOLET, icon="git-pull-request")
c.arrow([(1420, 1000), (1420, 1030)], VIOLET)
c.arrow([(1195, 280), (1195, 1030)], CRIMSON, label="reported", at=(1195, 640))

# Reads between the zones.
c.arrow([(520, 188), (590, 188)], TEAL, dashed=True, label="read", at=(555, 172))
c.arrow([(520, 772), (555, 772), (555, 650), (590, 650)], TEAL, dashed=True,
        label="same marks", at=(555, 712))
c.arrow([(1050, 877), (1085, 877), (1085, 138), (1420, 138), (1420, 150)], TEAL, dashed=True,
        label="the coordinator reads it", at=(1085, 500))

c.text(1120, 1182, "Every brief to a child ends with the marker line, and a reply without it gets one follow-up.",
       10.5, MUTED)
c.text(1120, 1200, "A seat's first entry is never skipped for its family.", 10.5, MUTED)

c.legend(40, 1230, [("arrow", VIOLET, "the coordinator's path"),
                    ("arrow", CRIMSON, "not available or skipped, next entry"),
                    ("dashed", TEAL, "a read")])

c.write("role-fallback", "gen_role_fallback.py")
