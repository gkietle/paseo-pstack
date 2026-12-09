import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { NO_ROLE_MODELS, resolveRolePlans } from "../shared/role-models.ts";
import { MARKER_RULES, PROFILE_LINE, REASON_SENTENCE, REASON_WORDS, REPORT_LINES, RULES, renderRoleModelsFile } from "../server/role-models-file.ts";

const adapter = readFileSync(path.resolve(import.meta.dirname, "..", "pstack", "docs", "harness", "paseo.md"), "utf8");
const header = renderRoleModelsFile({ plans: resolveRolePlans(NO_ROLE_MODELS, []), host: { kind: "failed", why: "test" }, warnings: [] });

// The coordinator reads the rules in two places: the role models file's header and the Paseo adapter.
describe("the report lines and reason words", () => {
  for (const [name, text] of [["the role models file", header], ["the Paseo adapter", adapter]] as const) {
    it(`appear word for word in ${name}`, () => {
      for (const line of REPORT_LINES) assert.ok(text.includes(line), `${name} lacks: ${line}`);
      for (const word of REASON_WORDS) assert.ok(text.includes(`\`${word}\``), `${name} lacks the reason word ${word}`);
      assert.ok(text.split("\n").includes(REASON_SENTENCE), `${name} lacks the reason words sentence as the header has it`);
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

describe("the marker line", () => {
  // Written out here, not imported, so a change to the approved text fails.
  const markerLine = "End every reply with the line `pstack: brief read`.";
  const followUp = "Your last reply did not end with the line `pstack: brief read`. Send your reply again and end it with that line.";
  for (const [name, text] of [["the role models file", header], ["the Paseo adapter", adapter]] as const) {
    it(`and the follow-up appear word for word, each on a line of its own, in ${name}`, () => {
      const lines = text.split("\n").map((line) => line.trim());
      assert.ok(lines.includes(markerLine), `${name} lacks the marker line`);
      assert.ok(lines.includes(followUp), `${name} lacks the follow-up`);
      assert.ok(text.includes("`brief not read`"), `${name} lacks the reason word brief not read`);
    });
    it(`rules appear word for word, in order, in ${name}`, () => {
      const lines = text.split("\n");
      const at = MARKER_RULES.map((rule, index) => {
        const line = lines.indexOf(rule);
        assert.ok(line >= 0, `${name} lacks marker rule ${index + 1} as the header has it: ${rule}`);
        return line;
      });
      assert.deepEqual([...at].sort((a, b) => a - b), at, `${name} has the marker rules out of order`);
      assert.ok(lines.slice(at[0], at[1]).some((line) => line.trim() === markerLine), `${name} lacks the marker line after marker rule 1`);
      assert.ok(lines.slice(at[2], at[3]).some((line) => line.trim() === followUp), `${name} lacks the follow-up after marker rule 3`);
    });
  }
});

describe("the profile line", () => {
  // Written out here, not imported, so a change to the approved text fails. The fields are the ones
  // Paseo 0.19.1's `list_profiles` tells a caller to copy into `create_agent`.
  const approved =
    "For `profile:<id>`, read the profile with `list_profiles` and copy into `create_agent` what that tool tells a caller to copy: its provider, model, mode, thinking level, system prompt as `settings.systemPrompt` and options as `settings.features`. A thinking level in the entry takes the place of the profile's.";
  it("is the approved text", () => assert.equal(PROFILE_LINE, approved));
  for (const [name, text] of [["the role models file", header], ["the Paseo adapter", adapter]] as const) {
    it(`appears word for word, once, in ${name}`, () => {
      assert.equal(text.split(approved).length - 1, 1, `${name} lacks the profile line, or holds it twice`);
    });
  }
});
