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

const TYPE_NS = "com.blockml.test.typedesc";

function typeBlock(
  name: string,
  options: {
    baseType: string;
    properties?: string[];
    aggregations?: string[];
    genericTypes?: string[];
    extra?: string[];
  },
): string {
  const lines = [
    `<block xmlns="http://blockml.org/bml"`,
    ` xmlns:bml="org.blockml.bml.annotation.BmlAnnotation"`,
    ` xmlns:core="org.blockml.bml.core"`,
    ` xmlns:type="org.blockml.bml.type"`,
    ` xmlns:td="${TYPE_NS}">`,
    `  <type>td:${name}</type>`,
    `  <baseType>${options.baseType}</baseType>`,
    `  <is>${name} fixture</is>`,
  ];
  if (options.genericTypes?.length) {
    lines.push("  <genericTypes>", ...options.genericTypes, "  </genericTypes>");
  }
  if (options.properties?.length) {
    lines.push("  <properties>", ...options.properties, "  </properties>");
  }
  if (options.aggregations?.length) {
    lines.push("  <aggregations>", ...options.aggregations, "  </aggregations>");
  }
  if (options.extra?.length) {
    lines.push(...options.extra);
  }
  lines.push("</block>");
  return lines.join("\n");
}

function typeDescWorkspace(): WorkspaceState {
  return withBlocks(createWorkspace(ROOT), {
    Shade: typeBlock("Shade", {
      baseType: "type:EnumType",
      aggregations: [
        "    <values override=\"true\">",
        "      <composition>",
        "        <td:Shade bml:id=\"Red\" />",
        "        <td:Shade bml:id=\"Blue\" />",
        "      </composition>",
        "    </values>",
      ],
    }),
    Size: typeBlock("Size", {
      baseType: "type:StructType",
      properties: [
        '    <x type="type:Decimal" />',
        '    <y type="type:Decimal" />',
        '    <z type="type:Decimal" />',
      ],
    }),
    Box: typeBlock("Box", {
      baseType: "type:StructType",
      genericTypes: ['    <T baseType="core:ValueType" defaultType="type:Decimal" />'],
      properties: ['    <value type="T" />'],
    }),
    Auto: typeBlock("Auto", {
      baseType: "type:Constant(type:Text)",
      properties: [
        '    <value override="true" type="type:Text">',
        "      <value>Auto</value>",
        "    </value>",
      ],
    }),
    Inner: typeBlock("Inner", {
      baseType: "type:StructType",
      properties: ['    <n type="type:Integer" />'],
    }),
    Outer: typeBlock("Outer", {
      baseType: "type:StructType",
      properties: ['    <inner type="td:Inner" />'],
    }),
    Node: typeBlock("Node", {
      baseType: "type:StructType",
      properties: ['    <next type="td:Node" />'],
    }),
  });
}

function typedSample(properties: string[]): string {
  return [
    '<block xmlns="http://blockml.org/bml"',
    ' xmlns:core="org.blockml.bml.core"',
    ' xmlns:type="org.blockml.bml.type"',
    ` xmlns:td="${TYPE_NS}">`,
    "  <type>td:Sample</type>",
    "  <baseType>core:Block</baseType>",
    "  <is>typed sample</is>",
    "  <properties>",
    ...properties,
    "  </properties>",
    "</block>",
  ].join("\n");
}

