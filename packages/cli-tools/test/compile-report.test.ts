import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearTargets } from "@blockml/compiler";
import { runCli } from "../src/cli.js";
import { resetBootstrapTargets } from "../src/bootstrap-targets.js";
import {
  appendReportDiagnostics,
  compileProject,
  compileReportExitCode,
  formatCompileReport,
  type CompileReport,
  type PerPackageCompileReport,
} from "../src/compile-project.js";
import {
  validateProject,
  validateReportExitCode,
  type ValidateReport,
} from "../src/validate-project.js";
import { writeOutputFiles } from "../src/write-output.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const CORE_LIBRARY = join(
  ROOT,
  "node_modules/@blockml/core/blocks/org/blockml/bml/Library.bml",
);

function declareTargets(dir: string, packageNames: string[]): void {
  const pkgPath = join(dir, "package.json");
  const pkg = existsSync(pkgPath)
    ? (JSON.parse(readFileSync(pkgPath, "utf8")) as Record<string, unknown>)
    : { name: "compile-report-fixture" };
  const dev = (pkg.devDependencies as Record<string, string> | undefined) ?? {};
  for (const name of packageNames) {
    dev[name] = "workspace:*";
  }
  pkg.devDependencies = dev;
  writeFileSync(pkgPath, JSON.stringify(pkg));
}

function block(ns: string, name: string, extra = ""): string {
  return `<block xmlns="http://blockml.org/bml"
  xmlns:core="org.blockml.bml.core"
  xmlns:t="${ns}">
  <name>${name}</name>
  <type>t:${name}</type>
  <baseType>core:Block</baseType>
  <is>${name}</is>
  <version>1.0.0</version>${extra}
</block>`;
}

const EMBEDDED = `
  <embeddedBlocks>
    <block>
      <type>t:Nested</type>
      <baseType>core:Block</baseType>
      <is>nested</is>
      <version>1.0.0</version>
    </block>
  </embeddedBlocks>`;

function writeLibrary(dir: string, ns: string, peer: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "Library.bml"), block(ns, "Library"), "utf8");
  writeFileSync(join(dir, `${peer}.bml`), block(ns, peer), "utf8");
}

/** runCli joins every output line; with --json the whole output must be one JSON document. */
function parseSingleJson<T>(output: string): T {
  expect(output.trim().startsWith("{"), output).toBe(true);
  return JSON.parse(output) as T;
}

describe("writeOutputFiles", () => {
  const tmp = join(import.meta.dirname, ".tmp-write-output");

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it("returns absolute paths for written files and rootFiles", () => {
    const result = writeOutputFiles(
      {
        files: [
          { path: "a.txt", content: "a" },
          { path: "nested/b.txt", content: "b" },
        ],
        rootFiles: [{ path: "catalog.xml", content: "<catalog/>" }],
      },
      "out",
      tmp,
    );
    expect(result.filesWritten).toBe(2);
    expect(result.rootFilesWritten).toEqual(["catalog.xml"]);
    expect(result.files).toEqual([
      { path: "a.txt", absolutePath: join(tmp, "out", "a.txt"), rootFile: false },
      { path: "nested/b.txt", absolutePath: join(tmp, "out", "nested/b.txt"), rootFile: false },
      { path: "catalog.xml", absolutePath: join(tmp, "catalog.xml"), rootFile: true },
    ]);
    for (const file of result.files) {
      expect(existsSync(file.absolutePath)).toBe(true);
    }
  });
});

