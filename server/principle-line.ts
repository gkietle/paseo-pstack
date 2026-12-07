import type { PstackSettings } from "../shared/settings.ts";
import type { PortRoot } from "./port-root.ts";

/** Paseo stamps this label on a child agent, with the parent's ID as the value. */
export const PARENT_LABEL = "paseo.parent-agent-id";

/** The files the lines name, relative to the port folder `pstack/`. */
export const COORDINATOR_FILE = "skills/poteto-mode/SKILL.md";
export const WORKER_FILE = "skills/poteto-mode/worker.md";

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

export function lineText({
  role,
  root,
}: {
  role: "coordinator" | "worker";
  root: PortRoot;
}): string {
  switch (role) {
    case "coordinator":
      return `Read ${root}/${COORDINATOR_FILE} before anything else and follow its principles and reply rules.`;
    case "worker":
      return `Read ${root}/${WORKER_FILE} before anything else.`;
    default: {
      const exhaustive: never = role;
      return exhaustive;
    }
  }
}
