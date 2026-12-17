import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BUILD_INPUTS, findPortRoot, PLUGIN_ID } from "../server/port-root.ts";

let scratch: string;
let paseoHome: string;

beforeEach(() => {
  scratch = mkdtempSync(path.join(tmpdir(), "paseo-pstack-root-"));
  paseoHome = path.join(scratch, "home");
  mkdirSync(paseoHome);
});

afterEach(() => rmSync(scratch, { recursive: true, force: true }));

/** A plugin folder as Paseo installs it, with every build input unless one is left out. */
function plugin(name: string, { id = PLUGIN_ID, without }: { id?: string; without?: string } = {}): string {
  const directory = path.join(scratch, name);
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "paseo-plugin.json"), JSON.stringify({ id }));
  for (const file of BUILD_INPUTS.filter((input) => input !== without)) {
    mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    writeFileSync(path.join(directory, file), "x\n");
  }
  return directory;
}

function config(plugins: Record<string, { path: string; enabled?: boolean }>) {
  writeFileSync(path.join(paseoHome, "config.json"), JSON.stringify({ plugins }));
}

describe("findPortRoot", () => {
  it("finds the enabled plugin folder that holds the sync tool, its rules, the adapter and pstack.pin", async () => {
    const directory = plugin("a");
    config({ "paseo-pstack": { path: directory }, other: { path: plugin("b", { id: "other" }) } });
    assert.deepEqual(await findPortRoot({ paseoHome }), { kind: "found", root: directory });
  });

  for (const missing of BUILD_INPUTS) {
    it(`finds nothing when the folder lacks ${missing}`, async () => {
      config({ "paseo-pstack": { path: plugin("a", { without: missing }) } });
      const found = await findPortRoot({ paseoHome });
      assert.equal(found.kind, "missing");
    });
  }

  it("skips a disabled entry and reports two enabled installs", async () => {
    config({ one: { path: plugin("a"), enabled: false }, two: { path: plugin("b") } });
    assert.equal((await findPortRoot({ paseoHome })).kind, "found");
    config({ one: { path: plugin("a") }, two: { path: plugin("b") } });
    assert.equal((await findPortRoot({ paseoHome })).kind, "ambiguous");
  });
});
