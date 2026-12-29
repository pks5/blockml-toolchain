import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveLibrarySeeds } from "@blockml/framework";
import { analyzeDocument } from "../src/language-service.js";
import {
  createWorkspace,
  invalidateWorkspace,
  isWorkspaceRefreshPath,
  loadBomConfig,
  loadPackageBlockmlLibrary,
  resolveBootstrapRoot,
  WATCH_GLOBS,
} from "../src/workspace.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const MEMBER_DEFINITION = "org.blockml.bml.definition.MemberDefinition";
const CORE_PACKAGE = join(ROOT, "node_modules/@blockml/core");
const BOM_PACKAGE = join(ROOT, "packages/bom");

describe("resolveBootstrapRoot", () => {
  it("finds monorepo root from a nested package directory", () => {
    expect(resolveBootstrapRoot(BOM_PACKAGE)).toBe(ROOT);
  });
});

describe("loadPackageBlockmlLibrary", () => {
  it("reads blockml.library from @blockml/core package.json", () => {
    expect(loadPackageBlockmlLibrary(CORE_PACKAGE)).toBe(
      "./blocks/org/blockml/bml/Library.bml",
    );
  });

  it("reads blockml.library from workspace packages", () => {
    expect(loadPackageBlockmlLibrary(BOM_PACKAGE)).toBe(
      "./blocks/org/blockml/bml/bom/Library.bml",
    );
  });
});

describe("library seeds", () => {
  it("keeps package identity when extras are also given", () => {
    const coreLib = join(CORE_PACKAGE, "blocks/org/blockml/bml/Library.bml");
    const seeds = resolveLibrarySeeds(BOM_PACKAGE, [coreLib]);
    expect(seeds.some((p) => p.replaceAll("\\", "/").endsWith("/bom/Library.bml"))).toBe(
      true,
    );
    expect(seeds.some((p) => p.replaceAll("\\", "/").endsWith("/bml/Library.bml"))).toBe(
      true,
    );
    expect(seeds.length).toBeGreaterThanOrEqual(2);
  });
});

describe("createWorkspace", () => {
  it("defaults srcDir to blocks when package.json omits blockml.srcDir", () => {
    const workspace = createWorkspace(BOM_PACKAGE);
    expect(workspace.config.srcDir).toBe("blocks");
  });

  it("bootstraps @blockml/core types when the core package is the workspace root", () => {
    const workspace = createWorkspace(CORE_PACKAGE);
    expect(workspace.registry.has(MEMBER_DEFINITION)).toBe(true);
    expect(workspace.bootstrapDiagnostics).toEqual([]);
  });

  it("bootstraps core types from a nested package via dependency walk-up", () => {
    const workspace = createWorkspace(BOM_PACKAGE);
    expect(workspace.registry.has(MEMBER_DEFINITION)).toBe(true);
    expect(workspace.bootstrapDiagnostics).toEqual([]);
  });

  it("bootstraps local BOM blocks from the monorepo package workspace", () => {
    const workspace = createWorkspace(BOM_PACKAGE);
    expect(workspace.registry.has("org.blockml.bml.bom.member.MemberDefinition")).toBe(
      true,
    );
  });

  it("bootstraps workspace library deps when the monorepo root is the workspace", () => {
    const workspace = createWorkspace(ROOT);
    expect(workspace.registry.has("org.blockml.bml.bom.member.MemberDefinition")).toBe(
      true,
    );
    expect(workspace.registry.has(MEMBER_DEFINITION)).toBe(true);
  });
});

describe("isWorkspaceRefreshPath", () => {
  it("accepts BML files, package.json, and package-lock.json", () => {
    expect(isWorkspaceRefreshPath("/proj/blocks/Foo.bml")).toBe(true);
    expect(isWorkspaceRefreshPath("/proj/package.json")).toBe(true);
    expect(isWorkspaceRefreshPath("/proj/package-lock.json")).toBe(true);
    expect(WATCH_GLOBS).toEqual(["**/*.bml", "**/package.json", "**/package-lock.json"]);
  });

  it("ignores a leftover blockml.config.json", () => {
    expect(isWorkspaceRefreshPath("/proj/blockml.config.json")).toBe(false);
  });
});