describe("blockModelFor type descriptions", () => {
  it("omits typeDescriptions unless includeTypeDescriptions is true", () => {
    const source = typedSample(['    <shade type="td:Shade" />']);
    const workspace = typeDescWorkspace();
    const plain = blockModelFor(source, "/tmp/Sample.bml", workspace);
    const flaggedFalse = blockModelFor(source, "/tmp/Sample.bml", workspace, {
      includeTypeDescriptions: false,
    });
    expect(plain.typeDescriptions).toBeUndefined();
    expect(plain.unresolvedTypes).toBeUndefined();
    expect(plain.typeDescriptionsTruncated).toBeUndefined();
    expect(JSON.stringify(flaggedFalse)).toBe(JSON.stringify(plain));
  });

  it("describes an enum with values in model order", () => {
    const model = blockModelFor(
      typedSample(['    <shade type="td:Shade" />']),
      "/tmp/Sample.bml",
      typeDescWorkspace(),
      { includeTypeDescriptions: true },
    );
    const shade = model.typeDescriptions?.[`${TYPE_NS}.Shade`];
    expect(shade?.kind).toBe("enum");
    expect(shade?.enumValues?.map((value) => value.id)).toEqual(["Red", "Blue"]);
  });

  it("describes a struct with fields in declaration order", () => {
    const model = blockModelFor(
      typedSample(['    <size type="td:Size" />']),
      "/tmp/Sample.bml",
      typeDescWorkspace(),
      { includeTypeDescriptions: true },
    );
    const size = model.typeDescriptions?.[`${TYPE_NS}.Size`];
    expect(size?.kind).toBe("struct");
    expect(size?.fields?.map((field) => field.name)).toEqual(["x", "y", "z"]);
    expect(size?.fields?.[0]?.typeFqn).toBe("org.blockml.bml.type.Decimal");
    expect(model.typeDescriptions?.["org.blockml.bml.type.Decimal"]?.kind).toBe("primitive");
    expect(model.typeDescriptions?.["org.blockml.bml.type.Decimal"]?.primitiveType).toBe(
      "org.blockml.bml.type.Decimal",
    );
  });

  it("substitutes generic arguments on a struct application", () => {
    const model = blockModelFor(
      typedSample(['    <box type="td:Box(type:Integer)" />']),
      "/tmp/Sample.bml",
      typeDescWorkspace(),
      { includeTypeDescriptions: true },
    );
    const box = model.typeDescriptions?.[`${TYPE_NS}.Box`];
    expect(box?.kind).toBe("struct");
    expect(box?.typeArguments).toEqual([{ kind: "named", fqn: "org.blockml.bml.type.Integer" }]);
    expect(box?.fields?.[0]).toMatchObject({
      name: "value",
      typeFqn: "org.blockml.bml.type.Integer",
    });
    expect(model.typeDescriptions?.["org.blockml.bml.type.Integer"]?.primitiveType).toBe(
      "org.blockml.bml.type.Integer",
    );
  });

  it("includes union arms Auto and Decimal", () => {
    const model = blockModelFor(
      typedSample(['    <depth type="td:Auto | type:Decimal" />']),
      "/tmp/Sample.bml",
      typeDescWorkspace(),
      { includeTypeDescriptions: true },
    );
    expect(model.typeDescriptions?.[`${TYPE_NS}.Auto`]?.kind).toBe("constant");
    expect(model.typeDescriptions?.[`${TYPE_NS}.Auto`]?.constantValue).toBe("Auto");
    expect(model.typeDescriptions?.["org.blockml.bml.type.Decimal"]?.kind).toBe("primitive");
    const depth = model.effectiveMembers?.find((member) => member.name === "depth") as
      | PropertyDefinition
      | undefined;
    expect(depth?.type?.kind).toBe("union");
  });

  it("walks nested structs", () => {
    const model = blockModelFor(
      typedSample(['    <outer type="td:Outer" />']),
      "/tmp/Sample.bml",
      typeDescWorkspace(),
      { includeTypeDescriptions: true },
    );
    expect(model.typeDescriptions?.[`${TYPE_NS}.Outer`]?.fields?.[0]?.typeFqn).toBe(`${TYPE_NS}.Inner`);
    expect(model.typeDescriptions?.[`${TYPE_NS}.Inner`]?.fields?.[0]?.typeFqn).toBe(
      "org.blockml.bml.type.Integer",
    );
  });

  it("stops a struct type cycle", () => {
    const model = blockModelFor(
      typedSample(['    <node type="td:Node" />']),
      "/tmp/Sample.bml",
      typeDescWorkspace(),
      { includeTypeDescriptions: true },
    );
    expect(model.typeDescriptions?.[`${TYPE_NS}.Node`]?.fields?.[0]?.typeFqn).toBe(`${TYPE_NS}.Node`);
    expect(Object.keys(model.typeDescriptions ?? {}).filter((fqn) => fqn === `${TYPE_NS}.Node`)).toHaveLength(
      1,
    );
  });

  it("marks an unresolved type", () => {
    const model = blockModelFor(
      typedSample(['    <missing type="td:NoSuchType" />']),
      "/tmp/Sample.bml",
      typeDescWorkspace(),
      { includeTypeDescriptions: true },
    );
    expect(model.unresolvedTypes).toContain(`${TYPE_NS}.NoSuchType`);
    expect(model.typeDescriptions?.[`${TYPE_NS}.NoSuchType`]?.kind).toBe("unresolved");
  });

  it("survives a JSON round-trip with type descriptions", () => {
    const model = blockModelFor(
      typedSample([
        '    <shade type="td:Shade" />',
        '    <size type="td:Size" />',
        '    <depth type="td:Auto | type:Decimal" />',
      ]),
      "/tmp/Sample.bml",
      typeDescWorkspace(),
      { includeTypeDescriptions: true },
    );
    expect(isDeepStrictEqual(JSON.parse(JSON.stringify(model)), model)).toBe(true);
  });

  it("records blockModel runtime with and without type descriptions", () => {
    const source = typedSample(['    <size type="td:Size" />']);
    const workspace = typeDescWorkspace();
    const startPlain = performance.now();
    blockModelFor(source, "/tmp/Sample.bml", workspace);
    const plainMs = performance.now() - startPlain;
    const startTyped = performance.now();
    blockModelFor(source, "/tmp/Sample.bml", workspace, { includeTypeDescriptions: true });
    const typedMs = performance.now() - startTyped;
    expect(plainMs).toBeGreaterThanOrEqual(0);
    expect(typedMs).toBeGreaterThanOrEqual(0);
    console.info(
      `blockModel runtime ms: without typeDescriptions=${plainMs.toFixed(2)} with=${typedMs.toFixed(2)}`,
    );
  });
});

