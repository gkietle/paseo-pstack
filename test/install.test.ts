import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { installCommit, installStatus, ownedSkills } from "../server/install/run.ts";
import type { InstallIo } from "../server/install/store.ts";
import {
  COMMIT,
  actions,
  build,
  buildFolder,
  content,
  diskFailure,
  done,
  guardedIo,
  install,
  realIo,
  sandbox,
  ship,
  stoppingIo,
  tree,
  writeFiles,
  type Sandbox,
} from "./install-fixtures.ts";

let box: Sandbox;

beforeEach(() => {
  box = sandbox();
});

afterEach(() => {
  rmSync(box.root, { recursive: true, force: true });
});

const V1 = build({ pstack: "1", "poteto-mode": "1", alpha: "1", beta: "1" });
const folder = (name: string) => path.join(box.target, name);
const backupOf = (result: Awaited<ReturnType<typeof install>>) => {
  const { backup } = done(result);
  assert.ok(backup, "the run wrote no backup");
  return backup;
};
interface Manifest {
  skills: { name: string; action: string }[];
  restore: string[];
  creates: { folder: string; token: string }[];
  copies: { backup: string; original: string }[];
  state: { backup: string; original: string } | null;
}
const manifest = (backup: string): Manifest => JSON.parse(readFileSync(path.join(backup, "manifest.json"), "utf8"));
/** The token in a folder's install marker, or null. */
const markerToken = (dir: string): string | null => {
  try {
    return JSON.parse(readFileSync(path.join(dir, ".paseo-pstack-install"), "utf8")).token;
  } catch {
    return null;
  }
};
const isFree = (file: string) => {
  try {
    lstatSync(file);
    return false;
  } catch {
    return true;
  }
};
/** Undoes a run by the steps that its manifest's `restore` field gives. */
const restoreFrom = (backup: string) => {
  const { restore, creates, copies, state } = manifest(backup);
  assert.ok(restore.length > 0 && restore.some((step) => step.includes(".paseo-pstack-install")), "the manifest gives the restore steps");
  for (const { folder: created, token } of creates) if (markerToken(created) === token) rmSync(created, { recursive: true });
  for (const copy of copies) if (isFree(copy.original)) cpSync(path.join(backup, copy.backup), copy.original, { recursive: true, verbatimSymlinks: true });
  if (state !== null) cpSync(path.join(backup, state.backup), state.original);
};
/** A snapshot of everything a run could write. The state folder's mtime moves with the lock file. */
const everything = () => {
  const home = tree(box.home, { stamps: true });
  delete home[".local/state/paseo-pstack"];
  return { home, paseoHome: tree(box.paseoHome, { stamps: true }) };
};
/** The target's files without the markers, whose tokens are random in each sandbox. */
const skillFiles = () => Object.fromEntries(Object.entries(tree(box.target)).filter(([entry]) => !entry.endsWith("/.paseo-pstack-install")));
const unfinishedBackups = () => (existsSync(box.backups) ? readdirSync(box.backups).filter((entry) => entry.endsWith(".partial")) : []);

describe("first install", () => {
  it("adds every skill of the build and writes a backup whose manifest lists what it creates", async () => {
    const dir = ship(box, COMMIT.a, V1);
    assert.deepEqual(await installStatus({ home: box.home }), { installed: null, target: box.target });

    const result = await install(box);

    assert.deepEqual(actions(result), { alpha: "added", beta: "added", "poteto-mode": "added", pstack: "added" });
    assert.equal(done(result).commit, COMMIT.a);
    for (const name of Object.keys(V1)) assert.deepEqual(content(folder(name)), content(buildFolder(dir, name)));
    const backup = backupOf(result);
    assert.deepEqual(Object.keys(tree(backup)), [".", "manifest.json"]);
    const created = ["alpha", "beta", "poteto-mode", "pstack"].map((name) => ({ folder: folder(name), token: markerToken(folder(name)) }));
    assert.deepEqual(manifest(backup).creates, created);
    assert.deepEqual(manifest(backup).copies, []);
    assert.equal(manifest(backup).state, null);
    const { installed } = await installStatus({ home: box.home });
    assert.equal(installed?.commit, COMMIT.a);
    assert.ok(installed && !Number.isNaN(Date.parse(installed.installedAt)));
  });

  it("returns an error and writes nothing when the build has no support skill", async () => {
    ship(box, COMMIT.a, build({ "poteto-mode": "1", alpha: "1" }));
    const result = await install(box);
    assert.equal(result.kind, "error");
    assert.deepEqual(tree(box.home), { ".": "dir" });
  });
});

describe("the order of writes", () => {
  it("leaves ~/.agents untouched until a backup exists, and writes nothing there when it only records a deletion", async () => {
    ship(box, COMMIT.a, V1);
    const first = guardedIo(box);
    done(await install(box, first.io));
    assert.deepEqual(first.early, []);
    assert.ok(first.agentsWrites() > 0);

    rmSync(folder("alpha"), { recursive: true });
    const agents = tree(box.agents, { stamps: true });
    const backups = tree(box.backups);
    const second = guardedIo(box);
    const result = await install(box, second.io);

    assert.equal(actions(result).alpha, "kept-deleted");
    assert.equal(done(result).backup, null);
    assert.equal(second.agentsWrites(), 0);
    assert.deepEqual(tree(box.agents, { stamps: true }), agents);
    assert.deepEqual(tree(box.backups), backups);
  });
});

