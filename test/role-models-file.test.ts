import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { NO_ROLE_MODELS, resolveRolePlans } from "../shared/role-models.ts";
import { REASON_WORDS, REPORT_LINES, RULES, renderRoleModelsFile } from "../server/role-models-file.ts";

const adapter = readFileSync(path.resolve(import.meta.dirname, "..", "pstack", "docs", "harness", "paseo.md"), "utf8");
const header = renderRoleModelsFile({ plans: resolveRolePlans(NO_ROLE_MODELS, []), host: { kind: "failed", why: "test" }, warnings: [] });

// The coordinator reads the rules in two places: the role models file's header and the Paseo adapter.
describe("the report lines and reason words", () => {
  for (const [name, text] of [["the role models file", header], ["the Paseo adapter", adapter]] as const) {
    it(`appear word for word in ${name}`, () => {
      for (const line of REPORT_LINES) assert.ok(text.includes(line), `${name} lacks: ${line}`);
      for (const word of REASON_WORDS) assert.ok(text.includes(`\`${word}\``), `${name} lacks the reason word ${word}`);
    });
  }
});

describe("the six rules", () => {
  // Each rule is a numbered line of its own, so a rule that is shorter, longer or renumbered in one place fails.
  for (const [name, text] of [["the role models file", header], ["the Paseo adapter", adapter]] as const) {
    it(`appear word for word, numbered 1 to 6, in ${name}`, () => {
      const lines = text.split("\n");
      RULES.forEach((rule, index) => {
        assert.ok(lines.includes(`${index + 1}. ${rule}`), `${name} lacks rule ${index + 1} as the header has it: ${rule}`);
      });
    });
  }
});
