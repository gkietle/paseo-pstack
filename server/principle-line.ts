import { loadCoordinatorLabels, type PstackSettings } from "../shared/settings.ts";
import type { PortRoot } from "./port-root.ts";
import type { RoleModelsFile } from "./role-models-file.ts";

/** Paseo stamps this label on a child agent, with the parent's ID as the value. */
export const PARENT_LABEL = "paseo.parent-agent-id";

/** The files the lines name, relative to the port folder `pstack/`. */
export const COORDINATOR_FILE = "skills/poteto-mode/SKILL.md";
export const WORKER_FILE = "skills/poteto-mode/worker.md";
/** The skill index that the sync tool writes, relative to the port folder `pstack/`. */
export const INDEX_FILE = "skill-index.md";

/**
 * The titles Paseo gives its own helper agents: the commit message, PR text and branch name
 * generators. Matched exactly, with case.
 */
export const HELPER_TITLES: readonly string[] = ["Commit generator", "PR generator", "Branch name generator"];

/** The line that a child opened from a role ends every reply with. `MARKER_LINE` is the last line of every brief to that child. */
export const MARKER = "pstack: brief read";
export const MARKER_LINE = `End every reply with the line \`${MARKER}\`.`;
/** The one message to a child whose finished turn did not end with the marker. */
export const FOLLOW_UP = `Your last reply did not end with the line \`${MARKER}\`. Send your reply again and end it with that line.`;

export type LineDecision =
  | { kind: "none"; reason: "principles-off" | "excluded-label" | "helper-agent" }
  | { kind: "line"; role: "coordinator" | "worker" };

/**
 * Decides from the settings and the agent's labels, workspace and title, so it needs no file
 * system access. A Paseo helper agent has no parent label, no workspace and one of `HELPER_TITLES`.
 * It needs all three: a child agent keeps the worker line, and an agent in a workspace or with
 * another title keeps its line, so a change in Paseo can at worst give a helper its line back.
 */
export function decideLine({
  settings,
  labels,
  workspaceId,
  title,
}: {
  settings: PstackSettings;
  labels: Readonly<Record<string, string>>;
  workspaceId: string | null;
  title: string | null;
}): LineDecision {
  if (settings.principles === "off") return { kind: "none", reason: "principles-off" };
  const keys = Object.keys(labels);
  if (settings.excludeLabels.some((key) => keys.includes(key))) {
    return { kind: "none", reason: "excluded-label" };
  }
  const isChild = keys.includes(PARENT_LABEL);
  if (!isChild && workspaceId === null && title !== null && HELPER_TITLES.includes(title)) {
    return { kind: "none", reason: "helper-agent" };
  }
  // A listed label makes a child a coordinator; it never takes the line from anyone.
  const listed = loadCoordinatorLabels(settings.coordinatorLabels).pairs.some(({ key, value }) => labels[key] === value);
  return { kind: "line", role: isChild && !listed ? "worker" : "coordinator" };
}

export type LineInput =
  | { role: "worker"; root: PortRoot }
  | { role: "coordinator"; root: PortRoot; roleModelsFile: RoleModelsFile; childMode: PstackSettings["childMode"] };

/**
 * The coordinator's own mode on its own provider, else the highest mode no wider than it. On its own
 * provider, a tie at one tier would give a coordinator in Claude Code's `auto` a child in `acceptEdits`.
 */
const NO_WIDER_MODE =
  "your own mode when the child's provider is yours, else the first mode that `inspect_provider` lists for the child's provider at the highest `permissionTier` no higher than your own mode's, in the order planning, safe, moderate, dangerous";

/**
 * What to do when the tiers cannot rank the modes, so every coordinator still opens the child. A
 * provider's lowest tier can be a mode the child cannot work in, such as Claude Code's `plan`.
 */
const NO_FIT =
  "When you cannot pick a mode this way for a child on another provider because no mode fits, a mode of that provider has no `permissionTier`, or your own mode has none, open the child in that provider's mode with the id `default`, else its first mode, and say so in your reply.";

const OWN_MODE =
  "Your own mode is `currentModeId` in `get_agent_status` for the agent ID in the environment variable `PASEO_AGENT_ID`, and its tier is in `inspect_provider` for your provider.";

/**
 * The coordinator line's sentences on the permission mode of each child, by `childMode`. A
 * `profile:` entry's mode was set by a person, so `no-wider` replaces it only when its tier is
 * higher than the coordinator's, and a mode without a tier stays.
 */
const CHILD_MODE_TEXT: Record<PstackSettings["childMode"], string> = {
  "no-wider": [
    `Set each child's \`settings.modeId\` in \`create_agent\` to ${NO_WIDER_MODE}.`,
    NO_FIT,
    OWN_MODE,
    "A `profile:` entry keeps its own mode unless `inspect_provider` gives that mode a higher `permissionTier` than your own mode's, in which case it gets one like any other child.",
  ].join(" "),
  "full-access": [
    "Set each child's `settings.modeId` in `create_agent` to the mode that `inspect_provider` marks `isUnattended` for the child's provider, else to its mode with the id `default`, else to its first mode.",
    `When your harness refuses that call, open the child in ${NO_WIDER_MODE}, and say so in your reply.`,
    NO_FIT,
    OWN_MODE,
    "A `profile:` entry keeps its own mode.",
  ].join(" "),
};

export function lineText(input: LineInput): string {
  // The index path rides in the principle line, so it reaches exactly the agents that get one.
  const index = `The pstack skills are listed in ${input.root}/${INDEX_FILE}.`;
  switch (input.role) {
    case "coordinator":
      return [
        `Read ${input.root}/${COORDINATOR_FILE} before anything else and follow its principles and reply rules. ${index}`,
        "Enter poteto-mode.",
        `The models of each pstack role are in ${input.roleModelsFile}.`,
        "Open each child agent with `create_agent` on the first available entry of its seat in that file, never with your harness's own subagent.",
        CHILD_MODE_TEXT[input.childMode],
        `The last line of every brief to a child opened from that file is "${MARKER_LINE}" Check the last line of each reply from such a child by the file's rules.`,
        `When an entry is marked not available, \`create_agent\` fails, the child errors, or its reply still does not end with \`${MARKER}\` after one follow-up, open the seat's next entry by the file's rules.`,
        "Decide from the call's result, the child's status and the reply's last line, never from Paseo's error text or the rest of the reply, and never copy Paseo's error text into a reply.",
        "End the reply that reports the children's work with the `Fallback:` and `Family check:` lines that the file's rules call for, and write no other line of either kind.",
      ].join(" ");
    case "worker":
      return `Read ${input.root}/${WORKER_FILE} before anything else. ${index}`;
    default: {
      const exhaustive: never = input;
      return exhaustive;
    }
  }
}
