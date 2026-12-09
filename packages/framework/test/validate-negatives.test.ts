import { describe, expect, it } from "vitest";
import type { BomDocument, Diagnostic } from "@blockml/bom";
import { parse } from "@blockml/parser";
import {
  TypeRegistry,
  validateEmbeddedBlocks,
  validateInstances,
  validateReadOnly,
  validateVisibility,
} from "../src/index.js";

const NAMESPACES = `xmlns="http://blockml.org/bml"
  xmlns:bml="org.blockml.bml.annotation.BmlAnnotation"
  xmlns:core="org.blockml.bml.core"
  xmlns:type="org.blockml.bml.type"
  xmlns:test="com.blockml.test.negatives"`;

function block(name: string, body: string, baseType = "core:Block"): string {
  return `<test:${name} ${NAMESPACES}>
  <baseType>
    ${baseType}
  </baseType>
  <is>
    A negative-path fixture
  </is>
${body}
</test:${name}>
`;
}

function load(...sources: string[]): { docs: BomDocument[]; registry: TypeRegistry } {
  const registry = new TypeRegistry();
  const docs = sources.map((source, i) => {
    const parsed = parse(source, { filePath: `/virtual/Fixture${i}.bml`, continueOnError: true });
    expect(parsed.document, JSON.stringify(parsed.diagnostics)).not.toBeNull();
    registry.register(parsed.document!);
    return parsed.document!;
  });
  return { docs, registry };
}

function codes(diagnostics: Diagnostic[]): string[] {
  return diagnostics.map((d) => d.code);
}

const BASE = block(
  "Base",
  `  <properties>
    <label type="type:Text">
      <value>base</value>
    </label>
    <__secret type="type:Text">
      <value>hidden</value>
    </__secret>
  </properties>`,
);

describe("validateVisibility", () => {
  it("reports a private member that overrides an inherited member", () => {
    const { docs, registry } = load(
      BASE,
      block(
        "Derived",
        `  <properties>
    <__label override="true" type="type:Text">
      <value>derived</value>
    </__label>
  </properties>`,
        "test:Base",
      ),
    );
    const diagnostics = validateVisibility(docs[1]!, registry);
    expect(codes(diagnostics)).toContain("BML_VISIBILITY_PRIVATE_OVERRIDE");
    expect(diagnostics.find((d) => d.code === "BML_VISIBILITY_PRIVATE_OVERRIDE")?.message).toBe(
      "Private member label cannot override",
    );
  });

  it("checks sub-blocks", () => {
    const { docs, registry } = load(
      BASE,
      block(
        "Outer",
        `  <subBlocks>
    <Inner>
      <baseType>
        test:Base
      </baseType>
      <is>
        inner
      </is>
      <properties>
        <__label override="true" type="type:Text" />
      </properties>
    </Inner>
  </subBlocks>`,
      ),
    );
    expect(codes(validateVisibility(docs[1]!, registry))).toEqual([
      "BML_VISIBILITY_PRIVATE_OVERRIDE",
    ]);
  });

  it("reports members that differ only by visibility prefix", () => {
    const { docs, registry } = load(
      block(
        "Variants",
        `  <properties>
    <label type="type:Text">
      <value>a</value>
    </label>
    <_label type="type:Text">
      <value>b</value>
    </_label>
  </properties>`,
      ),
    );
    const diagnostics = validateVisibility(docs[0]!, registry);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "BML_DUPLICATE_MEMBER_VISIBILITY_VARIANT",
      message: "Duplicate member visibility variant: label:protected (already declared as label:public)",
    });
  });

  it("reports a member declared twice with the same visibility", () => {
    const { docs, registry } = load(
      block(
        "Twice",
        `  <properties>
    <__label type="type:Text" />
    <__label type="type:Text" />
  </properties>`,
      ),
    );
    expect(codes(validateVisibility(docs[0]!, registry))).toEqual([
      "BML_DUPLICATE_MEMBER_VISIBILITY_VARIANT",
    ]);
  });

  it("reports visibility variants inside sub-blocks", () => {
    const { docs, registry } = load(
      block(
        "Outer",
        `  <subBlocks>
    <Inner>
      <baseType>
        core:Block
      </baseType>
      <is>
        inner
      </is>
      <properties>
        <label type="type:Text" />
        <__label type="type:Text" />
      </properties>
    </Inner>
  </subBlocks>`,
      ),
    );
    expect(codes(validateVisibility(docs[0]!, registry))).toEqual([
      "BML_DUPLICATE_MEMBER_VISIBILITY_VARIANT",
    ]);
  });

  it("accepts an override that redeclares an inherited member", () => {
    const { docs, registry } = load(
      BASE,
      block(
        "Derived",
        `  <properties>
    <label override="true" type="type:Text">
      <value>derived</value>
    </label>
  </properties>`,
        "test:Base",
      ),
    );
    expect(validateVisibility(docs[1]!, registry)).toEqual([]);
  });
});

