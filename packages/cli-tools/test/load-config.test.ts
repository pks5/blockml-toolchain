import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/load-config.js";

const TMP = join(import.meta.dirname, ".tmp-load-config");

function writeJson(name: string, value: unknown): void {
  writeFileSync(join(TMP, name), JSON.stringify(value), "utf8");
}

describe("loadConfig", () => {
  beforeEach(() => {
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(TMP, { recursive: true });
  });

  afterEach(() => rmSync(TMP, { recursive: true, force: true }));

  it("returns defaults without package.json and blockml.config.json", () => {
    expect(loadConfig(TMP)).toEqual({ srcDir: "blocks", libraries: [] });
  });

  it("takes srcDir and libraries from package.json blockml", () => {
    writeJson("package.json", {
      name: "cfg",
      blockml: { srcDir: " model ", extraLibraries: ["./a/Library.bml", " ", 3] },
    });
    expect(loadConfig(TMP)).toEqual({ srcDir: "model", libraries: ["./a/Library.bml"] });
  });

  it("ignores srcDir, libraries and target selection from blockml.config.json", () => {
    writeJson("package.json", { name: "cfg", blockml: { srcDir: "model" } });
    writeJson("blockml.config.json", {
      srcDir: "elsewhere",
      libraries: ["./ignored/Library.bml"],
      targets: ["blockdoc"],
      targetPackages: ["@blockml/blockdoc-target"],
      defaultTarget: "blockdoc",
    });
    const config = loadConfig(TMP);
    expect(config.srcDir).toBe("model");
    expect(config.libraries).toEqual([]);
    expect(config).not.toHaveProperty("targets");
    expect(config).not.toHaveProperty("targetPackages");
    expect(config).not.toHaveProperty("defaultTarget");
  });

  it("rejects a malformed blockml.config.json", () => {
    writeFileSync(join(TMP, "blockml.config.json"), "{ not json", "utf8");
    expect(() => loadConfig(TMP)).toThrow(SyntaxError);
  });
});