describe("update", () => {
  it("adds, updates, removes and keeps, and backs up what it replaces or removes and the state it started from", async () => {
    const v1 = ship(box, COMMIT.a, V1);
    done(await install(box));
    const state = readFileSync(box.state, "utf8");
    const v2 = ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "2", beta: "1", gamma: "1" }));

    const result = await install(box);

    assert.deepEqual(actions(result), {
      alpha: "removed",
      beta: "unchanged",
      gamma: "added",
      "poteto-mode": "updated",
      pstack: "unchanged",
    });
    assert.equal(existsSync(folder("alpha")), false);
    for (const name of ["gamma", "poteto-mode", "beta", "pstack"]) assert.deepEqual(content(folder(name)), content(buildFolder(v2, name)));
    const backup = backupOf(result);
    assert.deepEqual(content(path.join(backup, "skills", "alpha")), content(buildFolder(v1, "alpha")));
    assert.deepEqual(content(path.join(backup, "skills", "poteto-mode")), content(buildFolder(v1, "poteto-mode")));
    assert.equal(readFileSync(path.join(backup, "state.json"), "utf8"), state);
    assert.deepEqual(readdirSync(path.join(backup, "skills")).sort(), ["alpha", "poteto-mode"]);
    assert.equal((await installStatus({ home: box.home })).installed?.commit, COMMIT.b);
  });

  it("can be undone exactly from the backup's manifest", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    const before = { target: tree(box.target), state: readFileSync(box.state, "utf8") };
    ship(box, COMMIT.b, build({ pstack: "2", "poteto-mode": "2", beta: "1", gamma: "1" }));

    restoreFrom(backupOf(await install(box)));

    assert.deepEqual({ target: tree(box.target), state: readFileSync(box.state, "utf8") }, before);
  });

  it("overwrites a local edit after a backup that keeps the edit", async () => {
    const dir = ship(box, COMMIT.a, V1);
    done(await install(box));
    writeFileSync(path.join(folder("poteto-mode"), "SKILL.md"), "my edit\n");
    writeFileSync(path.join(folder("poteto-mode"), "mine.md"), "my file\n");
    const edited = content(folder("poteto-mode"));

    const result = await install(box);

    assert.equal(actions(result)["poteto-mode"], "updated");
    assert.deepEqual(content(folder("poteto-mode")), content(buildFolder(dir, "poteto-mode")));
    assert.deepEqual(content(path.join(backupOf(result), "skills", "poteto-mode")), edited);
  });

  it("writes nothing on a rerun with no change", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    rmSync(folder("alpha"), { recursive: true });
    done(await install(box));
    const before = everything();

    const result = await install(box);

    assert.deepEqual(actions(result), { alpha: "kept-deleted", beta: "unchanged", "poteto-mode": "unchanged", pstack: "unchanged" });
    assert.equal(done(result).backup, null);
    assert.deepEqual(everything(), before);
  });
});

describe("deleted skills", () => {
  it("keeps a skill the user deleted gone, also when later builds change it, drop it or ship it again", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    rmSync(folder("alpha"), { recursive: true });

    assert.equal(actions(await install(box)).alpha, "kept-deleted");
    ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "1", alpha: "2", beta: "1" }));
    assert.equal(actions(await install(box)).alpha, "kept-deleted");
    ship(box, COMMIT.c, build({ pstack: "1", "poteto-mode": "1", beta: "1" }));
    assert.equal(actions(await install(box)).alpha, "kept-deleted");
    ship(box, COMMIT.d, build({ pstack: "1", "poteto-mode": "1", alpha: "3", beta: "1" }));
    assert.equal(actions(await install(box)).alpha, "kept-deleted");
    assert.equal(existsSync(folder("alpha")), false);
  });

  it("adds a skill again when a build drops it and a later build ships it", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "1", beta: "1" }));
    assert.equal(actions(await install(box)).alpha, "removed");
    const v3 = ship(box, COMMIT.c, V1);

    assert.equal(actions(await install(box)).alpha, "added");
    assert.deepEqual(content(folder("alpha")), content(buildFolder(v3, "alpha")));
  });

  it("owns a deleted skill again when the user puts the plugin's own folder back", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    const aside = path.join(box.root, "alpha-aside");
    cpSync(folder("alpha"), aside, { recursive: true, verbatimSymlinks: true });
    rmSync(folder("alpha"), { recursive: true });
    assert.equal(actions(await install(box)).alpha, "kept-deleted");
    cpSync(aside, folder("alpha"), { recursive: true, verbatimSymlinks: true });
    const v2 = ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "1", alpha: "2", beta: "1" }));

    assert.equal(actions(await install(box)).alpha, "updated");
    assert.deepEqual(content(folder("alpha")), content(buildFolder(v2, "alpha")));
  });
});

