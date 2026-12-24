import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { bomEquals, type BomDocument, type PropertyDefinition } from "@blockml/bom";
import { parse } from "@blockml/parser";
import { blockInfoFor, blockModelFor, createWorkspace } from "../src/index.js";
import { workspaceWithOpenDocument, type WorkspaceState } from "../src/workspace.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const FIXTURE_ROOT = join(import.meta.dirname, "fixtures/workspace-scan");
const GOOD_PATH = join(FIXTURE_ROOT, "blocks/org/blockml/bml/lsptest/Good.bml");
const NS = "com.blockml.test.blockmodel";

function blockSource(
  name: string,
  options: { baseType?: string; contracts?: string[]; abstract?: boolean; properties?: string[] } = {},
): string {
  const lines = [
    '<block xmlns="http://blockml.org/bml"',
    ' xmlns:core="org.blockml.bml.core"',
    ' xmlns:type="org.blockml.bml.type"',
    ` xmlns:test="${NS}">`,
    `  <type>test:${name}</type>`,
  ];
  if (options.baseType) {
    lines.push(`  <baseType>${options.baseType}</baseType>`);
  }
  lines.push(`  <is>${name} fixture</is>`);
  if (options.abstract) {
    lines.push("  <abstract>true</abstract>");
  }
  if (options.contracts?.length) {
    lines.push("  <contracts>", ...options.contracts.map((c) => `    <${c} />`), "  </contracts>");
  }
  if (options.properties?.length) {
    lines.push("  <properties>", ...options.properties, "  </properties>");
  }
  lines.push("</block>");
  return lines.join("\n");
}

function withBlocks(workspace: WorkspaceState, sources: Record<string, string>): WorkspaceState {
  let scoped = workspace;
  for (const [name, source] of Object.entries(sources)) {
    const parsed = parse(source, { filePath: `${name}.bml`, continueOnError: true });
    expect(parsed.document, `${name} parses`).not.toBeNull();
    scoped = workspaceWithOpenDocument(scoped, parsed.document!);
  }
  return scoped;
}

const C_SOURCE = blockSource("C", {
  baseType: "core:Block",
  contracts: ["test:IShared"],
  properties: [
    '    <count type="type:Integer">',
    "      <value>5</value>",
    "    </count>",
  ],
});
const B_SOURCE = blockSource("B", {
  baseType: "test:C",
  contracts: ["test:IShared", "test:IParent"],
});
const A_SOURCE = blockSource("A", {
  baseType: "test:B",
  contracts: ["test:IOwn", "test:IParent"],
});
const CONTRACTS = {
  IShared: blockSource("IShared", { baseType: "core:Block" }),
  IParent: blockSource("IParent", { baseType: "core:Block" }),
  IOwn: blockSource("IOwn", { baseType: "core:Block" }),
};

function chainWorkspace(): WorkspaceState {
  return withBlocks(createWorkspace(ROOT), { ...CONTRACTS, C: C_SOURCE, B: B_SOURCE });
}

