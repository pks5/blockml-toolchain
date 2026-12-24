import { describe, expect, it, beforeEach, beforeAll, afterEach } from "vitest";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BomDocument, Diagnostic } from "@blockml/bom";
import { parse } from "@blockml/parser";
import {
  bootstrapTypeRegistry,
  defaultBootstrapPaths,
  TypeRegistry,
} from "@blockml/framework";
import {
  clearTargets,
  compileBomToOutput,
  compileBmlToBom,
  compileBmlToOutput,
  compileToOutput,
  registerTarget,
  resolveScope,
  scopeAccepts,
  validateRegistryDocuments,
} from "../src/index.js";
import type {
  CompileBomOptions,
  RenderContext,
  RenderOutput,
  RenderTarget,
} from "../src/index.js";

class MockTarget implements RenderTarget {
  readonly name = "mock";
  readonly accepts = ["library", "corpus", "auto"] as const;

  render(_request: unknown, ctx: RenderContext): RenderOutput {
    return {
      files: [
        {
          path: "mock.txt",
          content: `keys:${ctx.session.typeRegistry.size()}`,
        },
      ],
    };
  }
}

class DocumentMockTarget implements RenderTarget {
  readonly name = "doc-mock";
  readonly accepts = ["document"] as const;
  lastSourceFilePath = "";

  render(_request: unknown, ctx: RenderContext): RenderOutput {
    this.lastSourceFilePath = ctx.session.sourceFilePath;
    return {
      files: [
        {
          path: "out.txt",
          content: `keys:${ctx.session.typeRegistry.size()}|src:${ctx.session.sourceFilePath}`,
        },
      ],
    };
  }
}

function minimalBom(filePath = "Host.bml"): BomDocument {
  return {
    kind: "block",
    source: { filePath, format: "xml" },
    block: {
      name: "Host",
      type: "com.test.Host",
      version: "0.1.0",
      members: [],
      subBlocks: [],
      embeddedBlocks: [],
      compositions: [],
    },
  };
}

describe("resolveScope", () => {
  it("resolves auto from libraries", () => {
    const { resolved } = resolveScope(
      { kind: "auto" },
      { libraries: ["lib/Library.bml"] },
    );
    expect(resolved?.kind).toBe("library");
    expect(resolved?.libraries).toEqual(["lib/Library.bml"]);
  });

  it("reports empty auto scope", () => {
    const { resolved, diagnostics } = resolveScope({ kind: "auto" }, {});
    expect(resolved).toBeNull();
    expect(diagnostics.some((d) => d.code === "BML_COMPILE_SCOPE_EMPTY")).toBe(true);
  });

  it("resolves a document scope", () => {
    const document = minimalBom();
    expect(resolveScope({ kind: "document", document })).toEqual({
      resolved: { kind: "document", document },
      diagnostics: [],
    });
  });

  it("prefers explicit scope entries over config hints", () => {
    const hints = { libraries: ["hint/Library.bml"], roots: ["hint"] };
    expect(resolveScope({ kind: "library", libraries: ["own/Library.bml"] }, hints).resolved).toEqual({
      kind: "library",
      libraries: ["own/Library.bml"],
    });
    expect(resolveScope({ kind: "library" }, hints).resolved).toEqual({
      kind: "library",
      libraries: ["hint/Library.bml"],
    });
    expect(resolveScope({ kind: "corpus", roots: ["own"] }, hints).resolved).toEqual({
      kind: "corpus",
      roots: ["own"],
    });
    expect(resolveScope({ kind: "corpus" }, hints).resolved).toEqual({
      kind: "corpus",
      roots: ["hint"],
    });
  });

  it("resolves auto to corpus when only roots are known", () => {
    expect(resolveScope({ kind: "auto" }, { roots: ["blocks"] }).resolved).toEqual({
      kind: "corpus",
      roots: ["blocks"],
    });
    expect(resolveScope({ kind: "auto", libraries: [] }, { roots: ["blocks"] }).resolved?.kind).toBe(
      "corpus",
    );
  });

  it.each([
    { scope: { kind: "document" as const }, message: "Document scope requires scope.document" },
    { scope: { kind: "library" as const }, message: "Library scope requires libraries[]" },
    { scope: { kind: "corpus" as const }, message: "Corpus scope requires roots[]" },
    { scope: { kind: "auto" as const }, message: "Auto scope resolution found no libraries or roots" },
  ])("reports an empty $scope.kind scope at the root dir", ({ scope, message }) => {
    expect(resolveScope(scope, { rootDir: "/project" })).toEqual({
      resolved: null,
      diagnostics: [
        {
          severity: "error",
          code: "BML_COMPILE_SCOPE_EMPTY",
          message,
          source: { file: "/project", line: 1, column: 1 },
        },
      ],
    });
  });

  it("reports empty scopes at <config> without a root dir", () => {
    const { diagnostics } = resolveScope({ kind: "library", libraries: [] });
    expect(diagnostics[0]?.source?.file).toBe("<config>");
  });
});