describe("clashes", () => {
  const FOREIGN = { "SKILL.md": "---\nname: alpha\n---\nsomeone else's skill\n", "data.txt": "theirs\n" };

  it("leaves a folder the plugin did not install byte for byte, on every run", async () => {
    writeFiles(folder("alpha"), FOREIGN);
    const before = tree(folder("alpha"), { stamps: true });
    ship(box, COMMIT.a, V1);

    assert.equal(actions(await install(box)).alpha, "clash");
    ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "1", alpha: "2", beta: "1" }));
    assert.equal(actions(await install(box)).alpha, "clash");
    assert.deepEqual(tree(folder("alpha"), { stamps: true }), before);
  });

  it("never overwrites a folder put in place of an installed skill, and keeps the name deleted once it goes", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    rmSync(folder("alpha"), { recursive: true });
    writeFiles(folder("alpha"), FOREIGN);
    const before = tree(folder("alpha"), { stamps: true });
    ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "1", alpha: "2", beta: "1" }));

    assert.equal(actions(await install(box)).alpha, "clash");
    assert.deepEqual(tree(folder("alpha"), { stamps: true }), before);
    rmSync(folder("alpha"), { recursive: true });
    assert.equal(actions(await install(box)).alpha, "kept-deleted");
    assert.equal(existsSync(folder("alpha")), false);
  });

  it("treats every name in .skill-lock.json as the skills CLI's, and never writes that file", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    rmSync(folder("alpha"), { recursive: true });
    writeFiles(folder("alpha"), FOREIGN);
    const lock = JSON.stringify({ version: 3, skills: { alpha: { source: "someone/alpha" }, beta: { source: "x/beta" }, gamma: {} } });
    writeFileSync(box.skillLock, lock);
    const before = { alpha: tree(folder("alpha"), { stamps: true }), beta: tree(folder("beta"), { stamps: true }) };
    ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "1", alpha: "2", beta: "2", gamma: "1" }));

    const result = await install(box);

    assert.deepEqual(actions(result), { alpha: "clash", beta: "clash", gamma: "clash", "poteto-mode": "unchanged", pstack: "unchanged" });
    assert.deepEqual({ alpha: tree(folder("alpha"), { stamps: true }), beta: tree(folder("beta"), { stamps: true }) }, before);
    assert.equal(existsSync(folder("gamma")), false);
    assert.equal(readFileSync(box.skillLock, "utf8"), lock);
  });
});

describe("the support skill", () => {
  it("stops the run before any write when a folder the plugin did not install holds its name", async () => {
    writeFiles(folder("pstack"), { "SKILL.md": "not ours\n" });
    ship(box, COMMIT.a, V1);
    const before = tree(box.agents, { stamps: true });

    const result = await install(box);

    assert.ok(result.kind === "error" && result.message.includes(folder("pstack")), "the error names the folder");
    assert.deepEqual(tree(box.agents, { stamps: true }), before);
    assert.equal(existsSync(box.state), false);
    assert.equal(existsSync(box.backups), false);
  });

  it("stops an update before any write when the skills CLI lists it", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    writeFileSync(box.skillLock, JSON.stringify({ version: 3, skills: { pstack: {} } }));
    ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "2", alpha: "1", beta: "1" }));
    const before = everything();

    const result = await install(box);

    assert.ok(result.kind === "error" && result.message.includes(box.skillLock), "the error names .skill-lock.json");
    assert.deepEqual(everything(), before);
  });

  it("stays deleted with a warning that names the newest backup holding it, and is owned again once put back", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    const v2 = ship(box, COMMIT.b, build({ pstack: "2", "poteto-mode": "1", alpha: "1", beta: "1" }));
    const backup = backupOf(await install(box));
    rmSync(folder("pstack"), { recursive: true });

    const result = await install(box);

    assert.equal(actions(result).pstack, "kept-deleted");
    const [warning, ...others] = done(result).warnings ?? [];
    assert.deepEqual(others, []);
    const copy = path.join(backup, "skills", "pstack");
    assert.ok(warning?.includes(copy), `the warning names the backup copy: ${warning}`);
    cpSync(copy, folder("pstack"), { recursive: true, verbatimSymlinks: true });
    const restored = await install(box);
    assert.equal(actions(restored).pstack, "updated");
    assert.equal(done(restored).warnings, undefined);
    assert.deepEqual(content(folder("pstack")), content(buildFolder(v2, "pstack")));
  });

  it("warns that no backup holds it when none does", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    rmSync(folder("pstack"), { recursive: true });

    const [warning] = done(await install(box)).warnings ?? [];

    assert.ok(warning?.includes(folder("pstack")) && warning.includes("No backup holds a copy"), warning);
    assert.equal(existsSync(folder("pstack")), false);
  });
});

