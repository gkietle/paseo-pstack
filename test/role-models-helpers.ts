import assert from "node:assert/strict";
import {
  checkRoleModels,
  formatEntry,
  type RoleModels,
  type RolePlan,
  type SeatPlan,
  type Step,
  type Target,
} from "../shared/role-models.ts";

/** Stored forms, as a settings file holds them. Provider and profile IDs are the made-up ones the repository allows. */
export const claude = (model: string, thinking = "high") => ({ provider: "claude", model, thinking });
export const opus = claude("claude-opus-5-5");
export const opusXhigh = claude("claude-opus-5-5", "xhigh");
export const sonnet = claude("claude-sonnet-5-5");
export const fable = claude("claude-fable-5-2");
export const gemini = { provider: "antigravity", model: "gemini-4-neon", thinking: "xhigh" };
export const gpt = { provider: "codex", model: "gpt-6.2-sol", thinking: "high" };
export const mistral = { provider: "codex", model: "mistral-large-3", thinking: "high" };
export const INHERIT = "inherit-parent";

/** The value of a stored list that a stored form says in plain words, for comparing with the 5f3d777 fixtures. */
export function plain(target: Target): unknown {
  switch (target.kind) {
    case "inherit-parent":
      return "inherit-parent";
    case "model":
      return { provider: target.provider, model: target.model, thinking: target.thinking };
    case "profile":
      throw new Error("a 0.1 document has no profile entry");
    default: {
      const exhaustive: never = target;
      return exhaustive;
    }
  }
}

export function roleModelsOf(roleModels: unknown): RoleModels {
  const result = checkRoleModels(roleModels);
  assert.equal(result.kind, "ok", result.kind === "error" ? result.messages.join("\n") : "");
  return result.kind === "ok" ? result.value : (undefined as never);
}

/** The strict check, which a save runs, refuses the document with exactly these messages. */
export function assertRefused(roleModels: unknown, message: string) {
  const result = checkRoleModels(roleModels);
  assert.deepEqual(result.kind === "error" ? result.messages.join("\n") : result, message);
}

/** A seat's order of targets as text: `<entry> [from]`, with `from` as `setting`, `pstack` or `default list`. */
export const seatText = ({ first, fallbacks }: SeatPlan): string[] => [first, ...fallbacks].map((step) => `${formatEntry(step.target)} [${step.from}]`);

export const planOf = (plans: readonly RolePlan[], role: string): RolePlan => {
  const plan = plans.find((candidate) => candidate.role === role);
  assert.ok(plan, `no plan for ${role}`);
  return plan;
};

export function seatsOf(plan: RolePlan): SeatPlan[] {
  return "seats" in plan ? [...plan.seats] : [plan.seat];
}

export const stepsOf = (seat: SeatPlan): Step[] => [seat.first, ...seat.fallbacks];
