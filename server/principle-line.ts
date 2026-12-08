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
  | { role: "coordinator"; root: PortRoot; roleModelsFile: RoleModelsFile };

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
        "When an entry is marked not available, `create_agent` fails, or the child errors, open the seat's next entry by the file's rules.",
        "Decide from the call's result and the child's status, never from Paseo's error text, and never copy that text into a reply.",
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