describe("a run that stops partway", () => {
  /** Installs V1, has the user delete beta, and ships a build that adds, updates and removes. */
  const startUpdate = async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    rmSync(folder("beta"), { recursive: true });
    return ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "2", beta: "2", gamma: "1" }));
  };

  for (const when of ["before", "after"] as const) {
    it(`converges on the next run when it stops ${when} any write, and backs up before it repairs`, async () => {
      await startUpdate();
      done(await install(box));
      const expected = { target: skillFiles(), rerun: actions(await install(box)) };
      rmSync(box.root, { recursive: true, force: true });

      for (let at = 0; ; at++) {
        box = sandbox();
        await startUpdate();
        const { io, reached } = stoppingIo(at, when);
        const stopped = await install(box, io);
        if (!reached()) {
          assert.equal(stopped.kind, "done");
          assert.ok(at > 10, `the run made only ${at} writes`);
          break;
        }
        assert.equal(stopped.kind, "error", `stop at ${at}`);

        const repair = guardedIo(box);
        done(await install(box, repair.io));
        const label = `stop ${when} write ${at}`;
        assert.deepEqual(repair.early, [], label);
        assert.deepEqual(skillFiles(), expected.target, label);
        assert.deepEqual(actions(await install(box)), expected.rerun, label);
        assert.equal(existsSync(box.staging), false, label);
        assert.deepEqual(unfinishedBackups(), [], label);
        rmSync(box.root, { recursive: true, force: true });
      }
    });

    it(`keeps a folder the user deleted after a first install stopped ${when} a write`, async () => {
      for (let at = 0; ; at++) {
        box = sandbox();
        ship(box, COMMIT.a, V1);
        const { io, reached } = stoppingIo(at, when);
        await install(box, io);
        if (!reached()) break;
        const present = Object.keys(V1).filter((name) => existsSync(folder(name)));
        for (const name of present) rmSync(folder(name), { recursive: true });

        const result = actions(await install(box));

        for (const name of Object.keys(V1)) {
          const expected = present.includes(name) ? "kept-deleted" : "added";
          assert.equal(result[name], expected, `${name}, stop ${when} write ${at}`);
          assert.equal(existsSync(folder(name)), expected === "added", `${name}, stop ${when} write ${at}`);
        }
        rmSync(box.root, { recursive: true, force: true });
      }
    });

    it(`keeps an updated folder the user deleted after the update stopped ${when} a write`, async () => {
      for (let at = 0; ; at++) {
        box = sandbox();
        await startUpdate();
        const { io, reached } = stoppingIo(at, when);
        await install(box, io);
        if (!reached()) break;
        if (existsSync(folder("poteto-mode"))) {
          rmSync(folder("poteto-mode"), { recursive: true });
          assert.equal(actions(await install(box))["poteto-mode"], "kept-deleted", `stop ${when} write ${at}`);
          assert.equal(existsSync(folder("poteto-mode")), false, `stop ${when} write ${at}`);
        }
        rmSync(box.root, { recursive: true, force: true });
      }
    });
  }
});