describe("validateReadOnly", () => {
  const LOCKED = block(
    "Locked",
    `  <properties>
    <token readOnly="true" type="type:Text">
      <value>fixed</value>
    </token>
    <label type="type:Text" />
  </properties>`,
  );

  it("reports a block instance that sets a readOnly member", () => {
    const { docs, registry } = load(
      LOCKED,
      block(
        "Host",
        `  <aggregations>
    <children type="core:Block[]">
      <composition>
        <test:Locked token="changed" label="ok" />
      </composition>
    </children>
  </aggregations>`,
      ),
    );
    const diagnostics = validateReadOnly(docs[1]!, registry);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "BML_READONLY_MEMBER_WRITE",
      message: "readOnly member token must not be set on block instance",
    });
  });

  it("checks instances nested in aggregation fills", () => {
    const { docs, registry } = load(
      LOCKED,
      block(
        "Wrapper",
        `  <aggregations>
    <items type="core:Block[]" />
  </aggregations>`,
      ),
      block(
        "Host",
        `  <aggregations>
    <children type="core:Block[]">
      <composition>
        <test:Wrapper>
          <items>
            <test:Locked token="changed" />
          </items>
        </test:Wrapper>
      </composition>
    </children>
  </aggregations>`,
      ),
    );
    expect(codes(validateReadOnly(docs[2]!, registry))).toContain("BML_READONLY_MEMBER_WRITE");
  });

  it("accepts instances that only set writable members", () => {
    const { docs, registry } = load(
      LOCKED,
      block(
        "Host",
        `  <aggregations>
    <children type="core:Block[]">
      <composition>
        <test:Locked label="ok" />
      </composition>
    </children>
  </aggregations>`,
      ),
    );
    expect(validateReadOnly(docs[1]!, registry)).toEqual([]);
  });
});