describe("compileProject / validateProject", () => {
  const tmp = join(import.meta.dirname, ".tmp-compile-report");

  beforeEach(() => {
    clearTargets();
    resetBootstrapTargets();
    mkdirSync(tmp, { recursive: true });
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
    clearTargets();
    resetBootstrapTargets();
  });

  it("reports every xsd output file with rootFile catalog.xml", async () => {
    declareTargets(tmp, ["@blockml/xsd-target"]);
    const report = await compileProject({
      rootDir: tmp,
      target: "xsd",
      outDir: "schemas-out",
      libraries: [CORE_LIBRARY],
      write: true,
    });

    expect(report.success, JSON.stringify(report.diagnostics)).toBe(true);
    expect(report.written).toBe(true);
    expect(report.outDir).toBe(join(tmp, "schemas-out"));
    expect(report.files.map((f) => [f.path, f.rootFile])).toEqual([
      ["bml.xsd", false],
      ["types.xsd", false],
      ["service.xsd", false],
      ["catalog.xml", true],
    ]);
    expect(report.files.find((f) => f.rootFile)?.absolutePath).toBe(join(tmp, "catalog.xml"));
    for (const file of report.files) {
      expect(isAbsolute(file.absolutePath)).toBe(true);
      expect(existsSync(file.absolutePath)).toBe(true);
      expect(file.content).toBeUndefined();
    }
    expect(compileReportExitCode(report)).toBe(0);
    expect(formatCompileReport(report).at(-1)?.text).toBe(
      "Compilation succeeded. Wrote 3 file(s) to schemas-out/ and catalog.xml",
    );
  });

  it("write:false writes nothing and returns content", async () => {
    declareTargets(tmp, ["@blockml/xsd-target"]);
    const report = await compileProject({
      rootDir: tmp,
      target: "xsd",
      outDir: "schemas-out",
      libraries: [CORE_LIBRARY],
    });

    expect(report.success).toBe(true);
    expect(report.written).toBe(false);
    expect(report.files).toHaveLength(4);
    for (const file of report.files) {
      expect(existsSync(file.absolutePath)).toBe(false);
      expect(file.content).toMatch(/^<\?xml|^</);
    }
    expect(existsSync(join(tmp, "schemas-out"))).toBe(false);
  });

  it("tags origins: validate for the host document, target for render diagnostics", async () => {
    const src = join(tmp, "src");
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, "Host.bml"), block("com.test.r", "Host", EMBEDDED), "utf8");
    writeFileSync(join(src, "Broken.bml"), "<block", "utf8");
    declareTargets(tmp, ["@blockml/fatblock-target"]);

    const report = await compileProject({
      rootDir: tmp,
      target: "fatblock",
      file: "src/Host.bml",
      src: "src",
      write: true,
    });

    expect(report.success).toBe(false);
    expect(compileReportExitCode(report)).toBe(1);
    expect(report.files).toEqual([]);
    const fatblock = report.diagnostics.find(
      (d) => d.code === "BML_FATBLOCK_HOST_HAS_EMBEDDED_BLOCKS",
    );
    expect(fatblock?.origin).toBe("target");
    expect(report.diagnostics.find((d) => d.source.file.endsWith("Broken.bml"))?.origin).toBe(
      "bootstrap",
    );
    for (const d of report.diagnostics) {
      expect(d.origin).toBeDefined();
      expect(isAbsolute(d.source.file) || d.source.file.startsWith("<")).toBe(true);
    }
  });

  it("tags configuration errors with origin cli and exit code 2", async () => {
    declareTargets(tmp, ["@blockml/xsd-target"]);
    const report = await compileProject({ rootDir: tmp, target: "nope" });
    expect(report.success).toBe(false);
    expect(report.diagnostics).toEqual([
      expect.objectContaining({
        code: "BML_CLI_UNKNOWN_TARGET",
        origin: "cli",
        severity: "error",
        source: { file: tmp, line: 1, column: 1 },
      }),
    ]);
    expect(compileReportExitCode(report)).toBe(2);
  });

  it("appendReportDiagnostics adds host diagnostics without mutating the report", () => {
    const report: CompileReport = {
      success: true,
      target: "custom",
      rootDir: tmp,
      written: false,
      diagnostics: [],
      files: [],
    };
    const next = appendReportDiagnostics(report, [
      {
        severity: "error",
        code: "MB_PART_INVALID",
        message: "invalid part",
        source: { file: "parts/Brick.bml", line: 3, column: 1 },
        origin: "target",
      },
    ]);
    expect(report.diagnostics).toEqual([]);
    expect(next.success).toBe(false);
    expect(next.diagnostics[0]?.source.file).toBe(join(tmp, "parts/Brick.bml"));
    expect(compileReportExitCode(next)).toBe(1);
  });

  it("validateProject tags validate diagnostics and counts blocks", () => {
    const src = join(tmp, "blocks");
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, "Ok.bml"), block("com.test.v", "Ok"), "utf8");
    writeFileSync(
      join(src, "Bad.bml"),
      block("com.test.v", "Bad").replace("core:Block", "core:NoSuchType"),
      "utf8",
    );

    const report = validateProject({ rootDir: tmp, libraries: [CORE_LIBRARY] });
    expect(report.blocksTested).toBeGreaterThanOrEqual(2);
    expect(report.success).toBe(false);
    expect(report.blocksWithErrors).toBe(1);
    const bad = report.diagnostics.filter((d) => d.severity === "error");
    expect(bad.length).toBeGreaterThan(0);
    for (const d of bad) {
      expect(d.source.file).toBe(join(src, "Bad.bml"));
      expect(d.origin).toBe("validate");
    }
    expect(bad.map((d) => d.code)).toContain("BML_UNKNOWN_BASE_TYPE");
    expect(validateReportExitCode(report)).toBe(1);
  });
});