describe("another writer or a disk failure during a run", () => {
  const THEIRS = { "SKILL.md": "---\nname: beta\n---\nsomeone else's skill\n", "data.txt": "theirs\n" };
  /** Updates alpha, beta and poteto-mode and adds gamma. */
  const UPDATE = build({ pstack: "1", "poteto-mode": "2", alpha: "2", beta: "2", gamma: "1" });
  /** Like UPDATE, but drops beta. */
  const REMOVE = build({ pstack: "1", "poteto-mode": "2", alpha: "2", gamma: "1" });

  const startRun = async (next: typeof UPDATE) => {
    const v1 = ship(box, COMMIT.a, V1);
    done(await install(box));
    return { v1, next: ship(box, COMMIT.b, next) };
  };
  /** Real file operations whose first rename that `when` picks runs `around`, which gets the real rename. */
  const onRename = (when: (from: string, to: string) => boolean, around: (rename: () => Promise<void>) => Promise<void>): InstallIo => {
    let fired = false;
    return {
      ...realIo,
      rename: (from, to) => {
        if (fired || !when(from, to)) return fs.rename(from, to);
        fired = true;
        return around(() => fs.rename(from, to));
      },
    };
  };
  /** The rename that finishes the backup. Every write under ~/.agents comes after it. */
  const finishesBackup = (_from: string, to: string) => path.dirname(to) === box.backups;
  const movesBeta = (from: string) => from === folder("beta");
  const replaceBeta = () => {
    rmSync(folder("beta"), { recursive: true });
    writeFiles(folder("beta"), THEIRS);
  };
  const theirs = () => {
    const dir = path.join(box.root, "theirs");
    if (!existsSync(dir)) writeFiles(dir, THEIRS);
    return tree(dir);
  };
  /** Each skill of the build other than `except` holds the build's files. */
  const holdsBuild = (dir: string, skills: typeof UPDATE, except: string) => {
    for (const name of Object.keys(skills).filter((name) => name !== except)) {
      assert.deepEqual(content(folder(name)), content(buildFolder(dir, name)), name);
    }
  };

  type Beta = "theirs" | "absent" | "as installed";
  const changes: { label: string; skills: typeof UPDATE; io: () => InstallIo; action: "clash" | "kept-deleted"; beta: Beta }[] = [
    {
      label: "replaced after the backup",
      skills: UPDATE,
      io: () => onRename(finishesBackup, async (rename) => (await rename(), replaceBeta())),
      action: "clash",
      beta: "theirs",
    },
    {
      label: "replaced right before the run moves it to update it",
      skills: UPDATE,
      io: () => onRename(movesBeta, async (rename) => (replaceBeta(), await rename())),
      action: "clash",
      beta: "theirs",
    },
    {
      label: "replaced right before the run moves it to remove it",
      skills: REMOVE,
      io: () => onRename(movesBeta, async (rename) => (replaceBeta(), await rename())),
      action: "clash",
      beta: "theirs",
    },
    {
      label: "deleted after the backup",
      skills: UPDATE,
      io: () => onRename(finishesBackup, async (rename) => (await rename(), rmSync(folder("beta"), { recursive: true }))),
      action: "kept-deleted",
      beta: "absent",
    },
    {
      label: "deleted right before the run moves it",
      skills: UPDATE,
      io: () => onRename(movesBeta, async (rename) => (rmSync(folder("beta"), { recursive: true }), await rename())),
      action: "kept-deleted",
      beta: "absent",
    },
    {
      label: "listed in .skill-lock.json after the backup",
      skills: UPDATE,
      io: () => onRename(finishesBackup, async (rename) => (await rename(), writeFileSync(box.skillLock, JSON.stringify({ skills: { beta: {} } })))),
      action: "clash",
      beta: "as installed",
    },
  ];

  for (const { label, skills, io, action, beta } of changes) {
    it(`leaves a skill folder ${label}, reports ${action}, and installs the rest`, async () => {
      const { v1, next } = await startRun(skills);
      const expectBeta = (when: string) => {
        if (beta === "theirs") assert.deepEqual(tree(folder("beta")), theirs(), when);
        else if (beta === "absent") assert.equal(existsSync(folder("beta")), false, when);
        else assert.deepEqual(content(folder("beta")), content(buildFolder(v1, "beta")), when);
      };

      const result = await install(box, io());

      assert.equal(actions(result).beta, action);
      expectBeta("after the run");
      holdsBuild(next, skills, "beta");
      assert.equal(actions(await install(box)).beta, action);
      expectBeta("after a rerun");
    });
  }

  for (const [label, skills] of [
    ["update", UPDATE],
    ["remove", REMOVE],
  ] as const) {
    it(`puts back a folder that replaced a skill when a run to ${label} it stopped right after moving it aside`, async () => {
      const { next } = await startRun(skills);
      const stop = onRename(movesBeta, async (rename) => {
        replaceBeta();
        await rename();
        throw new Error("stopped");
      });
      assert.equal((await install(box, stop)).kind, "error");

      assert.equal(actions(await install(box)).beta, "clash");
      assert.deepEqual(tree(folder("beta")), theirs());
      holdsBuild(next, skills, "beta");
    });
  }

  it("changes nothing and names both folders when a stopped run moved a folder aside and its path is taken again", async () => {
    await startRun(UPDATE);
    const stop = onRename(movesBeta, async (rename) => {
      replaceBeta();
      await rename();
      throw new Error("stopped");
    });
    assert.equal((await install(box, stop)).kind, "error");
    writeFiles(folder("beta"), { "SKILL.md": "newer\n" });
    const before = everything();

    const result = await install(box);

    assert.equal(result.kind, "error");
    assert.ok(result.message.includes(folder("beta")) && result.message.includes(box.staging), result.message);
    assert.deepEqual(everything(), before);
    rmSync(folder("beta"), { recursive: true });
    assert.equal(actions(await install(box)).beta, "clash");
    assert.deepEqual(tree(folder("beta")), theirs());
  });

  for (const { label, name, io, made } of [
    {
      label: "an empty folder made after the backup at an added skill's path",
      name: "gamma",
      io: () => onRename(finishesBackup, async (rename) => (await rename(), mkdirSync(folder("gamma")))),
      made: () => ({ ".": "dir" }),
    },
    {
      label: "a folder with files made at an added skill's path right before the rename into place",
      name: "gamma",
      io: () => onRename((_from, to) => to === folder("gamma"), async (rename) => (writeFiles(folder("gamma"), THEIRS), await rename())),
      made: theirs,
    },
    {
      label: "an empty folder made at an updated skill's path right after the run moves the old folder aside",
      name: "beta",
      io: () => onRename(movesBeta, async (rename) => (await rename(), mkdirSync(folder("beta")))),
      made: () => ({ ".": "dir" }),
    },
  ]) {
    it(`never writes over ${label}`, async () => {
      const { next } = await startRun(UPDATE);

      const result = await install(box, io());

      assert.equal(actions(result)[name], "clash");
      assert.deepEqual(tree(folder(name)), made());
      holdsBuild(next, UPDATE, name);
      assert.equal(actions(await install(box))[name], "clash");
      assert.deepEqual(tree(folder(name)), made());
    });
  }

  /** The skill files without those of `name`. */
  const without = (files: Record<string, string>, name: string) =>
    Object.fromEntries(Object.entries(files).filter(([entry]) => entry !== name && !entry.startsWith(`${name}/`)));

  it("records a folder that took a skill's path right before the run moved it as a clash in the manifest, and a restore keeps it", async () => {
    await startRun(UPDATE);
    const before = skillFiles();

    const backup = backupOf(await install(box, onRename(movesBeta, async (rename) => (replaceBeta(), await rename()))));

    assert.equal(manifest(backup).skills.find(({ name }) => name === "beta")?.action, "clash");
    assert.ok(!manifest(backup).creates.some(({ folder: created }) => created === folder("beta")), "creates lists only folders the run put in place");
    restoreFrom(backup);
    assert.deepEqual(tree(folder("beta")), theirs());
    assert.deepEqual(without(skillFiles(), "beta"), without(before, "beta"));
  });

  it("keeps such a folder on a restore from the manifest of a run that stopped before it rewrote the manifest", async () => {
    await startRun(UPDATE);
    const before = skillFiles();
    let raced = false;
    const io: InstallIo = {
      ...realIo,
      rename: async (from, to) => {
        if (!raced && from === folder("beta")) {
          raced = true;
          replaceBeta();
        } else if (raced && to !== folder("beta")) {
          // The first rename after the run moved the folder back.
          throw new Error("stopped");
        }
        return fs.rename(from, to);
      },
    };
    assert.equal((await install(box, io)).kind, "error");
    const backup = path.join(box.backups, readdirSync(box.backups).sort().at(-1) ?? "");

    restoreFrom(backup);

    assert.deepEqual(tree(folder("beta")), theirs());
    assert.deepEqual(without(skillFiles(), "beta"), without(before, "beta"));
  });

  it("moves no other skill, discards what it staged and keeps the backup when another program takes pstack's path during the run", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    const before = skillFiles();
    ship(box, COMMIT.b, build({ pstack: "2", "poteto-mode": "2", alpha: "2", beta: "1", gamma: "1" }));
    const backups = readdirSync(box.backups).length;
    const NOT_OURS = { "SKILL.md": "not ours\n" };
    writeFiles(path.join(box.root, "not-ours"), NOT_OURS);
    const supportTaken = onRename(
      (from) => from === folder("pstack"),
      async (rename) => {
        rmSync(folder("pstack"), { recursive: true });
        writeFiles(folder("pstack"), NOT_OURS);
        await rename();
      },
    );

    const result = await install(box, supportTaken);

    assert.ok(result.kind === "error" && result.message.includes(folder("pstack")), JSON.stringify(result));
    assert.deepEqual(tree(folder("pstack")), tree(path.join(box.root, "not-ours")));
    assert.deepEqual(without(skillFiles(), "pstack"), without(before, "pstack"));
    assert.equal(existsSync(box.staging), false);
    const kept = readdirSync(box.backups).sort();
    assert.equal(kept.length, backups + 1);
    const written = manifest(path.join(box.backups, kept.at(-1) ?? ""));
    assert.deepEqual(written.skills.find(({ name }) => name === "pstack")?.action, "clash");
    assert.deepEqual(written.creates, []);
    const rerun = await install(box);
    assert.ok(rerun.kind === "error" && rerun.message.includes(folder("pstack")), JSON.stringify(rerun));
    rmSync(folder("pstack"), { recursive: true });
    const { pstack, ...others } = actions(await install(box));
    assert.equal(pstack, "kept-deleted");
    assert.deepEqual(others, { alpha: "updated", beta: "unchanged", gamma: "added", "poteto-mode": "updated" });
  });

  for (const { label, change, pstack } of [
    {
      label: "replaced by another folder",
      change: () => {
        rmSync(folder("pstack"), { recursive: true });
        writeFiles(folder("pstack"), { "SKILL.md": "not ours\n" });
      },
      pstack: () => ({ "SKILL.md": "not ours\n" }),
    },
    {
      label: "listed in .skill-lock.json",
      change: () => writeFileSync(box.skillLock, JSON.stringify({ skills: { pstack: {} } })),
      pstack: () => null,
    },
  ]) {
    it(`moves no skill when pstack, which the build keeps as it is, is ${label} while the backup finishes`, async () => {
      ship(box, COMMIT.a, V1);
      done(await install(box));
      const before = skillFiles();
      ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "2", alpha: "2", beta: "1", gamma: "1" }));
      const expected = pstack();
      if (expected !== null) writeFiles(path.join(box.root, "expected-pstack"), expected);

      const result = await install(box, onRename(finishesBackup, async (rename) => (change(), await rename())));

      assert.ok(result.kind === "error" && result.message.includes(folder("pstack")), JSON.stringify(result));
      if (expected === null) assert.deepEqual(skillFiles(), before);
      else assert.deepEqual(tree(folder("pstack")), tree(path.join(box.root, "expected-pstack")));
      assert.deepEqual(without(skillFiles(), "pstack"), without(before, "pstack"));
      assert.equal(existsSync(box.staging), false);
      const backup = path.join(box.backups, readdirSync(box.backups).sort().at(-1) ?? "");
      const written = manifest(backup);
      assert.equal(written.skills.find(({ name }) => name === "pstack")?.action, "clash");
      assert.deepEqual(
        written.skills.filter(({ action }) => ["added", "updated", "removed"].includes(action)),
        [],
        "the manifest says no skill moved",
      );
      assert.deepEqual(written.creates, []);
    });
  }

  const asRoot = process.getuid?.() === 0;

  it("reports a folder it cannot read and did not install as a clash, and installs the rest", { skip: asRoot && "root reads every folder" }, async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    writeFiles(folder("gamma"), THEIRS);
    const next = ship(box, COMMIT.b, UPDATE);
    chmodSync(folder("gamma"), 0);
    let result;
    try {
      result = await install(box);
    } finally {
      chmodSync(folder("gamma"), 0o755);
    }

    assert.equal(actions(result).gamma, "clash");
    assert.deepEqual(tree(folder("gamma")), theirs());
    holdsBuild(next, UPDATE, "gamma");
  });

  it("fails with a disk error that names a folder it installed and cannot read, and changes nothing", { skip: asRoot && "root reads every folder" }, async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    ship(box, COMMIT.b, UPDATE);
    const before = everything();
    const unreadable = path.join(folder("alpha"), "references");
    chmodSync(unreadable, 0);
    let result;
    try {
      result = await install(box);
    } finally {
      chmodSync(unreadable, 0o755);
    }

    assert.equal(result.kind, "error");
    assert.ok(result.message.includes(folder("alpha")) && /disk error/.test(result.message), result.message);
    assert.deepEqual(everything(), before);
  });

  it("changes no skill when staging a skill of the build fails, and the next run installs the build", async () => {
    const { next } = await startRun(UPDATE);
    const before = skillFiles();
    const io: InstallIo = {
      ...realIo,
      cp: (source, destination, options) => (source === buildFolder(next, "beta") ? Promise.reject(diskFailure("cp")) : fs.cp(source, destination, options)),
    };

    const result = await install(box, io);

    assert.equal(result.kind, "error");
    assert.ok(result.message.includes(folder("beta")) && /disk error/.test(result.message), result.message);
    assert.deepEqual(skillFiles(), before);
    done(await install(box));
    holdsBuild(next, UPDATE, "");
  });

  it("puts the old folder back in the same run when moving the new one into place fails", async () => {
    const { v1, next } = await startRun(UPDATE);
    let failed = false;
    const io: InstallIo = {
      ...realIo,
      rename: (from, to) => {
        if (failed || to !== folder("beta")) return fs.rename(from, to);
        failed = true;
        return Promise.reject(diskFailure("rename"));
      },
    };

    const result = await install(box, io);

    assert.equal(result.kind, "error");
    assert.ok(result.message.includes(folder("beta")) && /disk error/.test(result.message), result.message);
    assert.deepEqual(content(folder("beta")), content(buildFolder(v1, "beta")));
    for (const name of Object.keys(UPDATE)) {
      const now = existsSync(folder(name)) ? JSON.stringify(content(folder(name))) : null;
      const was = name in V1 ? JSON.stringify(content(buildFolder(v1, name))) : null;
      assert.ok(now === was || now === JSON.stringify(content(buildFolder(next, name))), `${name} is neither as it was nor as the build has it`);
    }
    done(await install(box));
    holdsBuild(next, UPDATE, "");
  });
});

