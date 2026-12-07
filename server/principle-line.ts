import type { PstackSettings } from "../shared/settings.ts";
import type { PortRoot } from "./port-root.ts";
import type { RoleModelsFile } from "./role-models-file.ts";

/** Paseo stamps this label on a child agent, with the parent's ID as the value. */
export const PARENT_LABEL = "paseo.parent-agent-id";

/** The files the lines name, relative to the port folder `pstack/`. */
export const COORDINATOR_FILE = "skills/poteto-mode/SKILL.md";
export const WORKER_FILE = "skills/poteto-mode/worker.md";
/** The skill index that the sync tool writes, relative to the port folder `pstack/`. */
export const INDEX_FILE = "skill-index.md";

export type LineDecision =
  | { kind: "none"; reason: "principles-off" | "excluded-label" }
  | { kind: "line"; role: "coordinator" | "worker" };

/** Decides from the settings and the labels alone, so it needs no file system access. */
export function decideLine({
  settings,
  labels,
}: {
  settings: PstackSettings;
  labels: Readonly<Record<string, string>>;
}): LineDecision {
  if (settings.principles === "off") return { kind: "none", reason: "principles-off" };
  const keys = Object.keys(labels);
  if (settings.excludeLabels.some((key) => keys.includes(key))) {
    return { kind: "none", reason: "excluded-label" };
  }
  return { kind: "line", role: keys.includes(PARENT_LABEL) ? "worker" : "coordinator" };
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
        "Open each child agent with `create_agent` on the provider, model and thinking level that its role's entry names, never with your harness's own subagent.",
      ].join(" ");
    case "worker":
      return `Read ${input.root}/${WORKER_FILE} before anything else. ${index}`;
    default: {
      const exhaustive: never = input;
      return exhaustive;
    }
  }
}