describe("validateInstances — bml:each and non-composition instances", () => {
  it("requires bml:id on a block instance with bml:each", () => {
    const { docs, registry } = load(
      block(
        "Host",
        `  <aggregations>
    <children type="core:Block[]">
      <composition>
        <core:Block bml:each="item : items" />
      </composition>
    </children>
  </aggregations>`,
      ),
    );
    const diagnostics = validateInstances(docs[0]!, registry);
    expect(diagnostics.find((d) => d.code === "BML_MISSING_ID")?.message).toBe(
      "bml:each requires explicit bml:id on the block instance",
    );
  });

  it("accepts bml:each with bml:id", () => {
    const { docs, registry } = load(
      block(
        "Host",
        `  <aggregations>
    <children type="core:Block[]">
      <composition>
        <core:Block bml:id="row" bml:each="item : items" />
      </composition>
    </children>
  </aggregations>`,
      ),
    );
    expect(codes(validateInstances(docs[0]!, registry))).not.toContain("BML_MISSING_ID");
  });

  it("requires bml:id on a container with bml:each", () => {
    const { docs, registry } = load(
      block(
        "Host",
        `  <aggregations>
    <children type="core:Block[]">
      <composition>
        <bml:container bml:each="item : items">
          <core:Block />
        </bml:container>
      </composition>
    </children>
  </aggregations>`,
      ),
    );
    const diagnostics = validateInstances(docs[0]!, registry);
    expect(diagnostics.find((d) => d.code === "BML_MISSING_ID")?.message).toBe(
      "bml:each requires explicit bml:id on the container element",
    );
  });

  it("reports an unknown type used as a block-level constraint", () => {
    const { docs, registry } = load(
      block(
        "Host",
        `  <constraints>
    <test:NoSuchConstraint />
  </constraints>`,
      ),
    );
    expect(validateInstances(docs[0]!, registry)).toContainEqual(
      expect.objectContaining({
        code: "BML_UNKNOWN_TYPE",
        message: "Unknown type: com.blockml.test.negatives.NoSuchConstraint",
      }),
    );
  });

  it("reports an unknown type used as a property suggestion", () => {
    const { docs, registry } = load(
      block(
        "Host",
        `  <properties>
    <label type="type:Text">
      <suggestions>
        <test:NoSuchSuggestion />
      </suggestions>
    </label>
  </properties>`,
      ),
    );
    const unknown = validateInstances(docs[0]!, registry).filter(
      (d) => d.code === "BML_UNKNOWN_TYPE",
    );
    expect(unknown).toHaveLength(1);
    expect(unknown[0]?.message).toBe(
      "Unknown type: com.blockml.test.negatives.NoSuchSuggestion",
    );
  });

  it("accepts a suggestion of a registered type", () => {
    const { docs, registry } = load(
      BASE,
      block(
        "Host",
        `  <properties>
    <ref type="core:Block">
      <suggestions>
        <test:Base />
      </suggestions>
    </ref>
  </properties>`,
      ),
    );
    expect(codes(validateInstances(docs[1]!, registry))).not.toContain("BML_UNKNOWN_TYPE");
  });
});

describe("validateEmbeddedBlocks", () => {
  function embedded(name: string, inner = ""): string {
    return `    <test:${name}>
      <baseType>
        core:Block
      </baseType>
      <is>
        embedded
      </is>${inner}
    </test:${name}>`;
  }

  it("reports duplicate embedded block FQNs", () => {
    const { docs } = load(
      block("Host", `  <embeddedBlocks>\n${embedded("Helper")}\n${embedded("Helper")}\n  </embeddedBlocks>`),
    );
    expect(validateEmbeddedBlocks(docs[0]!)).toEqual([
      expect.objectContaining({
        code: "BML_DUPLICATE_EMBEDDED_BLOCK",
        message: "Duplicate embedded block FQN: com.blockml.test.negatives.Helper",
      }),
    ]);
  });

  it("reports embedded blocks that nest further embedded blocks", () => {
    const nested = `\n      <embeddedBlocks>\n    ${embedded("Deep")}\n      </embeddedBlocks>`;
    const { docs } = load(
      block("Host", `  <embeddedBlocks>\n${embedded("Helper", nested)}\n  </embeddedBlocks>`),
    );
    expect(codes(validateEmbeddedBlocks(docs[0]!))).toContain("BML_NESTED_EMBEDDED_BLOCKS");
  });

  it("reports sub-blocks that declare embedded blocks", () => {
    const { docs } = load(
      block(
        "Host",
        `  <subBlocks>
    <Inner>
      <baseType>
        core:Block
      </baseType>
      <is>
        inner
      </is>
      <embeddedBlocks>
    ${embedded("Helper")}
      </embeddedBlocks>
    </Inner>
  </subBlocks>`,
      ),
    );
    expect(validateEmbeddedBlocks(docs[0]!)).toContainEqual(
      expect.objectContaining({
        code: "BML_EMBEDDED_BLOCKS_ON_SUBBLOCK",
        message: "Sub-block Inner must not declare embeddedBlocks",
      }),
    );
  });

  it("reports a sub-block whose explicit type does not match its position", () => {
    const { docs } = load(
      block(
        "Host",
        `  <subBlocks>
    <Inner>
      <type>
        test:Elsewhere
      </type>
      <baseType>
        core:Block
      </baseType>
      <is>
        inner
      </is>
    </Inner>
  </subBlocks>`,
      ),
    );
    expect(validateEmbeddedBlocks(docs[0]!)).toContainEqual(
      expect.objectContaining({ code: "BML_SUBBLOCK_TYPE_MISMATCH" }),
    );
  });
});
