import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearTargets,
  getTarget,
  registeredTargetNames,
  type RenderTarget,
} from "@blockml/compiler";
import {
  bootstrapTargets,
  getMergedTargetOptions,
  getTargetCliHints,
  registerTargetFactory,
  resetBootstrapTargets,
} from "../src/bootstrap-targets.js";
import { runCli } from "../src/cli.js";
import { writeOutputFiles } from "../src/write-output.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const FIXTURE_TARGET = join(import.meta.dirname, "fixtures/mock-target");
const CORE_LIBRARY = join(
  ROOT,
  "node_modules/@blockml/core/blocks/org/blockml/bml/Library.bml",
);

describe("universal targets", () => {
  const tmpProject = join(import.meta.dirname, ".tmp-universal-targets");

  beforeEach(() => {
    clearTargets();
    resetBootstrapTargets();
    mkdirSync(tmpProject, { recursive: true });
  });

  afterEach(() => {
    rmSync(tmpProject, { recursive: true, force: true });
    clearTargets();
    resetBootstrapTargets();
  });

  it("reads host options from each installed target package", async () => {
    await bootstrapTargets(ROOT);
    expect(getTargetCliHints("blockdoc")).toMatchObject({
      outputDir: "blockdoc",
      projectLibraryScan: true,
    });
    expect(getTargetCliHints("xsd")).toMatchObject({ outputDir: "schemas" });
    expect(getTargetCliHints("fatblock")).toMatchObject({
      outputDir: ".",
      requiresHostFile: true,
      requiresSrcDir: true,
      documentBootstrap: "workspace-core",
      defaultHostFromPackageLibrary: true,
      defaultSrcFromHostDir: true,
    });
  });

  it("applies package.json blockml.targets over the target package options", async () => {
    writeFileSync(
      join(tmpProject, "package.json"),
      JSON.stringify({
        name: "override-host",
        devDependencies: { "@blockml/blockdoc-target": "workspace:*" },
        blockml: {
          targets: {
            blockdoc: { outputDir: "docs", siteMode: "perLibrary" },
          },
        },
      }),
      "utf8",
    );

    await bootstrapTargets(tmpProject);

    expect(getTargetCliHints("blockdoc")?.outputDir).toBe("docs");
    expect(getTargetCliHints("blockdoc")?.projectLibraryScan).toBe(true);
    expect(getMergedTargetOptions("blockdoc")).toMatchObject({
      outputDir: "docs",
      siteMode: "perLibrary",
      projectLibraryScan: true,
    });
  });

  it("registerTargetFactory makes a custom target compilable", async () => {
    registerTargetFactory("mock", () => ({
      name: "mock",
      accepts: ["library", "corpus", "auto"],
      render: () => ({
        files: [{ path: "mock.txt", content: "ok" }],
      }),
    }));

    if (!existsSync(CORE_LIBRARY)) {
      throw new Error(`Missing fixture: ${CORE_LIBRARY}`);
    }

    const { code, stderr } = await runCli(
      ["compile", "mock", "--out", "mock-out", "--libraries", CORE_LIBRARY],
      tmpProject,
    );

    expect(code, stderr).toBe(0);
    expect(stderr).toMatch(/Compilation succeeded\./);
    expect(existsSync(join(tmpProject, "mock-out", "mock.txt"))).toBe(true);
    expect(readFileSync(join(tmpProject, "mock-out", "mock.txt"), "utf8")).toBe("ok");
  });

  it("passes the output directory to the target as an absolute path", async () => {
    let seen: string | undefined;
    registerTargetFactory("mock", () => ({
      name: "mock",
      accepts: ["library", "corpus", "auto"],
      render: (_request, ctx) => {
        seen = ctx.session.outputBasePath;
        return { files: [{ path: "mock.txt", content: "ok" }] };
      },
    }));

    const { code, stderr } = await runCli(
      ["compile", "mock", "--out", "mock-out", "--libraries", CORE_LIBRARY],
      tmpProject,
    );

    expect(code, stderr).toBe(0);
    expect(seen).toBe(join(tmpProject, "mock-out"));
  });

  it("loads a target package declared as a dependency", async () => {
    writeFileSync(
      join(tmpProject, "package.json"),
      JSON.stringify({
        name: "plugin-host",
        dependencies: { "@test/mock-target": "0.0.0" },
      }),
      "utf8",
    );
    mkdirSync(join(tmpProject, "node_modules/@test"), { recursive: true });
    symlinkSync(FIXTURE_TARGET, join(tmpProject, "node_modules/@test/mock-target"));

    if (!existsSync(CORE_LIBRARY)) {
      throw new Error(`Missing fixture: ${CORE_LIBRARY}`);
    }

    const { code, stderr } = await runCli(
      ["compile", "mock-plugin", "--out", "plugin-out", "--libraries", CORE_LIBRARY],
      tmpProject,
    );

    expect(code, stderr).toBe(0);
    expect(stderr).toMatch(/Compilation succeeded\./);
    expect(
      readFileSync(join(tmpProject, "plugin-out", "mock-plugin.txt"), "utf8"),
    ).toBe("mock-plugin-ok");
  });

  it("returns exit 2 for an unknown target name", async () => {
    const { code, stderr } = await runCli(["compile", "does-not-exist"], tmpProject);
    expect(code).toBe(2);
    expect(stderr).toMatch(/Unknown target: does-not-exist/);
    expect(stderr).toMatch(/No render targets are installed/);
  });

  it("resetBootstrapTargets clears compiler registry", async () => {
    registerTargetFactory("mock", () => ({
      name: "mock",
      accepts: ["auto"],
      render: () => ({ files: [] }),
    }));

    await bootstrapTargets(tmpProject);
    expect(registeredTargetNames()).toContain("mock");

    resetBootstrapTargets();
    expect(registeredTargetNames()).toEqual([]);
  });

  it("writeOutputFiles reads rootFiles from RenderOutput", () => {
    const outDir = join(tmpProject, "out");
    const result = writeOutputFiles(
      {
        files: [{ path: "a.txt", content: "a" }],
        rootFiles: [{ path: "catalog.xml", content: "<catalog />" }],
      },
      "out",
      tmpProject,
      { cleanOutDir: true },
    );

    expect(result.filesWritten).toBe(1);
    expect(result.rootFilesWritten).toEqual(["catalog.xml"]);
    expect(existsSync(join(outDir, "a.txt"))).toBe(true);
    expect(existsSync(join(tmpProject, "catalog.xml"))).toBe(true);
  });

  it("exits 2 when compile omits the target name", async () => {
    registerTargetFactory("mock", () => ({
      name: "mock",
      accepts: ["auto"],
      render: () => ({
        files: [{ path: "default-target.txt", content: "default" }],
      }),
    }));

    const { code, stderr } = await runCli(
      ["compile", "--out", "default-out", "--libraries", CORE_LIBRARY],
      tmpProject,
    );

    expect(code).toBe(2);
    expect(stderr).toMatch(/Compile requires a target name/);
    expect(stderr).toMatch(/Discovered targets: mock/);
  });

  it("programmatic factory wins over a discovered package", async () => {
    writeFileSync(
      join(tmpProject, "package.json"),
      JSON.stringify({
        name: "plugin-host",
        dependencies: { "@test/mock-target": "0.0.0" },
      }),
      "utf8",
    );
    mkdirSync(join(tmpProject, "node_modules/@test"), { recursive: true });
    symlinkSync(FIXTURE_TARGET, join(tmpProject, "node_modules/@test/mock-target"));

    registerTargetFactory(
      "mock-plugin",
      () =>
        ({
          name: "mock-plugin",
          accepts: ["auto"],
          render: () => ({
            files: [{ path: "override.txt", content: "override" }],
          }),
        }) as RenderTarget,
    );

    if (!existsSync(CORE_LIBRARY)) {
      throw new Error(`Missing fixture: ${CORE_LIBRARY}`);
    }

    await bootstrapTargets(tmpProject);
    expect(getTarget("mock-plugin")?.render).toBeTruthy();

    const { code, stderr } = await runCli(
      ["compile", "mock-plugin", "--out", "override-out", "--libraries", CORE_LIBRARY],
      tmpProject,
    );

    expect(code, stderr).toBe(0);
    expect(stderr).toMatch(/Compilation succeeded\./);
    expect(readFileSync(join(tmpProject, "override-out", "override.txt"), "utf8")).toBe(
      "override",
    );
  });

  it("labels unexpected target throws as Internal CLI error", async () => {
    registerTargetFactory("boom", () => ({
      name: "boom",
      accepts: ["library", "corpus", "auto"],
      render: () => {
        throw new Error("target exploded");
      },
    }));

    if (!existsSync(CORE_LIBRARY)) {
      throw new Error(`Missing fixture: ${CORE_LIBRARY}`);
    }

    const { code, stderr } = await runCli(
      ["compile", "boom", "--out", "boom-out", "--libraries", CORE_LIBRARY],
      tmpProject,
    );

    expect(code).toBe(2);
    expect(stderr).toMatch(/^Internal CLI error: target exploded/);
    expect(stderr).not.toMatch(/Compilation (succeeded|failed)/);
  });
});