describe("the plugin's own folders", () => {
  it("backs up and removes what a stopped run staged and its unfinished backup, and keeps other files", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    writeFiles(box.staging, { ".paseo-pstack-folder": "{}\n", "alpha.new/SKILL.md": "half\n", "beta.old/SKILL.md": "theirs before\n", "notes.txt": "keep\n" });
    writeFiles(path.join(box.backups, "2026-01-01T00-00-00.000Z.partial"), { "skills/alpha/SKILL.md": "half\n" });

    const backup = backupOf(await install(box));

    assert.deepEqual(Object.keys(tree(box.staging)), [".", ".paseo-pstack-folder", "notes.txt"]);
    assert.deepEqual(unfinishedBackups(), []);
    assert.equal(readFileSync(path.join(backup, "staging", "beta.old", "SKILL.md"), "utf8"), "theirs before\n");
  });

  it("stops before any write when its state folder holds files without its marker", async () => {
    writeFiles(box.own, { important: "user file\n" });
    ship(box, COMMIT.a, V1);
    const before = tree(box.home, { stamps: true });

    const result = await install(box);

    assert.ok(result.kind === "error" && result.message.includes(box.own), "the error names the folder");
    assert.deepEqual(tree(box.home, { stamps: true }), before);
  });

  it("stops before any write when the staging path holds files without its marker", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    writeFiles(box.staging, { important: "user file\n" });
    ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "2", alpha: "1", beta: "1" }));
    const before = everything();

    const result = await install(box);

    assert.ok(result.kind === "error" && result.message.includes(box.staging), "the error names the staging folder");
    assert.deepEqual(everything(), before);
  });

  it("returns an error and writes nothing when state.json is not valid", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    writeFileSync(box.state, "{");
    ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "2", beta: "1" }));
    const before = everything();

    const result = await install(box);

    assert.ok(result.kind === "error" && result.message.includes(box.state), "the error names state.json");
    assert.deepEqual(everything(), before);
  });
});