describe("scopeAccepts", () => {
  it("accepts library for blockdoc-like target", () => {
    expect(scopeAccepts("library", ["library", "corpus", "auto"])).toBe(true);
  });

  it("rejects document for library-only target", () => {
    expect(scopeAccepts("document", ["library", "corpus", "auto"])).toBe(false);
  });

  it("lets auto stand for library and corpus but not document", () => {
    expect(scopeAccepts("library", ["auto"])).toBe(true);
    expect(scopeAccepts("corpus", ["auto"])).toBe(true);
    expect(scopeAccepts("document", ["auto"])).toBe(false);
    expect(scopeAccepts("document", ["document"])).toBe(true);
    expect(scopeAccepts("corpus", ["library"])).toBe(false);
  });
});

describe("registerTarget", () => {
  beforeEach(() => {
    clearTargets();
  });

  it("throws when name is empty", () => {
    expect(() =>
      registerTarget({
        name: "",
        accepts: ["document"],
        render: () => ({ files: [] }),
      }),
    ).toThrow(/name must be a non-empty string/);
  });

  it("throws when accepts is empty", () => {
    expect(() =>
      registerTarget({
        name: "x",
        accepts: [],
        render: () => ({ files: [] }),
      }),
    ).toThrow(/accepts must be a non-empty array/);
  });

  it("throws when accepts has invalid kind", () => {
    expect(() =>
      registerTarget({
        name: "x",
        accepts: ["nope" as "document"],
        render: () => ({ files: [] }),
      }),
    ).toThrow(/invalid accepts value/);
  });
});

describe("compileToOutput", () => {
  beforeEach(() => {
    clearTargets();
  });

  it("returns BML_UNKNOWN_TARGET when target is missing", () => {
    const result = compileToOutput(
      { scope: { kind: "auto", libraries: ["x/Library.bml"] } },
      "missing",
    );
    expect(result.success).toBe(false);
    expect(result.diagnostics.some((d) => d.code === "BML_UNKNOWN_TARGET")).toBe(true);
  });

  it("returns BML_TARGET_SCOPE_MISMATCH for document scope on library target", () => {
    registerTarget(new MockTarget());
    const result = compileToOutput(
      {
        scope: {
          kind: "document",
          document: { source: "<block></block>", filePath: "x.bml" },
        },
      },
      "mock",
    );
    expect(result.success).toBe(false);
    expect(result.diagnostics.some((d) => d.code === "BML_TARGET_SCOPE_MISMATCH")).toBe(
      true,
    );
  });

  it("stops with the scope diagnostic when the scope is empty", () => {
    registerTarget(new MockTarget());
    const result = compileToOutput({ scope: { kind: "corpus" } }, "mock", {}, { rootDir: "/p" });
    expect(result).toEqual({
      output: null,
      success: false,
      diagnostics: [expect.objectContaining({ code: "BML_COMPILE_SCOPE_EMPTY" })],
    });
  });
});