describe("runCli --json", () => {
  const tmp = join(import.meta.dirname, ".tmp-cli-json");

  beforeEach(() => {
    clearTargets();
    resetBootstrapTargets();
    mkdirSync(tmp, { recursive: true });
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
    clearTargets();
    resetBootstrapTargets();
  });

  it("compile prints one CompileReport on success", async () => {
    declareTargets(tmp, ["@blockml/xsd-target"]);
    const { code, stderr } = await runCli(
      ["compile", "xsd", "--out", "schemas-out", "--libraries", CORE_LIBRARY, "--json"],
      tmp,
    );
    expect(code, stderr).toBe(0);
    const report = parseSingleJson<CompileReport>(stderr);
    expect(report.success).toBe(true);
    expect(report.target).toBe("xsd");
    expect(report.written).toBe(true);
    expect(report.files).toHaveLength(4);
    expect(report.files.filter((f) => f.rootFile).map((f) => f.path)).toEqual(["catalog.xml"]);
    expect(stderr).not.toMatch(/Compilation succeeded/);
  });

  it("compile prints one CompileReport on exit 1", async () => {
    const src = join(tmp, "src");
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, "Host.bml"), block("com.test.j", "Host", EMBEDDED), "utf8");
    declareTargets(tmp, ["@blockml/fatblock-target"]);

    const { code, stderr } = await runCli(
      ["compile", "src/Host.bml", "fatblock", "--src", "src", "--json"],
      tmp,
    );
    expect(code).toBe(1);
    const report = parseSingleJson<CompileReport>(stderr);
    expect(report.success).toBe(false);
    expect(report.written).toBe(false);
    expect(report.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "BML_FATBLOCK_HOST_HAS_EMBEDDED_BLOCKS",
        origin: "target",
        source: expect.objectContaining({ file: join(src, "Host.bml") }),
      }),
    );
  });

  it("compile prints one CompileReport on exit 2 (usage and configuration)", async () => {
    declareTargets(tmp, ["@blockml/fatblock-target"]);
    const cases: Array<[string[], string]> = [
      [["compile", "--json"], "BML_CLI_MISSING_TARGET"],
      [["compile", "nope", "--json"], "BML_CLI_UNKNOWN_TARGET"],
      [["compile", "fatblock", "--json"], "BML_CLI_MISSING_HOST_FILE"],
      [["compile", "missing/Host.bml", "fatblock", "--src", "src", "--json"], "BML_CLI_FILE_NOT_FOUND"],
    ];
    for (const [argv, expectedCode] of cases) {
      clearTargets();
      resetBootstrapTargets();
      const { code, stderr } = await runCli(argv, tmp);
      expect(code, argv.join(" ")).toBe(2);
      const report = parseSingleJson<CompileReport>(stderr);
      expect(report.success).toBe(false);
      expect(report.files).toEqual([]);
      expect(report.diagnostics).toEqual([
        expect.objectContaining({ code: expectedCode, origin: "cli", severity: "error" }),
      ]);
      expect(stderr).not.toMatch(/Usage: blockml/);
    }
  });

  it("compile --per-package --json prints one PerPackageCompileReport", async () => {
    writeFileSync(
      join(tmp, "package.json"),
      JSON.stringify({ name: "ws", blockml: { library: "./blocks/root/Library.bml" } }),
      "utf8",
    );
    writeLibrary(join(tmp, "blocks", "root"), "com.test.root", "RootPeer");
    const alpha = join(tmp, "packages", "alpha");
    mkdirSync(alpha, { recursive: true });
    writeFileSync(
      join(alpha, "package.json"),
      JSON.stringify({ name: "alpha", blockml: { library: "./blocks/lib/Library.bml" } }),
      "utf8",
    );
    writeLibrary(join(alpha, "blocks", "lib"), "com.test.alpha", "AlphaPeer");
    declareTargets(tmp, ["@blockml/fatblock-target"]);

    const { code, stderr } = await runCli(["compile", "fatblock", "--per-package", "--json"], tmp);
    expect(code, stderr).toBe(0);
    const report = parseSingleJson<PerPackageCompileReport>(stderr);
    expect(report.success).toBe(true);
    expect(report.target).toBe("fatblock");
    expect(report.diagnostics).toEqual([]);
    expect(report.packages.map((p) => p.package).sort()).toEqual([".", "packages/alpha"]);
    for (const pkg of report.packages) {
      expect(isAbsolute(pkg.packageDir)).toBe(true);
      expect(pkg.report.success).toBe(true);
      expect(pkg.report.files).toHaveLength(1);
      expect(existsSync(pkg.report.files[0]!.absolutePath)).toBe(true);
    }
    expect(report.packages.flatMap((p) => p.report.files.map((f) => f.absolutePath)).sort()).toEqual([
      join(tmp, "com.test.alpha.Library.fat.bml"),
      join(tmp, "com.test.root.Library.fat.bml"),
    ]);
  });

  it("compile --per-package --json reports usage errors in the per-package shape", async () => {
    declareTargets(tmp, ["@blockml/fatblock-target"]);
    const { code, stderr } = await runCli(
      ["compile", "src/Host.bml", "fatblock", "--per-package", "--json"],
      tmp,
    );
    expect(code).toBe(2);
    const report = parseSingleJson<PerPackageCompileReport>(stderr);
    expect(report).toEqual({
      success: false,
      target: "fatblock",
      diagnostics: [expect.objectContaining({ code: "BML_CLI_USAGE", origin: "cli" })],
      packages: [],
    });
  });

  it("validate --json prints one ValidateReport for the default variant", async () => {
    const src = join(tmp, "blocks");
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, "Ok.bml"), block("com.test.v", "Ok"), "utf8");

    const { code, stderr } = await runCli(
      ["validate", "--libraries", CORE_LIBRARY, "--json", "--verbose"],
      tmp,
    );
    const report = parseSingleJson<ValidateReport>(stderr);
    expect(Object.keys(report).sort()).toEqual([
      "blocksTested",
      "blocksWithErrors",
      "diagnostics",
      "success",
    ]);
    expect(report.blocksTested).toBeGreaterThanOrEqual(1);
    expect(code).toBe(report.success ? 0 : 1);
    expect(stderr).not.toMatch(/srcDir:|Validation (succeeded|failed)/);
  });

  it("validate --json covers a single file, --all, and exit 1", async () => {
    const src = join(tmp, "blocks");
    mkdirSync(src, { recursive: true });
    writeFileSync(
      join(src, "Bad.bml"),
      block("com.test.v", "Bad").replace("core:Block", "core:NoSuchType"),
      "utf8",
    );

    const single = await runCli(
      ["validate", "blocks/Bad.bml", "--libraries", CORE_LIBRARY, "--json"],
      tmp,
    );
    expect(single.code).toBe(1);
    const singleReport = parseSingleJson<ValidateReport>(single.stderr);
    expect(singleReport).toMatchObject({ success: false, blocksTested: 1, blocksWithErrors: 1 });
    expect(singleReport.diagnostics.some((d) => d.severity === "error" && d.origin === "validate")).toBe(
      true,
    );

    const all = await runCli(["validate", "--all", "--libraries", CORE_LIBRARY, "--json"], tmp);
    expect(all.code).toBe(1);
    const allReport = parseSingleJson<ValidateReport>(all.stderr);
    expect(allReport.blocksTested).toBeGreaterThan(singleReport.blocksTested);
  });

  it("validate --json reports usage errors with exit 2", async () => {
    const both = await runCli(["validate", "x.bml", "--all", "--json"], tmp);
    expect(both.code).toBe(2);
    expect(parseSingleJson<ValidateReport>(both.stderr)).toEqual({
      success: false,
      blocksTested: 0,
      blocksWithErrors: 0,
      diagnostics: [expect.objectContaining({ code: "BML_CLI_USAGE", origin: "cli" })],
    });

    const missing = await runCli(["validate", "missing.bml", "--json"], tmp);
    expect(missing.code).toBe(2);
    expect(parseSingleJson<ValidateReport>(missing.stderr).diagnostics).toEqual([
      expect.objectContaining({
        code: "BML_CLI_FILE_NOT_FOUND",
        source: expect.objectContaining({ file: join(tmp, "missing.bml") }),
      }),
    ]);
  });
});