describe("other tools' files", () => {
  it("never touches harness folders, Claude and Codex config, .skill-lock.json or other skills", async () => {
    writeFiles(box.home, {
      ".claude/skills/other/SKILL.md": "other\n",
      ".claude/settings.json": "{}\n",
      ".codex/skills/x/SKILL.md": "x\n",
      ".codex/config.toml": "model = 'x'\n",
      ".agents/.skill-lock.json": JSON.stringify({ version: 3, skills: { unrelated: {} } }),
      ".agents/skills/unrelated/SKILL.md": "unrelated\n",
    });
    mkdirSync(path.join(box.home, ".claude/skills"), { recursive: true });
    symlinkSync(folder("alpha"), path.join(box.home, ".claude/skills/alpha"));
    const others = () => ({
      claude: tree(path.join(box.home, ".claude"), { stamps: true }),
      codex: tree(path.join(box.home, ".codex"), { stamps: true }),
      lock: tree(box.skillLock, { stamps: true }),
      unrelated: tree(folder("unrelated"), { stamps: true }),
    });
    const before = others();

    ship(box, COMMIT.a, V1);
    done(await install(box));
    assert.deepEqual(others(), before);
    ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "2", beta: "1", gamma: "1" }));
    done(await install(box));
    assert.deepEqual(others(), before);
  });
});

