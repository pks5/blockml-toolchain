import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearTargets, getTarget, registerTarget } from "../src/index.js";
import { discoverTargets } from "../src/node.js";

const TMP = join(import.meta.dirname, ".tmp-discover");

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value, null, 2));
}

function writeTargetPackage(
  dir: string,
  packageName: string,
  targetName: string,
  options: Record<string, unknown> = {},
  instanceName = targetName,
): void {
  mkdirSync(dir, { recursive: true });
  writeJson(join(dir, "package.json"), {
    name: packageName,
    type: "module",
    blockml: {
      target: {
        name: targetName,
        entry: "./index.js",
        options,
      },
    },
  });
  writeFileSync(
    join(dir, "index.js"),
    `export default class MockTarget {
  name = ${JSON.stringify(instanceName)};
  accepts = ["library"];
  render() {
    return { files: [] };
  }
}
`,
  );
}

describe("discoverTargets", () => {
  beforeEach(() => {
    clearTargets();
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(TMP, { recursive: true });
  });

  afterEach(() => {
    clearTargets();
    rmSync(TMP, { recursive: true, force: true });
  });

  it("registers an installed target and skips packages without blockml.target", async () => {
    writeJson(join(TMP, "package.json"), {
      name: "host",
      dependencies: {
        "@test/mock-target": "0.0.0",
        "@test/plain": "0.0.0",
        "@test/missing": "0.0.0",
      },
    });
    writeTargetPackage(
      join(TMP, "node_modules/@test/mock-target"),
      "@test/mock-target",
      "mock",
      { outputDir: "out" },
    );
    mkdirSync(join(TMP, "node_modules/@test/plain"), { recursive: true });
    writeJson(join(TMP, "node_modules/@test/plain/package.json"), {
      name: "@test/plain",
      blockml: { library: "./Library.bml" },
    });

    const found = await discoverTargets(TMP);

    expect(found).toEqual([
      {
        name: "mock",
        packageName: "@test/mock-target",
        options: { outputDir: "out" },
      },
    ]);
    expect(getTarget("mock")?.name).toBe("mock");
  });

  it("leaves a name that is already registered", async () => {
    writeJson(join(TMP, "package.json"), {
      name: "host",
      devDependencies: { "@test/mock-target": "0.0.0" },
    });
    writeTargetPackage(join(TMP, "node_modules/@test/mock-target"), "@test/mock-target", "mock");
    const sentinel = {
      name: "mock",
      accepts: ["document" as const],
      render: () => ({ files: [{ path: "sentinel.txt", content: "stay" }] }),
    };
    registerTarget(sentinel);

    const found = await discoverTargets(TMP);

    expect(found.map((item) => item.name)).toEqual(["mock"]);
    expect(getTarget("mock")).toBe(sentinel);
  });

  it("throws when two packages declare the same target name", async () => {
    writeJson(join(TMP, "package.json"), {
      name: "host",
      dependencies: { "@test/one": "0.0.0" },
      optionalDependencies: { "@test/two": "0.0.0" },
    });
    writeTargetPackage(join(TMP, "node_modules/@test/one"), "@test/one", "dup");
    writeTargetPackage(join(TMP, "node_modules/@test/two"), "@test/two", "dup");

    await expect(discoverTargets(TMP)).rejects.toThrow(
      'Target name "dup" is declared by @test/one and @test/two',
    );
    expect(getTarget("dup")).toBeUndefined();
  });

  it("throws when blockml.target is present but invalid", async () => {
    writeJson(join(TMP, "package.json"), {
      name: "host",
      dependencies: { "@test/bad": "0.0.0" },
    });
    const dir = join(TMP, "node_modules/@test/bad");
    mkdirSync(dir, { recursive: true });
    writeJson(join(dir, "package.json"), {
      name: "@test/bad",
      blockml: { target: "./index.js" },
    });

    await expect(discoverTargets(TMP)).rejects.toThrow(
      "blockml.target in @test/bad must be an object with name, entry, and options",
    );
  });
});
