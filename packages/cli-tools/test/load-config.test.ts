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

  it("returns defaults without package.json blockml", () => {
    expect(loadConfig(TMP)).toEqual({ srcDir: "blocks", libraries: [] });
  });

  it("takes srcDir and libraries from package.json blockml", () => {
    writeJson("package.json", {
      name: "cfg",
      blockml: { srcDir: " model ", extraLibraries: ["./a/Library.bml", " ", 3] },
    });
    expect(loadConfig(TMP)).toEqual({ srcDir: "model", libraries: ["./a/Library.bml"] });
  });

  it("does not read a leftover blockml.config.json, even when it is malformed", () => {
    writeJson("package.json", { name: "cfg", blockml: { srcDir: "model" } });
    writeFileSync(join(TMP, "blockml.config.json"), "{ not json", "utf8");
    expect(loadConfig(TMP)).toEqual({ srcDir: "model", libraries: [] });
  });
});