describe("ownedSkills", () => {
  it("holds the installed skills whose folder carries the plugin's token, and no other name", async () => {
    assert.deepEqual(await ownedSkills({ home: box.home }), new Set());
    writeFiles(folder("alpha"), { "SKILL.md": "theirs\n" });
    ship(box, COMMIT.a, build({ pstack: "1", "poteto-mode": "1", alpha: "1", beta: "1", gamma: "1", delta: "1" }));
    done(await install(box));
    rmSync(folder("beta"), { recursive: true });
    rmSync(folder("gamma"), { recursive: true });
    writeFiles(folder("gamma"), { "SKILL.md": "theirs\n" });
    writeFileSync(box.skillLock, JSON.stringify({ version: 3, skills: { delta: {} } }));
    writeFileSync(path.join(folder("poteto-mode"), "SKILL.md"), "edited\n");

    assert.deepEqual(await ownedSkills({ home: box.home }), new Set(["pstack", "poteto-mode"]));
  });
});

describe("installCommit", () => {
  it("builds the commit, installs the build and deletes the build folder", async () => {
    const asked: string[] = [];
    const result = await installCommit({
      commit: COMMIT.b,
      build: async (commit) => {
        asked.push(commit);
        return { kind: "built", dir: ship(box, commit, V1) };
      },
      home: box.home,
      paseoHome: box.paseoHome,
    });

    assert.deepEqual(asked, [COMMIT.b]);
    assert.equal(done(result).commit, COMMIT.b);
    assert.equal(actions(result).pstack, "added");
    assert.ok(box.build && !existsSync(box.build.dir), "the build folder is gone");
  });

  it("returns the build's error and touches nothing under the home folder", async () => {
    for (const build of [
      async () => ({ kind: "error" as const, message: "upstream is down" }),
      async (): Promise<never> => {
        throw new Error("the build crashed");
      },
    ]) {
      const result = await installCommit({ commit: COMMIT.a, build, home: box.home, paseoHome: box.paseoHome });
      assert.equal(result.kind, "error");
      assert.deepEqual(tree(box.home), { ".": "dir" });
    }
  });
});

it("installs the 61 folders of a pstack-sized build well inside the RPC timeout", async (t) => {
  const repo = path.resolve(import.meta.dirname, "..");
  const dir = path.join(box.root, "build-real");
  // The repository's build is already in the install layout, the support skill `pstack` included.
  cpSync(path.join(repo, "pstack", "skills"), dir, { recursive: true, verbatimSymlinks: true });
  box.build = { dir, commit: COMMIT.a };
  assert.equal(readdirSync(dir).length, 61);

  let started = performance.now();
  assert.equal(Object.keys(actions(await install(box))).length, 61);
  const first = performance.now() - started;
  writeFileSync(path.join(dir, "poteto-mode", "SKILL.md"), "changed\n");
  box.build = { dir, commit: COMMIT.b };
  started = performance.now();
  assert.equal(actions(await install(box))["poteto-mode"], "updated");
  const update = performance.now() - started;

  t.diagnostic(`first install ${Math.round(first)} ms, update ${Math.round(update)} ms`);
  assert.ok(first < 8000 && update < 8000, `first install ${first} ms, update ${update} ms`);
});