describe("compileToOutput rendering", () => {
  const TMP = join(import.meta.dirname, ".tmp-compile-to-output");

  class SessionTarget implements RenderTarget {
    readonly name = "session";
    readonly accepts = ["document", "library", "corpus"] as const;
    session: RenderContext["session"] | undefined;
    request: unknown;

    validateRequest(): Diagnostic[] {
      return [
        {
          severity: "warning",
          code: "BML_SESSION_REQUEST",
          message: "checked",
          source: { file: "<request>", line: 1, column: 1 },
        },
      ];
    }

    render(request: unknown, ctx: RenderContext): RenderOutput {
      this.request = request;
      this.session = ctx.session;
      return { files: [{ path: "keys.json", content: JSON.stringify(ctx.session.typeRegistry.keys()) }] };
    }
  }

  function block(ns: string, name: string, baseType = "core:Block"): string {
    return [
      `<block xmlns="http://blockml.org/bml" xmlns:core="org.blockml.bml.core" xmlns:t="${ns}">`,
      `  <name>${name}</name>`,
      `  <type>t:${name}</type>`,
      `  <baseType>${baseType}</baseType>`,
      `  <is>${name}</is>`,
      `</block>`,
    ].join("\n");
  }

  let target: SessionTarget;

  beforeEach(() => {
    clearTargets();
    target = new SessionTarget();
    registerTarget(target);
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(join(TMP, "blocks/com/test/lib"), { recursive: true });
    writeFileSync(join(TMP, "package.json"), JSON.stringify({ name: "compile-to-output-fixture" }));
    writeFileSync(
      join(TMP, "blocks/com/test/lib/Library.bml"),
      block("com.test.lib", "Library", "core:BlockLibrary"),
    );
    writeFileSync(join(TMP, "blocks/com/test/lib/Peer.bml"), block("com.test.lib", "Peer"));
  });

  afterEach(() => {
    rmSync(TMP, { recursive: true, force: true });
    clearTargets();
  });

  it("compiles a BML document into the given registry and renders it", () => {
    const registry = new TypeRegistry();
    const result = compileBmlToOutput(
      { source: block("com.test.doc", "Solo"), filePath: "Solo.bml" },
      "session",
      { typeRegistry: registry, outputBasePath: "out", targetOptions: { flag: true } },
    );
    expect(result.output?.files[0]?.path).toBe("keys.json");
    expect(registry.get("com.test.doc.Solo")).toBeDefined();
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: "BML_SESSION_REQUEST" }));
    expect(target.session).toMatchObject({
      targetName: "session",
      scopeKind: "document",
      sourceFilePath: "Solo.bml",
      outputBasePath: "out",
    });
  });

  it("bootstraps a library scope without a host registry", () => {
    const library = join(TMP, "blocks/com/test/lib/Library.bml");
    const result = compileToOutput({ scope: { kind: "library", libraries: [library] } }, "session", {
      rootDir: TMP,
    });
    expect(JSON.parse(result.output?.files[0]?.content ?? "[]")).toContain("com.test.lib.Library");
    expect(target.session).toMatchObject({ scopeKind: "library", libraryPaths: [library] });
  });

  it("bootstraps a corpus from config hint roots", () => {
    const roots = [join(TMP, "blocks")];
    const result = compileToOutput({ scope: { kind: "auto" } }, "session", {}, { rootDir: TMP, roots });
    const keys = JSON.parse(result.output?.files[0]?.content ?? "[]") as string[];
    expect(keys).toEqual(expect.arrayContaining(["com.test.lib.Library", "com.test.lib.Peer"]));
    expect(target.session).toMatchObject({ scopeKind: "corpus", corpusRoots: roots });
  });

  it("renders library and corpus scopes from a host registry without bootstrapping", () => {
    const registry = new TypeRegistry();
    registry.register(minimalBom("pkg/Host.bml"));
    for (const scope of [
      { kind: "library" as const, libraries: ["unused/Library.bml"] },
      { kind: "corpus" as const, roots: ["unused"] },
    ]) {
      const result = compileToOutput({ scope }, "session", { typeRegistry: registry, rootDir: TMP });
      expect(JSON.parse(result.output?.files[0]?.content ?? "[]")).toEqual(["com.test.Host"]);
      expect(result.diagnostics.map((d) => d.code)).toEqual(["BML_SESSION_REQUEST"]);
      expect(result.success).toBe(true);
    }
  });

  it("tags diagnostic origins where they arise", () => {
    const origins = (diagnostics: Diagnostic[]) =>
      Object.fromEntries(diagnostics.map((d) => [d.code, d.origin]));

    const document = compileBmlToOutput(
      { source: block("com.test.doc", "Solo", "core:NoSuchType"), filePath: "Solo.bml" },
      "session",
      { typeRegistry: new TypeRegistry() },
    );
    expect(origins(document.diagnostics)).toMatchObject({
      BML_UNKNOWN_BASE_TYPE: "validate",
      BML_SESSION_REQUEST: "target",
    });

    writeFileSync(join(TMP, "blocks/com/test/lib/Broken.bml"), "<block");
    const corpus = compileToOutput(
      { scope: { kind: "corpus", roots: [join(TMP, "blocks")] } },
      "session",
      { rootDir: TMP },
    );
    const broken = corpus.diagnostics.filter((d) => d.source.file.endsWith("Broken.bml"));
    expect(broken.length).toBeGreaterThan(0);
    expect(broken.every((d) => d.origin === "bootstrap")).toBe(true);

    const empty = compileToOutput({ scope: { kind: "corpus" } }, "session", {}, { rootDir: TMP });
    expect(empty.diagnostics).toEqual([
      expect.objectContaining({ code: "BML_COMPILE_SCOPE_EMPTY", origin: "cli" }),
    ]);
    const unknown = compileToOutput({ scope: { kind: "corpus", roots: ["x"] } }, "missing");
    expect(unknown.diagnostics).toEqual([
      expect.objectContaining({ code: "BML_UNKNOWN_TARGET", origin: "cli" }),
    ]);
  });

  it("keeps an origin a target already set", () => {
    clearTargets();
    registerTarget({
      name: "preset",
      accepts: ["document"],
      render: () => ({
        files: [{ path: "x.txt", content: "x" }],
        diagnostics: [
          {
            severity: "warning",
            code: "BML_PRESET",
            message: "preset",
            source: { file: "<memory>", line: 1, column: 1 },
            origin: "cli",
          },
        ],
      }),
    });
    const result = compileBmlToOutput(
      { source: block("com.test.doc", "Solo"), filePath: "Solo.bml" },
      "preset",
      { typeRegistry: new TypeRegistry() },
    );
    expect(result.diagnostics.find((d) => d.code === "BML_PRESET")?.origin).toBe("cli");
  });
});

