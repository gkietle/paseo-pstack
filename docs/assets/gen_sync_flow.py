"""Sync flow diagram: the weekly sync PR, its CI run, and the review rule.

Writes sync-flow.html beside this file. Run: python3 docs/assets/gen_sync_flow.py
"""

from diagram_style import CRIMSON, MUTED, SLATE, TEAL, Canvas

c = Canvas(1400, 800, "Upstream sync flow",
           "How a new upstream pstack commit becomes a reviewed sync PR. "
           "The repository holds no secret.")

LANES = [
    (100, 200, "Weekly workflow"),
    (310, 150, "Sync PR and CI"),
    (470, 270, "Review and merge"),
]
for y, h, name in LANES:
    c.zone(40, y, 1320, h, name, TEAL if name != "Review and merge" else CRIMSON,
           icon={"Weekly workflow": "calendar-clock", "Sync PR and CI": "git-pull-request",
                 "Review and merge": "user-round"}[name])

# Weekly workflow
c.card(70, 140, 210, 90, "Schedule", [
    "a weekly cron,",
    "or a run by hand",
], TEAL, icon="calendar-clock")
c.card(320, 140, 230, 90, "Compare", [
    "upstream pstack/ head",
    "against the pinned commit",
], TEAL, icon="git-pull-request")
c.decision(660, 185, 70, 42, ["pstack/", "moved?"], TEAL)
c.outcome(600, 245, 120, 40, ["Stop"], SLATE)
c.card(790, 140, 300, 90, "Sync on a branch", [
    "write the new pin to the pin file, run",
    "the sync tool, commit the result",
], TEAL, icon="refresh-cw")

# Sync PR and CI, read right to left
c.card(790, 350, 300, 90, "Open the sync PR", [
    "with GITHUB_TOKEN; the body holds",
    "the upstream diff summary",
], TEAL, icon="git-pull-request")
c.card(440, 350, 300, 90, "Dispatch CI", [
    "workflow_dispatch on the PR branch;",
    "a dispatch always starts a run",
], TEAL, icon="terminal")
c.card(70, 350, 320, 90, "CI on the head commit", [
    "the pin must be reachable from upstream",
    "main; sync --check compares byte for byte;",
    "port link check; hook tests",
], TEAL, icon="shield-check")
c.card(1120, 340, 220, 110, "Why the dispatch", [
    "a PR opened with GITHUB_TOKEN",
    "starts pull_request runs that",
    "wait for someone with write",
    "access to approve them",
], SLATE)

# Review and merge
c.decision(230, 560, 120, 46, ["touches a code", "owner path?"], CRIMSON)
c.card(430, 515, 320, 100, "Review by another model family", [
    "an agent whose family differs from every",
    "agent that pushed a commit; any family if",
    "only the workflow committed",
], CRIMSON, icon="bot")
c.card(800, 515, 260, 100, "A maintainer merges", [
    "after the review passes",
    "and the checks are green",
], CRIMSON, icon="user-round")
c.card(110, 640, 380, 88, "The code owner reviews and merges", [
    "for example when upstream changed",
    "poteto-mode's SKILL.md or worker.md, or",
    "the sync needs an adapter or rules change",
], CRIMSON, icon="user-round")
c.card(1110, 495, 230, 225, "Trust", [
    "no secret in the repository:",
    "no app token, no personal",
    "access token",
    "",
    "no workflow uses",
    "pull_request_target",
    "",
    "a fork PR gets a read-only token",
    "while two fork settings stay off",
], SLATE, icon="shield-check")

# Arrows
c.arrow([(280, 185), (320, 185)], TEAL)
c.arrow([(550, 185), (590, 185)], TEAL)
c.arrow([(660, 227), (660, 245)], SLATE)
c.label(682, 236, "no", MUTED)
c.arrow([(730, 185), (790, 185)], TEAL, label="yes", at=(760, 185))
c.arrow([(940, 230), (940, 350)], TEAL, label="push the branch", at=(940, 285))
c.arrow([(790, 395), (740, 395)], TEAL)
c.arrow([(440, 395), (390, 395)], TEAL)
c.arrow([(230, 440), (230, 514)], TEAL, label="green", at=(230, 492))
c.arrow([(350, 560), (430, 560)], CRIMSON, label="no, a pin PR", at=(390, 560))
c.arrow([(750, 560), (800, 560)], CRIMSON)
c.arrow([(230, 606), (230, 640)], CRIMSON, label="yes", at=(258, 625))

for n, (x, y) in enumerate([(70, 140), (320, 140), (790, 140), (790, 350), (440, 350),
                             (70, 350), (430, 515), (800, 515)], start=1):
    c.badge(n, x, y, CRIMSON if n > 6 else TEAL)

c.legend(40, 775, [("arrow", TEAL, "automated step"), ("arrow", CRIMSON, "review rule")])

c.write("sync-flow", "gen_sync_flow.py")