describe("blockInfoFor", () => {
  it("returns an empty chain for a block without baseType", () => {
    const info = blockInfoFor(blockSource("Root"), "/tmp/Root.bml", createWorkspace(ROOT));
    expect(info).toEqual({
      uri: pathToFileURL("/tmp/Root.bml").href,
      version: null,
      status: "ok",
      fqn: `${NS}.Root`,
      baseTypeChain: [],
      contracts: [],
      abstract: false,
    });
  });

  it("lists the baseType chain nearest ancestor first, without the block itself", () => {
    const info = blockInfoFor(A_SOURCE, "/tmp/A.bml", chainWorkspace());
    expect(info.status).toBe("ok");
    expect(info.fqn).toBe(`${NS}.A`);
    expect(info.baseTypeChain).toEqual([`${NS}.B`, `${NS}.C`, "org.blockml.bml.core.Block"]);
    expect(info.unresolvedBaseTypes).toBeUndefined();
  });

  it("collects contracts of the block and its ancestors without duplicates", () => {
    const info = blockInfoFor(A_SOURCE, "/tmp/A.bml", chainWorkspace());
    expect(info.contracts).toEqual([`${NS}.IOwn`, `${NS}.IParent`, `${NS}.IShared`]);
  });

  it("reports abstract blocks", () => {
    const info = blockInfoFor(
      blockSource("Abstract", { baseType: "core:Block", abstract: true }),
      "/tmp/Abstract.bml",
      createWorkspace(ROOT),
    );
    expect(info.abstract).toBe(true);
  });

  it("stops at an unknown baseType and reports it", () => {
    const source = blockSource("Orphan", { baseType: "test:Missing" });
    const info = blockInfoFor(source, "/tmp/Orphan.bml", createWorkspace(ROOT));
    expect(info.status).toBe("ok");
    expect(info.baseTypeChain).toEqual([]);
    expect(info.unresolvedBaseTypes).toEqual([`${NS}.Missing`]);

    const deep = blockInfoFor(
      blockSource("Child", { baseType: "test:Orphan" }),
      "/tmp/Child.bml",
      withBlocks(createWorkspace(ROOT), { Orphan: source }),
    );
    expect(deep.baseTypeChain).toEqual([`${NS}.Orphan`]);
    expect(deep.unresolvedBaseTypes).toEqual([`${NS}.Missing`]);
  });

  it("reflects the unsaved buffer instead of the file on disk", () => {
    const workspace = createWorkspace(FIXTURE_ROOT);
    const disk = readFileSync(GOOD_PATH, "utf8");
    expect(blockInfoFor(disk, GOOD_PATH, workspace).baseTypeChain).toEqual([
      "org.blockml.bml.core.Block",
    ]);

    const buffer = disk.replace("core:Block", "core:Capability");
    const info = blockInfoFor(buffer, GOOD_PATH, workspace, { uri: "file:///good", version: 7 });
    expect(info.uri).toBe("file:///good");
    expect(info.version).toBe(7);
    expect(info.baseTypeChain).toEqual([
      "org.blockml.bml.core.Capability",
      "org.blockml.bml.core.Block",
    ]);
  });

  it("returns parseError without throwing for unparsable text", () => {
    const info = blockInfoFor("this is not a bml document", "/tmp/Broken.bml", createWorkspace(ROOT));
    expect(info).toMatchObject({ status: "parseError", baseTypeChain: [], contracts: [] });
    expect(info.fqn).toBeUndefined();
  });

  it("keeps non-file paths as the uri", () => {
    const info = blockInfoFor(blockSource("Untitled"), "untitled:Untitled-1", createWorkspace(ROOT));
    expect(info.uri).toBe("untitled:Untitled-1");
    expect(info.status).toBe("ok");
  });
});

describe("blockModelFor", () => {
  it("returns parseError with error diagnostics in LSP format", () => {
    const model = blockModelFor("this is not a bml document", "/tmp/Broken.bml", createWorkspace(ROOT));
    expect(model.status).toBe("parseError");
    expect(model.info.status).toBe("parseError");
    expect(model.document).toBeUndefined();
    expect(model.effectiveMembers).toBeUndefined();
    expect(model.diagnostics.length).toBeGreaterThan(0);
    for (const diagnostic of model.diagnostics) {
      expect(diagnostic).toMatchObject({ severity: 1, source: "blockml" });
      expect(diagnostic.range.start).toHaveProperty("line");
    }
  });

  it("includes inherited properties with the ancestor default value", () => {
    const model = blockModelFor(A_SOURCE, "/tmp/A.bml", chainWorkspace());
    expect(model.status).toBe("ok");
    expect(model.info.baseTypeChain[0]).toBe(`${NS}.B`);
    const count = model.effectiveMembers?.find((m) => m.name === "count") as
      | PropertyDefinition
      | undefined;
    expect(count?.kind).toBe("property");
    expect(count?.value).toMatchObject({ kind: "literal", value: 5 });
  });

  it("omits effective members on request", () => {
    const model = blockModelFor(A_SOURCE, "/tmp/A.bml", chainWorkspace(), {
      includeEffectiveMembers: false,
    });
    expect(model.effectiveMembers).toBeUndefined();
    expect(model.document).toBeDefined();
  });

  it("reports only error-severity validate diagnostics", () => {
    const model = blockModelFor(
      blockSource("Bad", {
        baseType: "core:Block",
        properties: ['    <count type="test:NoSuchType" />'],
      }),
      "/tmp/Bad.bml",
      createWorkspace(ROOT),
    );
    expect(model.status).toBe("ok");
    expect(model.diagnostics.length).toBeGreaterThan(0);
    expect(model.diagnostics.every((d) => d.severity === 1)).toBe(true);
  });

  it("keeps provenance and survives a JSON round-trip", () => {
    const model = blockModelFor(A_SOURCE, "/tmp/A.bml", chainWorkspace());
    const document = model.document!;
    expect(document.source.filePath).toBe("/tmp/A.bml");
    expect(document.block.source).toBeDefined();

    const roundTripped = JSON.parse(JSON.stringify(document)) as BomDocument;
    expect(bomEquals(roundTripped, document)).toBe(true);
    expect(isDeepStrictEqual(roundTripped, document)).toBe(true);
    expect(isDeepStrictEqual(JSON.parse(JSON.stringify(model)), model)).toBe(true);
  });
});