describe("compileBomToOutput", () => {
  beforeEach(() => {
    clearTargets();
  });

  it("returns BML_MISSING_TYPE_REGISTRY when typeRegistry is absent", () => {
    registerTarget(new DocumentMockTarget());
    const result = compileBomToOutput(minimalBom(), "doc-mock", {
      typeRegistry: undefined,
    } as unknown as CompileBomOptions);
    expect(result.success).toBe(false);
    expect(result.output).toBeNull();
    expect(
      result.diagnostics.some((d) => d.code === "BML_MISSING_TYPE_REGISTRY"),
    ).toBe(true);
  });

  it("renders with host registry without re-parse", () => {
    const target = new DocumentMockTarget();
    registerTarget(target);
    const registry = new TypeRegistry();
    const doc = minimalBom("pkg/Host.bml");
    registry.register(doc);

    const result = compileBomToOutput(doc, "doc-mock", { typeRegistry: registry });
    expect(result.success).toBe(true);
    expect(result.output?.files[0]?.content).toContain("keys:1");
    expect(result.output?.files[0]?.content).toContain("src:pkg/Host.bml");
    expect(target.lastSourceFilePath).toBe("pkg/Host.bml");
  });

  it("returns BML_TARGET_SCOPE_MISMATCH when target rejects document", () => {
    registerTarget(new MockTarget());
    const registry = new TypeRegistry();
    const result = compileBomToOutput(minimalBom(), "mock", {
      typeRegistry: registry,
    });
    expect(result.success).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "BML_TARGET_SCOPE_MISMATCH"),
    ).toBe(true);
  });

  it("returns BML_UNKNOWN_TARGET when target is missing", () => {
    const registry = new TypeRegistry();
    const result = compileBomToOutput(minimalBom(), "missing", {
      typeRegistry: registry,
    });
    expect(result.success).toBe(false);
    expect(result.diagnostics.some((d) => d.code === "BML_UNKNOWN_TARGET")).toBe(true);
  });

  it("sets success false when target output.diagnostics contain errors", () => {
    class DiagnosticTarget implements RenderTarget {
      readonly name = "diag-mock";
      readonly accepts = ["document"] as const;

      render(): RenderOutput {
        return {
          files: [{ path: "out.txt", content: "x" }],
          diagnostics: [
            {
              severity: "error",
              code: "BML_TARGET_RENDER",
              message: "render failed",
              source: { file: "out.txt", line: 1, column: 1 },
            },
          ],
        };
      }
    }

    registerTarget(new DiagnosticTarget());
    const registry = new TypeRegistry();
    const doc = minimalBom("pkg/Host.bml");
    registry.register(doc);

    const result = compileBomToOutput(doc, "diag-mock", { typeRegistry: registry });
    expect(result.success).toBe(false);
    expect(result.diagnostics.some((d) => d.code === "BML_TARGET_RENDER")).toBe(true);
  });
});