describe("blockModelFor resolved presets", () => {
  const catalogPath = "/tmp/PresetCatalog.bml";
  const catalogSource = [
    '<block xmlns="http://blockml.org/bml"',
    ' xmlns:bml="org.blockml.bml.annotation.BmlAnnotation"',
    ' xmlns:core="org.blockml.bml.core"',
    ' xmlns:test="com.blockml.test.presets">',
    "  <type>test:Catalog</type>",
    "  <baseType>core:Block</baseType>",
    "  <is>catalog fixture</is>",
    "  <aggregations>",
    "    <presets>",
    "      <composition>",
    '        <core:Block bml:id="brick_1x1" name="Brick 1x1" size="{x:1,y:1,z:3}" />',
    '        <core:Block bml:id="color_red" name="Red" baseColor="#D65745" />',
    '        <core:Block bml:id="brick_1x1_red" name="Brick 1x1 Red">',
    "          <basePresets>brick_1x1</basePresets>",
    "          <basePresets>color_red</basePresets>",
    "        </core:Block>",
    "      </composition>",
    "    </presets>",
    "  </aggregations>",
    "</block>",
  ].join("\n");

  it("omits resolvedPresets unless includeResolvedPresets is true", () => {
    const workspace = createWorkspace(ROOT);
    const plain = blockModelFor(catalogSource, catalogPath, workspace);
    const flaggedFalse = blockModelFor(catalogSource, catalogPath, workspace, {
      includeResolvedPresets: false,
    });
    expect(plain.resolvedPresets).toBeUndefined();
    expect(JSON.stringify(flaggedFalse)).toBe(JSON.stringify(plain));
  });

  it("resolves preset aggregations when includeResolvedPresets is true", () => {
    const model = blockModelFor(catalogSource, catalogPath, createWorkspace(ROOT), {
      includeResolvedPresets: true,
    });
    expect(model.resolvedPresets?.presets?.find((preset) => preset.id === "brick_1x1_red")).toEqual({
      id: "brick_1x1_red",
      name: "Brick 1x1 Red",
      values: {
        name: "Brick 1x1 Red",
        size: { x: 1, y: 1, z: 3 },
        baseColor: "#D65745",
      },
    });
  });
});
