import { existsSync } from "node:fs";
import path from "node:path";
import type { RunSkillInput, RunSkillResult } from "../shared/run-skill.ts";
import { INDEX_FILE } from "./principle-line.ts";
import { findPortRoot, type PortRoot } from "./port-root.ts";

export const USAGE = "Usage: /paseo-pstack <skill> [args]";

/** The part of Paseo's API the command uses. Paseo's own `PaseoApi` satisfies it. */
export interface SkillSender {
  agents: { ref(agentId: string): { send(text: string): Promise<void> } };
}

/** A folder name under `skills/` that holds a `SKILL.md`. */
type SkillName = string & { readonly __brand: "SkillName" };

// One path segment, so a name cannot leave `skills/`.
const SKILL_NAME = /^[a-z0-9][a-z0-9-]*$/;

function isSkillName(root: PortRoot, name: string): name is SkillName {
  return SKILL_NAME.test(name) && existsSync(path.join(root, "skills", name, "SKILL.md"));
}

/** The skill is the first word; the arguments are the rest, as typed. */
function parseCommand(text: string): { skill: string; args: string } | null {
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!match?.[1]) return null;
  return { skill: match[1], args: match[2] ?? "" };
}

function skillMessage({ root, skill, args }: { root: PortRoot; skill: SkillName; args: string }): string {
  const file = `${root}/skills/${skill}/SKILL.md`;
  return args ? `Read ${file} and follow it with these arguments: ${args}` : `Read ${file} and follow it.`;
}

/** Sends the agent one message that names the skill's file, or sends nothing and says why. */
export async function runSkillCommand({
  input,
  paseo,
  paseoHome,
}: {
  input: RunSkillInput;
  paseo: SkillSender;
  paseoHome: string;
}): Promise<RunSkillResult> {
  const command = parseCommand(input.args);
  if (!command) return { kind: "error", message: USAGE };
  const found = await findPortRoot({ paseoHome });
  switch (found.kind) {
    case "missing":
      return { kind: "error", message: `paseo-pstack cannot find its installed folder: ${found.reason}` };
    case "ambiguous":
      return {
        kind: "error",
        message: `paseo-pstack is installed ${found.candidates.length} times: ${found.candidates.join(", ")}`,
      };
    case "found":
      break;
    default: {
      const exhaustive: never = found;
      return exhaustive;
    }
  }
  const { root } = found;
  if (!isSkillName(root, command.skill)) {
    return {
      kind: "error",
      message: `No pstack skill is named "${command.skill}". The skills are listed in ${root}/${INDEX_FILE}.`,
    };
  }
  // With no source agent, Paseo interrupts a running turn, as it does for a message the user types.
  await paseo.agents.ref(input.agentId).send(skillMessage({ root, skill: command.skill, args: command.args }));
  return { kind: "sent", skill: command.skill };
}