describe("loadBomConfig", () => {
  const TMP = join(import.meta.dirname, ".tmp-load-bom-config");

  afterEach(() => {
    invalidateWorkspace(TMP);
    rmSync(TMP, { recursive: true, force: true });
  });

  it("reads package.json blockml and ignores a malformed blockml.config.json", () => {
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(join(TMP, "model"), { recursive: true });
    writeFileSync(
      join(TMP, "package.json"),
      JSON.stringify({ name: "lsp-cfg", blockml: { srcDir: "model", extraLibraries: ["./x/Library.bml"] } }),
    );
    writeFileSync(join(TMP, "blockml.config.json"), "{ not json");

    expect(loadBomConfig(TMP)).toEqual({ srcDir: "model", libraries: ["./x/Library.bml"] });
    expect(() => createWorkspace(TMP)).not.toThrow();
  });

  it("rejects unrelated files and node_modules paths", () => {
    expect(isWorkspaceRefreshPath("/proj/src/index.ts")).toBe(false);
    expect(isWorkspaceRefreshPath("/proj/yarn.lock")).toBe(false);
    expect(isWorkspaceRefreshPath("/proj/pnpm-lock.yaml")).toBe(false);
    expect(isWorkspaceRefreshPath("/proj/npm-shrinkwrap.json")).toBe(false);
    expect(
      isWorkspaceRefreshPath("/proj/node_modules/@blockml/core/blocks/Foo.bml"),
    ).toBe(false);
    expect(
      isWorkspaceRefreshPath("/proj/node_modules/pkg/package-lock.json"),
    ).toBe(false);
  });
});

describe("stale TypeRegistry after npm libraries appear", () => {
  const TMP = join(tmpdir(), "blockml-lsp-stale-registry");
  const README = join(TMP, "blocks/com/acme/bml/README.bml");

  afterEach(() => {
    invalidateWorkspace(TMP);
    rmSync(TMP, { recursive: true, force: true });
  });

  function scaffoldWithoutLibraries(): string {
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(join(TMP, "blocks/com/acme/bml"), { recursive: true });
    writeFileSync(
      join(TMP, "package.json"),
      JSON.stringify({
        name: "acme",
        dependencies: { "@blockml/core": "^1.4.7" },
        blockml: { library: "./blocks/com/acme/bml/Library.bml" },
      }),
    );
    writeFileSync(
      join(TMP, "blocks/com/acme/bml/Library.bml"),
      `<acme:Library xmlns="http://blockml.org/bml"
  xmlns:acme="com.acme.bml"
  xmlns:blockml="org.blockml.bml"
  xmlns:core="org.blockml.bml.core">

  <baseType>
    core:BlockLibrary
  </baseType>
  <is>
    The com.acme.bml project library catalog
  </is>
  <aggregations>
    <readMe override="true">
      <composition>
        <acme:README />
      </composition>
    </readMe>
    <dependencies override="true">
      <composition>
        <blockml:Library />
      </composition>
    </dependencies>
  </aggregations>
</acme:Library>
`,
    );
    const readme = `<acme:README xmlns="http://blockml.org/bml"
  xmlns:acme="com.acme.bml"
  xmlns:core="org.blockml.bml.core">

  <baseType>
    core:ReadMe
  </baseType>
  <is>
    Reading entry for the com.acme.bml project library
  </is>
</acme:README>
`;
    writeFileSync(README, readme);
    return readme;
  }

  function installCoreLibrary(): void {
    mkdirSync(join(TMP, "node_modules/@blockml"), { recursive: true });
    symlinkSync(CORE_PACKAGE, join(TMP, "node_modules/@blockml/core"));
  }

  function errorCodes(workspace: ReturnType<typeof createWorkspace>, text: string): string[] {
    const result = analyzeDocument(text, README, workspace);
    return [...workspace.bootstrapDiagnostics, ...result.diagnostics]
      .filter((d) => d.severity === "error")
      .map((d) => d.code);
  }

  it("stays red until invalidate rebuilds after libraries appear", () => {
    const text = scaffoldWithoutLibraries();
    const before = createWorkspace(TMP);
    expect(before.registry.has("org.blockml.bml.core.ReadMe")).toBe(false);
    expect(errorCodes(before, text)).toContain("BML_UNKNOWN_BASE_TYPE");

    installCoreLibrary();
    const cached = createWorkspace(TMP);
    expect(cached).toBe(before);
    expect(cached.registry.has("org.blockml.bml.core.ReadMe")).toBe(false);
    expect(errorCodes(cached, text)).toContain("BML_UNKNOWN_BASE_TYPE");

    invalidateWorkspace(TMP);
    const rebuilt = createWorkspace(TMP);
    expect(rebuilt).not.toBe(before);
    expect(rebuilt.registry.has("org.blockml.bml.core.ReadMe")).toBe(true);
    expect(errorCodes(rebuilt, text)).toEqual([]);
  });
});

describe("invalidateWorkspace", () => {
  it("drops the cached workspace so createWorkspace rebuilds", () => {
    const first = createWorkspace(BOM_PACKAGE);
    const cached = createWorkspace(BOM_PACKAGE);
    expect(cached).toBe(first);
    invalidateWorkspace(BOM_PACKAGE);
    const rebuilt = createWorkspace(BOM_PACKAGE);
    expect(rebuilt).not.toBe(first);
    expect(rebuilt.registry.has("org.blockml.bml.bom.member.MemberDefinition")).toBe(
      true,
    );
  });
});