describe("validateRegistryDocuments", () => {
  it("counts unique filePaths and documents with errors", () => {
    const registry = new TypeRegistry();
    const host = minimalBom("pkg/Host.bml");
    host.block.type = "com.test.Host";
    const peer = minimalBom("pkg/Peer.bml");
    peer.block.name = "Peer";
    peer.block.type = "com.test.Peer";
    registry.register(host);
    registry.register(peer);

    const result = validateRegistryDocuments(registry);
    expect(result.blocksTested).toBe(2);
    expect(result.blocksWithErrors).toBeGreaterThanOrEqual(0);
    expect(result.blocksWithErrors).toBeLessThanOrEqual(result.blocksTested);
    expect(Array.isArray(result.diagnostics)).toBe(true);
  });

  it("dedupes multiple FQNs from the same filePath", () => {
    const registry = new TypeRegistry();
    const doc = minimalBom("pkg/Host.bml");
    doc.block.subBlocks = [
      {
        name: "Child",
        type: "com.test.Child",
        version: "0.1.0",
        members: [],
        subBlocks: [],
        embeddedBlocks: [],
        compositions: [],
      },
    ];
    registry.register(doc);

    const result = validateRegistryDocuments(registry);
    expect(result.blocksTested).toBe(1);
  });

  it("filters to the given filePaths; empty array tests nothing", () => {
    const registry = new TypeRegistry();
    const host = minimalBom("pkg/Host.bml");
    host.block.type = "com.test.Host";
    const peer = minimalBom("pkg/Peer.bml");
    peer.block.name = "Peer";
    peer.block.type = "com.test.Peer";
    registry.register(host);
    registry.register(peer);

    const one = validateRegistryDocuments(registry, ["pkg/Host.bml"]);
    expect(one.blocksTested).toBe(1);

    const none = validateRegistryDocuments(registry, []);
    expect(none.blocksTested).toBe(0);
    expect(none.diagnostics).toEqual([]);
  });
});

const BOOL = "org.blockml.bml.type.Boolean";
const TEXT = "org.blockml.bml.type.Text";
const INT = "org.blockml.bml.type.Integer";
const NS = "com.blockml.test.members";

describe("compileBmlToBom instance scalars", () => {
  let registry: TypeRegistry;

  beforeAll(() => {
    const root = join(import.meta.dirname, "..", "..", "..");
    registry = bootstrapTypeRegistry(defaultBootstrapPaths(root), root).registry;
    const brick = [
      `<test:Brick xmlns="http://blockml.org/bml"`,
      ` xmlns:core="org.blockml.bml.core"`,
      ` xmlns:type="org.blockml.bml.type"`,
      ` xmlns:test="${NS}">`,
      `  <baseType>core:Block</baseType>`,
      `  <is>brick</is>`,
      `  <properties>`,
      `    <pillars type="type:Boolean" />`,
      `    <label type="type:Text" />`,
      `    <count type="type:Integer" />`,
      `  </properties>`,
      `</test:Brick>`,
    ].join("\n");
    const parsed = parse(brick, { filePath: "Brick.bml", continueOnError: true });
    expect(parsed.document).not.toBeNull();
    registry.register(parsed.document!);
  });

  it("stores boolean and number attributes as host values and leaves text text", () => {
    const source = [
      `<test:Use xmlns="http://blockml.org/bml"`,
      ` xmlns:core="org.blockml.bml.core"`,
      ` xmlns:test="${NS}">`,
      `  <baseType>core:Block</baseType>`,
      `  <is>use</is>`,
      `  <aggregations>`,
      `    <parts type="test:Brick">`,
      `      <composition>`,
      `        <test:Brick pillars="true" label="true" count="2" />`,
      `      </composition>`,
      `    </parts>`,
      `  </aggregations>`,
      `</test:Use>`,
    ].join("\n");
    const result = compileBmlToBom(
      { source, filePath: "Use.bml" },
      { typeRegistry: registry },
    );
    const errors = result.diagnostics.filter((d) => d.severity === "error");
    expect(errors, errors.map((d) => `${d.code} ${d.message}`).join("\n")).toEqual([]);
    const child = result.output?.block.compositions[0]?.children[0];
    expect(child?.kind).toBe("blockInstance");
    if (child?.kind !== "blockInstance") {
      return;
    }
    expect(child.instance.memberValues.pillars).toMatchObject({
      kind: "literal",
      value: true,
      typeFqn: BOOL,
    });
    expect(child.instance.memberValues.label).toMatchObject({
      kind: "literal",
      value: "true",
      typeFqn: TEXT,
    });
    expect(child.instance.memberValues.count).toMatchObject({
      kind: "literal",
      value: 2,
      typeFqn: INT,
    });
  });
});
